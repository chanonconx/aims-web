import { z } from 'zod';

/** One definition per table drives validation, the CRUD service, the importer and the audit log. */

const text = z.string().trim().max(300).nullish().transform((v) => v || null);
const num = (check: (s: z.ZodNumber) => z.ZodNumber = (s) => s) => check(z.number()).nullish().transform((v) => v ?? null);
const isoDate = z.iso.date('must be a valid date (YYYY-MM-DD)');

export const pipingSchema = z.object({
  line_number: z.string({ error: 'is required' }).trim().min(1, 'is required').max(100),
  location: text,
  from_location: text,
  to_location: text,
  drawing_number: text,
  service: text,
  material: text,
  inservice_date: isoDate.nullish().transform((v) => v ?? null),
  pipe_size: z.number({ error: 'is required and must be a number' }).positive('must be greater than 0'),
  od_override: num((s) => s.positive('must be greater than 0')),
  original_thickness: num((s) => s.positive('must be greater than 0')),
  stress: z.number({ error: 'is required and must be a number' }).positive('must be greater than 0'),
  joint_efficiency: z.number({ error: 'is required and must be a number' }).positive('must be greater than 0').max(1, 'must be 1 or less'),
  ca: num((s) => s.min(0, 'must be 0 or more')),
  design_life: num((s) => s.int('must be a whole number').positive('must be greater than 0')),
  design_pressure: z.number({ error: 'is required and must be a number' }).min(0, 'must be 0 or more'),
  operating_pressure: num((s) => s.min(0, 'must be 0 or more')),
  design_temperature: num(),
  operating_temperature: num(),
});
export const cmlSchema = z.object({
  cml_number: z.number({ error: 'is required and must be a whole number' }).int('must be a whole number').positive('must be greater than 0'),
  cml_description: text,
});
export const testPointSchema = z.object({
  tp_number: z.number({ error: 'is required and must be a whole number' }).int('must be a whole number').positive('must be greater than 0'),
  tp_description: num((s) => s.int('must be a whole number').min(0, 'must be 0 or more').max(360, 'must be 360 or less')),
  note: text,
});
export const thicknessSchema = z.object({
  inspection_date: z
    .string({ error: 'is required' })
    .pipe(isoDate)
    .refine((d) => d <= new Date().toISOString().slice(0, 10), 'must not be in the future'),
  actual_thickness: z.number({ error: 'is required and must be a number' }).positive('must be greater than 0'),
});

export const entities = {
  piping: { table: 'piping', schema: pipingSchema, parent: null, key: 'line_number' },
  cml: { table: 'cml', schema: cmlSchema, parent: 'piping_id', key: 'cml_number' },
  test_point: { table: 'test_point', schema: testPointSchema, parent: 'cml_id', key: 'tp_number' },
  thickness: { table: 'thickness', schema: thicknessSchema, parent: 'test_point_id', key: 'inspection_date' },
} as const;
export type EntityName = keyof typeof entities;

export const formatIssues = (e: z.ZodError) => e.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ');
