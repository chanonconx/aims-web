import { locale, tr } from './i18n.ts';
import { useEffect, useState } from 'react';
import { api, type HistoryPageData } from './api.ts';
import { DatePicker } from './DatePicker.tsx';
import { errorText, labelOf } from './fields.ts';
import { Icon } from './icons.tsx';
import { PageTitle, Select, text, useData } from './ui.tsx';

const VERB = { create: 'Added', update: 'Changed', delete: 'Deleted' };
const NO_FILTER = { search: '', action: '', username: '', source: '', from: '', to: '' };

/** Midnight at the start of a local day, optionally some days later. */
const dayStart = (date: string, plusDays = 0) => {
  const d = new Date(`${date}T00:00`);
  d.setDate(d.getDate() + plusDays);
  return d.toISOString();
};

/** First, last and the pages around the current one; null marks a gap. */
function pageList(page: number, last: number): (number | null)[] {
  const near = [...new Set([1, page - 1, page, page + 1, last])].filter((n) => n >= 1 && n <= last);
  return near.flatMap((n, i) => {
    const skipped = i ? n - near[i - 1] - 1 : 0;
    return skipped === 1 ? [n - 1, n] : skipped ? [null, n] : [n];
  });
}

export function HistoryPage({ version }: { version: number }) {
  const [filter, setFilter] = useState(NO_FILTER);
  const [search, setSearch] = useState('');
  const [cleared, setCleared] = useState(0);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const goTo = (n: number) => { setPage(n); document.querySelector('main')?.scrollTo(0, 0); };
  const change = (patch: Partial<typeof NO_FILTER>) => { setFilter((f) => ({ ...f, ...patch })); setPage(1); };
  // Wait for a pause in typing before asking the server.
  useEffect(() => {
    if (search === filter.search) return;
    const timer = setTimeout(() => change({ search }), 250);
    return () => clearTimeout(timer);
  }, [search, filter.search]);

  const { data, error } = useData(() => {
    const { from, to, ...rest } = filter;
    const query = Object.entries({ ...rest, from: from && dayStart(from), to: to && dayStart(to, 1), page: String(page), size: String(size) });
    return api<HistoryPageData>('GET', `/history?${new URLSearchParams(query.filter(([, v]) => v))}`);
  }, [version, filter, page, size]);

  if (!data) return error ? <p className="error" role="alert">{errorText(error)}</p> : <p className="muted">{tr('Loading history…')}</p>;
  const last = Math.max(1, Math.ceil(data.total / data.size));
  const filtered = Object.values(filter).some(Boolean);
  const select = (key: 'action' | 'username' | 'source', all: string, options: [value: string, label: string][]) => (
    <Select aria-label={all} value={filter[key]} onChange={(e) => change({ [key]: e.target.value })}>
      <option value="">{all}</option>
      {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </Select>
  );

  return (
    <>
      <PageTitle title={tr('Change history')} subtitle={tr('Every edit and file import, newest first')} />
      <div className="history-filters" role="group" aria-label={tr('Filter changes')}>
        <label className="search control"><Icon name="search" /><input type="search" placeholder={tr('Search line or record')} aria-label={tr('Search history')} value={search} onChange={(e) => setSearch(e.target.value)} /></label>
        {select('action', tr('All actions'), Object.entries(VERB).map(([k, v]) => [k, tr(v)]))}
        {select('username', tr('All users'), data.users.map((u) => [u, u]))}
        {select('source', tr('All sources'), [['web', tr('Web page')], ['import', tr('File import')]])}
        <div className="date-range" key={cleared}>
          <span>{tr('Dates')}</span><DatePicker label={tr('From date')} value={filter.from} max={filter.to || undefined} onChange={(from) => change({ from })} />
          <span aria-hidden>–</span><DatePicker label={tr('To date')} value={filter.to} min={filter.from || undefined} onChange={(to) => change({ to })} />
        </div>
        {(filtered || search) && <button className="quiet" onClick={() => { setSearch(''); change(NO_FILTER); setCleared(cleared + 1); }}>{tr('Clear filters')}</button>}
      </div>
      {error && <p className="error" role="alert">{errorText(error)}</p>}

      <div className="table-wrap">
        <table>
          <thead><tr><th>{tr('When')}</th><th>{tr('Who')}</th><th>{tr('Through')}</th><th>{tr('Action')}</th><th>{tr('Record')}</th><th>{tr('Values')}</th></tr></thead>
          <tbody>
            {data.items.map((h) => (
              <tr key={h.id}>
                <td className="nowrap">{new Date(h.at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })}</td>
                <td>{h.username}</td><td className="nowrap">{h.source === 'web' ? tr('Web page') : tr('File import')}</td><td>{tr(VERB[h.action])}</td><td className="strong nowrap">{h.label}</td>
                <td className="changes">
                  {h.action === 'update'
                    ? Object.entries(h.changes).map(([k, [a, b]]) => <div key={k}>{labelOf(k, true)}: <del>{text(a)}</del> → <b>{text(b)}</b></div>)
                    : <details><summary>{tr('{n} values', { n: Object.keys(h.changes).length })}</summary>{Object.entries(h.changes).map(([k, [a, b]]) => <div key={k}>{labelOf(k, true)}: {text(b ?? a)}</div>)}</details>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.items.length && <p className="empty">{filtered ? tr('No change matches these filters.') : tr('No changes yet. Edits and imports will be listed here.')}</p>}
      </div>

      {data.total > 0 && (
        <div className="pager">
          <span role="status">{tr('{a}–{b} of {total} changes', { a: (data.page - 1) * data.size + 1, b: Math.min(data.page * data.size, data.total), total: data.total })}</span>
          {last > 1 && (
            <nav className="pages" aria-label={tr('Pages')}>
              <button disabled={data.page === 1} onClick={() => goTo(data.page - 1)}>{tr('Previous')}</button>
              {pageList(data.page, last).map((n, i) => n === null
                ? <span key={`gap${i}`}>…</span>
                : <button key={n} aria-label={tr('Page {n}', { n })} aria-current={n === data.page ? 'page' : undefined} onClick={() => goTo(n)}>{n}</button>)}
              <button disabled={data.page === last} onClick={() => goTo(data.page + 1)}>{tr('Next')}</button>
            </nav>
          )}
          <label><span>{tr('Rows per page')}</span>
            <Select value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(1); }}>{[10, 20, 50].map((n) => <option key={n}>{n}</option>)}</Select>
          </label>
        </div>
      )}
    </>
  );
}
