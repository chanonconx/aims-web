import { tr } from './i18n.ts';
import type { Reading, TestPoint } from './api.ts';
import { num, statusClass } from './ui.tsx';

const R = 100;
/** Drawn depth of the original wall. Real walls are far thinner than the diameter, so the drawing enlarges them. */
const WALL = 36;
const at = (deg: number, r: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [r * Math.cos(a), r * Math.sin(a)] as const;
};

/**
 * Cross-section of the pipe at one CML. Each arc is one measured test point, as deep as its latest reading.
 * Nothing is drawn between test points, because nothing was measured there.
 */
export function PipeSection({ points, original, required, selected, onSelect }: {
  points: TestPoint[]; original: number | null; required: number | null; selected?: number; onSelect?: (id: number) => void;
}) {
  const placed = points.filter((p) => p.tp_description !== null);
  const full = Math.max(original ?? 0, required ?? 0, ...placed.map((p) => p.last_thickness ?? 0)) || 1;
  const depth = (mm: number) => (mm / full) * WALL;
  const angles = [...new Set(placed.map((p) => p.tp_description! % 360))].sort((a, b) => a - b);
  const gaps = angles.map((a, i) => (i ? a - angles[i - 1] : 360 - angles.at(-1)! + a));
  const half = Math.min(41, Math.max(4, Math.min(...gaps, 360) / 2 - 3));
  const large = Boolean(onSelect);
  const box = large ? 158 : 104;
  return (
    <svg className={large ? 'pipe large' : 'pipe'} viewBox={`${-box} ${-box} ${box * 2} ${box * 2}`} role={large ? 'group' : 'img'} aria-label={tr('Pipe cross-section')}>
      <circle className="wall-original" r={R - WALL / 2} strokeWidth={WALL} />
      {placed.map((p) => {
        const deg = p.tp_description!;
        const d = p.last_thickness === null ? 0 : depth(p.last_thickness);
        const r = R - d / 2;
        const [x1, y1] = at(deg - half, r), [x2, y2] = at(deg + half, r);
        const [lx, ly] = at(deg, R + 26);
        const label = tr('Test point {n}, {deg} degrees, {mm} mm, {status}', { n: p.tp_number, deg, mm: num(p.last_thickness), status: tr(p.status) });
        return (
          <g key={p.id} className={`arc ${statusClass(p.status)}${p.id === selected ? ' on' : ''}`}
            {...(large && { role: 'button', tabIndex: 0, 'aria-label': label, 'aria-pressed': p.id === selected, onClick: () => onSelect!(p.id),
              onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect!(p.id); } } })}>
            {d > 0 && <path d={`M${x1} ${y1}A${r} ${r} 0 0 1 ${x2} ${y2}`} strokeWidth={d} />}
            {large && <><text x={lx} y={ly} className="deg">{deg}°</text><text x={lx} y={ly + 15} className="mm">{num(p.last_thickness)}</text></>}
          </g>
        );
      })}
      {required !== null && <circle className="wall-required" r={R - depth(required)} />}
      {large && required !== null && <><text className="center" y={-4}>{tr('{n} mm', { n: num(required) })}</text><text className="center-note" y={16}>{tr('required')}</text></>}
    </svg>
  );
}

const W = 520, H = 210, LEFT = 38, RIGHT = 14, TOP = 16, BOTTOM = 28;

export function ThicknessChart({ readings, required, original, inservice }: { readings: Reading[]; required: number | null; original: number | null; inservice: string | null }) {
  const points = [
    ...(original !== null && inservice ? [{ date: inservice, value: original, start: true }] : []),
    ...readings.map((r) => ({ date: r.inspection_date, value: r.actual_thickness, start: false })),
  ];
  const times = points.map((p) => Date.parse(p.date));
  const t0 = Math.min(...times), t1 = Math.max(...times);
  const values = [...points.map((p) => p.value), ...(required !== null ? [required] : [])];
  const pad = (Math.max(...values) - Math.min(...values)) * 0.12 || 0.5;
  const lo = Math.min(...values) - pad, hi = Math.max(...values) + pad;
  const x = (t: number) => (t1 === t0 ? (LEFT + W - RIGHT) / 2 : LEFT + ((t - t0) / (t1 - t0)) * (W - LEFT - RIGHT));
  const y = (v: number) => TOP + ((hi - v) / (hi - lo)) * (H - TOP - BOTTOM);
  const ticks = [lo + pad, (lo + hi) / 2, hi - pad];

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={tr('Thickness from {a} to {b} mm, required {r} mm', { a: points[0].value, b: points.at(-1)!.value, r: num(required) })}>
      {ticks.map((v) => (
        <g key={v}><line className="grid" x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} /><text x={LEFT - 6} y={y(v) + 3.5} textAnchor="end">{v.toFixed(1)}</text></g>
      ))}
      {required !== null && (
        <><line className="required" x1={LEFT} x2={W - RIGHT} y1={y(required)} y2={y(required)} />
          <text className="required-label" x={W - RIGHT} y={y(required) - 5} textAnchor="end">{tr('Required {n}', { n: num(required) })}</text></>
      )}
      <polyline points={points.map((p, i) => `${x(times[i])},${y(p.value)}`).join(' ')} />
      {points.map((p, i) => (
        <circle key={p.date} className={p.start ? 'start' : undefined} cx={x(times[i])} cy={y(p.value)} r={4}>
          <title>{`${p.date}: ${tr('{n} mm', { n: num(p.value) })}${p.start ? ` ${tr('(original)')}` : ''}`}</title>
        </circle>
      ))}
      <text x={x(t0)} y={H - 6} textAnchor={t1 === t0 ? 'middle' : 'start'}>{points[0].date}</text>
      {t1 !== t0 && <text x={x(t1)} y={H - 6} textAnchor="end">{points.at(-1)!.date}</text>}
    </svg>
  );
}
