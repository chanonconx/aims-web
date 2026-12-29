import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { startApp } from './helpers.ts';

/** A scripted stand-in for the Claude API. It checks our wiring (tools, sources, fallback), not answer quality. */
let script: ((body: any) => { status?: number; content?: any[]; stop_reason?: string })[] = [];
const requests: any[] = [];
const fake = createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    const body = JSON.parse(raw);
    requests.push(body);
    const { status = 200, content = [], stop_reason = 'end_turn' } = script.shift()!(body);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(status === 200
      ? { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, content, stop_reason, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }
      : { type: 'error', error: { type: 'invalid_request_error', message: 'scripted failure' } }));
  });
});
const useTool = (name: string, input: object) => () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu_1', name, input }] });
const toolResult = (body: any) => {
  const block = body.messages.at(-1).content.find((c: any) => c.type === 'tool_result');
  return typeof block.content === 'string' ? block.content : block.content.map((c: any) => c.text).join('');
};
const say = (text: string) => () => ({ content: [{ type: 'text', text }] });

let app: Awaited<ReturnType<typeof startApp>>;
let user: Awaited<ReturnType<typeof app.signIn>>;
before(async () => {
  app = await startApp();
  user = await app.signIn('inspector', 'inspector123');
  await new Promise<void>((r) => fake.listen(0, r));
  process.env.ANTHROPIC_API_KEY = 'test';
  process.env.ANTHROPIC_BASE_URL = `http://localhost:${(fake.address() as AddressInfo).port}`;
});
after(async () => { await app.stop(); fake.closeAllConnections(); fake.close(); });

test('the model gets live data from a tool, and the answer carries its source', async () => {
  let data: any;
  script = [useTool('get_line', { line_number: '6-pl-j4n-01110' }), (body) => { data = JSON.parse(toolResult(body)); return say('มี 4 จุด')(); }];
  const { answer } = await user.chat('Line 6-PL-J4N-01110 มี CML กี่จุด');
  assert.equal(data.cml_count, 4);
  assert.equal(data.cmls[0].test_points[0].readings.length, 2);
  assert.equal(answer.content, 'มี 4 จุด');
  assert.equal(answer.meta.mode, 'ai');
  assert.equal(answer.meta.sources[0].label, '6-PL-J4N-01110');
});

test('the model can only preview an import; saving needs the user', async () => {
  script = [useTool('preview_import', { mode: 'add', default_line_number: '3-GC-J4N-10018' }), (body) => { assert.equal(JSON.parse(toolResult(body)).counts.created, 1); return say('Please confirm.')(); }];
  const { answer } = await user.chat('add this', { name: 'c.csv', data: 'cml_number,cml_description\n1,Pipe' });
  assert.equal(answer.meta.import.state, 'previewed');
  const count = async () => (await user.call('GET', '/lines')).body.find((l: any) => l.line_number === '3-GC-J4N-10018').cmls.length;
  assert.equal(await count(), 0);
  await user.call('POST', `/imports/${answer.meta.import.id}/confirm`);
  assert.equal(await count(), 1);
  assert.ok(requests.at(-1).tools.every((t: any) => !/create|delete|confirm|write/.test(t.name)));
});

test('when the AI service fails the chatbot still answers in basic mode', async () => {
  script = [() => ({ status: 400 })];
  const { answer } = await user.chat('Line 6-PL-J4N-01110 มี CML กี่จุด');
  assert.equal(answer.meta.mode, 'basic');
  assert.match(answer.content, /CML: 4/);
});
