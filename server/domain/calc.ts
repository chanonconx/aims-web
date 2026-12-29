/** Pure engineering calculations. No database or framework code here. */

export interface References {
  od: { pipe_size: number; od_mm: number }[];
  structural: { size_from: number; size_to: number | null; thickness_mm: number }[];
}
export interface LineInput {
  pipe_size: number;
  od_override: number | null;
  stress: number;
  joint_efficiency: number;
  design_pressure: number;
  original_thickness: number | null;
  inservice_date: string | null;
}
export interface CmlCalculation {
  actual_outside_diameter: number | null;
  design_thickness: number | null;
  structural_thickness: number | null;
  required_thickness: number | null;
  notes: string[];
}

/** t = (P x OD) / (2 x S x E + 2 x P x 0.4). P and S must share a unit; t is in the unit of OD. */
export function designThickness(pressure: number, od: number, stress: number, jointEfficiency: number): number {
  return (pressure * od) / (2 * stress * jointEfficiency + 2 * pressure * 0.4);
}

export function calculateCml(line: LineInput, refs: References): CmlCalculation {
  const notes: string[] = [];

  let od = refs.od.find((r) => r.pipe_size === line.pipe_size)?.od_mm ?? null;
  if (od === null) {
    od = line.od_override;
    notes.push(
      od === null
        ? `Pipe size ${line.pipe_size}" is not in the outside diameter table. Enter the outside diameter in the piping information to calculate the required thickness.`
        : `Pipe size ${line.pipe_size}" is not in the outside diameter table. Using the outside diameter entered for this line.`,
    );
  }

  const bands = refs.structural.toSorted((a, b) => a.size_from - b.size_from);
  let band = bands.find((b) => line.pipe_size >= b.size_from && (b.size_to === null || line.pipe_size <= b.size_to));
  if (!band) {
    // Sizes between two table rows take the next larger size: thicker, therefore on the safe side.
    band = bands.find((b) => b.size_from > line.pipe_size);
    if (band) notes.push(`Pipe size ${line.pipe_size}" is not in the structural thickness table. Using the value of the next larger size (${band.size_from}").`);
  }
  const structural = band?.thickness_mm ?? null;
  const design = od === null ? null : designThickness(line.design_pressure, od, line.stress, line.joint_efficiency);

  return {
    actual_outside_diameter: od,
    design_thickness: design,
    structural_thickness: structural,
    required_thickness: design === null || structural === null ? null : Math.max(design, structural),
    notes,
  };
}

export type Status = 'Below required' | 'Watch' | 'Normal' | 'No data';
export interface Integrity {
  last_date: string | null;
  last_thickness: number | null;
  short_term_rate: number | null;
  long_term_rate: number | null;
  governing_rate: number | null;
  remaining_life: number | null;
  status: Status;
}

/** Remaining life reported when no wall loss is measurable (same convention as Piping Thickness Calculation.pdf). */
export const DEFAULT_REMAINING_LIFE = 20;
/** Remaining life under this many years is flagged for attention. */
export const WATCH_YEARS = 10;

const years = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000 / 365;

/**
 * Corrosion rate and remaining life of one test point (extra feature, not part of the exam formulas).
 *   long term  = (original - last) / years since in-service date
 *   short term = (previous - last) / years between the two latest readings (long term if there is only one)
 *   governing  = the higher rate; remaining life = (last - required) / governing
 */
export function calculateIntegrity(
  line: LineInput,
  readings: { inspection_date: string; actual_thickness: number }[],
  required: number | null,
): Integrity {
  const sorted = readings.toSorted((a, b) => a.inspection_date.localeCompare(b.inspection_date));
  const last = sorted.at(-1);
  const previous = sorted.at(-2);
  if (!last) {
    return { last_date: null, last_thickness: null, short_term_rate: null, long_term_rate: null, governing_rate: null, remaining_life: null, status: 'No data' };
  }

  const rate = (thickness: number, date: string) => {
    const elapsed = years(date, last.inspection_date);
    return elapsed > 0 ? (thickness - last.actual_thickness) / elapsed : null;
  };
  const longTerm = line.original_thickness !== null && line.inservice_date ? rate(line.original_thickness, line.inservice_date) : null;
  const shortTerm = previous ? rate(previous.actual_thickness, previous.inspection_date) : longTerm;
  const rates = [shortTerm, longTerm].filter((r) => r !== null);
  const governing = rates.length ? Math.max(...rates) : null;

  let remaining: number | null = null;
  if (required !== null && last.actual_thickness < required) remaining = 0;
  else if (required !== null && governing !== null) {
    remaining = governing > 0 ? (last.actual_thickness - required) / governing : DEFAULT_REMAINING_LIFE;
  }
  const status: Status =
    required === null ? 'No data'
    : last.actual_thickness < required ? 'Below required'
    : remaining !== null && remaining < WATCH_YEARS ? 'Watch'
    : 'Normal';

  return {
    last_date: last.inspection_date,
    last_thickness: last.actual_thickness,
    short_term_rate: shortTerm,
    long_term_rate: longTerm,
    governing_rate: governing,
    remaining_life: remaining,
    status,
  };
}
