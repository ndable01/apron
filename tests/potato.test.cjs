'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('../potato/calc.js');

function seq(values) { let i = 0; return () => values[i++ % values.length]; }
function state(points, extra = {}) {
  const batch = { profile: 'magnit', pallets: 20, tempC: 5, tempSrc: 'sensor', ...extra.batch };
  const s = Calc.emptyState(batch, seq([0.1, 0.5, 0.9, 0.3]));
  points.forEach((p, i) => { const n = s.plan[i]; s.points[n.n] = { tubers: 25, hasPhoto: true, fresh: true, kgSrc: 'sensor', model: { d: 0, n: 0, ok: true, l: n.p, q: [] }, ...p }; });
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

test('good figures without proof stay yellow', () => {
  const pts = Array.from({ length: 10 }, () => ({ kg: 4.5 }));
  assert.equal(Calc.evaluate(state(pts)).light, 'green');
  for (const gap of [{ kgSrc: 'manual' }, { hasPhoto: false }, { model: null }, { fresh: false }, { dup: true }]) {
    const s = state(pts); Object.assign(s.points[s.plan[0].n], gap);
    const r = Calc.evaluate(s);
    assert.deepEqual([r.light, r.quality, r.proof.proved, r.proof.word], ['yellow', 'green', 9, 1], JSON.stringify(gap));
  }
  assert.equal(Calc.evaluate(state(pts, { batch: { tempSrc: 'manual' } })).light, 'yellow');
  assert.equal(Calc.evaluate(state(pts, { slice: { cut: 50, defect: 0, nonstd: 0 } })).light, 'yellow');
});

test('the model saw more than the supplier declared: a doubt, never green', () => {
  const s = state(Array.from({ length: 10 }, () => ({ kg: 4.5 })));
  s.points[s.plan[2].n].model.d = 2;
  const r = Calc.evaluate(s);
  assert.equal(r.light, 'yellow');
  assert.equal(r.proof.doubt, 1);
  assert.match(r.proof.points[2].gaps[0], /модель видит брак: 2/);
  s.points[s.plan[3].n].model.q = ['frozen'];
  assert.ok(Calc.evaluate(s).flags.some(f => /подмороженные/.test(f.text) && !f.red));
});

test('unproved figures never soften a red light', () => {
  const s = state(Array.from({ length: 10 }, () => ({ kg: 5, defectKg: 1, defectCount: 5, kgSrc: 'manual' })));
  assert.equal(Calc.evaluate(s).light, 'red');
});

test('one cut tuber is a sign, not a share of the truck', () => {
  const pts = Array.from({ length: 10 }, () => ({ kg: 4.5 })), ok = { hasPhoto: true, fresh: true };
  const cut = (defect, model) => Calc.evaluate(state(pts, { slice: { cut: 1, defect, nonstd: 0, ...ok, model: { d: model, n: 0, ok: true, l: null, q: [] } } }));
  const clean = cut(0, 0);
  assert.deepEqual([clean.light, clean.complete, clean.shares.defect], ['green', true, 0]);
  const bad = cut(1, 1);
  assert.deepEqual([bad.light, bad.shares.defect], ['yellow', 0]);
  assert.match(bad.reason, /на срезе брак/);
  assert.equal(cut(1, 2).proof.slice.state, 'proved');   // two halves of the same tuber
  assert.equal(cut(0, 1).proof.slice.state, 'doubt');
});

test('a stop factor gives its reason even before anything is weighed', () => {
  const r = Calc.evaluate(state([], { flags: { moth: true, bacterial: false, frozen: false } }));
  assert.equal(r.light, 'red'); assert.equal(r.shares, null); assert.match(r.reason, /моль/);
});

test('a tray from another pallet is not a counted point', () => {
  assert.equal(Calc.pointCounted({ kg: 4.5, labelPallet: 7 }, 3), false);
  assert.equal(Calc.pointCounted({ kg: 4.5, labelPallet: 3 }, 3), true);
  assert.equal(Calc.pointCounted({ kg: 0 }, 3), false);
});

test('the demo story: point 10 turns the example red by weighing', () => {
  const s = Calc.example(), last = s.plan[9];
  assert.deepEqual([Calc.evaluate(s).light, Calc.evaluate(s).shares.defect], ['yellow', 2.9]);
  s.points[last.n] = { kg: 4.5, tubers: 25, defectKg: 0.8, defectCount: 5, kgSrc: 'manual' };
  const r = Calc.evaluate(s);
  assert.deepEqual([r.light, r.shares.defect, r.done, r.complete], ['red', 4.4, 10, true]);
});

test('shooting conditions: a tray photo without a ruler or with a wrong count is not full proof', () => {
  const shot = { layout: 'one_layer', whole: 25, cropped: 0, declared: 25, ruler: true, card: true };
  const bad = s => Calc.shotChecks({ ...shot, ...s }).filter(c => !c.ok).map(c => c.key);
  assert.deepEqual(bad({}), []);
  assert.deepEqual(bad({ ruler: false }), ['ruler']);
  assert.deepEqual(bad({ whole: 21, card: false }), ['card', 'count']);
  // One tuber off may be the model's own mistake: the person is asked to recount, nothing turns red.
  assert.deepEqual(bad({ whole: 24 }), []);
  assert.match(Calc.shotChecks({ ...shot, whole: 24 }).at(-1).text, /насчитала 24, указано 25/);
  // In a pile the count means nothing, so only the pile is reported.
  assert.deepEqual(bad({ layout: 'pile', whole: 33 }), ['layout']);
  assert.deepEqual(bad({ cropped: 5, whole: 20 }), ['frame']);
  assert.deepEqual(Calc.shotChecks({ ...shot, layout: null }), []);
  const model = s => ({ photo_ok: true, defect: 0, nonstd: 0, pallet_label: 3, quarantine: {}, shot: { ...shot, ...s } });
  const pt = m => ({ kg: 4.5, tubers: 25, photo: 'x', fresh: true, kgSrc: 'sensor', model: m });
  assert.equal(Calc.pointProof(pt(model({})), 3).state, 'proved');
  assert.deepEqual(Calc.pointProof(pt(model({ ruler: false })), 3), { state: 'word', gaps: ['на фото нет линейки'] });
  // The short form sent to the distribution centre keeps the same verdict.
  assert.deepEqual(Calc.pointProof(pt({ d: 0, n: 0, ok: true, l: 3, q: [], miss: ['ruler'] }), 3).gaps, ['на фото нет линейки']);
  assert.equal(Calc.pointProof(pt({ d: 0, n: 0, ok: true, l: 3, q: [] }), 3).state, 'proved');
});

test('the model is a floor: the supplier may add defects, never take them away', () => {
  const m = { defect: 2, nonstd: 1 };
  assert.equal(Calc.sawMore(m, 2, 1), false);
  assert.equal(Calc.sawMore(m, 3, 0), false);   // a worse class for the same tubers is allowed
  assert.equal(Calc.sawMore(m, 0, 3), true);
  assert.equal(Calc.sawMore(m, 2, 0), true);
  assert.equal(Calc.sawMore(null, 0, 0), false);
});

test('a replaced photo does not erase what the model saw before', () => {
  const s = state(Array.from({ length: 10 }, () => ({ kg: 4.5 })));
  assert.equal(Calc.evaluate(s).light, 'green');
  s.points[s.plan[4].n].was = { defect: 2, nonstd: 0 };
  const r = Calc.evaluate(s);
  assert.deepEqual([r.light, r.proof.doubt], ['yellow', 1]);
  assert.match(r.proof.points[4].gaps[0], /фото заменили: на прежнем модель видела брак: 2/);
  const sl = state([{ kg: 4.5 }], { slice: { cut: 1, defect: 0, nonstd: 0, hasPhoto: true, fresh: true, was: { defect: 1, nonstd: 0 }, model: { d: 0, n: 0, ok: true, l: null, q: [] } } });
  assert.equal(Calc.evaluate(sl).proof.slice.state, 'doubt');
});

test('every figure of the example is backed by a photo and a device', () => {
  const r = Calc.evaluate(Calc.example());
  assert.deepEqual([r.proof.proved, r.proof.doubt, r.proof.word], [9, 0, 0]);
});
