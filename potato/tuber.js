// Apron, potato: one tuber on a plain sheet. Cut it out, ask the local model about rot, give a hint.
// The model runs in the browser (onnxruntime-web, MIT); the photo does not leave the device.
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PotatoTuber = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  var SIZE = 448, WORK = 256, ROT = 1;
  // Below LOW: no suspicion. From HIGH: looks like rot. Between: not sure. See eval/potato_tuber_app.py.
  var LOW = 0.4, HIGH = 0.8, SAMPLE = 40, UNRELIABLE = 0.9;

  // Area average for shrinking, bilinear for enlarging: the same resampling as in training.
  function resize(src, w, h, ch, W, H) {
    var out = new Float32Array(W * H * ch), sx = w / W, sy = h / H, x, y, c;
    function axis(n, N, s) {
      var list = [];
      for (var i = 0; i < N; i++) {
        var idx = [], wt = [];
        if (s > 1) {
          var a = i * s, b = Math.min(n, a + s);
          for (var k = Math.floor(a); k < Math.ceil(b - 1e-9); k++) { var part = Math.min(b, k + 1) - Math.max(a, k); if (part > 0) { idx.push(k); wt.push(part / (b - a)); } }
        } else {
          var f = (i + 0.5) * s - 0.5, lo = Math.floor(f), t = f - lo;
          idx = [Math.max(0, Math.min(n - 1, lo)), Math.max(0, Math.min(n - 1, lo + 1))]; wt = [1 - t, t];
        }
        list.push([idx, wt]);
      }
      return list;
    }
    var ax = axis(w, W, sx), ay = axis(h, H, sy), tmp = new Float32Array(W * h * ch);
    for (y = 0; y < h; y++) for (x = 0; x < W; x++) for (c = 0; c < ch; c++) {
      var v = 0, p = ax[x]; for (var i = 0; i < p[0].length; i++) v += src[(y * w + p[0][i]) * ch + c] * p[1][i];
      tmp[(y * W + x) * ch + c] = v;
    }
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) for (c = 0; c < ch; c++) {
      var u = 0, q = ay[y]; for (var j = 0; j < q[0].length; j++) u += tmp[(q[0][j] * W + x) * ch + c] * q[1][j];
      out[(y * W + x) * ch + c] = u;
    }
    return out;
  }
  function lab(r, g, b) {
    function lin(v) { v /= 255; return v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92; }
    function f(t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; }
    r = lin(r); g = lin(g); b = lin(b);
    var X = f((0.412453 * r + 0.35758 * g + 0.180423 * b) / 0.950456), Y = f(0.212671 * r + 0.71516 * g + 0.072169 * b), Z = f((0.019334 * r + 0.119193 * g + 0.950227 * b) / 1.088754);
    return [(116 * Y - 16) * 2.55, 500 * (X - Y) + 128, 200 * (Y - Z) + 128];
  }
  function median(list) { list.sort(function (a, b) { return a - b; }); return list[list.length >> 1]; }
  function otsu(score, max) {
    var hist = new Float64Array(256), n = score.length, sum = 0, i;
    for (i = 0; i < n; i++) { var b = Math.min(255, Math.round(score[i] / max * 255)); hist[b]++; sum += b; }
    var w = 0, s = 0, best = -1, at = 0;
    for (i = 0; i < 256; i++) {
      w += hist[i]; s += i * hist[i]; if (!w || w === n) continue;
      var d = s / w - (sum - s) / (n - w), v = w * (n - w) * d * d; if (v > best) { best = v; at = i; }
    }
    return at / 255 * max;
  }
  // Erosion or dilation with a disc of radius 3.
  function morph(m, w, h, grow) {
    var out = new Uint8Array(m.length), R = 3;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var v = grow ? 0 : 1;
      for (var dy = -R; dy <= R && v !== (grow ? 1 : 0); dy++) for (var dx = -R; dx <= R; dx++) {
        if (dx * dx + dy * dy > 10) continue;
        var X = x + dx, Y = y + dy, q = X >= 0 && Y >= 0 && X < w && Y < h ? m[Y * w + X] : 0;
        if (grow ? q : !q) { v = grow ? 1 : 0; break; }
      }
      out[y * w + x] = v;
    }
    return out;
  }
  function flood(m, w, h, start, want, mark, id) {
    var stack = [start], n = 0, sx = 0, sy = 0; mark[start] = id;
    while (stack.length) {
      var i = stack.pop(), x = i % w, y = (i - x) / w; n++; sx += x; sy += y;
      if (x > 0 && !mark[i - 1] && m[i - 1] === want) { mark[i - 1] = id; stack.push(i - 1); }
      if (x < w - 1 && !mark[i + 1] && m[i + 1] === want) { mark[i + 1] = id; stack.push(i + 1); }
      if (y > 0 && !mark[i - w] && m[i - w] === want) { mark[i - w] = id; stack.push(i - w); }
      if (y < h - 1 && !mark[i + w] && m[i + w] === want) { mark[i + w] = id; stack.push(i + w); }
    }
    return { n: n, x: sx / n, y: sy / n };
  }
  function hull(points) {
    points.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    function half(list) { var o = []; list.forEach(function (p) { while (o.length > 1) { var a = o[o.length - 2], b = o[o.length - 1]; if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break; o.pop(); } o.push(p); }); o.pop(); return o; }
    return half(points).concat(half(points.slice().reverse()));
  }

  // SECOND: a loose object this large, against the tuber, is a second tuber. CUT: length of the outline lying on the frame,
  // against the tuber's size. WIDE: an outline that grows more than this has merged with the table or the background.
  // OTHER: above this the model's second answer says the object is not a potato at all (see eval/potato_gate.py).
  // A badly rotten tuber looks little like a potato too, so an answer "rot" gives way only to a much stronger signal, OTHER_ROT.
  var SECOND = 0.35, CUT = 0.5, WIDE = 2.5, OTHER = 2, OTHER_ROT = 6, NOT_POTATO = 'Не похоже на картофель. Снимите один клубень на белом листе.';
  // Colours no potato skin has: strong red (apple, tomato) or very strong yellow (lemon). c is Lab, 8 bit scale.
  function vivid(c) { var a = c[1] - 128, b = c[2] - 128, v = Math.hypot(a, b); return v > 60 || v > 50 && b < 1.2 * a; }
  // rgba: Uint8ClampedArray of the photo. Returns the model input or the reason to take the photo again.
  // wide: the same tuber with everything the first outline trimmed, for a second look (see check).
  function cutout(rgba, W, H) {
    var rgb = new Float32Array(W * H * 3), i, k, x, y;
    for (i = 0; i < W * H; i++) { rgb[i * 3] = rgba[i * 4]; rgb[i * 3 + 1] = rgba[i * 4 + 1]; rgb[i * 3 + 2] = rgba[i * 4 + 2]; }
    var s = WORK / Math.max(W, H), w = Math.max(8, Math.round(W * s)), h = Math.max(8, Math.round(H * s)), sm = resize(rgb, W, H, 3, w, h), L = new Float32Array(w * h * 3);
    for (i = 0; i < w * h; i++) { var c = lab(sm[i * 3], sm[i * 3 + 1], sm[i * 3 + 2]); L[i * 3] = c[0]; L[i * 3 + 1] = c[1]; L[i * 3 + 2] = c[2]; }
    var b = Math.max(4, Math.floor(0.05 * Math.min(w, h))), edge = [[], [], []];
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) if (x < b || y < b || x >= w - b || y >= h - b) for (k = 0; k < 3; k++) edge[k].push(L[(y * w + x) * 3 + k]);
    var med = edge.map(median), sd = edge.map(function (e, n) { return e.reduce(function (a, v) { return a + Math.abs(v - med[n]); }, 0) / e.length + 3; });
    var score = new Float32Array(w * h), raw = new Float32Array(w * h), max = 1e-6;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      i = y * w + x;
      var d0 = (L[i * 3] - med[0]) / sd[0], d1 = (L[i * 3 + 1] - med[1]) / sd[1], d2 = (L[i * 3 + 2] - med[2]) / sd[2];
      var r = Math.hypot((x - w / 2) / (w / 2), (y - h / 2) / (h / 2));
      raw[i] = Math.sqrt(0.35 * d0 * d0 + d1 * d1 + d2 * d2); score[i] = raw[i] * Math.max(0, Math.min(1, 1.3 - r)); if (score[i] > max) max = score[i];
    }
    var t = otsu(score, max), m = new Uint8Array(w * h);
    for (i = 0; i < w * h; i++) m[i] = score[i] > t ? 1 : 0;
    m = morph(morph(m, w, h, false), w, h, true);
    var mark = new Int32Array(w * h), best = null, id = 0;
    for (i = 0; i < w * h; i++) if (m[i] && !mark[i]) {
      var part = flood(m, w, h, i, 1, mark, ++id); part.id = id; part.rank = part.n * (1.5 - Math.hypot((part.x - w / 2) / w, (part.y - h / 2) / h));
      if (!best || part.rank > best.rank) best = part;
    }
    if (!best) return { ok: false, issue: 'Клубень не виден. Положите его на чистый лист бумаги.' };
    var f = new Uint8Array(w * h), tone = [[], [], []];
    for (i = 0; i < w * h; i++) if (mark[i] === best.id) { f[i] = 1; for (k = 0; k < 3; k++) tone[k].push(L[i * 3 + k]); }
    var skin = tone.map(median), shift = Math.hypot(skin[1] - med[1], skin[2] - med[2]), o = outline(f, w, h);
    if (o.share < 0.03) return { ok: false, issue: 'Клубень слишком мелкий на фото. Снимите ближе.' };
    if (o.share > 0.8 || o.touch > 0.15 * (w + h)) return { ok: false, issue: 'Клубень не помещается в кадр. Отойдите чуть дальше.' };
    if (vivid(skin)) return { ok: false, issue: NOT_POTATO };
    // The preference for the centre finds the tuber but trims its far end, sometimes together with the rot.
    // Look again without it: the whole object, and whatever else lies in the frame.
    var all = new Uint8Array(w * h), near = new Int32Array(w * h), things = [], own = null;
    for (i = 0; i < w * h; i++) all[i] = raw[i] > t ? 1 : 0;
    all = morph(morph(all, w, h, false), w, h, true);
    for (i = 0; i < w * h; i++) if (all[i] && !near[i]) { var thing = flood(all, w, h, i, 1, near, things.length + 1); thing.shared = 0; thing.sides = [0, 0, 0, 0]; things.push(thing); }
    for (i = 0; i < w * h; i++) if (f[i] && near[i]) things[near[i] - 1].shared++;
    things.forEach(function (q) { if (!own || q.shared > own.shared) own = q; });
    var side = function (n, at, step) { var seen = {}; for (var j = 0; j < 3; j++) seen[near[at + j * step]] = 1; for (var q in seen) if (+q) things[q - 1].sides[n]++; };
    for (x = 0; x < w; x++) { side(0, x, w); side(1, (h - 1) * w + x, -w); }
    for (y = 0; y < h; y++) { side(2, y * w, 1); side(3, y * w + w - 1, -1); }
    // Something that reaches two sides of the frame is the table around the sheet, not a tuber.
    if (things.some(function (q) { return q !== own && q.n > SECOND * best.n && q.sides.filter(Boolean).length < 2; })) return { ok: false, issue: 'На фото не один предмет. Оставьте один клубень на чистом листе.' };
    var wide = null;
    if (own && own.shared && own.n < WIDE * best.n) {
      if (own.sides.reduce(function (p, q) { return p + q; }, 0) > CUT * Math.sqrt(best.n)) return { ok: false, issue: 'Клубень обрезан краем кадра. Снимите его целиком, с запасом по краям.' };
      // Smooth pixels with the colour of the sheet are its shadow, the rest belongs to the tuber.
      var id2 = things.indexOf(own) + 1, more = new Uint8Array(w * h), grain = texture(L, w, h);
      for (i = 0; i < w * h; i++) more[i] = f[i] || near[i] === id2 && (Math.hypot(L[i * 3 + 1] - med[1], L[i * 3 + 2] - med[2]) > 0.5 * shift || grain[i] > 6) ? 1 : 0;
      more = morph(morph(more, w, h, false), w, h, true);
      for (i = 0; i < w * h; i++) if (f[i]) more[i] = 1;
      var mk = new Int32Array(w * h), start = f.indexOf(1); flood(more, w, h, start, 1, mk, 1);
      for (i = 0; i < w * h; i++) more[i] = mk[i];
      var o2 = outline(more, w, h); if (o2.area > 1.02 * o.area) wide = paint(more);
    }
    if (o.solid < 0.85) return { ok: false, issue: 'Не удалось отделить клубень от фона. Нужен один клубень на ровном листе, без тени и лишних предметов.' };
    return { ok: true, data: paint(f), wide: wide, share: o.share, solid: o.solid };

    // Full-size mask, crop, then 448x448 on black as in training.
    function paint(mask) {
      var F = resize(Float32Array.from(mask), w, h, 1, W, H), x0 = W, x1 = 0, y0 = H, y1 = 0, x, y, k;
      for (y = 0; y < H; y++) for (x = 0; x < W; x++) if (F[y * W + x] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      var cw = x1 - x0 + 1, ch = y1 - y0 + 1, crop = new Float32Array(cw * ch * 3);
      for (y = 0; y < ch; y++) for (x = 0; x < cw; x++) if (F[(y + y0) * W + x + x0] > 0.5) for (k = 0; k < 3; k++) crop[(y * cw + x) * 3 + k] = rgb[((y + y0) * W + x + x0) * 3 + k];
      var z = (SIZE - 16) / Math.max(cw, ch), nw = Math.round(cw * z), nh = Math.round(ch * z), small = resize(crop, cw, ch, 3, nw, nh);
      var data = new Float32Array(SIZE * SIZE * 3), ox = (SIZE - nw) >> 1, oy = (SIZE - nh) >> 1;
      for (y = 0; y < nh; y++) for (x = 0; x < nw; x++) for (k = 0; k < 3; k++) data[((y + oy) * SIZE + x + ox) * 3 + k] = Math.round(small[(y * nw + x) * 3 + k]);
      return data;
    }
  }
  // Fills the holes in the mask (dark rot spots may look like background) and measures it.
  function outline(f, w, h) {
    var out = new Int32Array(w * h), pts = [], touch = 0, area = 0, x, y, i;
    for (x = 0; x < w; x++) [x, (h - 1) * w + x].forEach(function (q) { if (!f[q] && !out[q]) flood(f, w, h, q, 0, out, 1); });
    for (y = 0; y < h; y++) [y * w, y * w + w - 1].forEach(function (q) { if (!f[q] && !out[q]) flood(f, w, h, q, 0, out, 1); });
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      i = y * w + x; f[i] = out[i] ? 0 : 1; if (!f[i]) continue;
      area++; pts.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]); if (x < 2 || y < 2 || x > w - 3 || y > h - 3) touch++;
    }
    var H2 = hull(pts), ha = 0; for (i = 0; i < H2.length; i++) { var p = H2[i], q2 = H2[(i + 1) % H2.length]; ha += p[0] * q2[1] - q2[0] * p[1]; }
    return { area: area, share: area / (w * h), solid: area / Math.max(1, Math.abs(ha) / 2), touch: touch };
  }
  // Local contrast of lightness: how far a pixel strays from its 5x5 neighbourhood, averaged over that neighbourhood.
  function texture(L, w, h) {
    function mean(v) {
      var o = new Float32Array(w * h);
      for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
        var u = 0, n = 0; for (var Y = Math.max(0, y - 2); Y <= Math.min(h - 1, y + 2); Y++) for (var X = Math.max(0, x - 2); X <= Math.min(w - 1, x + 2); X++) { u += v[Y * w + X]; n++; }
        o[y * w + x] = u / n;
      }
      return o;
    }
    var g = new Float32Array(w * h), i; for (i = 0; i < w * h; i++) g[i] = L[i * 3];
    var m = mean(g); return mean(g.map(function (v, i) { return (v - m[i]) * (v - m[i]); })).map(Math.sqrt);
  }

  // Fine skin grain (netted skin, lenticels, camera sharpening) used to pass for rot, so the model sees
  // the tuber slightly blurred, twice, and the answers are averaged. See eval/potato_tuber_app.py.
  var BLUR = [0.8, 1.2];
  function blur(src, sigma) {
    var R = (Math.round(sigma * 6 + 1) | 1) >> 1, k = [], sum = 0, i, x, y, c, j;
    for (i = -R; i <= R; i++) { var g = Math.exp(-i * i / (2 * sigma * sigma)); k.push(g); sum += g; }
    k = k.map(function (v) { return v / sum; });
    var tmp = new Float32Array(src.length), out = new Float32Array(src.length);
    // The tuber sits at least 8 px from the border on black, so whatever lies outside counts as black.
    for (y = 0; y < SIZE; y++) for (x = 0; x < SIZE; x++) for (c = 0; c < 3; c++) {
      var v = 0; for (j = -R; j <= R; j++) if (x + j >= 0 && x + j < SIZE) v += src[(y * SIZE + x + j) * 3 + c] * k[j + R];
      tmp[(y * SIZE + x) * 3 + c] = v;
    }
    for (y = 0; y < SIZE; y++) for (x = 0; x < SIZE; x++) for (c = 0; c < 3; c++) {
      var u = 0; for (j = -R; j <= R; j++) if (y + j >= 0 && y + j < SIZE) u += tmp[((y + j) * SIZE + x) * 3 + c] * k[j + R];
      out[(y * SIZE + x) * 3 + c] = Math.round(u);
    }
    return out;
  }
  function views(data) { return BLUR.map(function (sigma) { return blur(data, sigma); }); }

  // healthy: model scores of tubers the supplier called healthy in this batch.
  // 95 % of them must stay below the "rot" line. If even healthy ones score high, the hint is useless for this variety.
  function limits(healthy) {
    var n = healthy ? healthy.length : 0;
    if (n < SAMPLE) return { low: LOW, high: HIGH, n: n, tuned: false, reliable: true };
    var s = healthy.slice().sort(function (a, b) { return a - b; }), q = s[Math.ceil(0.95 * n) - 1];
    var high = Math.max(0.5, q);
    return { low: Math.min(LOW, high), high: high, n: n, tuned: true, reliable: q < UNRELIABLE };
  }
  function verdict(p, lim) { return !lim.reliable ? 'unsure' : p > lim.high ? 'rot' : p >= lim.low ? 'unsure' : 'clear'; }

  // A clean answer stands only if the whole tuber looks clean too. Otherwise a person decides: the wider outline may
  // hold a shadow, so it never says "rot" on its own. The small term keeps scores of different photos apart.
  function settle(p, wide) { return wide < LOW ? p : Math.min(wide, HIGH - p / 100); }

  function alien(p, other) { return other > (p < HIGH ? OTHER : OTHER_ROT); }

  var session = null, STORE = 'apron-potato-model', FILES = { js: 'ort.wasm.min.js', mjs: 'ort-wasm-simd-threaded.mjs', wasm: 'ort-wasm-simd-threaded.wasm', model: 'tuber-v4h.onnx' };
  function script(src) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { no(new Error('load')); }; document.head.appendChild(s); }); }
  // One download that gives up when nothing arrives for 15 seconds, so a hung connection does not wait forever.
  async function pull(url) {
    var stop = new AbortController(), timer, parts = [], tick = function () { clearTimeout(timer); timer = setTimeout(function () { stop.abort(); }, 15000); };
    tick();
    try {
      var r = await fetch(url, { signal: stop.signal }), reader, step;
      if (!r.ok) throw new Error('load ' + r.status);
      reader = r.body.getReader();
      while (!(step = await reader.read()).done) { parts.push(step.value); tick(); }
      return await new Blob(parts).arrayBuffer();
    } finally { clearTimeout(timer); }
  }
  // Keeps the files on the device: after the first visit the check does not depend on the connection.
  async function file(url) {
    var store = null, kept, data;
    try { store = await caches.open(STORE); kept = await store.match(url); } catch (e) { store = null; }
    if (kept) return kept.arrayBuffer();
    for (var i = 0; ; i++) {
      try { data = await pull(url); break; } catch (e) { if (i === 2) throw e; await new Promise(function (ok) { setTimeout(ok, 700 * (i + 1)); }); }
    }
    if (store) try { await store.put(url, new Response(data)); } catch (e) { /* No room: the next visit downloads again. */ }
    return data;
  }
  async function tidy(urls) {
    try { var store = await caches.open(STORE), keys = await store.keys(); keys.forEach(function (k) { if (urls.indexOf(k.url) < 0) store.delete(k); }); } catch (e) { /* Nothing to tidy. */ }
  }
  function prepare() {
    if (session) return session;
    session = (async function () {
      var names = Object.keys(FILES), urls = names.map(function (k) { return new URL('tuber/' + FILES[k], document.baseURI).href; });
      // The engine cannot start twice, so it is given only complete files.
      var got = {}, list = await Promise.all(urls.map(file)); names.forEach(function (k, i) { got[k] = list[i]; });
      var link = function (data) { return URL.createObjectURL(new Blob([data], { type: 'text/javascript' })); };
      if (!window.ort) await script(link(got.js));
      // GitHub Pages sends no isolation headers, so threads are unavailable there.
      window.ort.env.wasm.numThreads = 1; window.ort.env.wasm.wasmBinary = got.wasm; window.ort.env.wasm.wasmPaths = { mjs: link(got.mjs) };
      var ready = await window.ort.InferenceSession.create(new Uint8Array(got.model), { executionProviders: ['wasm'] });
      tidy(urls);
      return ready;
    })();
    session.catch(function () { session = null; });
    return session;
  }
  async function check(canvas) {
    var img = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height), c = cutout(img.data, canvas.width, canvas.height);
    if (!c.ok) return c;
    var s = await prepare();
    async function ask(data) {
      var list = views(data), rot = 0, other = 0;
      for (var i = 0; i < list.length; i++) {
        var out = await s.run({ photo: new window.ort.Tensor('float32', list[i], [1, SIZE, SIZE, 3]) });
        rot += out.p.data[ROT] / list.length; other += out.other.data[0] / list.length;
      }
      return { rot: rot, other: other };
    }
    var first = await ask(c.data), p = first.rot;
    if (alien(p, first.other)) return { ok: false, issue: NOT_POTATO };
    return { ok: true, p: p < LOW && c.wide ? settle(p, (await ask(c.wide)).rot) : p, data: c.data };
  }
  return { SIZE: SIZE, SAMPLE: SAMPLE, LOW: LOW, HIGH: HIGH, cutout: cutout, views: views, limits: limits, verdict: verdict, settle: settle, alien: alien, prepare: prepare, check: check };
});
