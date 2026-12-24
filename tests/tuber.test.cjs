'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../potato/tuber.js');

function photo(w, h, inside, fg = [150, 115, 60], bg = [215, 218, 222]) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = inside(x, y) ? fg : bg, i = (y * w + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; }
  return d;
}
const oval = (cx, cy, a, b) => (x, y) => ((x - cx) / a) ** 2 + ((y - cy) / b) ** 2 < 1;

test('tuber on a sheet is cut out onto black and scaled to the model size', () => {
  const r = T.cutout(photo(400, 300, oval(200, 150, 90, 60)), 400, 300);
  assert.equal(r.ok, true);
  assert.equal(r.data.length, 448 * 448 * 3);
  const at = (x, y) => Array.from(r.data.slice((y * 448 + x) * 3, (y * 448 + x) * 3 + 3));
  assert.deepEqual(at(0, 0), [0, 0, 0]);
  assert.deepEqual(at(224, 224), [150, 115, 60]);
});

test('empty sheet and tiny tuber ask for another photo', () => {
  assert.equal(T.cutout(photo(300, 300, () => false), 300, 300).ok, false);
  assert.equal(T.cutout(photo(600, 600, oval(300, 300, 30, 30)), 600, 600).ok, false);
});

test('three answers; tuning needs 40 healthy tubers', () => {
  const lim = T.limits([]);
  assert.deepEqual([0.1, 0.5, 0.9].map(p => T.verdict(p, lim)), ['clear', 'unsure', 'rot']);
  assert.equal(T.limits(Array(39).fill(0.1)).tuned, false);
  const tuned = T.limits(Array(40).fill(0.1));
  assert.equal(tuned.tuned, true);
  assert.equal(tuned.high, 0.5);
});

test('variety on which healthy tubers look rotten switches the hint off', () => {
  const lim = T.limits(Array(40).fill(0).map((_, i) => i / 40));
  assert.equal(lim.reliable, false);
  assert.equal(T.verdict(0.99, lim), 'unsure');
});

test('the model sees two blurred copies: flat skin keeps its colour, fine grain fades', () => {
  const flat = T.cutout(photo(400, 300, oval(200, 150, 90, 60)), 400, 300).data, grain = Float32Array.from(flat);
  for (let y = 200; y < 248; y++) for (let x = 200; x < 248; x++) for (let c = 0; c < 3; c++) grain[(y * 448 + x) * 3 + c] += (x + y) % 2 ? 30 : -30;
  const [a, b] = T.views(flat), at = (d) => d[(224 * 448 + 224) * 3];
  assert.deepEqual([at(a), at(b), a[0]], [150, 150, 0]);
  T.views(grain).forEach(d => assert.ok(Math.abs(at(d) - 150) <= 3));
});

test('two tubers, a tuber cut off by the frame and a red apple are not judged', () => {
  const one = oval(200, 150, 80, 55), two = oval(420, 150, 70, 50), ask = (w, inside, fg) => T.cutout(photo(w, 300, inside, fg), w, 300);
  assert.equal(ask(400, one).ok, true);
  assert.match(ask(520, (x, y) => one(x, y) || two(x, y)).issue, /не один предмет/);
  assert.match(ask(400, oval(200, 40, 80, 60)).issue, /обрезан краем|не помещается в кадр/);
  assert.match(ask(400, one, [200, 40, 30]).issue, /Не похоже на картофель/);
  assert.match(ask(400, one, [235, 200, 20]).issue, /Не похоже на картофель/);
});

test('the table around the sheet is not taken for a second tuber', () => {
  const tuber = oval(200, 150, 80, 55), d = photo(400, 300, tuber);
  for (let y = 0; y < 300; y++) for (let x = 370; x < 400; x++) { const i = (y * 400 + x) * 4; d[i] = 90; d[i + 1] = 60; d[i + 2] = 40; }
  assert.equal(T.cutout(d, 400, 300).ok, true);
});

test('the second look covers the end that the first outline trims, but not the shadow', () => {
  const wide = a => { let x0 = 448, x1 = 0; for (let i = 0; i < a.length; i += 3) if (a[i] + a[i + 1] + a[i + 2] > 0) { const x = i / 3 % 448; x0 = Math.min(x0, x); x1 = Math.max(x1, x); } return x1 - x0; };
  const tall = a => { let y0 = 448, y1 = 0; for (let i = 0; i < a.length; i += 3) if (a[i] + a[i + 1] + a[i + 2] > 0) { const y = Math.floor(i / 3 / 448); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return y1 - y0; };
  // A long tuber with a paler far end: there the first outline is reluctant. Real proportions are 165 to 60.
  const long = oval(200, 150, 165, 60), p = photo(400, 300, long), ratio = a => wide(a) / tall(a);
  for (let y = 0; y < 300; y++) for (let x = 290; x < 400; x++) if (long(x, y)) { const i = (y * 400 + x) * 4; p[i] = 172; p[i + 1] = 148; p[i + 2] = 108; }
  const r = T.cutout(p, 400, 300);
  assert.equal(r.ok, true);
  assert.ok(ratio(r.data) < 2.6, 'first ' + ratio(r.data));
  assert.ok(ratio(r.wide) > 2.65, 'second ' + ratio(r.wide));
  const tuber = oval(200, 150, 110, 60), d = photo(400, 300, tuber);
  for (let y = 0; y < 300; y++) for (let x = 0; x < 400; x++) if (oval(215, 185, 110, 45)(x, y) && !tuber(x, y)) { const i = (y * 400 + x) * 4; d[i] = 150; d[i + 1] = 152; d[i + 2] = 155; }
  const s = T.cutout(d, 400, 300);
  assert.equal(s.ok, true);
  assert.ok(!s.wide || tall(s.wide) / wide(s.wide) < 0.6, 'shadow taken');
});

test('a clean first look and a suspicious second one mean a manual check, never rot', () => {
  const lim = T.limits([]);
  assert.equal(T.verdict(T.settle(0.1, 0.2), lim), 'clear');
  assert.equal(T.verdict(T.settle(0.1, 0.5), lim), 'unsure');
  assert.equal(T.verdict(T.settle(0, 0.99), lim), 'unsure');
  assert.notEqual(T.settle(0.1, 0.99), T.settle(0.11, 0.99));
});

test('an object unlike a potato is refused, but a rot answer is dropped only on a much stronger signal', () => {
  assert.deepEqual([[0.1, 1.9], [0.1, 2.1], [0.6, 2.1], [0.95, 5], [0.95, 6.1]].map(([p, other]) => T.alien(p, other)), [false, true, true, false, true]);
});

test('the model file the app asks for is in the repository and answers both questions', () => {
  const fs = require('node:fs'), path = require('node:path'), dir = path.join(__dirname, '../potato');
  const name = fs.readFileSync(path.join(dir, 'tuber.js'), 'utf8').match(/model: '([^']+)'/)[1], model = fs.readFileSync(path.join(dir, 'tuber', name));
  // A protobuf string is tag, length, text. "other" is the potato-or-not answer the app reads.
  ['photo', 'other'].forEach(word => assert.ok(model.includes(Buffer.from([10, word.length, ...Buffer.from(word)])), word));
});
