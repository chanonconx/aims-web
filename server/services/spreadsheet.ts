import ExcelJS from 'exceljs';
import { AppError } from '../errors.ts';

export type Dataset = 'piping' | 'cml' | 'test_point' | 'thickness';
export interface SheetRow { row: number; values: Record<string, string | number> }
export interface Sheet { name: string; dataset: Dataset; ignored: string[]; rows: SheetRow[] }

const COLUMNS: Record<Dataset, string[]> = {
  piping: ['line_number', 'location', 'from', 'to', 'drawing_number', 'service', 'material', 'inservice_date', 'pipe_size', 'od_override',
    'original_thickness', 'stress', 'joint_efficiency', 'ca', 'design_life', 'design_pressure', 'operating_pressure', 'design_temperature', 'operating_temperature'],
  cml: ['line_number', 'cml_number', 'cml_description'],
  test_point: ['line_number', 'cml_number', 'tp_number', 'tp_description', 'note'],
  thickness: ['line_number', 'cml_number', 'tp_number', 'inspection_date', 'actual_thickness'],
};
const TEXT_COLUMNS = new Set(['line_number', 'location', 'from', 'to', 'drawing_number', 'service', 'material', 'cml_description', 'note']);
const DATE_COLUMNS = new Set(['inservice_date', 'inspection_date']);
/** Rows above the header (titles) that we are willing to skip. */
const HEADER_SEARCH_ROWS = 15;

type Cell = string | number | Date | null;

/** 'Actual_\nthickness (mm)' -> 'actual_thickness' */
const normalizeHeader = (c: Cell) =>
  String(c ?? '').toLowerCase().replace(/\(.*?\)/g, '').trim().replace(/[\s_]+/g, '_');

function detect(headers: string[]): Dataset | null {
  const has = (...names: string[]) => names.every((n) => headers.includes(n));
  if (has('inspection_date', 'actual_thickness')) return 'thickness';
  if (has('tp_number', 'cml_number')) return 'test_point';
  if (has('cml_number', 'cml_description')) return 'cml';
  if (has('line_number') && headers.some((h) => h !== 'line_number' && COLUMNS.piping.includes(h))) return 'piping';
  return null;
}

/** Dates become YYYY-MM-DD. Slashed dates are read as day/month/year. Anything else is left for validation to reject. */
function toDate(v: Cell): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const text = String(v).trim();
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : text.replace(/^(\d{4}-\d{2}-\d{2})[T ].*$/, '$1');
}

function convert(column: string, v: Cell): string | number {
  if (DATE_COLUMNS.has(column)) return toDate(v);
  if (TEXT_COLUMNS.has(column)) return v instanceof Date ? toDate(v) : String(v).trim();
  const n = typeof v === 'number' ? v : Number(String(v).replaceAll(',', '').trim());
  return Number.isNaN(n) ? String(v) : n; // non-numbers stay as text so that validation reports them
}

function readGrid(name: string, grid: Cell[][]): Sheet | null {
  for (let i = 0; i < Math.min(grid.length, HEADER_SEARCH_ROWS); i++) {
    const headers = grid[i].map(normalizeHeader);
    const dataset = detect(headers);
    if (!dataset) continue;
    const known = COLUMNS[dataset];
    const rows: SheetRow[] = [];
    grid.slice(i + 1).forEach((cells, k) => {
      const values: SheetRow['values'] = {};
      headers.forEach((h, c) => {
        const v = cells[c];
        if (known.includes(h) && v !== null && v !== undefined && String(v).trim() !== '') values[h] = convert(h, v);
      });
      if (Object.keys(values).length) rows.push({ row: i + k + 2, values });
    });
    return { name, dataset, ignored: headers.filter((h) => h && !known.includes(h)), rows };
  }
  return null;
}

/** RFC 4180 CSV: quoted fields may contain commas, quotes and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  let field = '';
  let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (s[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { rows.at(-1)!.push(field); field = ''; }
    else if (ch === '\n') { rows.at(-1)!.push(field); field = ''; rows.push([]); }
    else if (ch !== '\r') field += ch;
  }
  rows.at(-1)!.push(field);
  return rows;
}

function cellValue(cell: ExcelJS.Cell): Cell {
  const v = cell.value;
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' || typeof v === 'number' || v instanceof Date) return v;
  if (typeof v === 'object' && 'result' in v) return (v.result as Cell) ?? null; // formula
  return cell.text;
}

/** Reads every sheet whose header row matches one of the four datasets. Parents come before children. */
export async function readSpreadsheet(filename: string, data: Buffer): Promise<Sheet[]> {
  const grids: { name: string; grid: Cell[][] }[] = [];
  if (/\.csv$/i.test(filename)) {
    grids.push({ name: filename, grid: parseCsv(data.toString('utf8')) });
  } else {
    const book = new ExcelJS.Workbook();
    try {
      await book.xlsx.load(data as any);
    } catch {
      throw new AppError(400, `${filename} could not be opened as an Excel file.`);
    }
    for (const ws of book.worksheets) {
      const grid: Cell[][] = [];
      for (let r = 1; r <= ws.rowCount; r++) {
        grid.push(Array.from({ length: ws.columnCount }, (_, c) => cellValue(ws.getCell(r, c + 1))));
      }
      grids.push({ name: ws.name, grid });
    }
  }
  const order: Dataset[] = ['piping', 'cml', 'test_point', 'thickness'];
  const sheets = grids.map((g) => readGrid(g.name, g.grid)).filter((s) => s !== null && s.rows.length > 0) as Sheet[];
  if (!sheets.length) {
    throw new AppError(400, `No importable data found in ${filename}. The header row must use the column names of the Info, CML, TP or Thickness sample data.`);
  }
  return sheets.sort((a, b) => order.indexOf(a.dataset) - order.indexOf(b.dataset));
}
