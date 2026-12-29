import { tr, trMessage } from './i18n.ts';
import { useCallback, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import type { Line } from './api.ts';
import { DatePicker, today } from './DatePicker.tsx';
import { Icon } from './icons.tsx';

export const num = (v: number | null | undefined, digits = 2) => (v === null || v === undefined ? '–' : v.toFixed(digits));
export const life = (v: number | null) => (v === null ? '–' : tr('{n} yr', { n: v >= 100 ? Math.round(v) : v.toFixed(1) }));
export const text = (v: unknown) => (v === null || v === undefined || v === '' ? '–' : String(v));

export function Status({ value }: { value: Line['status'] }) {
  return <span className={`status ${statusClass(value)}`}>{tr(value)}</span>;
}

export const statusClass = (s: Line['status']) => `s-${s.toLowerCase().replaceAll(' ', '-')}`;

/** Quiet edit / delete pair used beside every record. */
export function RowTools({ what, onEdit, onDelete }: { what: string; onEdit: () => void; onDelete: () => void }) {
  return (
    <span className="tools">
      <button type="button" className="icon" title={tr('Edit {what}', { what })} aria-label={tr('Edit {what}', { what })} onClick={onEdit}><Icon name="edit" size={16} /></button>
      <button type="button" className="icon" title={tr('Delete {what}', { what })} aria-label={tr('Delete {what}', { what })} onClick={onDelete}><Icon name="trash" size={16} /></button>
    </span>
  );
}

/** Drop-down with the same box as the text inputs. */
export function Select(props: ComponentProps<'select'>) {
  return <span className="control select"><select {...props} /><Icon name="down" size={16} /></span>;
}

export function Dialog({ title, subtitle, onClose, children, wide }: { title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'dialog wide' : 'dialog'} onClose={onClose} aria-labelledby={titleId}>
      <header>
        <div>
          <h2 id={titleId}>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button type="button" className="icon" aria-label={tr('Close')} onClick={() => ref.current?.close()}><Icon name="close" /></button>
      </header>
      {children}
    </dialog>
  );
}

export interface FieldDef {
  name: string; label: string; unit?: string; type?: 'text' | 'number' | 'date'; required?: boolean; hint?: string; integer?: boolean;
  /** Heading the field sits under in long forms. */
  group?: string;
  /** Date fields: today is the latest date allowed. */
  noFuture?: boolean;
  wide?: boolean;
}

export function groupFields(fields: FieldDef[]): [name: string, fields: FieldDef[]][] {
  const groups = new Map<string, FieldDef[]>();
  for (const f of fields) groups.set(f.group ?? '', [...(groups.get(f.group ?? '') ?? []), f]);
  return [...groups];
}

/** Splits the server's "field message; field message" so each part can sit beside its input. */
function splitErrors(message: string, fields: FieldDef[]) {
  const byField: Record<string, string> = {};
  const rest = message.split('; ').filter((part) => {
    const field = fields.find((f) => part.startsWith(`${f.name} `));
    if (field) byField[field.name] = `${tr(field.label)} ${trMessage(part.slice(field.name.length + 1))}`;
    return !field;
  });
  return { byField, rest: trMessage(rest.join('; ')) };
}

/** Create / edit form for any record. Sends every field; the server validates and explains problems. */
export function RecordForm({ fields, initial, submitLabel, onSubmit, onCancel }: {
  fields: FieldDef[]; initial: Record<string, any>; submitLabel: string;
  onSubmit: (data: Record<string, unknown>) => Promise<void>; onCancel: () => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const { byField, rest } = splitErrors(error, fields);
  useEffect(() => {
    const invalid = form.current?.querySelector<HTMLInputElement>('[aria-invalid=true]');
    invalid?.focus({ preventScroll: true });
    (invalid ?? form.current?.querySelector('.error'))?.scrollIntoView({ block: 'center' });
  }, [error]);
  return (
    <form
      ref={form}
      onSubmit={async (e) => {
        e.preventDefault();
        const values = new FormData(e.currentTarget);
        const data = Object.fromEntries(fields.map((f) => {
          const raw = String(values.get(f.name) ?? '').trim();
          return [f.name, raw === '' ? null : f.type === 'number' ? Number(raw) : raw];
        }));
        setBusy(true);
        setError('');
        try { await onSubmit(data); } catch (err) { setError((err as Error).message); setBusy(false); }
      }}
    >
      <div className="dialog-body">
        {groupFields(fields).map(([group, members]) => (
          <fieldset key={group}>
            {group && <legend>{tr(group)}</legend>}
            <div className="fields">
              {members.map((f) => (
                <label key={f.name} className={f.wide ? 'field wide' : 'field'}>
                  <span>{tr(f.label)}{f.required && <b aria-hidden> *</b>}</span>
                  {f.type === 'date'
                    ? <DatePicker label={tr(f.label)} name={f.name} defaultValue={initial[f.name] ?? ''} required={f.required} max={f.noFuture ? today() : undefined} invalid={f.name in byField} />
                    : <span className="control">
                    <input name={f.name} type={f.type ?? 'text'} step={f.integer ? 1 : 'any'} required={f.required} defaultValue={initial[f.name] ?? ''}
                      aria-invalid={f.name in byField} />
                    {f.unit && <small>{tr(f.unit)}</small>}
                  </span>}
                  {byField[f.name] ? <small className="field-error" role="alert">{byField[f.name]}</small> : f.hint && <small>{tr(f.hint)}</small>}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        {rest && <p className="error" role="alert">{rest}</p>}
      </div>
      <footer>
        <button type="button" onClick={onCancel}>{tr('Cancel')}</button>
        <button className="primary" disabled={busy}>{submitLabel}</button>
      </footer>
    </form>
  );
}

export function ConfirmDelete({ what, detail, onConfirm, onClose }: { what: string; detail?: string; onConfirm: () => Promise<void>; onClose: () => void }) {
  const [error, setError] = useState('');
  return (
    <Dialog title={tr('Delete {what}?', { what })} onClose={onClose}>
      <div className="dialog-body">
        <p>{detail} {tr('This cannot be undone.')}</p>
        {error && <p className="error" role="alert">{trMessage(error)}</p>}
      </div>
      <footer>
        <button type="button" autoFocus onClick={onClose}>{tr('Cancel')}</button>
        <button type="button" className="danger" onClick={() => onConfirm().catch((e) => setError(e.message))}>{tr('Delete')}</button>
      </footer>
    </Dialog>
  );
}

export function PageTitle({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  useEffect(() => {
    document.title = `${title} | AIMS Web`;
    return () => { document.title = 'AIMS Web'; };
  }, [title]);
  return (
    <header className="page-head">
      <div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
      {children}
    </header>
  );
}

/** Loads data, and loads it again whenever `version` changes. Keeps showing the old data meanwhile. */
export function useData<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  useEffect(() => {
    let current = true;
    run().then((d) => { if (current) { setData(d); setError(''); } }, (e) => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [run]);
  return { data, error };
}
