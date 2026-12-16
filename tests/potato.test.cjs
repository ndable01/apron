'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('../potato/calc.js');

function seq(values) { let i = 0; return () => values[i++ % values.length]; }
function state(points, extra = {}) {
  const batch = { profile: 'magnit', pallets: 20, tempC: 5, ...extra.batch };
  const s = Calc.emptyState(batch, seq([0.1, 0.5, 0.9, 0.3]));
  points.forEach((p, i) => { s.points[s.plan[i].n] = { tubers: 25, manual: false, ...p }; });
  if (extra.slice) s.slice = { types: [], ...extra.slice };
  if (extra.flags) s.flags = extra.flags;
  return s;
}

test('plan: ten points on distinct pallets when there are enough', () => {
  const plan = Calc.makePlan(20, Math.random);
  assert.equal(plan.length, 10);
  assert.equal(new Set(plan.map(p => p.p)).size, 10);
  assert.ok(plan.every(p => p.p >= 1 && p.p <= 20 && Calc.LEVELS.includes(p.level)));
  const small = Calc.makePlan(4, Math.random);
  assert.equal(small.length, 10);
  assert.ok(small.every(p => p.p >= 1 && p.p <= 4));
});

test('shares are by mass, not by count', () => {
  // 10 points of 5 kg; 1 kg of defects is 2 %, even though it is 1 tuber of 250.
  const s = state(Array.from({ length: 10 }, (_, i) => ({ kg: 5, defectKg: i === 0 ? 1 : 0, defectCount: i === 0 ? 1 : 0 })));
  const r = Calc.evaluate(s);
  assert.equal(r.shares.defect, 2);
  assert.equal(r.lights.defect, 'green');
});

test('traffic light takes the worst column and slice carries over', () => {
  const pts = Array.from({ length: 10 }, () => ({ kg: 4.5 }));
  const s = state(pts, { slice: { cut: 50, defect: 2, nonstd: 0 } });
  const r = Calc.evaluate(s);
  assert.equal(r.shares.defect, 4);          // 0 % outside, 4 % of cut tubers inside
  assert.equal(r.light, 'yellow');
  s.points[s.plan[0].n].offsizeKg = 4.5;     // 10 % offsize
  assert.equal(Calc.evaluate(s).light, 'yellow');
  s.points[s.plan[1].n].offsizeKg = 1;
  assert.equal(Calc.evaluate(s).light, 'red');
});

test('automatic red: moth, frozen, temperature outside the corridor', () => {
  const pts = Array.from({ length: 10 }, () => ({ kg: 4.5 }));
  assert.equal(Calc.evaluate(state(pts, { flags: { moth: true } })).light, 'red');
  assert.equal(Calc.evaluate(state(pts, { flags: { frozen: true } })).light, 'red');
  assert.equal(Calc.evaluate(state(pts, { batch: { tempC: 12 } })).light, 'red');
  assert.equal(Calc.evaluate(state(pts, { batch: { tempC: 8 } })).light, 'green');
});

test('GOST profile: one combined limit, no yellow', () => {
  const pts = Array.from({ length: 10 }, (_, i) => ({ kg: 5, defectKg: i < 2 ? 1 : 0, nonstdKg: i === 2 ? 1.5 : 0 }));
  const r = Calc.evaluate(state(pts, { batch: { profile: 'gost' } }));
  assert.equal(r.shares.defect + r.shares.nonstd, 7);
  assert.equal(r.light, 'red');
});

test('wrong pallet is flagged, uncertainty is reported', () => {
  const pts = Array.from({ length: 10 }, () => ({ kg: 4.5 }));
  const s = state(pts);
  s.points[s.plan[0].n].labelPallet = s.plan[0].p + 1;
  const r = Calc.evaluate(s);
  assert.ok(r.flags.some(f => /вместо/.test(f.text)));
  assert.equal(r.done, 9);
  assert.ok(r.above >= 0 && r.above < 0.05);
  assert.equal(Calc.readPallet('Паллета 12, точка 3'), 12);
  assert.equal(Calc.readPallet(''), null);
});

test('example batch: yellow because of the slice, one point left', () => {
  const s = Calc.example(seq([0.2, 0.7, 0.4]));
  const r = Calc.evaluate(s);
  assert.equal(r.done, 9);
  assert.equal(r.complete, false);
  assert.equal(r.light, 'yellow');
  assert.match(r.reason, /брак 2,9 %/);
});
