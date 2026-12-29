import { readFileSync } from 'node:fs';
import { hashPassword } from '../services/auth.ts';
import { runImport } from '../services/import.ts';
import { readSpreadsheet } from '../services/spreadsheet.ts';
import type { Db } from './index.ts';

// Exam sheets "Actual OD Calc" and "Structural Calc"
const PIPE_OD: [number, number][] = [
  [0.125, 10.3], [0.25, 13.7], [0.375, 17.1], [0.5, 21.3], [0.75, 26.7], [1, 33.4], [1.25, 42.2], [1.5, 48.3], [2, 60.3], [2.5, 73], [3, 88.9],
  [3.5, 101.6], [4, 114.3], [5, 141.3], [6, 168.3], [8, 219.1], [10, 273], [12, 323.8], [14, 355.6], [16, 406.4], [18, 457],
];
const STRUCTURAL: [number, number | null, number][] = [[0, 2, 1.8], [3, 3, 2], [4, 4, 2.3], [6, 18, 2.8], [20, null, 3.1]];

const DEMO_USERS = [
  { username: 'inspector', name: 'Demo Inspector', role: 'editor', password: process.env.INSPECTOR_PASSWORD || 'inspector123' },
  { username: 'viewer', name: 'Demo Viewer', role: 'viewer', password: process.env.VIEWER_PASSWORD || 'viewer123' },
];

/** Loads reference tables, demo accounts and the exam's sample data into an empty database. */
export async function seed(db: Db) {
  const [{ n }] = await db.query('SELECT count(*)::int AS n FROM app_user');
  if (n > 0) return;
  for (const f of ['info', 'cml', 'tp', 'thickness']) {
    const file = `${f}.csv`;
    const sheets = await readSpreadsheet(file, readFileSync(new URL(`../../seed/${file}`, import.meta.url)));
    if (f === 'info') {
      for (const r of PIPE_OD) await db.query('INSERT INTO ref_pipe_od VALUES ($1, $2) ON CONFLICT DO NOTHING', r);
      for (const r of STRUCTURAL) await db.query('INSERT INTO ref_structural VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', r);
    }
    const result = await runImport(db, sheets, { mode: 'upsert' }, { username: 'system', source: 'import' }, true);
    const failed = result.rows.find((r) => r.outcome === 'failed');
    if (failed) throw new Error(`Seed ${file} row ${failed.row}: ${failed.reason}`);
  }
  // Users go in last: they mark the seed as complete, so an interrupted seed is retried.
  for (const u of DEMO_USERS) {
    await db.query('INSERT INTO app_user VALUES ($1, $2, $3, $4)', [u.username, u.name, hashPassword(u.password), u.role]);
  }
}
