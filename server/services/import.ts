import type { Db, Queryable, Row } from '../db/index.ts';
import { AppError } from '../errors.ts';
import { createRecord, updateRecord, type Actor } from './inspection.ts';
import type { Dataset, Sheet, SheetRow } from './spreadsheet.ts';

export type ImportMode = 'upsert' | 'add' | 'update';
export interface ImportOptions { mode: ImportMode; default_line_number?: string | null }
export interface RowResult {
  sheet: string; dataset: Dataset; row: number; label: string;
  outcome: 'created' | 'updated' | 'unchanged' | 'failed';
  reason?: string;
  changes?: Row;
}
export interface ImportResult { counts: Record<RowResult['outcome'], number>; rows: RowResult[]; ignored_columns: string[] }

const KEYS: Record<Dataset, string[]> = {
  piping: ['line_number'],
  cml: ['line_number', 'cml_number'],
  test_point: ['line_number', 'cml_number', 'tp_number'],
  thickness: ['line_number', 'cml_number', 'tp_number', 'inspection_date'],
};

const labelOf = (dataset: Dataset, v: Row) =>
  KEYS[dataset].map((k) => ({ line_number: '', cml_number: 'CML ', tp_number: 'TP ', inspection_date: '' })[k] + (v[k] ?? '?')).join(' / ');

async function findId(q: Queryable, table: string, parentColumn: string | null, parentId: number | null, key: string, value: unknown) {
  if (parentColumn && typeof value !== 'number' && key !== 'inspection_date') throw new AppError(400, `${key} must be a whole number`);
  // Compared as text so that a malformed value is "not found" here and explained by validation later.
  const rows = await q.query(
    `SELECT id FROM ${table} WHERE ${key}::text = $1::text ${parentColumn ? `AND ${parentColumn} = $2` : ''}`,
    parentColumn ? [String(value), parentId] : [String(value)]);
  return (rows[0]?.id as number | undefined) ?? null;
}

/** Walks line -> CML -> test point and returns the id of the direct parent of this row. */
async function resolveParent(q: Queryable, dataset: Dataset, v: Row): Promise<number | null> {
  if (dataset === 'piping') return null;
  const line = await findId(q, 'piping', null, null, 'line_number', v.line_number);
  if (line === null) throw new AppError(404, `Line ${v.line_number} is not in the system`);
  if (dataset === 'cml') return line;
  const cml = await findId(q, 'cml', 'piping_id', line, 'cml_number', v.cml_number);
  if (cml === null) throw new AppError(404, `CML ${v.cml_number} does not exist on line ${v.line_number}`);
  if (dataset === 'test_point') return cml;
  const tp = await findId(q, 'test_point', 'cml_id', cml, 'tp_number', v.tp_number);
  if (tp === null) throw new AppError(404, `Test point ${v.tp_number} does not exist on CML ${v.cml_number} of line ${v.line_number}`);
  return tp;
}

async function applyRow(q: Queryable, dataset: Dataset, source: SheetRow, options: ImportOptions, seen: Map<string, number>, actor: Actor) {
  const v: Row = { ...source.values };
  if (v.line_number === undefined && options.default_line_number) v.line_number = options.default_line_number;
  const label = labelOf(dataset, v);
  try {
    const missing = KEYS[dataset].filter((k) => v[k] === undefined);
    if (missing.length) throw new AppError(400, `${missing.join(', ')} is missing`);
    const first = seen.get(label);
    if (first) throw new AppError(400, `Duplicate of row ${first} in this file`);
    seen.set(label, source.row);

    const parentId = await resolveParent(q, dataset, v);
    const key = KEYS[dataset].at(-1)!;
    const parentColumn = { piping: null, cml: 'piping_id', test_point: 'cml_id', thickness: 'test_point_id' }[dataset];
    const id = await findId(q, dataset, parentColumn, parentId, key, v[key]);

    // Blank cells are absent from `v`, so an update never erases a stored value.
    const { from, to, ...rest } = v;
    const data: Row = { ...rest, ...(from !== undefined && { from_location: from }), ...(to !== undefined && { to_location: to }) };
    if (dataset !== 'piping') for (const k of KEYS[dataset].slice(0, -1)) delete data[k];

    if (id === null) {
      if (options.mode === 'update') throw new AppError(404, 'Not in the system, and this import only updates existing records');
      await createRecord(q, dataset, parentId, data, actor);
      return { label, outcome: 'created' as const };
    }
    if (options.mode === 'add') throw new AppError(409, 'Already in the system, and this import only adds new records');
    const changes = await updateRecord(q, dataset, id, data, actor);
    return Object.keys(changes).length ? { label, outcome: 'updated' as const, changes } : { label, outcome: 'unchanged' as const };
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    return { label, outcome: 'failed' as const, reason: e.message };
  }
}

class Rollback extends Error {}

/**
 * Imports the valid rows and reports every row. With `commit: false` the same code runs and is rolled back,
 * so the preview cannot differ from what the real import would do.
 */
export async function runImport(db: Db, sheets: Sheet[], options: ImportOptions, actor: Actor, commit: boolean): Promise<ImportResult> {
  const rows: RowResult[] = [];
  try {
    await db.tx(async (q) => {
      for (const sheet of sheets) {
        const seen = new Map<string, number>();
        for (const row of sheet.rows) {
          rows.push({ sheet: sheet.name, dataset: sheet.dataset, row: row.row, ...(await applyRow(q, sheet.dataset, row, options, seen, actor)) });
        }
      }
      if (!commit) throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  const counts = { created: 0, updated: 0, unchanged: 0, failed: 0 };
  for (const r of rows) counts[r.outcome]++;
  return { counts, rows, ignored_columns: [...new Set(sheets.flatMap((s) => s.ignored))] };
}

// --- Batches: an uploaded file waits here until the user confirms it ---

export interface Batch { id: number; filename: string; sheets: Sheet[]; options: ImportOptions; status: string; result: ImportResult | null }

export async function createBatch(q: Queryable, filename: string, sheets: Sheet[], username: string): Promise<number> {
  const [{ id }] = await q.query('INSERT INTO import_batch (filename, sheets, created_by) VALUES ($1, $2, $3) RETURNING id', [filename, JSON.stringify(sheets), username]);
  return id;
}

/** The newest file this user has uploaded that is neither applied nor cancelled. */
export async function openBatch(q: Queryable, username: string): Promise<Batch | null> {
  const [b] = await q.query<Batch>(
    `SELECT * FROM import_batch WHERE created_by = $1 AND id = (SELECT max(id) FROM import_batch WHERE created_by = $1)
     AND status IN ('uploaded', 'previewed')`, [username]);
  return b ?? null;
}

export async function previewBatch(db: Db, batch: Batch, options: ImportOptions, actor: Actor): Promise<ImportResult> {
  const result = await runImport(db, batch.sheets, options, actor, false);
  await db.query(`UPDATE import_batch SET status = 'previewed', options = $2, result = $3 WHERE id = $1`, [batch.id, JSON.stringify(options), JSON.stringify(result)]);
  return result;
}

export async function confirmBatch(db: Db, id: number, actor: Actor): Promise<ImportResult> {
  // Claiming the batch first makes a double click harmless.
  const [batch] = await db.query<Batch>(
    `UPDATE import_batch SET status = 'applied' WHERE id = $1 AND created_by = $2 AND status = 'previewed' RETURNING *`, [id, actor.username]);
  if (!batch) throw new AppError(409, 'This import is no longer waiting for confirmation.');
  try {
    const result = await runImport(db, batch.sheets, batch.options, actor, true);
    await db.query('UPDATE import_batch SET result = $2 WHERE id = $1', [id, JSON.stringify(result)]);
    return result;
  } catch (e) {
    await db.query(`UPDATE import_batch SET status = 'previewed' WHERE id = $1`, [id]);
    throw e;
  }
}

export async function cancelBatch(q: Queryable, id: number, username: string) {
  const rows = await q.query(
    `UPDATE import_batch SET status = 'cancelled' WHERE id = $1 AND created_by = $2 AND status IN ('uploaded', 'previewed') RETURNING id`, [id, username]);
  if (!rows.length) throw new AppError(409, 'This import is no longer waiting for confirmation.');
}
