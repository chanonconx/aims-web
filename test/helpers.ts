import type { AddressInfo } from 'node:net';
import { createApp } from '../server/app.ts';
import { openDb } from '../server/db/index.ts';
import { seed } from '../server/db/seed.ts';

/** Starts the real app on an in-memory database with the sample data. The chatbot runs in basic mode. */
export async function startApp() {
  delete process.env.GEMINI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_PROFILE;
  const db = await openDb({ url: process.env.TEST_DATABASE_URL });
  await seed(db);
  const server = createApp(db, 'test-secret', { chatPerMinute: 1000 }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${(server.address() as AddressInfo).port}/api`;

  const signIn = async (username: string, password: string) => {
    const login = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    const call = async (method: string, path: string, body?: unknown) => {
      const form = body instanceof FormData;
      const res = await fetch(base + path, {
        method, headers: { cookie, ...(body !== undefined && !form && { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : form ? body : JSON.stringify(body),
      });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    };
    const chat = async (message: string, file?: { name: string; data: string | Buffer }) => {
      const form = new FormData();
      form.set('message', message);
      if (file) form.set('file', new Blob([file.data as any]), file.name);
      const r = await call('POST', '/chat', form);
      return { ...r, answer: r.body?.[1] };
    };
    return { call, chat };
  };
  return { base, signIn, stop: async () => { server.closeAllConnections(); server.close(); await db.close(); } };
}
