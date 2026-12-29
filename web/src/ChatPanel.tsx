import { tr } from './i18n.ts';
import { useEffect, useRef, useState } from 'react';
import { api, type ChatMessage, type Doc, type RowResult, type User } from './api.ts';
import { errorText, labelOf } from './fields.ts';
import { Icon } from './icons.tsx';
import { Markdown } from './Markdown.tsx';
import { text } from './ui.tsx';

const EXAMPLES = ['How many CMLs does line 6-PL-J4N-01110 have?', 'Which lines have a 6 inch pipe size?', 'What material is line 3-GC-J4N-10018, and when did it enter service?'];
const OUTCOME: Record<RowResult['outcome'], string> = { failed: 'Rejected', created: 'New', updated: 'Changed', unchanged: 'Unchanged' };
const MAX_ROWS = 100;

export function ChatPanel({ user, onChange, onClose }: { user: User; onChange: () => void; onClose: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [draft, setDraft] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [wide, setWide] = useState(false);
  const [dragging, setDragging] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  const refresh = async () => {
    const [m, d] = await Promise.all([api<ChatMessage[]>('GET', '/chat'), api<Doc[]>('GET', '/documents')]);
    setMessages(m);
    setDocs(d);
  };
  useEffect(() => { refresh().catch((e) => setError(e.message)); }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages, pending]);

  const run = async (label: string, work: () => Promise<unknown>) => {
    setPending(label);
    setError('');
    try { await work(); return true; } catch (e) { setError((e as Error).message); return false; } finally { await refresh().catch(() => {}); setPending(null); }
  };
  const send = async (message: string) => {
    if (pending !== null || (!message.trim() && !file)) return;
    const form = new FormData();
    form.set('message', message);
    if (file) form.set('file', file);
    const kept = file;
    setDraft(''); setFile(null);
    const ok = await run(message || kept!.name, () => api('POST', '/chat', form));
    if (!ok) { setDraft(message); setFile(kept); } else onChange();
  };
  const finish = (id: number, action: 'confirm' | 'cancel') => run('', () => api('POST', `/imports/${id}/${action}`)).then(onChange);

  return (
    <aside className={`chat${wide ? ' wide' : ''}${dragging ? ' dragging' : ''}`} aria-label={tr('Assistant')}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); setFile(e.dataTransfer.files[0] ?? null); }}>
      <header>
        <h2>{tr('Assistant')}</h2>
        {!user.ai && <span className="tag" title={tr('No AI key is configured on the server. A limited set of questions is supported.')}>{tr('Basic mode')}</span>}
        <span className="grow" />
        {messages.length > 0 && <button className="quiet" onClick={() => run('', () => api('DELETE', '/chat'))}>{tr('Clear chat')}</button>}
        <button className="icon resize" aria-label={wide ? tr('Make smaller') : tr('Make larger')} onClick={() => setWide(!wide)}><Icon name={wide ? 'shrink' : 'grow'} /></button>
        <button className="icon" aria-label={tr('Close assistant')} onClick={onClose}><Icon name="close" /></button>
      </header>

      {docs.length > 0 && (
        <details className="docs">
          <summary>{docs.length === 1 ? tr('1 PDF file available') : tr('{n} PDF files available', { n: docs.length })}</summary>
          {docs.map((d) => (
            <div key={d.id}><span>{d.filename}</span><small>{tr('{n} p.', { n: d.pages })}</small>
              {user.role === 'editor' && <button className="icon" aria-label={tr('Remove {file}', { file: d.filename })} onClick={() => run('', () => api('DELETE', `/documents/${d.id}`))}><Icon name="close" size={14} /></button>}
            </div>
          ))}
        </details>
      )}

      <div className="messages" aria-live="polite">
        {!messages.length && pending === null && (
          <div className="welcome">
            <h3>{tr('What do you want to know?')}</h3>
            <p>{user.role === 'editor'
              ? tr('Ask about the piping data in Thai or English. Attach a PDF to ask about its content, or an .xlsx / .csv file to add and edit data.')
              : tr('Ask about the piping data in Thai or English. Attach a PDF to ask about its content.')}</p>
            {EXAMPLES.map((q) => tr(q)).map((q) => <button key={q} onClick={() => send(q)}>{q}</button>)}
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`message ${m.role}`}>
            {m.meta.file && <span className="attachment"><Icon name="file" size={16} />{m.meta.file}</span>}
            {!(m.meta.file && m.content === `[${m.meta.file}]`) && <Markdown>{m.content}</Markdown>}
            {m.meta.import && <ImportCard card={m.meta.import} busy={pending !== null} onFinish={finish} />}
            {!!m.meta.sources?.length && (
              <p className="sources">{tr('Source:')} {m.meta.sources.map((s, i) => (
                <span key={s.label}>{i > 0 && ', '}{s.line_id ? <a href={`#/lines/${s.line_id}`}>{s.label}</a> : tr(s.label)}</span>
              ))}</p>
            )}
            {m.meta.mode === 'basic' && user.ai && <p className="sources">{tr('Answered in basic mode because the AI service was unavailable.')}</p>}
          </div>
        ))}
        {pending && <div className="message user"><p>{pending}</p></div>}
        {pending !== null && <div className="message assistant"><p className="thinking">{tr('Working on it…')}</p></div>}
        <div ref={end} />
      </div>

      <form onSubmit={(e) => { e.preventDefault(); send(draft); }}>
        {error && <p className="error" role="alert">{errorText(error)}</p>}
        {file && <p className="attachment"><Icon name="file" size={16} />{file.name}<button type="button" className="icon" aria-label={tr('Remove attachment')} onClick={() => setFile(null)}><Icon name="close" size={14} /></button></p>}
        <div className="composer">
        <textarea rows={2} placeholder={tr('Ask a question, or attach a file')} aria-label={tr('Message')} value={draft} onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(draft); } }} />
        <div className="chat-actions">
          <input ref={picker} type="file" hidden accept={user.role === 'editor' ? '.pdf,.xlsx,.csv' : '.pdf'} onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
          <button type="button" className="quiet" onClick={() => picker.current?.click()}><Icon name="clip" />{tr('Attach file')}</button>
          <button className="primary send" disabled={pending !== null || (!draft.trim() && !file)}><Icon name="send" />{tr('Send')}</button>
        </div>
        </div>
      </form>
    </aside>
  );
}

function ImportCard({ card, busy, onFinish }: { card: NonNullable<ChatMessage['meta']['import']>; busy: boolean; onFinish: (id: number, a: 'confirm' | 'cancel') => void }) {
  const { counts, rows, ignored_columns } = card.result;
  const order: RowResult['outcome'][] = ['failed', 'created', 'updated', 'unchanged'];
  const sorted = rows.toSorted((a, b) => order.indexOf(a.outcome) - order.indexOf(b.outcome)).slice(0, MAX_ROWS);
  if (card.state === 'confirmed') return <p className="muted">{tr('Confirmed. The result is below.')}</p>;
  const writes = counts.created + counts.updated;
  return (
    <div className="import">
      <div className="import-counts">{order.map((o) => <span key={o} className={`o-${o}`}><b>{counts[o]}</b> {tr(OUTCOME[o]).toLowerCase()}</span>)}</div>
      <details open={card.state === 'previewed' || counts.failed > 0}>
        <summary>{tr('Row by row')}</summary>
        <div className="import-rows">
          <ul>
            {sorted.map((r) => (
              <li key={`${r.sheet}-${r.row}`}>
                <span className={`outcome o-${r.outcome}`}>{tr(OUTCOME[r.outcome])}</span>
                <div>
                  <b>{r.label}</b> <small>{tr('row {n}', { n: r.row })}</small>
                  {r.reason && <p>{errorText(r.reason)}</p>}
                  {r.changes && Object.entries(r.changes).map(([k, [a, b]]) => <p key={k}>{labelOf(k, true)}: <del>{text(a)}</del> → {text(b)}</p>)}
                </div>
              </li>
            ))}
          </ul>
          {rows.length > MAX_ROWS && <p className="muted">{tr('Showing {n} of {total} rows, rejected rows first.', { n: MAX_ROWS, total: rows.length })}</p>}
        </div>
      </details>
      {ignored_columns.length > 0 && <p className="muted">{tr('Columns not imported: {columns}', { columns: ignored_columns.join(', ') })}</p>}
      {card.state === 'previewed' && (
        <div className="import-actions">
          <button disabled={busy} onClick={() => onFinish(card.id, 'cancel')}>{tr('Cancel import')}</button>
          <button className="primary" disabled={busy || !writes} onClick={() => onFinish(card.id, 'confirm')}>{!writes ? tr('Nothing to import') : writes === 1 ? tr('Import 1 row') : tr('Import {n} rows', { n: writes })}</button>
        </div>
      )}
      {card.state === 'applied' && <p className="done">{tr('Imported')}</p>}
      {card.state === 'cancelled' && <p className="muted">{tr('Cancelled, nothing was saved')}</p>}
    </div>
  );
}
