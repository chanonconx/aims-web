import { getDocumentProxy } from 'unpdf';
import type { Db, Queryable } from '../db/index.ts';
import { AppError } from '../errors.ts';

export interface Page { document_id: number; filename: string; page_no: number; content: string }

/**
 * Rebuilds the visual layout of a page: every text run is placed at the character column that matches its
 * x position. Tables keep their columns even when a cell is empty, which plain text extraction loses.
 */
function layoutPage(items: { str: string; transform: number[]; width: number }[]): string {
  // Some files separate words with a space that is almost zero wide, so explicit spaces count as well as gaps.
  const runs = items.flatMap((item, i) => (item.str.trim() ? [{ ...item, spaced: /^\s+$/.test(items[i - 1]?.str ?? '') }] : []));
  if (!runs.length) return '';
  const charWidth = runs.map((r) => r.width / r.str.length).filter((w) => w > 0).sort((a, b) => a - b);
  const unit = charWidth[Math.floor(charWidth.length / 2)] || 5;

  const lines: { y: number; runs: typeof runs }[] = [];
  for (const run of runs.toSorted((a, b) => b.transform[5] - a.transform[5])) {
    const line = lines.at(-1);
    if (line && Math.abs(line.y - run.transform[5]) < 3) line.runs.push(run);
    else lines.push({ y: run.transform[5], runs: [run] });
  }
  return lines
    .map((line) => {
      let out = '';
      let end = 0;
      for (const run of line.runs.toSorted((a, b) => a.transform[4] - b.transform[4])) {
        const x = run.transform[4];
        const gap = x - end;
        if (out && gap > unit * 1.5) out = `${out}  `.padEnd(Math.round(x / unit));
        else if (out && (run.spaced || gap > unit * 0.2) && !out.endsWith(' ')) out += ' ';
        else if (!out) out = ' '.repeat(Math.round(x / unit));
        out += run.str;
        end = x + run.width;
      }
      return out.trimEnd();
    })
    .join('\n');
}

export async function readPdf(filename: string, data: Buffer): Promise<string[]> {
  let pages: string[];
  try {
    const pdf = await getDocumentProxy(new Uint8Array(data));
    pages = await Promise.all(Array.from({ length: pdf.numPages }, async (_, i) => {
      const content = await (await pdf.getPage(i + 1)).getTextContent();
      return layoutPage(content.items as any[]);
    }));
  } catch {
    throw new AppError(400, `${filename} could not be opened as a PDF.`);
  }
  if (!pages.some((p) => p.trim())) throw new AppError(400, `${filename} has no readable text (it may be a scanned image).`);
  return pages;
}

/** Stores a document. Uploading the same filename again replaces the earlier copy. */
export async function saveDocument(db: Db, filename: string, pages: string[], username: string) {
  await db.tx(async (q) => {
    await q.query('DELETE FROM document WHERE filename = $1', [filename]);
    const [{ id }] = await q.query('INSERT INTO document (filename, uploaded_by) VALUES ($1, $2) RETURNING id', [filename, username]);
    for (const [i, content] of pages.entries()) {
      await q.query('INSERT INTO document_page (document_id, page_no, content) VALUES ($1, $2, $3)', [id, i + 1, content]);
    }
  });
}

export const listDocuments = (q: Queryable) =>
  q.query<{ id: number; filename: string; pages: number }>(
    `SELECT d.id, d.filename, count(p.page_no)::int AS pages FROM document d JOIN document_page p ON p.document_id = d.id GROUP BY d.id ORDER BY d.id`);

export const loadPages = (q: Queryable) =>
  q.query<Page>('SELECT p.document_id, d.filename, p.page_no, p.content FROM document_page p JOIN document d ON d.id = p.document_id ORDER BY p.document_id, p.page_no');

export async function deleteDocument(q: Queryable, id: number) {
  await q.query('DELETE FROM document WHERE id = $1', [id]);
}
