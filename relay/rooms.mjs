// Exchange between a supplier and a distribution centre: one room per batch, kept in memory for 12 hours.
// It speaks the part of the ntfy protocol both pages (tomato and potato) use. No API key here, so it runs apart from the photo relay.
// Memory is not shared between instances: run exactly one. If it restarts, the pages send their data again (event "empty").
// Run: ALLOWED_ORIGINS=http://localhost:8000 node relay/rooms.mjs
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOM = /^apron-[a-z0-9-]{6,48}$/, NAME = /^[a-z0-9-]{1,40}\.jpg$/;
const HOUR = 3600;
export const LIMITS = { message: 64 * 1024, photo: 2 * 1024 * 1024, perRoom: 600, roomBytes: 60 * 1024 * 1024, total: 150 * 1024 * 1024, ttl: 12 * HOUR, writes: 240, reads: 3000 };

export function createRooms({ origins, now = () => Date.now(), limits = LIMITS }) {
  const allowedOrigins = String(origins || '').split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
  if (!allowedOrigins.length) throw new Error('ALLOWED_ORIGINS не задан');
  const rooms = new Map(), files = new Map(), hits = new Map();
  let total = 0;
  const sec = () => Math.floor(now() / 1000);
  const id = n => randomBytes(n).toString('hex');

  function forget(room) { const m = room.list.shift(); total -= m.size; room.bytes -= m.size; if (m.file) files.delete(m.file); }
  function drop(name) { const room = rooms.get(name); while (room.list.length) forget(room); rooms.delete(name); }
  function cleanup() {
    const t = sec();
    for (const [name, room] of rooms) {
      while (room.list.length && room.list[0].out.expires <= t) forget(room);
      if (!room.list.length) rooms.delete(name);
    }
  }
  // Map keeps insertion order, and every write moves its room to the end: the first one has been quiet the longest.
  function add(name, out, size, file) {
    cleanup();
    const room = rooms.get(name) || { list: [], bytes: 0 };
    rooms.delete(name); rooms.set(name, room);
    while (room.list.length && (room.list.length >= limits.perRoom || room.bytes + size > limits.roomBytes)) forget(room);
    while (total + size > limits.total) {
      const quiet = rooms.keys().next().value;
      if (quiet !== name) drop(quiet); else if (room.list.length) forget(room); else break;
    }
    room.list.push({ out, size, file }); total += size; room.bytes += size;
    return out;
  }
  // "all", a period such as 2h, or the id of the last message seen. An id we do not know means the server has
  // restarted since: the page is told ("empty") and gets everything there is.
  function news(room, since) {
    const all = room.list.map(m => m.out), period = /^(\d{1,4})([smhd])$/.exec(since || '');
    if (!since || since === 'all') return all;
    if (period) { const from = sec() - period[1] * { s: 1, m: 60, h: HOUR, d: 24 * HOUR }[period[2]]; return all.filter(m => m.time >= from); }
    const i = all.findIndex(m => m.id === since);
    return i < 0 ? [{ event: 'empty' }, ...all] : all.slice(i + 1);
  }
  function busy(ip, kind, max) {
    const minute = Math.floor(now() / 60_000), key = kind + ip, h = hits.get(key);
    if (!h || h.minute !== minute) { if (hits.size > 5000) for (const [k, v] of hits) if (v.minute !== minute) hits.delete(k); hits.set(key, { minute, n: 1 }); return false; }
    return ++h.n > max;
  }

  async function read(req, max) {
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > max) throw Object.assign(new Error('Слишком большое сообщение'), { status: 413 }); chunks.push(c); }
    return Buffer.concat(chunks);
  }

  return async function handle(req, res, { ip = 'unknown', base = '' } = {}) {
    const url = new URL(req.url, 'http://rooms'), parts = url.pathname.split('/').filter(Boolean);
    const origin = String(req.headers.origin || '').replace(/\/+$/, ''), allowed = allowedOrigins.includes(origin);
    res.setHeader('vary', 'Origin'); res.setHeader('x-content-type-options', 'nosniff');
    if (allowed) { res.setHeader('access-control-allow-origin', origin); res.setHeader('access-control-allow-methods', 'GET, POST, PUT, OPTIONS'); res.setHeader('access-control-allow-headers', 'Content-Type'); res.setHeader('access-control-max-age', '600'); }
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
    try {
      if (req.method === 'GET' && url.pathname === '/health') return json(200, { ok: true });
      // Photos are opened by <img>, which sends no Origin: the long random name is the pass.
      if (req.method === 'GET' && parts.length === 2 && parts[0] === 'file') {
        if (busy(ip, 'r', limits.reads)) return json(429, { ok: false, error: 'Слишком много запросов' });
        const f = files.get(parts[1]);
        if (!f || f.expires <= sec()) return json(404, { ok: false, error: 'Нет такого фото' });
        res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': f.data.length, 'cache-control': 'private, max-age=3600', 'cross-origin-resource-policy': 'cross-origin' });
        return res.end(f.data);
      }
      if (!allowed) return json(403, { ok: false, error: 'Адрес страницы не разрешён' });
      if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
      const name = parts[0] || '';
      if (!ROOM.test(name)) return json(404, { ok: false, error: 'Нет такого адреса' });

      if (req.method === 'GET' && parts.length === 2 && parts[1] === 'json') {
        if (busy(ip, 'r', limits.reads)) return json(429, { ok: false, error: 'Слишком много запросов' });
        cleanup();
        const room = rooms.get(name);
        // Nothing was ever sent here, or the server restarted: the page sends its data again.
        const lines = room ? news(room, url.searchParams.get('since')) : [{ event: 'empty' }];
        res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(lines.map(m => JSON.stringify(m) + '\n').join(''));
      }
      if (parts.length !== 1 || !['POST', 'PUT'].includes(req.method)) return json(404, { ok: false, error: 'Нет такого адреса' });
      if (busy(ip, 'w', limits.writes)) return json(429, { ok: false, error: 'Слишком много запросов' });
      const out = { id: id(8), time: sec(), expires: sec() + limits.ttl, event: 'message' };
      if (req.method === 'POST') {
        const body = await read(req, limits.message);
        try { JSON.parse(body.toString('utf8')); } catch { return json(400, { ok: false, error: 'Нужен JSON' }); }
        out.message = body.toString('utf8');
        return json(200, add(name, out, body.length));
      }
      const filename = url.searchParams.get('filename') || '';
      if (!NAME.test(filename)) return json(400, { ok: false, error: 'Неверное имя фото' });
      const data = await read(req, limits.photo);
      if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) return json(400, { ok: false, error: 'Нужно фото JPEG' });
      const file = id(16) + '.jpg';
      out.attachment = { name: filename, type: 'image/jpeg', size: data.length, url: base + '/file/' + file };
      add(name, out, data.length, file); files.set(file, { data, expires: out.expires });
      return json(200, out);
    } catch (e) {
      if (!e.status) console.error(e);
      if (!res.headersSent) json(e.status || 500, { ok: false, error: e.status ? e.message : 'Ошибка сервера' }); else res.end();
    }
  };
}

export function serve({ origins, port, host = '0.0.0.0', trustProxy = false }) {
  const handle = createRooms({ origins });
  const server = http.createServer((req, res) => {
    const forwarded = trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '';
    const base = (trustProxy ? 'https' : 'http') + '://' + req.headers.host;
    handle(req, res, { ip: forwarded || req.socket.remoteAddress || 'unknown', base });
  });
  return new Promise(ok => server.listen(port, host, () => ok(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 8788;
  await serve({ origins: process.env.ALLOWED_ORIGINS, port, trustProxy: process.env.TRUST_PROXY === '1' });
  console.log('Apron rooms: порт ' + port);
}
