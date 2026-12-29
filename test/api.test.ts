import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startApp>>;
let editor: Awaited<ReturnType<typeof app.signIn>>;
before(async () => { app = await startApp(); editor = await app.signIn('inspector', 'inspector123'); });
after(() => app.stop());

const lineByNumber = async (n: string) => (await editor.call('GET', '/lines')).body.find((l: any) => l.line_number === n);

test('sample data is loaded completely', async () => {
  const lines = (await editor.call('GET', '/lines')).body;
  assert.equal(lines.length, 5);
  assert.equal(lines.flatMap((l: any) => l.cmls).length, 9);
  const tps = lines.flatMap((l: any) => l.cmls.flatMap((c: any) => c.test_points));
  assert.equal(tps.length, 36);
  assert.equal(tps.flatMap((t: any) => t.readings).length, 72);
  const empty = lines.find((l: any) => l.line_number === '3-GC-J4N-10018');
  assert.deepEqual([empty.cmls.length, empty.status, empty.min_remaining_life], [0, 'No data', null]);
  assert.ok(Math.abs(empty.calculation.required_thickness - 2.2109) < 0.001);
  assert.equal(empty.inservice_date, '2020-01-01');
});

test('requests without a session are refused, viewers cannot edit', async () => {
  assert.equal((await fetch(`${app.base}/lines`)).status, 401);
  assert.equal((await fetch(`${app.base}/lines`, { headers: { cookie: 'aims_session=eyJyb2xlIjoiZWRpdG9yIn0.forged' } })).status, 401);
  const viewer = await app.signIn('viewer', 'viewer123');
  assert.equal((await viewer.call('GET', '/lines')).status, 200);
  assert.equal((await viewer.call('POST', '/lines', {})).status, 403);
  assert.equal((await viewer.chat('add', { name: 'a.csv', data: 'line_number,material\nX,Y' })).status, 403);
});

test('create, edit and delete through the whole hierarchy, with audit trail', async () => {
  const input = { line_number: 'T-1', pipe_size: 6, stress: 20000, joint_efficiency: 1, design_pressure: 1015, original_thickness: 7.1, inservice_date: '2020-01-01' };
  const line = await editor.call('POST', '/lines', input);
  assert.equal(line.status, 201);
  assert.equal((await editor.call('POST', '/lines', input)).status, 409);
  const cml = await editor.call('POST', `/lines/${line.body.id}/cmls`, { cml_number: 1, cml_description: 'Pipe' });
  const tp = await editor.call('POST', `/cmls/${cml.body.id}/test-points`, { tp_number: 1, tp_description: 90 });
  const reading = await editor.call('POST', `/test-points/${tp.body.id}/thickness`, { inspection_date: '2021-01-01', actual_thickness: 6.9 });
  assert.equal(reading.status, 201);

  const before = (await lineByNumber('T-1')).calculation.required_thickness;
  await editor.call('PATCH', `/lines/${line.body.id}`, { design_pressure: 2030 });
  const after = (await lineByNumber('T-1')).cmls[0].required_thickness;
  assert.ok(after > before * 1.9, 'calculated values follow the line');

  await editor.call('PATCH', `/thickness/${reading.body.id}`, { actual_thickness: 6.8 });
  assert.equal((await lineByNumber('T-1')).cmls[0].test_points[0].last_thickness, 6.8);

  assert.equal((await editor.call('DELETE', `/lines/${line.body.id}`)).status, 204);
  assert.equal(await lineByNumber('T-1'), undefined);
  assert.equal((await editor.call('PATCH', `/cmls/${cml.body.id}`, { cml_number: 2 })).status, 404);

  const log = (await editor.call('GET', '/history?line=T-1')).body.items;
  assert.deepEqual(log.map((h: any) => h.action), ['delete', 'update', 'update', 'create', 'create', 'create', 'create']);
  assert.deepEqual(log[1].changes, { actual_thickness: [6.9, 6.8] });
});

test('invalid input is rejected with the reason', async () => {
  const id = (await lineByNumber('6-PL-J4N-01007')).cmls[0].test_points[0].id;
  const add = (body: object) => editor.call('POST', `/test-points/${id}/thickness`, body);
  for (const [body, status, reason] of [
    [{ inspection_date: '2999-01-01', actual_thickness: 5 }, 400, /future/],
    [{ inspection_date: '2019-01-01', actual_thickness: 5 }, 400, /in-service/],
    [{ inspection_date: '2023-02-30', actual_thickness: 5 }, 400, /valid date/],
    [{ inspection_date: '2023-01-01', actual_thickness: -1 }, 400, /actual_thickness/],
    [{ inspection_date: '2021-01-01', actual_thickness: 5 }, 409, /already exists/],
  ] as const) {
    const r = await add(body);
    assert.equal(r.status, status);
    assert.match(r.body.error, reason);
  }
  assert.equal((await editor.call('GET', '/lines/abc')).status, 400);
  assert.equal((await editor.call('GET', '/lines/99999')).status, 404);
});

test('validation says what the limit is', async () => {
  const line = await lineByNumber('3-GC-J4N-10018');
  const res = await editor.call('PATCH', `/lines/${line.id}`, { joint_efficiency: 5 });
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'joint_efficiency must be 1 or less');
});

test('history is filtered and split into pages', async () => {
  const line = await lineByNumber('2-GC-J4N-10034');
  for (let i = 1; i <= 25; i++) await editor.call('PATCH', `/lines/${line.id}`, { design_life: 100 + i });
  const get = async (query: string) => (await editor.call('GET', `/history?${query}`)).body;

  const first = await get('line=2-GC-J4N-10034&action=update&size=10');
  const third = await get('line=2-GC-J4N-10034&action=update&size=10&page=3');
  assert.deepEqual([first.total, first.items.length, third.items.length], [25, 10, 5]);
  assert.equal(first.items[0].changes.design_life[1], 125);
  assert.equal(third.items.at(-1).changes.design_life[1], 101);
  assert.equal((await get('line=2-GC-J4N-10034&action=update&size=10&page=99')).page, 3);

  assert.equal((await get('search=gc-j4n-10034&action=update&username=inspector&source=web')).total, 25);
  assert.equal((await get('search=10034&action=delete')).total, 0);
  assert.equal((await get('search=10034&action=update&source=import')).total, 0);
  assert.equal((await get('search=%25')).total, 0, 'a typed % is not a wildcard');
  const now = new Date(Date.now() + 1000).toISOString();
  assert.equal((await get(`search=10034&from=${now}`)).total, 0);
  assert.equal((await get(`search=10034&action=update&to=${now}`)).total, 25);
  assert.equal((await editor.call('GET', '/history?action=nonsense')).status, 400);
});
