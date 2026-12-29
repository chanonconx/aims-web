import { locale, tr } from './i18n.ts';
import { useState } from 'react';
import { api, type Line } from './api.ts';
import { PIPING_FIELDS, errorText } from './fields.ts';
import { Icon } from './icons.tsx';
import { ConfirmDelete, Dialog, groupFields, life, num, PageTitle, RecordForm, Status, statusClass, text, useData } from './ui.tsx';

type Open = { kind: 'add' } | { kind: 'info' | 'edit' | 'delete'; line: Line } | null;
const STATUSES: Line['status'][] = ['Below required', 'Watch', 'Normal', 'No data'];

export function PipingPage({ version, canEdit, onChange }: { version: number; canEdit: boolean; onChange: () => void }) {
  const { data: lines, error } = useData(() => api<Line[]>('GET', '/lines'), [version]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<Line['status'] | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const saved = () => { close(); onChange(); };

  if (error) return <p className="error" role="alert">{errorText(error)}</p>;
  if (!lines) return <p className="muted">{tr('Loading piping…')}</p>;

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = lines.filter((l) => {
    const haystack = [l.line_number, l.location, l.from_location, l.to_location, l.service, l.material, l.drawing_number, `${l.pipe_size}"`].join(' ').toLowerCase();
    return (!status || l.status === status) && words.every((w) => haystack.includes(w));
  });

  const points = lines.flatMap((l) => l.cmls.flatMap((c) => c.test_points.map((t) => ({ l, c, t }))));
  const first = points.filter((p) => p.t.remaining_life !== null).sort((a, b) => a.t.remaining_life! - b.t.remaining_life!)[0];

  return (
    <>
      <PageTitle title={tr('Piping')} subtitle={tr('{lines} lines, {cmls} CMLs, {points} test points', { lines: lines.length, cmls: lines.reduce((n, l) => n + l.cmls.length, 0), points: points.length })}>
        {canEdit && <button className="primary" onClick={() => setOpen({ kind: 'add' })}><Icon name="plus" />{tr('Add piping')}</button>}
      </PageTitle>

      {first && (
        <div className="overview">
          <a className="first" href={`#/lines/${first.l.id}`}>
            <span className="first-main">
              <span>{tr('Shortest remaining life')}</span>
              <strong>{life(first.t.remaining_life)}</strong>
              <span>{tr('{line}, CML {cml}, test point {tp}', { line: first.l.line_number, cml: first.c.cml_number, tp: first.t.tp_number })}</span>
            </span>
            <span className="first-facts">
              <span><b>{tr('{n} mm', { n: num(first.t.last_thickness) })}</b>{tr('latest')}</span>
              <span><b>{tr('{n} mm', { n: num(first.c.required_thickness) })}</b>{tr('required')}</span>
              <span><b>{tr('{n} mm/yr', { n: num(first.t.governing_rate) })}</b>{tr('wall loss')}</span>
            </span>
          </a>
          <div className="spread">
            <h2>{tr('Test points by status')} <small>{tr('{n} in total', { n: points.length })}</small></h2>
            <div className="spread-bar" aria-hidden>
              {STATUSES.filter((s) => points.some((p) => p.t.status === s)).map((s) => <i key={s} className={statusClass(s)} style={{ flexGrow: points.filter((p) => p.t.status === s).length }} />)}
            </div>
            <dl>
              {STATUSES.map((s) => <div key={s}><dt><i className={statusClass(s)} />{tr(s)}</dt><dd>{points.filter((p) => p.t.status === s).length}</dd></div>)}
            </dl>
          </div>
        </div>
      )}

      <div className="toolbar">
        <label className="search control"><Icon name="search" /><input type="search" placeholder={tr('Search line, location, material')} aria-label={tr('Search piping')} value={search} onChange={(e) => setSearch(e.target.value)} /></label>
        <div className="filters" role="group" aria-label={tr('Filter by status')}>
          <button aria-pressed={!status} onClick={() => setStatus(null)}>{tr('All')} <b>{lines.length}</b></button>
          {STATUSES.map((s) => (
            <button key={s} aria-pressed={status === s} onClick={() => setStatus(status === s ? null : s)}>
              {tr(s)} <b>{lines.filter((l) => l.status === s).length}</b>
            </button>
          ))}
        </div>
      </div>

      <div className="table-wrap">
        <table className="lines">
          <thead>
            <tr>
              <th>{tr('Line number')}</th><th>{tr('Location')}</th><th>{tr('From / To')}</th><th className="n">{tr('Pipe size')}</th><th>{tr('Service')}</th><th>{tr('Material')}</th>
              <th className="n">{tr('CMLs')}</th><th>{tr('Remaining life')}</th><th><span className="sr">{tr('Actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => (
              <tr key={l.id}>
                <td><a className="line-link" href={`#/lines/${l.id}`}>{l.line_number}</a></td>
                <td className="nowrap">{text(l.location)}</td>
                <td className="route"><span>{text(l.from_location)}</span><span>{text(l.to_location)}</span></td>
                <td className="n">{l.pipe_size}"</td><td>{text(l.service)}</td><td className="material">{text(l.material)}</td>
                <td className="n">{l.cmls.length}</td>
                <td className="nowrap">{l.min_remaining_life !== null && <b className="life">{life(l.min_remaining_life)}</b>}<Status value={l.status} /></td>
                <td className="actions">
                  <button className="quiet" onClick={() => setOpen({ kind: 'info', line: l })}>{tr('Info')}</button>
                  <a className="button" href={`#/lines/${l.id}`}>{tr('Detail')}</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <p className="empty">{lines.length ? tr('No line matches this search.') : tr('No piping yet. Add the first line, or import a file through the assistant.')}</p>}
      </div>

      {open?.kind === 'add' && (
        <Dialog title={tr('Add piping')} onClose={close} wide>
          <RecordForm fields={PIPING_FIELDS} initial={{ joint_efficiency: 1 }} submitLabel={tr('Add piping')} onCancel={close}
            onSubmit={async (d) => { await api('POST', '/lines', d); saved(); }} />
        </Dialog>
      )}
      {open?.kind === 'info' && (
        <Dialog wide onClose={close} title={<>{open.line.line_number} <Status value={open.line.status} /></>}
          subtitle={tr('Last changed by {user}, {time}', { user: open.line.updated_by, time: new Date(open.line.updated_at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) })}>
          <div className="dialog-body">
            {groupFields(PIPING_FIELDS.filter((f) => f.name !== 'line_number' && (f.name !== 'od_override' || open.line.od_override !== null))).map(([group, members]) => (
              <section key={group} className="info">
                <h3>{tr(group)}</h3>
                <dl>
                  {members.map((f) => (
                    <div key={f.name} className={f.wide ? 'wide' : undefined}>
                      <dt>{tr(f.label)}</dt>
                      <dd>{text(open.line[f.name])}{f.unit && open.line[f.name] !== null && <small> {tr(f.unit)}</small>}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
          <footer>
            {canEdit && <button className="danger-text" onClick={() => setOpen({ kind: 'delete', line: open.line })}>{tr('Delete')}</button>}
            <a className="button" href={`#/lines/${open.line.id}`}>{tr('Open detail')}</a>
            {canEdit && <button className="primary" onClick={() => setOpen({ kind: 'edit', line: open.line })}>{tr('Edit')}</button>}
          </footer>
        </Dialog>
      )}
      {open?.kind === 'edit' && (
        <Dialog title={tr('Edit {what}', { what: open.line.line_number })} onClose={close} wide>
          <RecordForm fields={PIPING_FIELDS} initial={open.line} submitLabel={tr('Save changes')} onCancel={close}
            onSubmit={async (d) => { await api('PATCH', `/lines/${open.line.id}`, d); saved(); }} />
        </Dialog>
      )}
      {open?.kind === 'delete' && (
        <ConfirmDelete what={open.line.line_number} onClose={close}
          detail={open.line.cmls.length ? tr('Its {n} CMLs and all their test points and thickness readings will be deleted too.', { n: open.line.cmls.length }) : undefined}
          onConfirm={async () => { await api('DELETE', `/lines/${open.line.id}`); saved(); }} />
      )}
    </>
  );
}
