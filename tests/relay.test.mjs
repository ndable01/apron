import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRelay, providerSchema, sanitize, validate, finishPotato, readConfig } from '../relay/core.mjs';

const system = readFileSync('prompts/inspect-system.md', 'utf8');
const schema = JSON.parse(readFileSync('prompts/inspect-schema.json', 'utf8'));
const examples = system.split('\n').filter(l => l.startsWith('{"verdict"')).map(l => JSON.parse(l));
const good = examples.find(e => e.verdict === 'good');
const ORIGIN = 'http://localhost:8000';
const env = { PROVIDER: 'anthropic', MODEL: 'test-model', API_KEY: 'test-key', ALLOWED_ORIGINS: ORIGIN + ',https://ndable01.github.io' };
const body = { image: 'data:image/jpeg;base64,/9j/AAAA', spec: { product: 'томаты свежие, круглые, розовые', grade: 'первый', chain: 'Город', chain_rules: [], reference: null }, context: { expected_box: 'паллета 7, ящик 23', fruit: 29 } };
const quiet = { warn() {} };

function anthropicReply(result, extra = {}) {
  return new Response(JSON.stringify({ content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result) }], stop_reason: 'end_turn', ...extra }), { status: 200 });
}
function relay(replies, overrides = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, init: { ...init, body: JSON.parse(init.body) } }); const r = replies.shift(); if (r instanceof Error) throw r; return typeof r === 'function' ? r(init) : r; };
  return { calls, handle: createRelay({ env: { ...env, ...overrides }, system, schema, fetchImpl, log: quiet }) };
}
function post(payload = body, origin = ORIGIN) {
  const headers = { 'content-type': 'application/json' };
  if (origin) headers.origin = origin;
  return new Request('http://relay/inspect', { method: 'POST', headers, body: JSON.stringify(payload) });
}

test('prompt examples satisfy the repository schema', () => {
  assert.equal(examples.length, 5);
  assert.ok(examples.some(e => e.verdict === 'insufficient'));
  for (const e of examples) validate(e, schema);
});

test('anthropic request carries prompt, photo, spec and a provider-safe schema', async () => {
  const { calls, handle } = relay([anthropicReply(good)]);
  const res = await handle(post());
  const out = await res.json();
  assert.equal(res.status, 200);
  assert.equal(out.ok, true);
  assert.equal(out.model, 'test-model');
  assert.deepEqual(out.result, good);
  assert.ok(Number.isFinite(out.ms));
  assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
  const sent = calls[0];
  assert.equal(sent.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(sent.init.headers['x-api-key'], 'test-key');
  assert.equal(sent.init.body.system, system);
  assert.equal(sent.init.body.model, 'test-model');
  assert.equal(sent.init.body.max_tokens, 800);
  assert.equal(sent.init.body.temperature, undefined);
  const [image, text] = sent.init.body.messages[0].content;
  assert.equal(image.source.data, '/9j/AAAA');
  assert.deepEqual(JSON.parse(text.text), { ...body.spec, expected_box: 'паллета 7, ящик 23', fruit: 29 });
  const sentSchema = JSON.stringify(sent.init.body.output_config.format.schema);
  for (const banned of ['maxLength', 'maxItems', 'minimum', 'maximum', '"type":["']) assert.ok(!sentSchema.includes(banned), banned);
});

test('optional knobs are sent only when configured', async () => {
  const { calls, handle } = relay([anthropicReply(good)], { EFFORT: 'low', TEMPERATURE: '0' });
  await handle(post());
  assert.equal(calls[0].init.body.output_config.effort, 'low');
  assert.equal(calls[0].init.body.temperature, 0);
});

test('long strings are truncated and long dashes replaced', async () => {
  const long = { ...good, title: 'Годен — без замечаний и без единого пятна на всей видимой стороне', explanation: 'x'.repeat(260) };
  const { handle } = relay([anthropicReply(long)]);
  const out = await (await handle(post())).json();
  assert.equal(out.ok, true);
  assert.ok(!out.result.title.includes('—'));
  assert.ok([...out.result.title].length <= 40);
  assert.equal(out.result.explanation.length, 200);
});

test('invalid JSON is retried once, then reported', async () => {
  let r = relay([anthropicReply('not json'), anthropicReply(good)]);
  let out = await (await r.handle(post())).json();
  assert.equal(out.ok, true);
  assert.equal(r.calls.length, 2);
  r = relay([anthropicReply('not json'), anthropicReply({ ...good, verdict: 'great' })]);
  const res = await r.handle(post());
  out = await res.json();
  assert.equal(res.status, 502);
  assert.equal(out.ok, false);
  assert.equal(r.calls.length, 2);
});

test('checks must list all 8 criteria in order for counted verdicts', async () => {
  const shuffled = { ...good, checks: good.checks.slice().reverse() };
  const { handle } = relay([anthropicReply(shuffled), anthropicReply(shuffled)]);
  const out = await (await handle(post())).json();
  assert.equal(out.ok, false);
});

test('"not enough data" passes through, but only with what is missing and no hidden verdict', async () => {
  const insufficient = examples.find(e => e.verdict === 'insufficient');
  let r = relay([anthropicReply(insufficient)]);
  let out = await (await r.handle(post())).json();
  assert.equal(out.ok, true);
  assert.deepEqual(out.result, insufficient);
  for (const bad of [{ not_visible: [] }, { rc_hint: 'Смотрите пятна' }, { photo_issue: 'темно' }, { findings: [{ type: 'гниль', location: 'на боку', size: 'с ноготь', severity: 'заметный', counts_as: 'defect' }] }]) {
    r = relay([anthropicReply({ ...insufficient, ...bad }), anthropicReply({ ...insufficient, ...bad })]);
    out = await (await r.handle(post())).json();
    assert.equal(out.ok, false, JSON.stringify(bad));
    assert.equal(r.calls.length, 2);
  }
});

test('refusal and truncated answers are errors without a retry', async () => {
  let r = relay([anthropicReply(good, { stop_reason: 'refusal' })]);
  assert.equal((await (await r.handle(post())).json()).ok, false);
  r = relay([anthropicReply('{"verdict":', { stop_reason: 'max_tokens' })]);
  const out = await (await r.handle(post())).json();
  assert.match(out.error, /MAX_TOKENS/);
  assert.equal(r.calls.length, 1);
});

test('provider timeout becomes a timeout error', async () => {
  const hang = init => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  const { handle } = relay([hang], { MODEL_TIMEOUT_MS: '30' });
  const res = await handle(post());
  assert.equal(res.status, 504);
  assert.equal((await res.json()).error, 'timeout');
});

test('provider HTTP errors do not leak details to the page', async () => {
  const { handle } = relay([new Response(JSON.stringify({ error: { message: 'invalid x-api-key test-key' } }), { status: 401 })]);
  const out = await (await handle(post())).json();
  assert.equal(out.ok, false);
  assert.ok(!JSON.stringify(out).includes('test-key'));
});

test('unknown origins, bad input and missing configuration are refused', async () => {
  const { calls, handle } = relay([]);
  assert.equal((await handle(post(body, 'https://evil.example'))).status, 403);
  assert.equal((await handle(post(body, null))).status, 403);
  assert.equal((await handle(post({ ...body, image: 'data:image/png;base64,AAAA' }))).status, 400);
  assert.equal((await handle(post({ ...body, spec: { ...body.spec, grade: 'экстра' } }))).status, 400);
  assert.equal((await handle(post({ ...body, context: { expected_box: 'x', fruit: 0 } }))).status, 400);
  assert.equal(calls.length, 0);
  for (const missing of ['PROVIDER', 'MODEL', 'API_KEY']) {
    const r = relay([], { [missing]: '' });
    const res = await r.handle(post());
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error, 'not_configured');
    const health = await r.handle(new Request('http://relay/health', { headers: { origin: ORIGIN } }));
    assert.equal(health.status, 503);
  }
});

test('preflight and health', async () => {
  const { handle } = relay([]);
  const pre = await handle(new Request('http://relay/inspect', { method: 'OPTIONS', headers: { origin: ORIGIN } }));
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-headers'), /Content-Type/);
  const health = await handle(new Request('http://relay/health', { headers: { origin: ORIGIN } }));
  assert.deepEqual(await health.json(), { ok: true, model: 'test-model' });
});

test('per-IP and daily limits', async () => {
  const replies = Array.from({ length: 10 }, () => anthropicReply(good));
  const { handle } = relay(replies, { RATE_PER_MIN: '2', DAILY_LIMIT: '3' });
  assert.equal((await handle(post(), { ip: 'a' })).status, 200);
  assert.equal((await handle(post(), { ip: 'a' })).status, 200);
  assert.equal((await handle(post(), { ip: 'a' })).status, 429);
  assert.equal((await handle(post(), { ip: 'b' })).status, 200);
  assert.equal((await handle(post(), { ip: 'c' })).status, 429);
});

test('openai and gemini adapters build their own request shapes', async () => {
  let r = relay([new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(good) }, finish_reason: 'stop' }] }))], { PROVIDER: 'openai' });
  assert.equal((await (await r.handle(post())).json()).ok, true);
  assert.equal(r.calls[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(r.calls[0].init.headers.authorization, 'Bearer test-key');
  assert.equal(r.calls[0].init.body.response_format.json_schema.strict, true);
  r = relay([new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(good) }] }, finishReason: 'STOP' }] }))], { PROVIDER: 'gemini', API_BASE: 'https://proxy.example/v1beta/' });
  assert.equal((await (await r.handle(post())).json()).ok, true);
  assert.equal(r.calls[0].url, 'https://proxy.example/v1beta/models/test-model:generateContent');
  assert.equal(r.calls[0].init.body.contents[0].parts[1].inlineData.data, '/9j/AAAA');
});

test('schema helpers keep enums and nullability', () => {
  const s = providerSchema(schema);
  assert.deepEqual(s.properties.ripeness.anyOf[1], { type: 'null' });
  assert.ok(!s.properties.ripeness.anyOf[0].enum.includes(null));
  const a = providerSchema(schema, { nullableAs: 'array' });
  assert.deepEqual(a.properties.note.type, ['string', 'null']);
  assert.equal(sanitize('a—b', { maxLength: 2 }), 'a-');
});

const tuber = (x, y, o = {}) => ({ x, y, cropped: false, note: 'чисто', signs: [], class: 'standard', offsize: false, ...o });
const potatoes = (n, o) => Array.from({ length: n }, (_, i) => tuber(10 + (i % 5) * 20, 10 + Math.floor(i / 5) * 15, o));
const seen = o => ({ photo_ok: true, photo_issue: null, layout: 'one_layer', ruler: true, card: true, pallet_label: 7, tubers: potatoes(25), quarantine: { moth: false, bacterial_rot: false, frozen: false }, confidence: 0.7, explanation: 'Чисто.', ...o });
const TRAY = { mode: 'tray', tubers: 25 };
const potatoFiles = { system: readFileSync('prompts/potato-system.md', 'utf8'), schema: JSON.parse(readFileSync('prompts/potato-schema.json', 'utf8')) };
const potatoReq = p => new Request('http://relay/inspect-potato', { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify(p) });
const trayBody = { image: 'data:image/jpeg;base64,/9j/AAAA', mode: 'tray', expected_pallet: 7, tubers: 25, caliber_mm: [55, 80], profile: 'Магнит' };

test('potato route: own prompt and schema, page fields kept, declared count hidden from the model, bad answer retried', async () => {
  const good = seen({ tubers: [...potatoes(22), tuber(50, 80, { signs: ['парша'], class: 'nonstd' }), tuber(70, 80, { signs: ['парша', 'ростки'], class: 'nonstd' }), tuber(90, 80, { signs: ['гниль'], class: 'defect' })] });
  validate(good, potatoFiles.schema);
  const calls = [], replies = [anthropicReply({ ...good, tubers: [] }), anthropicReply(good)];
  const handle = createRelay({ env, system, schema, potato: potatoFiles, log: quiet, fetchImpl: async (url, init) => { calls.push(JSON.parse(init.body)); return replies.shift(); } });
  const res = await handle(potatoReq(trayBody));
  const { result } = await res.json();
  assert.equal(res.status, 200);
  assert.equal(calls.length, 2);
  assert.match(calls[0].system, /картофель/);
  const sent = JSON.parse(calls[0].messages[0].content[1].text);
  assert.deepEqual(sent, { mode: 'tray', caliber_mm: [55, 80], profile: 'Магнит' });
  for (const k of ['photo_ok', 'photo_issue', 'confidence', 'tubers_visible', 'standard', 'nonstd', 'defect', 'offsize', 'pallet_label', 'quarantine', 'defects', 'explanation']) assert.ok(k in result, k);
  assert.deepEqual([result.tubers_visible, result.standard, result.nonstd, result.defect, result.pallet_label], [25, 22, 2, 1, 7]);
  assert.deepEqual(result.defects, [{ type: 'парша', count: 2 }, { type: 'ростки', count: 1 }, { type: 'гниль', count: 1 }]);
  assert.deepEqual(result.shot, { layout: 'one_layer', whole: 25, cropped: 0, declared: 25, ruler: true, card: true });
  assert.equal((await handle(potatoReq({ ...trayBody, mode: 'x' }))).status, 400);
  const noPotato = createRelay({ env, system, schema, log: quiet, fetchImpl: async () => { throw new Error('no call'); } });
  assert.equal((await noPotato(potatoReq(trayBody))).status, 404);
});

test('potato tray: a pile, cropped tubers or a wrong count ask for a new photo instead of numbers', () => {
  const zero = r => assert.deepEqual([r.photo_ok, r.tubers_visible, r.standard, r.nonstd, r.defect, r.defects.length], [false, 0, 0, 0, 0, 0]);
  const pile = finishPotato(seen({ layout: 'pile', tubers: [...potatoes(15), ...potatoes(11, { cropped: true })] }), TRAY);
  zero(pile); assert.match(pile.photo_issue, /в один слой/); assert.match(pile.photo_issue, /обрезана/);
  const cut = finishPotato(seen({ tubers: [...potatoes(22), ...potatoes(3, { cropped: true })] }), TRAY);
  zero(cut); assert.match(cut.photo_issue, /обрезал 3 клубня/);
  const few = finishPotato(seen({ tubers: potatoes(21) }), TRAY);
  zero(few); assert.match(few.photo_issue, /21 клубень, а указано 25/);
  zero(finishPotato(seen({ tubers: [tuber(50, 50, { cropped: true })] }), { mode: 'tray', tubers: 1 }));
  const blurred = finishPotato(seen({ photo_ok: false, photo_issue: 'Снимок размыт.', tubers: [] }), TRAY);
  zero(blurred); assert.equal(blurred.photo_issue, 'Снимок размыт.');
  for (const r of [pile, cut, few]) assert.ok([...r.photo_issue].length <= 120, r.photo_issue);
});

test('potato tray: a small difference keeps the numbers, cropped tubers are not counted, the person is warned', () => {
  const r = finishPotato(seen({ confidence: 0.9, tubers: [...potatoes(24), tuber(99, 50, { cropped: true, signs: ['гниль'], class: 'defect' })] }), TRAY);
  assert.deepEqual([r.photo_ok, r.tubers_visible, r.defect, r.shot.cropped, r.confidence], [true, 24, 0, 1, 0.5]);
  assert.match(r.explanation, /^Насчитано 24, а указано 25/);
  const noRuler = finishPotato(seen({ ruler: false, tubers: potatoes(25, { offsize: true }) }), TRAY);
  assert.deepEqual([noRuler.photo_ok, noRuler.offsize, noRuler.shot.ruler], [true, 0, false]);
});

test('potato slice: two halves of one cut tuber are one tuber of the worst class', () => {
  const halves = [tuber(30, 50), tuber(70, 50, { signs: ['синяк, пятно'], class: 'defect', cropped: true })];
  const r = finishPotato(seen({ ruler: false, card: false, pallet_label: null, tubers: halves }), { mode: 'slice', tubers: 1 });
  assert.deepEqual([r.photo_ok, r.tubers_visible, r.standard, r.nonstd, r.defect], [true, 1, 0, 0, 1]);
  assert.deepEqual(r.defects, [{ type: 'синяк, пятно', count: 1 }]);
  assert.equal(finishPotato(seen({ tubers: potatoes(10) }), { mode: 'slice', tubers: 10 }).tubers_visible, 10);
});

test('potato tray: DeepSeek thinking is off only for trays, and a body that never ends is a timeout', async () => {
  const deep = { ...env, PROVIDER: 'openai', API_BASE: 'https://api.deepseek.com', EFFORT: 'low' };
  assert.equal(readConfig({ ...deep, TRAY_EFFORT: 'high' }).trayEffort, 'high');
  assert.equal(readConfig({ ...env, EFFORT: 'low' }).trayEffort, 'low');
  const efforts = [];
  const handle = createRelay({ env: deep, system, schema, potato: potatoFiles, log: quiet, fetchImpl: async (url, init) => { const b = JSON.parse(init.body); efforts.push(b.reasoning_effort); return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(seen({ tubers: potatoes(efforts.length === 1 ? 25 : 1) })) } }] })); } });
  assert.equal((await handle(potatoReq(trayBody))).status, 200);
  assert.equal((await handle(potatoReq({ ...trayBody, mode: 'slice', tubers: 1, expected_pallet: null }))).status, 200);
  assert.deepEqual(efforts, ['none', 'low']);
  const stuck = createRelay({ env: { ...deep, MODEL_TIMEOUT_MS: '30' }, system, schema, potato: potatoFiles, log: quiet, fetchImpl: async (url, init) => ({ ok: true, status: 200, json: () => new Promise((_, no) => init.signal.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError')))) }) });
  const res = await stuck(potatoReq(trayBody));
  assert.deepEqual([res.status, (await res.json()).error], [504, 'timeout']);
});
