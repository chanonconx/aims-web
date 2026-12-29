import { z } from 'zod';
import type { Queryable, Row } from '../db/index.ts';
import { calculateCml, calculateIntegrity, type CmlCalculation, type Integrity, type References, type Status } from '../domain/calc.ts';
import { entities, formatIssues, type EntityName } from '../domain/entities.ts';
import { AppError } from '../errors.ts';

export interface Actor { username: string; source: 'web' | 'import' }

export interface Reading { id: number; inspection_date: string; actual_thickness: number }
export interface TestPoint extends Integrity { id: number; tp_number: number; tp_description: number | null; note: string | null; readings: Reading[] }
export interface Cml extends CmlCalculation { id: number; cml_number: number; cml_description: string | null; test_points: TestPoint[] }
export type Line = Row & {
  id: number; line_number: string; cmls: Cml[];
  calculation: CmlCalculation; min_remaining_life: number | null; status: Status; last_inspection: string | null;
};

const numericRows = <T extends Row>(rows: Row[]) => rows as T[];

export async function loadReferences(q: Queryable): Promise<References> {
  return {
    od: numericRows(await q.query('SELECT pipe_size, od_mm FROM ref_pipe_od ORDER BY pipe_size')),
    structural: numericRows(await q.query('SELECT size_from, size_to, thickness_mm FROM ref_structural ORDER BY size_from')),
  };
}

const SEVERITY: Status[] = ['Below required', 'Watch', 'Normal', 'No data'];

/** Loads lines with all children and every calculated value. The web pages and the chatbot both read through here. */
export async function loadLines(q: Queryable, id?: number): Promise<Line[]> {
  const only = id === undefined ? '' : 'WHERE p.id = $1';
  const params = id === undefined ? [] : [id];
  const refs = await loadReferences(q);
  const lines = await q.query(`SELECT p.* FROM piping p ${only} ORDER BY p.id`, params);
  const cmls = await q.query(`SELECT c.* FROM cml c JOIN piping p ON p.id = c.piping_id ${only} ORDER BY c.cml_number`, params);
  const tps = await q.query(
    `SELECT t.* FROM test_point t JOIN cml c ON c.id = t.cml_id JOIN piping p ON p.id = c.piping_id ${only} ORDER BY t.tp_number`, params);
  const readings = await q.query(
    `SELECT r.id, r.test_point_id, r.inspection_date, r.actual_thickness FROM thickness r
     JOIN test_point t ON t.id = r.test_point_id JOIN cml c ON c.id = t.cml_id JOIN piping p ON p.id = c.piping_id
     ${only} ORDER BY r.inspection_date`, params);

  const readingsByTp = Map.groupBy(readings, (r) => r.test_point_id);
  const tpsByCml = Map.groupBy(tps, (t) => t.cml_id);
  const cmlsByLine = Map.groupBy(cmls, (c) => c.piping_id);

  return lines.map((line) => {
    const calculation = calculateCml(line as any, refs);
    const lineCmls = (cmlsByLine.get(line.id) ?? []).map((c) => ({
      id: c.id, cml_number: c.cml_number, cml_description: c.cml_description,
      ...calculation,
      test_points: (tpsByCml.get(c.id) ?? []).map((t) => {
        const own = (readingsByTp.get(t.id) ?? []).map(({ test_point_id: _, ...r }) => r as Reading);
        return {
          id: t.id, tp_number: t.tp_number, tp_description: t.tp_description, note: t.note, readings: own,
          ...calculateIntegrity(line as any, own, calculation.required_thickness),
        };
      }),
    }));
    const points = lineCmls.flatMap((c) => c.test_points);
    const lives = points.map((p) => p.remaining_life).filter((v) => v !== null);
    return {
      ...line, cmls: lineCmls, calculation,
      min_remaining_life: lives.length ? Math.min(...lives) : null,
      status: SEVERITY.find((s) => points.some((p) => p.status === s)) ?? 'No data',
      last_inspection: points.map((p) => p.last_date).filter((d) => d !== null).sort().at(-1) ?? null,
    } as Line;
  });
}

export async function loadLine(q: Queryable, id: number): Promise<Line> {
  const [line] = await loadLines(q, id);
  if (!line) throw new AppError(404, 'This line no longer exists.');
  return line;
}

/** Human-readable path of a record, for the audit log and messages. */
async function describe(q: Queryable, entity: EntityName, id: number) {
  const sql = {
    piping: 'SELECT line_number FROM piping WHERE id = $1',
    cml: 'SELECT p.line_number, c.cml_number FROM cml c JOIN piping p ON p.id = c.piping_id WHERE c.id = $1',
    test_point: `SELECT p.line_number, c.cml_number, t.tp_number FROM test_point t JOIN cml c ON c.id = t.cml_id
                 JOIN piping p ON p.id = c.piping_id WHERE t.id = $1`,
    thickness: `SELECT p.line_number, c.cml_number, t.tp_number, r.inspection_date FROM thickness r
                JOIN test_point t ON t.id = r.test_point_id JOIN cml c ON c.id = t.cml_id JOIN piping p ON p.id = c.piping_id WHERE r.id = $1`,
  }[entity];
  const [r] = await q.query(sql, [id]);
  const label = [r.line_number, r.cml_number && `CML ${r.cml_number}`, r.tp_number && `TP ${r.tp_number}`, r.inspection_date].filter(Boolean).join(' / ');
  return { label, line_number: r.line_number as string };
}

async function audit(q: Queryable, actor: Actor, action: string, entity: EntityName, at: { label: string; line_number: string }, changes: object) {
  await q.query(
    'INSERT INTO audit_log (username, source, action, entity, label, line_number, changes) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [actor.username, actor.source, action, entity, at.label, at.line_number, JSON.stringify(changes)]);
}

function validate(entity: EntityName, input: unknown): Row {
  const parsed = entities[entity].schema.safeParse(input);
  if (!parsed.success) throw new AppError(400, formatIssues(parsed.error));
  return parsed.data;
}

async function assertUnique(q: Queryable, entity: EntityName, data: Row, parentId: number | null, exceptId = 0) {
  const { table, parent, key } = entities[entity];
  const rows = await q.query(
    `SELECT id FROM ${table} WHERE ${key} = $1 AND id <> $2 ${parent ? `AND ${parent} = $3` : ''}`,
    parent ? [data[key], exceptId, parentId] : [data[key], exceptId]);
  if (rows.length) throw new AppError(409, `${key} ${data[key]} already exists here.`);
}

/** A reading taken before the line entered service would make the corrosion rate meaningless. */
async function assertAfterInservice(q: Queryable, testPointId: number, date: string) {
  const [r] = await q.query(
    `SELECT p.inservice_date FROM test_point t JOIN cml c ON c.id = t.cml_id JOIN piping p ON p.id = c.piping_id WHERE t.id = $1`, [testPointId]);
  if (r?.inservice_date && date < r.inservice_date) {
    throw new AppError(400, `inspection_date ${date} is before the in-service date ${r.inservice_date}`);
  }
}

export async function createRecord(q: Queryable, entity: EntityName, parentId: number | null, input: unknown, actor: Actor): Promise<number> {
  const { table, parent } = entities[entity];
  const data = validate(entity, input);
  if (parent) {
    const [exists] = await q.query(`SELECT 1 FROM ${parent.replace(/_id$/, '')} WHERE id = $1`, [parentId]);
    if (!exists) throw new AppError(404, 'The parent record no longer exists.');
  }
  await assertUnique(q, entity, data, parentId);
  if (entity === 'thickness') await assertAfterInservice(q, parentId!, data.inspection_date);

  const row: Row = { ...data, ...(parent && { [parent]: parentId }), created_by: actor.username, updated_by: actor.username };
  const columns = Object.keys(row);
  const [{ id }] = await q.query(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, Object.values(row));
  const filled = Object.entries(data).filter(([, v]) => v !== null).map(([k, v]) => [k, [null, v]]);
  await audit(q, actor, 'create', entity, await describe(q, entity, id), Object.fromEntries(filled));
  return id;
}

/** Applies a partial update. Returns the fields that changed as { field: [before, after] }. */
export async function updateRecord(q: Queryable, entity: EntityName, id: number, patch: Row, actor: Actor): Promise<Row> {
  const { table, parent } = entities[entity];
  const [current] = await q.query(`SELECT * FROM ${table} WHERE id = $1 FOR UPDATE`, [id]);
  if (!current) throw new AppError(404, 'This record no longer exists.');
  const data = validate(entity, { ...current, ...patch });
  const changes = Object.fromEntries(Object.entries(data).filter(([k, v]) => v !== current[k]).map(([k, v]) => [k, [current[k], v]]));
  if (!Object.keys(changes).length) return {};

  const parentId = parent ? current[parent] : null;
  await assertUnique(q, entity, data, parentId, id);
  if (changes.inspection_date) await assertAfterInservice(q, parentId, data.inspection_date);

  const columns = Object.keys(changes);
  await q.query(
    `UPDATE ${table} SET ${columns.map((c, i) => `${c} = $${i + 1}`).join(', ')}, updated_at = now(), updated_by = $${columns.length + 1} WHERE id = $${columns.length + 2}`,
    [...columns.map((c) => data[c]), actor.username, id]);
  await audit(q, actor, 'update', entity, await describe(q, entity, id), changes);
  return changes;
}

export async function deleteRecord(q: Queryable, entity: EntityName, id: number, actor: Actor) {
  const { table, schema } = entities[entity];
  const [current] = await q.query(`SELECT * FROM ${table} WHERE id = $1`, [id]);
  if (!current) throw new AppError(404, 'This record no longer exists.');
  const at = await describe(q, entity, id);
  await q.query(`DELETE FROM ${table} WHERE id = $1`, [id]);
  const old = Object.keys(schema.shape).filter((k) => current[k] !== null).map((k) => [k, [current[k], null]]);
  await audit(q, actor, 'delete', entity, at, Object.fromEntries(old));
}

export const historyQuery = z.object({
  line: z.string().optional(),
  search: z.string().trim().max(100).optional(),
  username: z.string().optional(),
  action: z.enum(['create', 'update', 'delete']).optional(),
  source: z.enum(['web', 'import']).optional(),
  /** Start (inclusive) and end (exclusive), sent as instants so days follow the reader's time zone. */
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(20),
});

/** One page of the change history, newest first. A page past the end returns the last page. */
export async function listHistory(q: Queryable, filter: z.input<typeof historyQuery> = {}) {
  const parsed = historyQuery.safeParse(filter);
  if (!parsed.success) throw new AppError(400, formatIssues(parsed.error));
  const f = parsed.data;
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, value: unknown) => { if (value) where.push(sql.replace('?', `$${params.push(value)}`)); };
  add('line_number = ?', f.line);
  add('label ILIKE ?', f.search && `%${f.search.replace(/[\\%_]/g, '\\$&')}%`);
  add('username = ?', f.username);
  add('action = ?', f.action);
  add('source = ?', f.source);
  add('at >= ?', f.from);
  add('at < ?', f.to);
  const condition = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [{ total }] = await q.query(`SELECT count(*)::int AS total FROM audit_log ${condition}`, params);
  const page = Math.min(f.page, Math.max(1, Math.ceil(total / f.size)));
  const items = await q.query(
    `SELECT id, at, username, source, action, entity, label, line_number, changes FROM audit_log ${condition}
     ORDER BY id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, f.size, (page - 1) * f.size]);
  const users = (await q.query('SELECT DISTINCT username FROM audit_log ORDER BY username')).map((r) => r.username as string);
  return { items, total: total as number, page, size: f.size, users };
}
