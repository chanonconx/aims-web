import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { PGlite, types as liteTypes } from '@electric-sql/pglite';
import pg from 'pg';

export type Row = Record<string, any>;
export interface Queryable {
  query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]>;
}
export interface Db extends Queryable {
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

// Both drivers return DATE as 'YYYY-MM-DD' (no time-zone shifts) and NUMERIC as number.
const asText = (v: string) => v;
const asNumber = (v: string) => Number(v);

function postgres(connectionString: string): Db {
  pg.types.setTypeParser(pg.types.builtins.DATE, asText);
  pg.types.setTypeParser(pg.types.builtins.NUMERIC, asNumber);
  const pool = new pg.Pool({ connectionString });
  const wrap = (c: pg.Pool | pg.PoolClient): Queryable => ({
    query: async (sql, params) => (await c.query(sql, params)).rows,
  });
  return {
    ...wrap(pool),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(wrap(client));
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
    exec: async (sql) => void (await pool.query(sql)),
    close: () => pool.end(),
  };
}

async function embedded(dir?: string): Promise<Db> {
  if (dir) mkdirSync(dir, { recursive: true });
  const lite = await PGlite.create({
    dataDir: dir,
    parsers: { [liteTypes.DATE]: asText, [liteTypes.NUMERIC]: asNumber },
  });
  const wrap = (c: Pick<PGlite, 'query'>): Queryable => ({
    query: async <T extends Row>(sql: string, params?: unknown[]) => (await c.query<T>(sql, params as any[])).rows,
  });
  return {
    ...wrap(lite),
    tx: (fn) => lite.transaction((t) => fn(wrap(t as unknown as PGlite))) as Promise<any>,
    exec: async (sql) => void (await lite.exec(sql)),
    close: () => lite.close(),
  };
}

/** PostgreSQL when a URL is given, otherwise embedded PostgreSQL (PGlite) in `dir`, or in memory. */
export async function openDb(opts: { url?: string; dir?: string }): Promise<Db> {
  const db = opts.url ? postgres(opts.url) : await embedded(opts.dir);
  await migrate(db);
  return db;
}

async function migrate(db: Db) {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migration (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
  const done = new Set((await db.query('SELECT name FROM schema_migration')).map((r) => r.name));
  const dir = new URL('./migrations/', import.meta.url);
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(name)) continue;
    const sql = readFileSync(new URL(name, dir), 'utf8');
    await db.exec(`BEGIN;\n${sql}\nINSERT INTO schema_migration (name) VALUES ('${name}');\nCOMMIT;`);
  }
}
