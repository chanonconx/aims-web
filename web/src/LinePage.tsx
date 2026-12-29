import { tr, trMessage } from './i18n.ts';
import { useState } from 'react';
import { api, type Cml, type Line, type Reading, type TestPoint } from './api.ts';
import { CML_FIELDS, THICKNESS_FIELDS, TP_FIELDS, errorText } from './fields.ts';
import { PipeSection, ThicknessChart } from './charts.tsx';
import { Icon } from './icons.tsx';
import { ConfirmDelete, Dialog, life, num, PageTitle, RecordForm, RowTools, Status, text, useData, type FieldDef } from './ui.tsx';

interface Form { title: string; fields: FieldDef[]; initial: Record<string, any>; method: 'POST' | 'PATCH'; path: string }
interface Removal { what: string; detail?: string; path: string }

export function LinePage({ id, version, canEdit, onChange }: { id: number; version: number; canEdit: boolean; onChange: () => void }) {
  const { data: line, error } = useData(() => api<Line>('GET', `/lines/${id}`), [id, version]);
  const [cmlId, setCmlId] = useState<number | null>(null);
  const [tpId, setTpId] = useState<number | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [removal, setRemoval] = useState<Removal | null>(null);

  if (error) return <><p className="error" role="alert">{errorText(error)}</p><a href="#/">{tr('Back to piping')}</a></>;
  if (!line) return <p className="muted">{tr('Loading line…')}</p>;

  // Fall back to the first record so the page is never empty when there is something to show.
  const cml: Cml | undefined = line.cmls.find((c) => c.id === cmlId) ?? line.cmls[0];
  const tp: TestPoint | undefined = cml?.test_points.find((t) => t.id === tpId) ?? cml?.test_points[0];
  const next = (numbers: number[]) => Math.max(0, ...numbers) + 1;

  const add = (title: string, fields: FieldDef[], path: string, initial = {}) => setForm({ title, fields, initial, method: 'POST', path });
  const edit = (title: string, fields: FieldDef[], path: string, initial: object) => setForm({ title, fields, initial, method: 'PATCH', path });
  const governs = cml && cml.design_thickness !== null && cml.structural_thickness !== null
    ? (cml.design_thickness >= cml.structural_thickness ? 'design' : 'structural') : null;
  const worst = (c: Cml) => c.test_points.reduce<TestPoint | null>((w, t) => (t.remaining_life !== null && (w === null || t.remaining_life < w.remaining_life!) ? t : w), null);

  return (
    <>
      <a className="back" href="#/"><Icon name="back" size={16} />{tr('Piping')}</a>
      <PageTitle title={line.line_number}><Status value={line.status} /></PageTitle>
      <dl className="facts">
        {([['Location', line.location], ['Pipe size', `${line.pipe_size}"`], ['Material', line.material], ['Service', line.service], ['In service since', line.inservice_date],
          ['Original thickness', line.original_thickness && tr('{n} mm', { n: line.original_thickness })]] as const).map(([k, v]) => <div key={k}><dt>{tr(k)}</dt><dd>{text(v)}</dd></div>)}
      </dl>
      {line.calculation.notes.map((n) => <p key={n} className="notice">{trMessage(n)}</p>)}

      <div className="cmls" role="group" aria-label="CML">
        {line.cmls.map((c) => (
          <button key={c.id} aria-pressed={c === cml} onClick={() => { setCmlId(c.id); setTpId(null); }}>
            <PipeSection points={c.test_points} original={line.original_thickness} required={c.required_thickness} />
            <span><b>CML {c.cml_number}</b><span>{text(c.cml_description)}</span><small>{worst(c) ? life(worst(c)!.remaining_life) : tr('No readings')}</small></span>
          </button>
        ))}
        {canEdit && <button className="add" onClick={() => add(tr('Add CML'), CML_FIELDS, `/lines/${line.id}/cmls`, { cml_number: next(line.cmls.map((c) => c.cml_number)) })}><Icon name="plus" />{tr('Add CML')}</button>}
      </div>

      {!cml && (
        <div className="empty-block">
          <h2>{tr('No CML on this line yet')}</h2>
          <p>{tr('A CML here would need at least {required} mm: design thickness {design} mm, structural thickness {structural} mm, outside diameter {od} mm.', {
            required: num(line.calculation.required_thickness), design: num(line.calculation.design_thickness), structural: num(line.calculation.structural_thickness), od: num(line.calculation.actual_outside_diameter, 1),
          })}</p>
        </div>
      )}

      {cml && (
        <section className="panel">
          <header>
            <h2>CML {cml.cml_number}<small>{cml.cml_description}</small></h2>
            {canEdit && <RowTools what={`CML ${cml.cml_number}`} onEdit={() => edit(tr('Edit CML {n}', { n: cml.cml_number }), CML_FIELDS, `/cmls/${cml.id}`, cml)}
              onDelete={() => setRemoval({ what: `CML ${cml.cml_number}`, path: `/cmls/${cml.id}`, detail: cml.test_points.length ? tr('Its {n} test points and their thickness readings will be deleted too.', { n: cml.test_points.length }) : undefined })} />}
          </header>
          <dl className="metrics">
            <div><dt>{tr('Actual outside diameter')}</dt><dd>{num(cml.actual_outside_diameter, 1)}<small>{tr('mm')}</small></dd></div>
            <div><dt>{tr('Design thickness')}</dt><dd>{num(cml.design_thickness)}<small>{tr('mm')}</small></dd></div>
            <div><dt>{tr('Structural thickness')}</dt><dd>{num(cml.structural_thickness)}<small>{tr('mm')}</small></dd></div>
            <div className="key"><dt>{tr('Required thickness')}</dt><dd>{num(cml.required_thickness)}<small>{governs === 'design' ? tr('mm, from design') : governs ? tr('mm, from structural') : tr('mm')}</small></dd></div>
          </dl>

          <div className="section-row">
            <figure>
              <PipeSection points={cml.test_points} original={line.original_thickness} required={cml.required_thickness} selected={tp?.id} onSelect={setTpId} />
              <figcaption>{tr('Latest wall thickness by position, in mm. Wall enlarged; dashed line is the required thickness.')}</figcaption>
            </figure>
            <div className="tps">
              <div className="sub-head">
                <h3>{tr('Test points')}</h3>
                {canEdit && <button onClick={() => add(tr('Add test point to CML {n}', { n: cml.cml_number }), TP_FIELDS, `/cmls/${cml.id}/test-points`, { tp_number: next(cml.test_points.map((t) => t.tp_number)) })}><Icon name="plus" size={16} />{tr('Add TP')}</button>}
              </div>
              {cml.test_points.length ? (
                <div className="scroll">
                  <table>
                    <thead><tr><th>TP</th><th className="n">{tr('Position')}</th><th className="n">{tr('Latest (mm)')}</th><th className="n">{tr('Loss (mm/yr)')}</th><th>{tr('Remaining life')}</th><th>{tr('Note')}</th>{canEdit && <th><span className="sr">{tr('Actions')}</span></th>}</tr></thead>
                    <tbody>
                      {cml.test_points.map((t) => (
                        <tr key={t.id} className={t === tp ? 'pick selected' : 'pick'} onClick={() => setTpId(t.id)}>
                          <td><button className="plain" aria-pressed={t === tp} aria-label={tr('View thickness of test point {n}', { n: t.tp_number })}>{t.tp_number}</button></td>
                          <td className="n">{t.tp_description === null ? '–' : `${t.tp_description}°`}</td><td className="n">{num(t.last_thickness)}</td>
                          <td className="n" title={tr('Short term {a}, long term {b}', { a: num(t.short_term_rate, 3), b: num(t.long_term_rate, 3) })}>{num(t.governing_rate, 3)}</td>
                          <td className="nowrap">{t.remaining_life !== null && <b className="life">{life(t.remaining_life)}</b>}<Status value={t.status} /></td><td>{t.note}</td>
                          {canEdit && <td className="actions" onClick={(e) => e.stopPropagation()}><RowTools what={tr('test point {n}', { n: t.tp_number })}
                            onEdit={() => edit(tr('Edit test point {n}', { n: t.tp_number }), TP_FIELDS, `/test-points/${t.id}`, t)}
                            onDelete={() => setRemoval({ what: tr('test point {n}', { n: t.tp_number }), path: `/test-points/${t.id}`, detail: t.readings.length ? tr('Its {n} thickness readings will be deleted too.', { n: t.readings.length }) : undefined })} /></td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="muted">{tr('No test point yet.')}</p>}
            </div>
          </div>

          {tp && (
            <div className="thickness">
              <div className="sub-head">
                <h3>{tr('Thickness at test point {n}', { n: tp.tp_number })}{tp.tp_description !== null && `, ${tp.tp_description}°`}</h3>
                {canEdit && <button onClick={() => add(tr('Add thickness to TP {n}', { n: tp.tp_number }), THICKNESS_FIELDS, `/test-points/${tp.id}/thickness`)}><Icon name="plus" size={16} />{tr('Add thickness')}</button>}
              </div>
              {tp.readings.length ? (
                <div className="readings">
                  <ThicknessChart readings={tp.readings} required={cml.required_thickness} original={line.original_thickness} inservice={line.inservice_date} />
                  <table>
                    <thead><tr><th>{tr('Inspection date')}</th><th className="n">{tr('Actual thickness (mm)')}</th>{canEdit && <th><span className="sr">{tr('Actions')}</span></th>}</tr></thead>
                    <tbody>
                      {tp.readings.toReversed().map((r: Reading) => (
                        <tr key={r.id}><td>{r.inspection_date}</td><td className="n">{num(r.actual_thickness)}</td>
                          {canEdit && <td className="actions"><RowTools what={tr('reading of {date}', { date: r.inspection_date })} onEdit={() => edit(tr('Edit thickness'), THICKNESS_FIELDS, `/thickness/${r.id}`, r)}
                            onDelete={() => setRemoval({ what: tr('the reading of {date}', { date: r.inspection_date }), path: `/thickness/${r.id}` })} /></td>}</tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="muted">{tr('No thickness reading yet.')}</p>}
            </div>
          )}
        </section>
      )}

      {form && (
        <Dialog title={form.title} onClose={() => setForm(null)}>
          <RecordForm fields={form.fields} initial={form.initial} submitLabel={form.method === 'POST' ? tr('Add') : tr('Save changes')} onCancel={() => setForm(null)}
            onSubmit={async (d) => { await api(form.method, form.path, d); setForm(null); onChange(); }} />
        </Dialog>
      )}
      {removal && (
        <ConfirmDelete what={removal.what} detail={removal.detail} onClose={() => setRemoval(null)}
          onConfirm={async () => { await api('DELETE', removal.path); setRemoval(null); onChange(); }} />
      )}
    </>
  );
}
