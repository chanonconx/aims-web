import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { startApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startApp>>;
let user: Awaited<ReturnType<typeof app.signIn>>;
before(async () => { app = await startApp(); user = await app.signIn('inspector', 'inspector123'); });
after(() => app.stop());
const ask = async (q: string) => (await user.chat(q)).answer.content as string;
const lineByNumber = async (n: string) => (await user.call('GET', '/lines')).body.find((l: any) => l.line_number === n);

test('exam questions about the database', async () => {
  assert.match(await ask('Line 6-PL-J4N-01110 มี CML กี่จุด'), /CML: 4/);
  const both = await ask('Line 3-GC-J4N-10018 ใช้วัสดุอะไร และเริ่มใช้งานเมื่อไร');
  assert.match(both, /Duplex Stainless Steel/);
  assert.match(both, /2020-01-01/);
  const six = await ask('Line ใดบ้างที่มีขนาดท่อ 6 นิ้ว');
  assert.match(six, /6-PL-J4N-01007/);
  assert.match(six, /6-PL-J4N-01110/);
  assert.doesNotMatch(six, /10018/);
  assert.match(await ask('What material is line 3-GC-J4N-10018?'), /Material: Duplex/);
});

test('wider questions in basic mode', async () => {
  const cases: [question: string, expected: RegExp, unwanted?: RegExp][] = [
    ['What material is line 3-GC-J4N-10018, and when did it enter service?', /Material: Duplex[\s\S]*2020-01-01/, /Service: GC/],
    ['01110 มี CML อะไรบ้าง', /CML 2: Tee i/],
    ['ความหนาล่าสุดของ CML 1 TP 4 ของ 6-PL-J4N-01007', /2022-01-01 \| 6.43[\s\S]*0.340/],
    ['CML 1 ที่ 270 องศา ของ 01007 หนาเท่าไร', /TP 4 \(270°\)/],
    ['แล้วใช้วัสดุอะไร', /6-PL-J4N-01007[\s\S]*Duplex/],
    ['CML 9 ของ 01007', /ไม่พบ CML 9/],
    ['Line ไหนอายุคงเหลือน้อยที่สุด', /6.6 ปี/],
    ['Which test point has the highest corrosion rate?', /0.340 mm\/year/],
    ['Line ไหนต้องเฝ้าระวัง', /01007[\s\S]*01110/, /10018/],
    ['Line ไหนยังไม่มี CML', /10017[\s\S]*10018[\s\S]*10034/, /01110/],
    ['มีท่อทั้งหมดกี่เส้น', /5 Line/],
    ['ระบบมี CML ทั้งหมดกี่จุด', /รวม 9/],
    ['สวัสดี', /ถามได้เกี่ยวกับ/],
  ];
  for (const [question, expected, unwanted] of cases) {
    const answer = await ask(question);
    assert.match(answer, expected, question);
    if (unwanted) assert.doesNotMatch(answer, unwanted, question);
  }
});

test('answers follow changes in the data', async () => {
  const line = await lineByNumber('3-GC-J4N-10017');
  await user.call('PATCH', `/lines/${line.id}`, { material: 'Carbon Steel' });
  assert.match(await ask('3-GC-J4N-10017 ใช้วัสดุอะไร'), /Carbon Steel/);
});

test('unknown information is reported as not found', async () => {
  assert.match(await ask('Line 9-XX-J4N-99999 ใช้วัสดุอะไร'), /ไม่พบ/);
  assert.match(await ask('Who is the plant manager?'), /No information was found/);
});

test('import: preview saves nothing, confirm applies valid rows and explains the others', async () => {
  const csv = [
    'cml_number,tp_number,line_number,inspection_date,actual_thickness',
    '1,1,6-PL-J4N-01007,01/01/2023,6.4',
    '1,2,6-PL-J4N-01007,2022-01-01,6.80',
    '1,3,6-PL-J4N-01007,2022-01-01,6.54',
    '9,1,6-PL-J4N-01007,2023-01-01,6.4',
    '1,4,6-PL-J4N-01007,2023-01-01,abc',
    '1,1,6-PL-J4N-01007,2023-01-01,6.3',
  ].join('\n');
  const { answer } = await user.chat('นำเข้าข้อมูลความหนาจากไฟล์นี้', { name: 'readings.csv', data: csv });
  const card = answer.meta.import;
  assert.deepEqual(card.result.counts, { created: 1, updated: 1, unchanged: 1, failed: 3 });
  const reasons = card.result.rows.filter((r: any) => r.outcome === 'failed').map((r: any) => `${r.row}: ${r.reason}`);
  assert.match(reasons[0], /^5: CML 9 does not exist/);
  assert.match(reasons[1], /^6: actual_thickness/);
  assert.match(reasons[2], /^7: Duplicate of row 2/);
  const readings = async () => (await lineByNumber('6-PL-J4N-01007')).cmls[0].test_points.map((t: any) => t.last_thickness);
  assert.deepEqual(await readings(), [6.78, 6.87, 6.54, 6.43]);

  const done = await user.call('POST', `/imports/${card.id}/confirm`);
  assert.equal(done.body.meta.import.state, 'applied');
  assert.deepEqual(await readings(), [6.4, 6.8, 6.54, 6.43]);
  assert.equal((await user.call('POST', `/imports/${card.id}/confirm`)).status, 409);
});

test('import: add-only and update-only wording, line taken from the message, typed confirmation', async () => {
  const add = await user.chat('เพิ่ม CML ใหม่ให้ Line 3-GC-J4N-10018 จากไฟล์นี้', { name: 'cml.csv', data: 'cml_number,cml_description\n1,Pipe\n2,Elbow' });
  assert.equal(add.answer.meta.import.result.counts.created, 2);
  assert.match(await ask('ยืนยัน'), /เพิ่มใหม่ 2/);
  assert.equal((await lineByNumber('3-GC-J4N-10018')).cmls.length, 2);

  const edit = await user.chat('แก้ไขข้อมูล Piping ในระบบตามไฟล์นี้', { name: 'info.csv', data: 'line_number,location\n3-GC-J4N-10018,Dexon Z\nNEW-1,Dexon Z' });
  const { result, id } = edit.answer.meta.import;
  assert.deepEqual(result.counts, { created: 0, updated: 1, unchanged: 0, failed: 1 });
  assert.match(result.rows[1].reason, /only updates/);
  await user.call('POST', `/imports/${id}/cancel`);
  const line = await lineByNumber('3-GC-J4N-10018');
  assert.deepEqual([line.location, line.material], ['Dexon A', 'Duplex Stainless Steel']);
});

test('unsupported or empty files are refused', async () => {
  assert.equal((await user.chat('x', { name: 'a.exe', data: 'x' })).status, 400);
  assert.match((await user.chat('x', { name: 'a.csv', data: 'foo,bar\n1,2' })).body.error, /No importable data/);
  assert.match((await user.chat('x', { name: 'a.pdf', data: 'not a pdf' })).body.error, /could not be opened/);
});

// The exam files belong to the company and are not in the repository. Put them in exam-files/ to run these.
const exam = (name: string) => new URL(`../exam-files/${name}`, import.meta.url);
const PIPING = 'Piping Thickness Calculation.pdf';
const RBI = 'RBI Software_Project Detail Rev.00.pdf';
const BOOK = 'Copy of AIMS Website_Exam.xlsx';
const skip = [PIPING, RBI, BOOK].every((f) => existsSync(exam(f))) ? false : 'exam files not present';

test('exam questions about the PDF files', { skip }, async () => {
  for (const f of [PIPING, RBI]) assert.equal((await user.chat('', { name: f, data: readFileSync(exam(f)) })).status, 200);
  assert.match(await ask('CML 4 ในไฟล์ Piping Thickness Calculation เป็นชิ้นส่วนประเภทใด'), /ELBOW/);
  assert.match(await ask('CML 7 ในไฟล์ Piping Thickness Calculation เป็นชิ้นส่วนประเภทใด'), /ไม่พบ/);
  const api = await ask('เอกสาร RBI อ้างอิงมาตรฐาน API ฉบับใดบ้าง');
  for (const n of ['571', '580', '581']) assert.match(api, new RegExp(`API ${n}`));
  const deliverables = await ask('เอกสาร RBI ระบุสิ่งที่ต้องส่งมอบ (Deliverables) อะไรบ้าง');
  assert.equal(deliverables.match(/^- 2\.\d+/gm)?.length, 12);
});

test('the exam workbook itself can be imported: everything is already in the system', { skip }, async () => {
  const { answer } = await (await app.signIn('inspector', 'inspector123')).chat('check', { name: BOOK, data: readFileSync(exam(BOOK)) });
  const { counts } = answer.meta.import.result;
  assert.equal(counts.failed, 0);
  assert.equal(counts.created + counts.updated + counts.unchanged, 5 + 9 + 36 + 72);
});
