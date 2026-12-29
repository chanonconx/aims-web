import { randomBytes } from 'node:crypto';
import { createApp } from './app.ts';
import { aiEnabled } from './chat/index.ts';
import { openDb } from './db/index.ts';
import { seed } from './db/seed.ts';

const port = Number(process.env.PORT) || 3000;
const db = await openDb({ url: process.env.DATABASE_URL, dir: process.env.DATA_DIR || 'data/pglite' });
await seed(db);

// Without SESSION_SECRET users are signed out whenever the server restarts.
const app = createApp(db, process.env.SESSION_SECRET || randomBytes(32).toString('hex'));
const server = app.listen(port, () => {
  console.log(`AIMS Web: http://localhost:${port}  (database: ${process.env.DATABASE_URL ? 'PostgreSQL' : 'embedded'}, chatbot: ${aiEnabled() ? 'AI' : 'basic mode, no ANTHROPIC_API_KEY'})`);
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.close(async () => { await db.close(); process.exit(0); }));
}
