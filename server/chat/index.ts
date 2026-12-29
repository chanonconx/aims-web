import type { Db, Row } from '../db/index.ts';
import { AppError } from '../errors.ts';
import type { User } from '../services/auth.ts';
import { readPdf, saveDocument } from '../services/documents.ts';
import { cancelBatch, confirmBatch, createBatch, openBatch, type ImportResult } from '../services/import.ts';
import { readSpreadsheet } from '../services/spreadsheet.ts';
import { answerBasic } from './basic.ts';
import { answerWithClaude } from './claude.ts';
import { isThai, type Turn } from './context.ts';
import { answerWithGemini } from './gemini.ts';

/** Gemini when it has a key, else Claude (a key, or a developer sign-in named by ANTHROPIC_PROFILE), else none. */
function aiProvider() {
  if (process.env.GEMINI_API_KEY) return answerWithGemini;
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_PROFILE) return answerWithClaude;
  return null;
}
export const aiEnabled = () => aiProvider() !== null;
const HISTORY_MESSAGES = 12;

export interface Upload { filename: string; data: Buffer }

async function save(db: Db, user: User, role: 'user' | 'assistant', content: string, meta: Row = {}) {
  const [row] = await db.query(
    'INSERT INTO chat_message (username, role, content, meta) VALUES ($1, $2, $3, $4) RETURNING id, role, content, meta', [user.username, role, content, JSON.stringify(meta)]);
  return row;
}

export const chatHistory = (db: Db, user: User) =>
  db.query('SELECT id, role, content, meta FROM (SELECT * FROM chat_message WHERE username = $1 ORDER BY id DESC LIMIT 100) m ORDER BY id', [user.username]);

export async function clearChat(db: Db, user: User) {
  await db.query('DELETE FROM chat_message WHERE username = $1', [user.username]);
}

/** Handles one message. Returns the stored user and assistant messages. */
export async function chat(db: Db, user: User, message: string, upload?: Upload) {
  const history = (await chatHistory(db, user)).slice(-HISTORY_MESSAGES).map(({ role, content }) => ({ role, content }));
  while (history[0]?.role === 'assistant') history.shift();

  let pdfPages = 0;
  if (upload && /\.pdf$/i.test(upload.filename)) {
    const pages = await readPdf(upload.filename, upload.data);
    await saveDocument(db, upload.filename, pages, user.username);
    pdfPages = pages.length;
  } else if (upload && /\.(xlsx|csv)$/i.test(upload.filename)) {
    if (user.role !== 'editor') throw new AppError(403, 'Your account is view-only and cannot import data.');
    await createBatch(db, upload.filename, await readSpreadsheet(upload.filename, upload.data), user.username);
  } else if (upload) {
    throw new AppError(400, 'Attach a .pdf, .xlsx or .csv file.');
  }

  const question = await save(db, user, 'user', message || `[${upload!.filename}]`, upload ? { file: upload.filename } : {});
  const batch = await openBatch(db, user.username);
  const reply = (content: string, meta: Row = {}) => save(db, user, 'assistant', content, meta).then((answer) => [question, answer]);

  if (pdfPages && !message) {
    return reply(`อ่านไฟล์ ${upload!.filename} แล้ว (${pdfPages} หน้า) ถามข้อมูลในไฟล์ได้เลย\n\nI have read ${upload!.filename} (${pdfPages} page${pdfPages > 1 ? 's' : ''}). Ask me anything about it.`);
  }
  if (batch?.status === 'previewed' && !upload) {
    if (/^(ยืนยัน|ตกลง|confirm|yes|ok)\W*(ครับ|ค่ะ|คะ|import)?\W*$/i.test(message.trim())) return [question, await confirmImport(db, user, batch.id, isThai(message))];
    if (/^(ยกเลิก|cancel)\W*(ครับ|ค่ะ|คะ|import)?\W*$/i.test(message.trim())) return [question, await cancelImport(db, user, batch.id, isThai(message))];
  }

  const turn: Turn = {
    db, user, batch, preview: null, sources: new Map(),
    message: message || `Check ${upload!.filename} and show me what it would add or change.`,
  };
  let content: string;
  const answerWithAi = aiProvider();
  let mode: 'ai' | 'basic' = answerWithAi ? 'ai' : 'basic';
  if (answerWithAi) {
    try {
      content = await answerWithAi(turn, history as any);
    } catch (e) {
      console.error('AI answer failed, using basic mode:', e);
      mode = 'basic';
      turn.sources.clear();
      content = await answerBasic(turn, history as any);
    }
  } else {
    content = await answerBasic(turn, history as any);
  }
  return reply(content, {
    mode,
    sources: [...turn.sources.values()],
    ...(turn.preview && { import: { id: batch!.id, filename: batch!.filename, state: 'previewed', result: turn.preview } }),
  });
}

const importSummary = (r: ImportResult, filename: string, thai: boolean) =>
  thai
    ? `นำเข้า ${filename} แล้ว: เพิ่มใหม่ ${r.counts.created}, แก้ไข ${r.counts.updated}, ไม่เปลี่ยนแปลง ${r.counts.unchanged}, ไม่สำเร็จ ${r.counts.failed} รายการ`
    : `Imported ${filename}: ${r.counts.created} created, ${r.counts.updated} updated, ${r.counts.unchanged} unchanged, ${r.counts.failed} failed.`;

async function lastUserWroteThai(db: Db, user: User) {
  const [m] = await db.query(`SELECT content FROM chat_message WHERE username = $1 AND role = 'user' ORDER BY id DESC LIMIT 1`, [user.username]);
  return isThai(m?.content ?? '');
}

export async function confirmImport(db: Db, user: User, id: number, thai?: boolean) {
  const result = await confirmBatch(db, id, { username: user.username, source: 'import' });
  const [{ filename }] = await db.query('SELECT filename FROM import_batch WHERE id = $1', [id]);
  await closeCards(db, user, id, 'confirmed');
  return save(db, user, 'assistant', importSummary(result, filename, thai ?? (await lastUserWroteThai(db, user))), { import: { id, filename, state: 'applied', result } });
}

export async function cancelImport(db: Db, user: User, id: number, thai?: boolean) {
  await cancelBatch(db, id, user.username);
  await closeCards(db, user, id, 'cancelled');
  return save(db, user, 'assistant', (thai ?? (await lastUserWroteThai(db, user))) ? 'ยกเลิกการนำเข้าแล้ว ข้อมูลไม่เปลี่ยนแปลง' : 'Import cancelled. No data was changed.');
}

/** Removes the confirm button from earlier preview messages. */
async function closeCards(db: Db, user: User, id: number, state: string) {
  await db.query(
    `UPDATE chat_message SET meta = jsonb_set(meta, '{import,state}', to_jsonb($3::text)) WHERE username = $1 AND meta->'import'->>'id' = $2`, [user.username, String(id), state]);
}
