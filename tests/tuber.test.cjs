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
