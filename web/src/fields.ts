import { tr, trMessage } from './i18n.ts';
import type { FieldDef } from './ui.tsx';

export const PIPING_FIELDS: FieldDef[] = [
  { name: 'line_number', group: 'Line', label: 'Line number', required: true },
  { name: 'location', group: 'Line', label: 'Location' },
  { name: 'service', group: 'Line', label: 'Service' },
  { name: 'drawing_number', group: 'Line', wide: true, label: 'Drawing number' },
  { name: 'from_location', group: 'Line', wide: true, label: 'From' },
  { name: 'to_location', group: 'Line', wide: true, label: 'To' },
  { name: 'material', group: 'Pipe', label: 'Material' },
  { name: 'inservice_date', group: 'Pipe', label: 'In-service date', type: 'date' },
  { name: 'pipe_size', group: 'Pipe', label: 'Pipe size', unit: 'inch', type: 'number', required: true },
  { name: 'original_thickness', group: 'Pipe', label: 'Original thickness', unit: 'mm', type: 'number' },
  { name: 'od_override', group: 'Pipe', label: 'Outside diameter', unit: 'mm', type: 'number', hint: 'Only for sizes missing from the reference table' },
  { name: 'stress', group: 'Design', label: 'Stress', unit: 'psi', type: 'number', required: true },
  { name: 'joint_efficiency', group: 'Design', label: 'Joint efficiency', type: 'number', required: true, hint: 'Greater than 0, up to 1' },
  { name: 'ca', group: 'Design', label: 'Corrosion allowance', unit: 'mm', type: 'number' },
  { name: 'design_life', group: 'Design', label: 'Design life', unit: 'years', type: 'number', integer: true },
  { name: 'design_pressure', group: 'Pressure and temperature', label: 'Design pressure', unit: 'psi', type: 'number', required: true },
  { name: 'operating_pressure', group: 'Pressure and temperature', label: 'Operating pressure', unit: 'psi', type: 'number' },
  { name: 'design_temperature', group: 'Pressure and temperature', label: 'Design temperature', unit: '°C', type: 'number' },
  { name: 'operating_temperature', group: 'Pressure and temperature', label: 'Operating temperature', unit: '°C', type: 'number' },
];
export const CML_FIELDS: FieldDef[] = [
  { name: 'cml_number', label: 'CML number', type: 'number', integer: true, required: true },
  { name: 'cml_description', label: 'Description', hint: 'For example Pipe, Elbow, Tee' },
];
export const TP_FIELDS: FieldDef[] = [
  { name: 'tp_number', label: 'TP number', type: 'number', integer: true, required: true },
  { name: 'tp_description', label: 'Position', unit: 'degrees', type: 'number', integer: true },
  { name: 'note', label: 'Note' },
];
export const THICKNESS_FIELDS: FieldDef[] = [
  { name: 'inspection_date', label: 'Inspection date', type: 'date', required: true, noFuture: true },
  { name: 'actual_thickness', label: 'Actual thickness', unit: 'mm', type: 'number', required: true },
];
const ALL_FIELDS = [...PIPING_FIELDS, ...CML_FIELDS, ...TP_FIELDS, ...THICKNESS_FIELDS];
/** Label of a database field in the current language. Unknown names are returned as they are. */
export function labelOf(name: string, withUnit = false): string {
  const f = ALL_FIELDS.find((x) => x.name === name);
  return !f ? name : withUnit && f.unit ? `${tr(f.label)} (${tr(f.unit)})` : tr(f.label);
}
export const errorText = (message: string) => trMessage(message, (f) => labelOf(f));
