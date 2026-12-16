// Apron, potato: network profiles, sampling plan and the batch verdict by mass.
// Pure functions, no DOM: the page and node tests share this file.
(function (root, factory) {
  'use strict';
  var api = factory(root.ApronCore || (typeof require === 'function' ? require('../assets/core.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PotatoCalc = api;
})(typeof window !== 'undefined' ? window : globalThis, function (Core) {
  'use strict';

  // Every number says where it comes from: the chain's specification or a working assumption of the team.
  var PROFILES = {
    magnit: {
      id: 'magnit', name: 'Магнит',
      caliber: { round: [55, 80], long: [50, 70], source: 'spec' },
      lights: {
        defect: { green: 2, yellow: 4, source: 'assumption' },
        nonstd: { green: 6, yellow: 10, source: 'assumption' },
        offsize: { green: 5, yellow: 10, source: 'spec' }
      },
      temperature: [0, 10], tempSource: 'spec',
      varieties: 'белые и жёлтые'
    },
    gost: {
      id: 'gost', name: 'ГОСТ 7176-2017, поздний',
      caliber: { round: [35, 80], long: [30, 75], source: 'spec' },
      // GOST has one limit for all non-conforming tubers: no yellow zone.
      lights: {
        defect: { green: 6, yellow: 6, source: 'spec' },
        nonstd: { green: 6, yellow: 6, source: 'spec' },
        offsize: { green: 10, yellow: 10, source: 'spec' }
      },
      combined: 6,
      temperature: null, tempSource: null,
      varieties: 'любые'
    }
  };
  var SAMPLE = { points: 10, perPoint: 25, slice: 50 };
  var LEVELS = ['верх', 'середина', 'низ'];
  var TYPES = ['парша', 'гниль', 'позеленение', 'механика', 'ростки', 'проволочник', 'вмятины', 'увядание'];
  var SLICE_TYPES = ['синяк, пятно', 'пустота', 'сухая гниль', 'чёрное сердечко', 'стекловидность'];

  function round1(x) { return Math.round(x * 10) / 10; }
  function num(v) { return typeof v === 'number' && Number.isFinite(v) ? v : null; }

  // Ten points by default; distinct pallets while there are enough of them.
  function makePlan(pallets, random) {
    random = random || Math.random;
    var count = SAMPLE.points, list = [], pool = [];
    for (var i = 1; i <= pallets; i++) pool.push(i);
    for (var j = 0; j < count; j++) {
      if (!pool.length) for (var k = 1; k <= pallets; k++) pool.push(k);
      var p = pool.splice(Math.floor(random() * pool.length), 1)[0];
      list.push({ n: j + 1, p: p, level: LEVELS[Math.floor(random() * LEVELS.length)] });
    }
    return list;
  }

  function pointDone(pt) { return !!pt && num(pt.kg) !== null && pt.kg > 0; }

  function pointLevel(pt) {
    if (!pointDone(pt)) return 'empty';
    if ((pt.defectCount || 0) > 0 || (pt.defectKg || 0) > 0) return 'defect';
    if ((pt.nonstdCount || 0) > 0 || (pt.nonstdKg || 0) > 0 || (pt.offsizeKg || 0) > 0) return 'nonstd';
    return 'clean';
  }

  function lightOf(value, rule) {
    if (value === null) return null;
    if (value <= rule.green) return 'green';
    if (value <= rule.yellow) return 'yellow';
    return 'red';
  }
  var ORDER = { green: 0, yellow: 1, red: 2 };
  function worst(list) { return list.filter(Boolean).reduce(function (a, b) { return ORDER[b] > ORDER[a] ? b : a; }, 'green'); }

  // Batch result. External shares are by mass of the sample; slice shares by count of cut tubers,
  // carried over to the batch as the share of tubers that are fine outside but bad inside.
  function evaluate(s) {
    var profile = PROFILES[s.batch.profile] || PROFILES.magnit;
    var done = s.plan.filter(function (p) { var pt = s.points[p.n]; return pointDone(pt) && !(pt.labelPallet && pt.labelPallet !== p.p); }).map(function (p) { return s.points[p.n]; });
    var kg = 0, defectKg = 0, nonstdKg = 0, offsizeKg = 0, tubers = 0, defectCount = 0, types = {};
    done.forEach(function (pt) {
      kg += pt.kg; defectKg += pt.defectKg || 0; nonstdKg += pt.nonstdKg || 0; offsizeKg += pt.offsizeKg || 0;
      tubers += pt.tubers || SAMPLE.perPoint; defectCount += pt.defectCount || 0;
      (pt.types || []).forEach(function (t) { types[t] = (types[t] || 0) + 1; });
    });
    var sl = s.slice || {}, cut = num(sl.cut) || 0;
    var sliceDefect = cut ? Math.min(cut, sl.defect || 0) / cut * 100 : null;
    var sliceNonstd = cut ? Math.min(cut, sl.nonstd || 0) / cut * 100 : null;
    (sl.types || []).forEach(function (t) { types[t] = (types[t] || 0) + 1; });
    var ext = kg ? { defect: defectKg / kg * 100, nonstd: nonstdKg / kg * 100, offsize: offsizeKg / kg * 100 } : null;
    function carry(outside, inside) { return inside === null ? outside : 100 * (1 - (1 - outside / 100) * (1 - inside / 100)); }
    var shares = ext ? { defect: round1(carry(ext.defect, sliceDefect)), nonstd: round1(carry(ext.nonstd, sliceNonstd)), offsize: round1(ext.offsize) } : null;

    var flags = [];
    var f = s.flags || {};
    if (f.moth) flags.push({ red: true, text: 'Картофельная моль: карантин, стоп всей партии' });
    if (f.bacterial) flags.push({ red: true, text: 'Мокрая или кольцевая бактериальная гниль больше 1 %' });
    if (f.frozen) flags.push({ red: true, text: 'Подмороженные клубни' });
    var t = num(s.batch.tempC);
    if (profile.temperature && t !== null && (t < profile.temperature[0] || t > profile.temperature[1])) flags.push({ red: true, text: 'Температура клубней ' + String(t).replace('.', ',') + ' °C вне коридора ' + profile.temperature[0] + '…+' + profile.temperature[1] + ' °C' });
    s.plan.forEach(function (p) {
      var pt = s.points[p.n];
      if (pt && pt.labelPallet && pt.labelPallet !== p.p) flags.push({ red: false, text: 'Точка ' + p.n + ': сняли паллету ' + pt.labelPallet + ' вместо ' + p.p + ', точка не засчитана' });
    });
    if (s.batch.sortedAt && sl.cutAt) {
      var hours = (Date.parse(sl.cutAt) - Date.parse(s.batch.sortedAt)) / 3600000;
      if (Number.isFinite(hours) && hours < 4) flags.push({ red: false, text: 'Срез сделан через ' + String(round1(Math.max(0, hours))).replace('.', ',') + ' ч после сортировки: синяки могли ещё не проявиться' });
    }
    if (done.length && done.every(function (pt) { return pt.manual; })) flags.push({ red: false, text: 'Все отметки поставлены поставщиком вручную, без модели' });

    var lights = shares ? {
      defect: lightOf(shares.defect, profile.lights.defect),
      nonstd: lightOf(shares.nonstd, profile.lights.nonstd),
      offsize: lightOf(shares.offsize, profile.lights.offsize)
    } : null;
    if (lights && profile.combined && shares.defect + shares.nonstd > profile.combined) lights.defect = 'red';
    var autoRed = flags.some(function (x) { return x.red; });
    var light = autoRed ? 'red' : lights ? worst([lights.defect, lights.nonstd, lights.offsize]) : null;
    var complete = done.length >= s.plan.length && cut >= SAMPLE.slice;

    // Uncertainty: chance that the batch defect share is above the red line, from tuber counts.
    // The share is by mass, so the count of "bad" tubers is taken from that share, not from the tally.
    var n = tubers + cut, above = null;
    if (n > 0 && shares && Core && Core.risk) above = Core.risk(Math.min(n, Math.round(shares.defect / 100 * n)), n, profile.lights.defect.yellow);

    var reason = null;
    if (light && shares) {
      var names = { defect: 'брак', nonstd: 'нестандарт', offsize: 'некалибр' };
      var bad = Object.keys(names).filter(function (key) { return lights[key] === light; });
      reason = autoRed && flags[0] ? flags.find(function (x) { return x.red; }).text : bad.map(function (key) { return names[key] + ' ' + String(shares[key]).replace('.', ',') + ' %'; }).join(', ');
    }
    var top = Object.keys(types).sort(function (a, b) { return types[b] - types[a]; }).slice(0, 3);
    return {
      profile: profile, done: done.length, total: s.plan.length, kg: round1(kg), tubers: tubers, cut: cut,
      shares: shares, ext: ext && { defect: round1(ext.defect), nonstd: round1(ext.nonstd), offsize: round1(ext.offsize) },
      slice: cut ? { defect: round1(sliceDefect), nonstd: round1(sliceNonstd) } : null,
      lights: lights, light: light, flags: flags, complete: complete, above: above, reason: reason, top: top
    };
  }

  // Pallet number read from the photo (by the model later). Not the planned pallet: the point is not counted.
  function readPallet(text) {
    if (typeof text !== 'string') return null;
    var m = text.toLowerCase().match(/паллет\w*\D{0,3}(\d{1,4})/) || text.match(/^\s*(\d{1,4})\s*$/);
    return m ? Number(m[1]) : null;
  }

  function example(random) {
    var batch = {
      profile: 'magnit', code: 'К-1612-03', supplier: 'Агрофирма «Северное поле»', variety: 'Гала', skin: 'жёлтая', shape: 'round',
      season: 'late', source: 'storage', storageTemp: 4, pallets: 20, netsPerPallet: 40, netKg: 25, massT: 20,
      sortedAt: new Date(Date.now() - 26 * 3600000).toISOString(), tempC: 5.2, truck: 'Рефрижератор, уставка +4 °C', rc: 'РЦ Подольск', example: true
    };
    var plan = makePlan(batch.pallets, random);
    var points = {};
    var data = [
      [4.62, 0, 0.21, 0, 0, 1, ['парша']], [4.48, 0, 0, 0.18, 0, 0, []], [4.71, 0.19, 0, 0, 1, 0, ['гниль']],
      [4.55, 0, 0, 0, 0, 0, []], [4.66, 0, 0.17, 0, 0, 1, ['механика']], [4.39, 0, 0, 0, 0, 0, []],
      [4.58, 0.2, 0, 0, 1, 0, ['механика']], [4.7, 0, 0, 0, 0, 0, []], [4.51, 0, 0.19, 0, 0, 1, ['позеленение']]
    ];
    data.forEach(function (d, i) {
      points[plan[i].n] = { kg: d[0], defectKg: d[1], nonstdKg: d[2], offsizeKg: d[3], defectCount: d[4], nonstdCount: d[5], types: d[6], tubers: 25, manual: true, photo: null, ts: Date.now() - (9 - i) * 600000 };
    });
    return {
      v: 1, batch: batch, plan: plan, points: points,
      slice: { cut: 50, defect: 1, nonstd: 2, types: ['синяк, пятно'], cutAt: new Date(Date.now() - 2 * 3600000).toISOString(), photo: null },
      flags: { moth: false, bacterial: false, frozen: false }, decision: null
    };
  }

  function emptyState(batch, random) {
    return { v: 1, batch: batch, plan: makePlan(batch.pallets, random), points: {}, slice: { cut: 0, defect: 0, nonstd: 0, types: [], cutAt: null, photo: null }, flags: { moth: false, bacterial: false, frozen: false }, decision: null };
  }

  return { PROFILES: PROFILES, SAMPLE: SAMPLE, LEVELS: LEVELS, TYPES: TYPES, SLICE_TYPES: SLICE_TYPES, makePlan: makePlan, pointDone: pointDone, pointLevel: pointLevel, evaluate: evaluate, readPallet: readPallet, example: example, emptyState: emptyState };
});
