import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

(globalThis as any).document = { documentElement: {} };
const { SERVER_PATTERNS, TH, setLang, tr, trMessage } = await import('../web/src/i18n.ts');
const { CML_FIELDS, PIPING_FIELDS, THICKNESS_FIELDS, TP_FIELDS, errorText } = await import('../web/src/fields.ts');

const read = (glob: string) => globSync(glob).map((f) => readFileSync(f, 'utf8')).join('\n');
const placeholders = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();

test('every interface text has a Thai entry', () => {
  const used = [...read('web/src/*.tsx').matchAll(/\btr\('([^']+)'/g)].map((m) => m[1]);
  assert.ok(used.length > 100);
  const fields = [...PIPING_FIELDS, ...CML_FIELDS, ...TP_FIELDS, ...THICKNESS_FIELDS].flatMap((f) => [f.label, f.unit, f.hint, f.group]);
  const values = ['Below required', 'Watch', 'Normal', 'No data', 'Added', 'Changed', 'Deleted', 'Rejected', 'New', 'Unchanged'];
  const missing = new Set([...used, ...fields, ...values].filter((s) => s && !TH[s]));
  assert.deepEqual([...missing], []);
});

test('every fixed server message has a Thai entry', () => {
  const server = read('server/**/*.ts');
  const messages = [...server.matchAll(/(?:AppError\(\d+, |limiter\(\w+, |error: |refine\(.*, |iso\.date\(|(?:positive|int|min|max)\((?:\d+, )?)'([^']{8,})'/g)].map((m) => m[1]);
  assert.ok(messages.length > 25);
  assert.deepEqual([...new Set(messages.filter((s) => !TH[s]))], []);
});

test('translations keep their placeholders', () => {
  for (const [en, th] of Object.entries(TH)) assert.deepEqual(placeholders(th), placeholders(en), en);
  for (const [, en] of SERVER_PATTERNS) assert.ok(TH[en], en);
});

test('messages are translated, including the field names in them', () => {
  setLang('th');
  assert.equal(tr('{n} yr', { n: 6.6 }), '6.6 ปี');
  assert.equal(errorText('joint_efficiency must be 1 or less; pipe_size is required and must be a number'), 'Joint efficiency ต้องไม่เกิน 1; ขนาดท่อ ต้องกรอกและเป็นตัวเลข');
  assert.equal(errorText('CML 9 does not exist on line 6-PL-J4N-01007'), 'ไม่มี CML 9 ใน Line 6-PL-J4N-01007');
  assert.equal(errorText('line_number, cml_number is missing'), 'ไม่มีข้อมูล เลข Line, หมายเลข CML');
  assert.equal(errorText('tp_number 3 already exists here.'), 'หมายเลข TP 3 มีอยู่แล้ว');
  assert.equal(trMessage('An unknown message.'), 'An unknown message.');
  setLang('en');
  assert.equal(errorText('joint_efficiency must be 1 or less'), 'Joint efficiency must be 1 or less');
});
