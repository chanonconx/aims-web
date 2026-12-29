import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateCml, calculateIntegrity, designThickness, type LineInput, type References } from '../server/domain/calc.ts';

const refs: References = {
  od: [{ pipe_size: 2, od_mm: 60.3 }, { pipe_size: 2.5, od_mm: 73 }, { pipe_size: 3, od_mm: 88.9 }, { pipe_size: 5, od_mm: 141.3 }, { pipe_size: 6, od_mm: 168.3 }],
  structural: [
    { size_from: 0, size_to: 2, thickness_mm: 1.8 }, { size_from: 3, size_to: 3, thickness_mm: 2 }, { size_from: 4, size_to: 4, thickness_mm: 2.3 },
    { size_from: 6, size_to: 18, thickness_mm: 2.8 }, { size_from: 20, size_to: null, thickness_mm: 3.1 },
  ],
};
const line = (over: Partial<LineInput> = {}): LineInput => ({
  pipe_size: 6, od_override: null, stress: 20000, joint_efficiency: 1, design_pressure: 1015, original_thickness: 7.1, inservice_date: '2020-01-01', ...over,
});
const near = (a: number | null, b: number, eps = 0.005) => assert.ok(a !== null && Math.abs(a - b) <= eps, `${a} is not ${b}`);

test('design thickness formula', () => near(designThickness(1015, 168.3, 20000, 1), 4.1856, 0.0001));

test('sample lines: required thickness is the larger of design and structural', () => {
  near(calculateCml(line(), refs).required_thickness, 4.1856, 0.0001); // 6": design governs
  near(calculateCml(line({ pipe_size: 3 }), refs).required_thickness, 2.2109, 0.0001); // 3": design governs
  const two = calculateCml(line({ pipe_size: 2 }), refs);
  near(two.design_thickness, 1.4997, 0.0001);
  assert.equal(two.required_thickness, 1.8); // 2": structural governs
});

test('size between structural rows takes the next larger size and says so', () => {
  for (const [size, expected] of [[2.5, 2], [5, 2.8]] as const) {
    const r = calculateCml(line({ pipe_size: size }), refs);
    assert.equal(r.structural_thickness, expected);
    assert.equal(r.notes.length, 1);
  }
});

test('size missing from the diameter table: no guess, but a manual diameter is accepted', () => {
  const missing = calculateCml(line({ pipe_size: 20 }), refs);
  assert.equal(missing.structural_thickness, 3.1);
  assert.equal(missing.required_thickness, null);
  assert.match(missing.notes[0], /not in the outside diameter table/);
  near(calculateCml(line({ pipe_size: 20, od_override: 508 }), refs).required_thickness, (1015 * 508) / 40812, 0.0001);
});

test('a manual diameter never replaces a value from the table', () => {
  assert.equal(calculateCml(line({ od_override: 999 }), refs).actual_outside_diameter, 168.3);
});

// Expected remaining life values printed in "Piping Thickness Calculation.pdf"
test('remaining life matches the reference PDF', () => {
  const rows: [nominal: number, date: string, last: number, life: number][] = [
    [2.77, '2018-07-16', 2.61, 58.89], [3.91, '2022-09-24', 3.88, 1097.37], [3.91, '2022-09-24', 3.84, 461.26],
    [2.77, '2022-09-24', 2.71, 240.05], [2.77, '2018-07-16', 2.97, 20], [2.77, '2022-09-24', 3.08, 20],
  ];
  for (const [nominal, date, last, life] of rows) {
    const r = calculateIntegrity(line({ original_thickness: nominal, inservice_date: '2006-11-30' }), [{ inspection_date: date, actual_thickness: last }], 1.8);
    near(r.remaining_life, life, 0.011);
    assert.equal(r.status, 'Normal');
  }
});

test('the higher of short and long term rate governs', () => {
  const r = calculateIntegrity(line(), [{ inspection_date: '2022-01-01', actual_thickness: 6.43 }, { inspection_date: '2021-01-01', actual_thickness: 6.77 }], 4.1856);
  near(r.short_term_rate, 0.34, 0.001);
  near(r.long_term_rate, 0.3345, 0.001);
  near(r.remaining_life, 6.6, 0.01);
  assert.equal(r.status, 'Watch');
});

test('no readings, and reading below the required thickness', () => {
  assert.equal(calculateIntegrity(line(), [], 4).status, 'No data');
  const below = calculateIntegrity(line(), [{ inspection_date: '2022-01-01', actual_thickness: 3.9 }], 4);
  assert.equal(below.status, 'Below required');
  assert.equal(below.remaining_life, 0);
});
