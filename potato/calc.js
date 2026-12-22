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
  // slice: cut tubers asked for in the demo, one per photo. A share for the batch needs at least sliceFull of them.
  var SAMPLE = { points: 10, perPoint: 25, slice: 1, sliceFull: 50 };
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

  // A tray taken from another pallet is not a point of the plan.
  function pointCounted(pt, pallet) { return pointDone(pt) && !(pt.labelPallet && pt.labelPallet !== pallet); }

  function pointLevel(pt) {
    if (!pointDone(pt)) return 'empty';
    if ((pt.defectCount || 0) > 0 || (pt.defectKg || 0) > 0) return 'defect';
    if ((pt.nonstdCount || 0) > 0 || (pt.nonstdKg || 0) > 0 || (pt.offsizeKg || 0) > 0) return 'nonstd';
    return 'clean';
  }

  // What stands behind a point besides the supplier's word. The model answer is stored in full on the
  // supplier's device and in short form (d, n, ok, l, q) in the report for the distribution centre.
  function modelOf(o) {
    var m = o && o.model; if (!m) return null;
    return 'd' in m ? { defect: m.d, nonstd: m.n, ok: m.ok === true, label: m.l, quarantine: m.q || [], missed: m.miss || [] }
      : { missed: shotChecks(m.shot).filter(function (c) { return !c.ok; }).map(function (c) { return c.key; }), defect: m.defect, nonstd: m.nonstd, ok: m.photo_ok === true, label: m.pallet_label, quarantine: ['moth', 'bacterial_rot', 'frozen'].filter(function (k) { return m.quarantine && m.quarantine[k]; }) };
  }
  // Shooting conditions of a tray photo, as the relay saw them. A slice photo has none (layout is null).
  function shotChecks(s) {
    if (!s || !s.layout) return [];
    var layer = s.layout === 'one_layer', frame = s.cropped <= 2 && !(s.cropped && !s.whole);
    var list = [
      { key: 'layout', ok: layer, text: layer ? 'Клубни лежат в один слой' : 'Клубни лежат вплотную или кучей' },
      { key: 'frame', ok: frame, text: frame ? 'Лоток целиком в кадре' + (s.cropped ? ' (клубней у края: ' + s.cropped + ', они не посчитаны)' : '') : 'Край кадра обрезал клубни: ' + s.cropped },
      { key: 'ruler', ok: s.ruler === true, text: s.ruler ? 'Линейка в кадре' : 'Нет линейки: размер клубней не проверить' },
      { key: 'card', ok: s.card === true, text: s.card ? 'Карточка паллеты в кадре' : 'Нет карточки с номером паллеты' }];
    // In a pile or a cut frame the count means nothing. The model may miss a tuber or two, so a small difference
    // is only shown; the same limit as in relay/core.mjs (LIMITS.countShare).
    var near = Math.abs(s.whole - s.declared) <= Math.max(1, Math.round(s.declared * 0.12));
    if (layer && frame) list.push({ key: 'count', ok: near, text: s.whole === s.declared ? 'Клубней на фото: ' + s.whole + ', как указано' : near ? 'Модель насчитала ' + s.whole + ', указано ' + s.declared + ': пересчитайте' : 'На фото клубней: ' + s.whole + ', а указано ' + s.declared });
    return list;
  }
  function photoGaps(o) {
    var gaps = [], m = modelOf(o);
    if (!o || !(o.photo || o.photoUrl || o.hasPhoto)) return ['нет фото'];
    if (o.fresh === false) gaps.push('фото снято раньше, не при отборе');
    if (o.dup) gaps.push('это же фото уже было в другой точке');
    if (!m) gaps.push('модель не проверила фото'); else if (!m.ok) gaps.push('фото не годится для проверки');
    return gaps;
  }
  // The model's answer is a floor: the supplier may add defects, never take them away.
  function sawMore(m, defect, nonstd) { return !!m && (m.defect > (defect || 0) || m.defect + m.nonstd > (defect || 0) + (nonstd || 0)); }
  function rankOf(defect, nonstd) { return defect > 0 ? 2 : nonstd > 0 ? 1 : 0; }
  // was: what the model saw on an earlier photo of the same place, kept when the new photo shows less.
  function wasGap(o) { return o && o.was ? 'фото заменили: на прежнем модель видела брак: ' + Number(o.was.defect) + ', нестандарт: ' + Number(o.was.nonstd) : null; }
  // proved: fresh photo, checked by the model, right pallet, weight from the scale. doubt: the model saw more than the report says.
  function pointProof(pt, pallet) {
    var gaps = photoGaps(pt), m = modelOf(pt);
    if (m && m.ok && m.label !== pallet) gaps.push('номер паллеты по фото не подтверждён');
    if (m && m.ok && m.missed.indexOf('ruler') >= 0) gaps.push('на фото нет линейки');
    if (m && m.ok && m.missed.indexOf('count') >= 0) gaps.push('число клубней на фото не совпало с указанным');
    if (pt.kgSrc !== 'sensor') gaps.push('вес вписан вручную');
    var doubt = m && m.ok && sawMore(m, pt.defectCount, pt.nonstdCount), was = wasGap(pt);
    if (was) gaps.unshift(was);
    if (doubt) gaps.unshift('модель видит брак: ' + Number(m.defect) + ', нестандарт: ' + Number(m.nonstd) + '; в отчёте ' + (pt.defectCount || 0) + ' и ' + (pt.nonstdCount || 0));
    return { state: doubt || was ? 'doubt' : gaps.length ? 'word' : 'proved', gaps: gaps };
  }
  function sliceProof(sl) {
    if (!sl || !sl.cut) return null;
    // The model may count two halves of one tuber as two: compare what was found, not how many halves.
    var gaps = photoGaps(sl), m = modelOf(sl), NAME = ['чисто', 'нестандарт', 'брак'];
    var said = rankOf(sl.defect, sl.nonstd), saw = m && m.ok ? rankOf(m.defect, m.nonstd) : 0;
    var doubt = saw > said, was = wasGap(sl);
    if (was) gaps.unshift(was);
    if (doubt) gaps.unshift('модель видит внутри ' + NAME[saw] + ', в отчёте ' + NAME[said]);
    return { state: doubt || was ? 'doubt' : gaps.length ? 'word' : 'proved', gaps: gaps };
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
    var done = s.plan.filter(function (p) { return pointCounted(s.points[p.n], p.p); }).map(function (p) { return s.points[p.n]; });
    var kg = 0, defectKg = 0, nonstdKg = 0, offsizeKg = 0, tubers = 0, defectCount = 0, types = {};
    done.forEach(function (pt) {
      kg += pt.kg; defectKg += pt.defectKg || 0; nonstdKg += pt.nonstdKg || 0; offsizeKg += pt.offsizeKg || 0;
      tubers += pt.tubers || SAMPLE.perPoint; defectCount += pt.defectCount || 0;
      (pt.types || []).forEach(function (t) { types[t] = (types[t] || 0) + 1; });
    });
    var sl = s.slice || {}, cut = num(sl.cut) || 0;
    // One bad tuber out of one is not "100 % of the truck": a small slice is a sign, not a share.
    var full = cut >= SAMPLE.sliceFull;
    var sliceDefect = full ? Math.min(cut, sl.defect || 0) / cut * 100 : null;
    var sliceNonstd = full ? Math.min(cut, sl.nonstd || 0) / cut * 100 : null;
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
    var QUAR = { moth: 'моль', bacterial_rot: 'бактериальную гниль', frozen: 'подмороженные клубни' }, TICK = { moth: 'moth', bacterial_rot: 'bacterial', frozen: 'frozen' }, seen = {};
    s.plan.map(function (p) { return s.points[p.n]; }).concat(s.slice).forEach(function (o) { var m = modelOf(o); if (m && m.ok) m.quarantine.forEach(function (k) { if (QUAR[k]) seen[k] = true; }); });
    Object.keys(seen).forEach(function (k) { if (!f[TICK[k]]) flags.push({ red: false, text: 'Модель заметила на фото похожее на ' + QUAR[k] + '. Проверит эксперт РЦ' }); });
    var proof = { points: s.plan.filter(function (p) { return pointDone(s.points[p.n]); }).map(function (p) { var x = pointProof(s.points[p.n], p.p); return { n: p.n, p: p.p, level: p.level, state: x.state, gaps: x.gaps }; }), slice: sliceProof(s.slice), temp: t === null ? null : s.batch.tempSrc === 'sensor' ? 'proved' : 'word' };
    ['proved', 'doubt', 'word'].forEach(function (k) { proof[k] = proof.points.filter(function (x) { return x.state === k; }).length; });
    proof.all = !!proof.points.length && proof.proved === proof.points.length && (!proof.slice || proof.slice.state === 'proved') && proof.temp !== 'word' && !Object.keys(seen).length;

    var lights = shares ? {
      defect: lightOf(shares.defect, profile.lights.defect),
      nonstd: lightOf(shares.nonstd, profile.lights.nonstd),
      offsize: lightOf(shares.offsize, profile.lights.offsize)
    } : null;
    if (lights && profile.combined && shares.defect + shares.nonstd > profile.combined) lights.defect = 'red';
    var autoRed = flags.some(function (x) { return x.red; });
    var light = autoRed ? 'red' : lights ? worst([lights.defect, lights.nonstd, lights.offsize]) : null;
    // Good numbers without proof are only the supplier's word: they cannot give a green light.
    var inside = cut > 0 && !full && (sl.defect || 0) > 0;
    if (inside) flags.push({ red: false, text: 'На срезе брак внутри клубня. Разрежьте ещё: по ' + (cut === 1 ? 'одному клубню' : 'такой пробе') + ' долю не посчитать' });
    var quality = light, held = light === 'green' && (!proof.all || inside);
    if (held) light = 'yellow';
    var complete = done.length >= s.plan.length && cut >= SAMPLE.slice;

    // Uncertainty: chance that the batch defect share is above the red line, from tuber counts.
    // The share is by mass, so the count of "bad" tubers is taken from that share, not from the tally.
    var n = tubers + (full ? cut : 0), above = null;
    if (n > 0 && shares && Core && Core.risk) above = Core.risk(Math.min(n, Math.round(shares.defect / 100 * n)), n, profile.lights.defect.yellow);

    var reason = autoRed ? flags.find(function (x) { return x.red; }).text : null;
    if (light && shares && !autoRed) {
      var names = { defect: full ? 'брак с учётом среза' : 'брак', nonstd: 'нестандарт', offsize: 'некалибр' };
      var bad = Object.keys(names).filter(function (key) { return lights[key] === light; });
      reason = bad.map(function (key) { return names[key] + ' ' + String(shares[key]).replace('.', ',') + ' %'; }).join(', ');
    }
    if (held) reason = inside ? 'Снаружи хорошо, но на срезе брак' : 'Цифры хорошие, но подтверждены не полностью';
    var top = Object.keys(types).sort(function (a, b) { return types[b] - types[a]; }).slice(0, 3);
    return {
      profile: profile, done: done.length, total: s.plan.length, kg: round1(kg), tubers: tubers, cut: cut,
      shares: shares, ext: ext && { defect: round1(ext.defect), nonstd: round1(ext.nonstd), offsize: round1(ext.offsize) },
      sliceSeen: cut ? ((sl.defect || 0) > 0 ? 'defect' : (sl.nonstd || 0) > 0 ? 'nonstd' : 'clean') : null,
      slice: full ? { defect: round1(sliceDefect), nonstd: round1(sliceNonstd) } : null,
      lights: lights, light: light, quality: quality, held: held, inside: inside, over: lights && profile.combined && shares.defect + shares.nonstd > profile.combined ? round1(shares.defect + shares.nonstd) : null, proof: proof, flags: flags, complete: complete, above: above, reason: reason, top: top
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
      sortedAt: new Date(Date.now() - 26 * 3600000).toISOString(), tempC: 5.2, tempSrc: 'sensor', truck: 'Рефрижератор, уставка +4 °C', rc: 'РЦ Подольск', example: true
    };
    var plan = makePlan(batch.pallets, random);
    var points = {};
    var data = [
      [4.62, 0, 0.74, 0, 0, 4, ['парша']], [4.48, 0, 0, 0.18, 0, 0, []], [4.71, 0.58, 0, 0, 3, 0, ['гниль']],
      [4.55, 0, 0, 0, 0, 0, []], [4.66, 0, 0.72, 0, 0, 4, ['механика']], [4.39, 0, 0, 0, 0, 0, []],
      [4.58, 0.61, 0, 0, 3, 0, ['механика']], [4.7, 0, 0, 0, 0, 0, []], [4.51, 0, 0.72, 0, 0, 4, ['позеленение']]
    ];
    data.forEach(function (d, i) {
      points[plan[i].n] = { kg: d[0], defectKg: d[1], nonstdKg: d[2], offsizeKg: d[3], defectCount: d[4], nonstdCount: d[5], types: d[6], tubers: 25, photo: null, hasPhoto: true, fresh: true, kgSrc: 'sensor',
        // Demo answers: every figure of the example is backed by a photo and a device.
        model: { c: 0.8, d: d[4], n: d[5], ok: true, l: plan[i].p, q: [] }, ts: Date.now() - (9 - i) * 600000 };
    });
    return {
      v: 1, batch: batch, plan: plan, points: points,
      slice: { cut: 1, defect: 0, nonstd: 0, types: [], cutAt: new Date(Date.now() - 2 * 3600000).toISOString(), photo: null, hasPhoto: true, fresh: true, model: { c: 0.8, d: 0, n: 0, ok: true, l: null, q: [] } },
      flags: { moth: false, bacterial: false, frozen: false }, decision: null, demo: true
    };
  }

  function emptyState(batch, random) {
    return { v: 1, batch: batch, plan: makePlan(batch.pallets, random), points: {}, slice: { cut: 0, defect: 0, nonstd: 0, types: [], cutAt: null, photo: null }, flags: { moth: false, bacterial: false, frozen: false }, decision: null };
  }

  return { PROFILES: PROFILES, SAMPLE: SAMPLE, LEVELS: LEVELS, TYPES: TYPES, SLICE_TYPES: SLICE_TYPES, makePlan: makePlan, pointDone: pointDone, pointCounted: pointCounted, pointLevel: pointLevel, evaluate: evaluate, pointProof: pointProof, shotChecks: shotChecks, sawMore: sawMore, rankOf: rankOf, modelOf: modelOf, readPallet: readPallet, example: example, emptyState: emptyState };
});
