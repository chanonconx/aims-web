import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { startApp } from './helpers.ts';

/** A scripted stand-in for the Gemini API. It checks our wiring, not answer quality. */
let script: ((body: any) => { status?: number; parts?: any[]; finishReason?: string })[] = [];
const fake = createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    const { status = 200, parts = [], finishReason = 'STOP' } = (script.length > 1 ? script.shift()! : script[0])(JSON.parse(raw)); // the last reply repeats
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(status === 200
      ? { candidates: [{ content: { role: 'model', parts }, finishReason }] }
      : { error: { code: status, message: 'scripted failure', status: 'INVALID_ARGUMENT' } }));
  });
});
const call = (name: string, args: object) => ({ functionCall: { id: 'c1', name, args }, thoughtSignature: 'c2ln' });

let app: Awaited<ReturnType<typeof startApp>>;
let user: Awaited<ReturnType<typeof app.signIn>>;
before(async () => {
  app = await startApp();
  user = await app.signIn('inspector', 'inspector123');
  await new Promise<void>((r) => fake.listen(0, r));
  process.env.GEMINI_API_KEY = 'test';
  process.env.GEMINI_BASE_URL = `http://localhost:${(fake.address() as AddressInfo).port}`;
});
after(async () => { await app.stop(); fake.closeAllConnections(); fake.close(); });

test('Gemini gets live data from a tool, keeps its thought signature, and the answer carries its source', async () => {
  let second: any;
  script = [() => ({ parts: [call('get_line', { line_number: '6-pl-j4n-01110' })] }), (body) => { second = body; return { parts: [{ text: 'มี 4 จุด' }] }; }];
  const { answer } = await user.chat('Line 6-PL-J4N-01110 มี CML กี่จุด');
  const [asked, result] = second.contents.slice(-2);
  assert.equal(asked.parts[0].thoughtSignature, 'c2ln');
  assert.equal(result.parts[0].functionResponse.id, 'c1');
  assert.equal(JSON.parse(result.parts[0].functionResponse.response.output).cml_count, 4);
  assert.equal(answer.content, 'มี 4 จุด');
  assert.equal(answer.meta.mode, 'ai');
  assert.equal(answer.meta.sources[0].label, '6-PL-J4N-01110');
});

test('invalid tool input is reported back to Gemini instead of being run', async () => {
  let second: any;
  script = [() => ({ parts: [call('get_line', {})] }), (body) => { second = body; return { parts: [{ text: 'ok' }] }; }];
  await user.chat('hello');
  assert.match(second.contents.at(-1).parts[0].functionResponse.response.error, /line_number/);
});

test('the next model answers when the first one fails', async () => {
  script = [() => ({ status: 400 }), () => ({ parts: [{ text: 'สวัสดี' }] })];
  const { answer } = await user.chat('hello');
  assert.equal(answer.content, 'สวัสดี');
  assert.equal(answer.meta.mode, 'ai');
});

test('a failed or cut-off Gemini answer falls back to basic mode', async () => {
  for (const reply of [{ status: 400 }, { parts: [{ text: 'มี' }], finishReason: 'MAX_TOKENS' }]) {
    script = [() => reply];
    const { answer } = await user.chat('Line 6-PL-J4N-01110 มี CML กี่จุด');
    assert.equal(answer.meta.mode, 'basic');
    assert.match(answer.content, /CML: 4/);
  }
});
