import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { aiEnabled, cancelImport, chat, chatHistory, clearChat, confirmImport } from './chat/index.ts';
import type { Db } from './db/index.ts';
import type { EntityName } from './domain/entities.ts';
import { AppError } from './errors.ts';
import { createSession, login, readSession, type User } from './services/auth.ts';
import { deleteDocument, listDocuments } from './services/documents.ts';
import { createRecord, deleteRecord, listHistory, loadLine, loadLines, updateRecord } from './services/inspection.ts';

const COOKIE = 'aims_session';
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const LOGINS_PER_MINUTE = 20;

/** Fixed-window limiter, enough for a single instance. */
function limiter(max: number, message: string) {
  const windows = new Map<string, { start: number; count: number }>();
  return (key: string) => {
    const now = Date.now();
    const w = windows.get(key);
    if (!w || now - w.start > 60_000) {
      if (windows.size > 10_000) windows.clear();
      windows.set(key, { start: now, count: 1 });
    } else if (++w.count > max) throw new AppError(429, message);
  };
}

export function createApp(db: Db, sessionSecret: string, { chatPerMinute = 15 } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json());
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 }, defParamCharset: 'utf8' });
  const limitChat = limiter(chatPerMinute, 'Too many messages. Wait a minute and try again.');
  const limitLogin = limiter(LOGINS_PER_MINUTE, 'Too many sign-in attempts. Wait a minute and try again.');

  const user = (res: Response) => res.locals.user as User;
  const actor = (res: Response) => ({ username: user(res).username, source: 'web' as const });
  const id = (req: Request, name = 'id') => {
    const n = Number(req.params[name]);
    if (!Number.isInteger(n) || n < 1 || n > 2 ** 31 - 1) throw new AppError(400, 'Invalid id.');
    return n;
  };
  const cookieOptions = (req: Request) => ({ httpOnly: true, sameSite: 'lax' as const, secure: req.secure });

  app.get('/api/health', async (_req, res) => {
    await db.query('SELECT 1');
    res.json({ ok: true });
  });
  app.post('/api/login', async (req, res) => {
    limitLogin(req.ip ?? '');
    const found = await login(db, String(req.body?.username ?? ''), String(req.body?.password ?? ''));
    if (!found) throw new AppError(401, 'Username or password is incorrect.');
    res.cookie(COOKIE, createSession(found, sessionSecret), cookieOptions(req)).json({ ...found, ai: aiEnabled() });
  });
  app.post('/api/logout', (req, res) => void res.clearCookie(COOKIE, cookieOptions(req)).status(204).end());

  // Everything below needs a signed-in user.
  app.use('/api', (req, res, next) => {
    const token = req.headers.cookie?.split('; ').find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    const found = readSession(token, sessionSecret);
    if (!found) throw new AppError(401, 'Sign in to continue.');
    res.locals.user = found;
    next();
  });
  const editor = (_req: Request, res: Response, next: NextFunction) => {
    if (user(res).role !== 'editor') throw new AppError(403, 'Your account is view-only.');
    next();
  };

  app.get('/api/me', (_req, res) => void res.json({ ...user(res), ai: aiEnabled() }));
  app.get('/api/lines', async (_req, res) => void res.json(await loadLines(db)));
  app.get('/api/lines/:id', async (req, res) => void res.json(await loadLine(db, id(req))));
  app.get('/api/history', async (req, res) => void res.json(await listHistory(db, req.query)));

  // Same three operations for each level of the hierarchy.
  const resources: { path: string; entity: EntityName; parentPath?: string }[] = [
    { path: 'lines', entity: 'piping' },
    { path: 'cmls', entity: 'cml', parentPath: 'lines' },
    { path: 'test-points', entity: 'test_point', parentPath: 'cmls' },
    { path: 'thickness', entity: 'thickness', parentPath: 'test-points' },
  ];
  for (const { path, entity, parentPath } of resources) {
    app.post(parentPath ? `/api/${parentPath}/:parentId/${path}` : `/api/${path}`, editor, async (req, res) => {
      const parentId = parentPath ? id(req, 'parentId') : null;
      res.status(201).json({ id: await db.tx((q) => createRecord(q, entity, parentId, req.body, actor(res))) });
    });
    app.patch(`/api/${path}/:id`, editor, async (req, res) => {
      res.json({ changes: await db.tx((q) => updateRecord(q, entity, id(req), req.body ?? {}, actor(res))) });
    });
    app.delete(`/api/${path}/:id`, editor, async (req, res) => {
      await db.tx((q) => deleteRecord(q, entity, id(req), actor(res)));
      res.status(204).end();
    });
  }

  app.get('/api/chat', async (_req, res) => void res.json(await chatHistory(db, user(res))));
  app.delete('/api/chat', async (_req, res) => {
    await clearChat(db, user(res));
    res.status(204).end();
  });
  app.post('/api/chat', upload.single('file'), async (req, res) => {
    limitChat(user(res).username);
    const message = String(req.body?.message ?? '').trim().slice(0, 4000);
    if (!message && !req.file) throw new AppError(400, 'Write a message or attach a file.');
    res.json(await chat(db, user(res), message, req.file && { filename: req.file.originalname, data: req.file.buffer }));
  });
  app.post('/api/imports/:id/confirm', editor, async (req, res) => void res.json(await confirmImport(db, user(res), id(req))));
  app.post('/api/imports/:id/cancel', editor, async (req, res) => void res.json(await cancelImport(db, user(res), id(req))));
  app.get('/api/documents', async (_req, res) => void res.json(await listDocuments(db)));
  app.delete('/api/documents/:id', editor, async (req, res) => {
    await deleteDocument(db, id(req));
    res.status(204).end();
  });
  app.use('/api', () => { throw new AppError(404, 'Not found.'); });

  const dist = fileURLToPath(new URL('../dist', import.meta.url));
  if (existsSync(dist)) app.use(express.static(dist));

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) return void res.status(err.status).json({ error: err.message });
    if (err instanceof multer.MulterError) return void res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 15 MB.' : err.message });
    if (err?.type?.startsWith?.('entity.')) return void res.status(400).json({ error: 'The request body is not valid JSON.' });
    if (err?.code === '23505') return void res.status(409).json({ error: 'This record already exists.' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server. Try again.' });
  });
  return app;
}
