import { getLang, locale, tr } from './i18n.ts';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from './icons.tsx';
import { Select } from './ui.tsx';

const WIDTH = 316;
const HEIGHT = 386;
const monthNames = () => Array.from({ length: 12 }, (_, m) => new Date(2000, m, 1).toLocaleString(locale(), { month: 'long' }));
const WEEKDAYS = { en: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'], th: ['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'] };

const pad = (n: number) => String(n).padStart(2, '0');
const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = (iso: string) => new Date(`${iso}T00:00`);
export const today = () => toIso(new Date());
const display = (iso: string) => iso.split('-').reverse().join('/');

/** Reads DD/MM/YYYY (also with - or .). Null when it is not a real date. */
function parse(typed: string): string | null {
  const m = typed.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!m) return null;
  const iso = `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
  const d = fromIso(iso);
  return !Number.isNaN(d.getTime()) && toIso(d) === iso ? iso : null;
}

/** Date box that can be typed in or picked from a calendar. Values are YYYY-MM-DD, or '' for none. */
export function DatePicker({ label, name, value, defaultValue = '', onChange, min, max, required, invalid }: {
  label: string; name?: string; value?: string; defaultValue?: string; onChange?: (iso: string) => void;
  min?: string; max?: string; required?: boolean; invalid?: boolean;
}) {
  const [own, setOwn] = useState(defaultValue);
  const iso = value ?? own;
  const [draft, setDraft] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const [focused, setFocused] = useState(iso || today());
  const [open, setOpen] = useState(false);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);

  const allowed = (d: string) => (!min || d >= min) && (!max || d <= max);
  const set = (next: string) => { setOwn(next); onChange?.(next); };

  const typed = draft === null ? iso : draft.trim() === '' ? '' : parse(draft);
  const problem = typed === null ? tr('Enter a date as DD/MM/YYYY.')
    : typed && draft !== null && !allowed(typed) ? (min && typed < min ? tr('Enter a date from {date}.', { date: display(min) }) : tr('Enter a date up to {date}.', { date: display(max!) })) : '';
  useEffect(() => { input.current?.setCustomValidity(problem); }, [problem]);

  // The calendar is fixed on screen, so scrolling the page or dialog behind it closes it.
  useEffect(() => {
    if (!open) return;
    popup.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
    const close = () => popup.current?.hidePopover();
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [open]);

  const place = () => {
    const box = input.current!.parentElement!.getBoundingClientRect();
    const below = box.bottom + 6 + HEIGHT <= window.innerHeight;
    popup.current!.style.top = `${Math.max(8, below ? box.bottom + 6 : box.top - 6 - HEIGHT)}px`;
    popup.current!.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - WIDTH - 8))}px`;
  };
  const pick = (d: string) => { setDraft(null); set(d); popup.current?.hidePopover(); };

  const at = fromIso(focused);
  const year = at.getFullYear();
  const month = at.getMonth();
  const move = (next: Date, focus = true) => {
    setFocused(toIso(next));
    if (focus) requestAnimationFrame(() => popup.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus());
  };
  /** Same day in another month, or that month's last day. */
  const inMonth = (y: number, m: number) => new Date(y, m, Math.min(at.getDate(), new Date(y, m + 1, 0).getDate()));
  const onKeyDown = (e: KeyboardEvent) => {
    const days = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    const months = { PageUp: -1, PageDown: 1 }[e.key];
    if (!days && !months) return;
    e.preventDefault();
    move(days ? new Date(year, month, at.getDate() + days) : inMonth(year, month + months!));
  };

  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const weeks = Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, d) => new Date(year, month, 1 - lead + w * 7 + d)));
  const thisYear = new Date().getFullYear();
  const firstYear = Math.min(1960, year);
  const years = Array.from({ length: Math.max(thisYear + 5, year) - firstYear + 1 }, (_, i) => firstYear + i).reverse();

  return (
    <span className="control date">
      <input ref={input} type="text" inputMode="numeric" autoComplete="off" placeholder={tr('DD/MM/YYYY')} aria-label={label} required={required}
        aria-invalid={Boolean(invalid || (left && problem))} title={left && problem ? problem : undefined}
        value={draft ?? (iso && display(iso))}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);
          setLeft(false);
          const d = next.trim() === '' ? '' : parse(next);
          if (d === '' || (d && allowed(d))) set(d);
        }}
        onBlur={() => { setLeft(true); if (!problem) setDraft(null); }} />
      {name && <input type="hidden" name={name} value={iso} />}
      <button type="button" className="icon" aria-label={tr('Choose {label} from calendar', { label: label.toLowerCase() })} popoverTarget={id}><Icon name="calendar" /></button>
      <div ref={popup} id={id} popover="auto" className="calendar" role="dialog" aria-label={label} onClick={(e) => e.preventDefault()}
        onBeforeToggle={(e) => { if (e.newState === 'open') { setFocused(iso || (max && max < today() ? max : today())); place(); } }}
        onToggle={(e) => setOpen(e.newState === 'open')}>
        <header>
          <button type="button" className="icon" aria-label={tr('Previous month')} onClick={() => move(inMonth(year, month - 1), false)}><Icon name="back" /></button>
          <Select aria-label={tr('Month')} value={month} onChange={(e) => move(inMonth(year, Number(e.target.value)), false)}>{monthNames().map((m, i) => <option key={m} value={i}>{m}</option>)}</Select>
          <Select aria-label={tr('Year')} value={year} onChange={(e) => move(inMonth(Number(e.target.value), month), false)}>{years.map((y) => <option key={y}>{y}</option>)}</Select>
          <button type="button" className="icon" aria-label={tr('Next month')} onClick={() => move(inMonth(year, month + 1), false)}><Icon name="next" /></button>
        </header>
        <table onKeyDown={onKeyDown}>
          <thead><tr>{WEEKDAYS[getLang()].map((d) => <th key={d}>{d}</th>)}</tr></thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={toIso(week[0])}>
                {week.map((d) => {
                  const day = toIso(d);
                  return (
                    <td key={day}>
                      <button type="button" tabIndex={day === focused ? 0 : -1} aria-disabled={!allowed(day)} aria-pressed={day === iso} aria-current={day === today() ? 'date' : undefined}
                        aria-label={d.toLocaleDateString(locale(), { dateStyle: 'full' })} className={d.getMonth() === month ? undefined : 'outside'}
                        onClick={() => allowed(day) && pick(day)}>{d.getDate()}</button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <footer>
          <button type="button" className="quiet" disabled={!iso} onClick={() => pick('')}>{tr('Clear')}</button>
          <button type="button" className="quiet" disabled={!allowed(today())} onClick={() => pick(today())}>{tr('Today')}</button>
        </footer>
      </div>
    </span>
  );
}
