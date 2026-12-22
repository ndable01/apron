import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRooms, LIMITS } from '../relay/rooms.mjs';

const ORIGIN = 'https://ndable01.github.io', ROOM = '/apron-abcdef2345', JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

async function withRooms(run, limits = {}) {
  const clock = { t: Date.UTC(2026, 11, 22) };
  const handle = createRooms({ origins: ORIGIN + ',http://localhost:8000', now: () => clock.t, limits: { ...LIMITS, ...limits } });
  const server = http.createServer((q, a) => handle(q, a, { ip: 'test', base: 'http://' + q.headers.host }));
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = (path, init = {}) => fetch(base + path, { ...init, headers: { origin: ORIGIN, ...init.headers } });
  const poll = async (since = 'all', room = ROOM) => (await (await call(room + '/json?since=' + since)).text()).split('\n').filter(Boolean).map(l => JSON.parse(l));
  const say = async (body, room = ROOM) => (await call(room, { method: 'POST', body: JSON.stringify(body) })).json();
  try { await run({ base, call, poll, say, clock }); } finally { server.closeAllConnections(); await new Promise(ok => server.close(ok)); }
}

test('messages come back in order, and a cursor returns only the new ones', () => withRooms(async ({ poll, say }) => {
  assert.deepEqual(await poll(), [{ event: 'empty' }]);
  const a = await say({ t: 'snap', n: 1 }), b = await say({ t: 'decision', d: 'Перебрать' });
  assert.deepEqual((await poll()).map(m => m.id), [a.id, b.id]);
  assert.deepEqual((await poll(a.id)).map(m => JSON.parse(m.message).d), ['Перебрать']);
  assert.deepEqual(await poll(b.id), []);
  // A cursor from before a restart: the page is told so, and still gets everything there is.
  assert.deepEqual((await poll('unknown')).map(m => m.event), ['empty', 'message', 'message']);
}));

test('a period returns only recent messages', () => withRooms(async ({ poll, say, clock }) => {
  await say({ n: 1 }); clock.t += 3 * 3600_000; await say({ n: 2 });
  assert.deepEqual((await poll('2h')).map(m => JSON.parse(m.message).n), [2]);
  assert.equal((await poll('4h')).length, 2);
}));

test('one batch never sees another', () => withRooms(async ({ poll, say }) => {
  await say({ n: 1 });
  assert.deepEqual(await poll('all', '/apron-zzzzzz9999'), [{ event: 'empty' }]);
}));

test('only the Apron page may write and read; other sites get no access header', () => withRooms(async ({ base, call }) => {
  for (const origin of ['https://evil.example', '']) {
    const res = await fetch(base + ROOM, { method: 'POST', body: '{}', headers: origin ? { origin } : {} });
    assert.equal(res.status, 403); assert.equal(res.headers.get('access-control-allow-origin'), null);
    assert.equal((await fetch(base + ROOM + '/json', { headers: origin ? { origin } : {} })).status, 403);
  }
  const pre = await call(ROOM, { method: 'OPTIONS' });
  assert.equal(pre.status, 204); assert.match(pre.headers.get('access-control-allow-methods'), /PUT/); assert.equal(pre.headers.get('access-control-allow-origin'), ORIGIN);
}));

test('a photo is stored as JPEG under a random name and opens without Origin', () => withRooms(async ({ call, poll }) => {
  const m = await (await call(ROOM + '?filename=tochka-3.jpg', { method: 'PUT', body: JPEG })).json();
  assert.match(m.attachment.url, /\/file\/[0-9a-f]{32}\.jpg$/);
  const res = await fetch(m.attachment.url);
  assert.equal(res.headers.get('content-type'), 'image/jpeg'); assert.deepEqual(Buffer.from(await res.arrayBuffer()), JPEG);
  assert.equal((await poll())[0].attachment.name, 'tochka-3.jpg');
  assert.equal((await call(ROOM + '?filename=x.jpg', { method: 'PUT', body: '<script>' })).status, 400);
  assert.equal((await call(ROOM + '?filename=../x.html', { method: 'PUT', body: JPEG })).status, 400);
}));

test('bad input is refused: not JSON, too big, unknown room or path', () => withRooms(async ({ call }) => {
  assert.equal((await call(ROOM, { method: 'POST', body: 'hello' })).status, 400);
  assert.equal((await call(ROOM, { method: 'POST', body: JSON.stringify('x'.repeat(300)) })).status, 413);
  assert.equal((await call('/other-room', { method: 'POST', body: '{}' })).status, 404);
  assert.equal((await call(ROOM + '/sse')).status, 404);
}, { message: 200 }));

test('everything is forgotten after 12 hours, photos included', () => withRooms(async ({ call, poll, say, clock }) => {
  const m = await (await call(ROOM + '?filename=srez.jpg', { method: 'PUT', body: JPEG })).json(); await say({ n: 1 });
  clock.t += 12 * 3600_000 + 1000;
  assert.equal((await fetch(m.attachment.url)).status, 404);
  assert.deepEqual(await poll(), [{ event: 'empty' }]);
}));

test('memory is bounded: the quietest batch goes first, long batches lose their oldest messages', () => withRooms(async ({ poll, say }) => {
  for (let i = 0; i < 5; i++) await say({ i });
  assert.deepEqual((await poll()).map(m => JSON.parse(m.message).i), [2, 3, 4]);
  await say({ pad: 'x'.repeat(60) }, '/apron-second22');
  await say({ pad: 'y'.repeat(60) }, '/apron-third333');
  assert.deepEqual(await poll(), [{ event: 'empty' }]);
  assert.equal((await poll('all', '/apron-third333')).length, 1);
}, { perRoom: 3, total: 150 }));

test('one long batch gives up its own oldest messages, not itself or the others', () => withRooms(async ({ poll, say }) => {
  await say({ n: 'other' }, '/apron-second22');
  for (let i = 0; i < 6; i++) await say({ i, pad: 'x'.repeat(40) });
  const left = (await poll()).map(m => JSON.parse(m.message).i);
  assert.equal(left.at(-1), 5); assert.ok(left.length >= 1 && left.length < 6);
  assert.equal((await poll('all', '/apron-second22')).length, 1);
}, { roomBytes: 130 }));

test('too many writes from one address are slowed down', () => withRooms(async ({ call, clock }) => {
  const write = async () => (await call(ROOM, { method: 'POST', body: '{}' })).status;
  assert.deepEqual([await write(), await write(), await write()], [200, 200, 429]);
  clock.t += 60_000; assert.equal(await write(), 200);
}, { writes: 2 }));
