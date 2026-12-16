// Apron, potato: raw prototype without a model. The supplier weighs and marks tubers by hand,
// Apron plans the sample, counts shares by mass and shows the traffic light for the distribution centre.
(function () {
  'use strict';
  var Calc = window.PotatoCalc;
  var KEY = 'apron-potato-v1';
  var app = document.getElementById('app');
  var S = load();
  var draft = null;

  function load() {
    try { var s = JSON.parse(localStorage.getItem(KEY)); if (s && s.v === 1 && s.batch && Array.isArray(s.plan)) return s; } catch (e) { /* Private mode or broken data: start over. */ }
    return null;
  }
  function save() {
    if (!S) { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } return; }
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch (e) {
      // Photos are the heavy part: keep the numbers even if the photos do not fit.
      Object.keys(S.points).forEach(function (k) { S.points[k].photo = null; }); S.slice.photo = null;
      try { localStorage.setItem(KEY, JSON.stringify(S)); toast('Места в браузере мало: фото не сохранились, цифры сохранены'); } catch (e2) { toast('Не удалось сохранить партию'); }
    }
  }
  function esc(v) { return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(x, d) { if (x === null || x === undefined || !Number.isFinite(x)) return '—'; return x.toFixed(d === undefined ? 1 : d).replace('.', ','); }
  function pct(x) { return fmt(x) + ' %'; }
  function toast(text) { var t = document.getElementById('toast'); t.textContent = text; t.hidden = false; clearTimeout(toast.timer); toast.timer = setTimeout(function () { t.hidden = true; }, 3200); }
  function go(route) { if (location.hash.slice(1) === route) render(); else location.hash = route; }
  function topbar(back, right) {
    return '<div class="topbar">' + (back ? '<button class="back" type="button" data-go="' + back + '">Назад</button>' : '<span class="wordmark">Apron</span>') + '<span class="small muted">' + (right || '') + '</span></div>';
  }
  function seg(active) {
    return '<nav class="seg no-print" aria-label="Роль"><' + (active === 'sup' ? 'span aria-current="page"' : 'button type="button" data-go="home"') + '>Поставщик</' + (active === 'sup' ? 'span' : 'button') + '><' + (active === 'rc' ? 'span aria-current="page"' : 'button type="button" data-go="rc"') + '>РЦ</' + (active === 'rc' ? 'span' : 'button') + '></nav>';
  }
  var LIGHT = { green: 'Зелёный: можно отгружать', yellow: 'Жёлтый: по согласованию с РЦ или после переборки', red: 'Красный: не отгружать как есть' };
  var SRC = { spec: 'из спецификации', assumption: 'допущение' };

  // ---------- Screens ----------
  function screenStart() {
    return '<section class="screen">' + topbar() +
      '<header class="head"><h1 class="title">Проверка картофеля перед отгрузкой</h1><p class="sub">Поставщик отбирает пробу по плану Apron, взвешивает и отмечает клубни, режет часть пробы. Apron считает доли по массе и показывает светофор. Решение принимает эксперт распределительного центра (РЦ) сети.</p></header>' +
      '<p class="note">Сырая версия без модели: все отметки ставит поставщик вручную, и это видно в отчёте.</p>' +
      '<div class="grow"></div><div class="actions mt18"><button class="btn" type="button" data-act="example">Открыть пример: 9 из 10 точек</button><button class="btn-line" type="button" data-go="form">Новая партия</button></div></section>';
  }

  function field(label, name, value, type, extra) {
    return '<label>' + label + '<input name="' + name + '" type="' + (type || 'text') + '" value="' + esc(value) + '"' + (extra || '') + '></label>';
  }
  function select(label, name, value, options) {
    return '<label>' + label + '<select name="' + name + '">' + options.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === value ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></label>';
  }
  function screenForm() {
    var b = S ? S.batch : { profile: 'magnit', code: '', supplier: '', variety: '', skin: 'белая', shape: 'round', season: 'late', source: 'storage', storageTemp: '', pallets: 20, netsPerPallet: 40, netKg: 25, massT: 20, sortedAt: '', tempC: '', truck: '', rc: '' };
    var sorted = b.sortedAt ? new Date(Date.parse(b.sortedAt) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
    return '<section class="screen">' + topbar(S ? 'home' : 'start') +
      '<header class="head"><h1 class="title">' + (S ? 'Партия' : 'Новая партия') + '</h1><p class="sub">От сети зависят пороги, от формы клубня — калибр, от числа паллет — план отбора.</p></header>' +
      '<form class="edit-form mt18" id="batch-form" novalidate><fieldset><legend>Получатель</legend>' +
      select('Профиль сети', 'profile', b.profile, [['magnit', 'Магнит'], ['gost', 'ГОСТ 7176-2017, поздний']]) + field('РЦ', 'rc', b.rc) +
      '</fieldset><fieldset><legend>Партия</legend><div class="form-grid">' + field('Номер партии', 'code', b.code) + field('Поставщик', 'supplier', b.supplier) + field('Сорт', 'variety', b.variety) +
      select('Мякоть и кожура', 'skin', b.skin, [['белая', 'белая'], ['жёлтая', 'жёлтая']]) +
      select('Форма клубня', 'shape', b.shape, [['round', 'округло-овальная'], ['long', 'удлинённая']]) +
      select('Срок', 'season', b.season, [['late', 'поздний'], ['early', 'ранний']]) +
      select('Откуда', 'source', b.source, [['storage', 'из хранилища'], ['field', 'с поля']]) + field('t в хранилище, °C', 'storageTemp', b.storageTemp, 'number', ' step="0.1" inputmode="decimal"') +
      '</div></fieldset><fieldset><legend>Объём</legend><div class="form-grid">' + field('Паллет', 'pallets', b.pallets, 'number', ' min="1" max="60" inputmode="numeric"') + field('Сеток на паллете', 'netsPerPallet', b.netsPerPallet, 'number', ' min="1" inputmode="numeric"') +
      field('Масса сетки, кг', 'netKg', b.netKg, 'number', ' min="1" step="0.5" inputmode="decimal"') + field('Масса партии, т', 'massT', b.massT, 'number', ' min="0.1" step="0.1" inputmode="decimal"') +
      '</div></fieldset><fieldset><legend>Сортировка и погрузка</legend>' + field('Когда закончили сортировку', 'sortedAt', sorted, 'datetime-local') + field('Машина и уставка рефрижератора', 'truck', b.truck) +
      '</fieldset>' + (S ? '<p class="field-help">Если поменять число паллет, план отбора составится заново, и снятые точки сбросятся.</p>' : '') +
      '<p class="form-error small s-high" id="form-error" hidden></p><div class="actions"><button class="btn" type="submit">' + (S ? 'Сохранить' : 'Создать партию и план отбора') + '</button></div></form></section>';
  }
  function submitForm(form) {
    var d = new FormData(form), get = function (k) { return String(d.get(k) || '').trim(); }, n = function (k) { var v = Number(get(k).replace(',', '.')); return get(k) === '' || !Number.isFinite(v) ? null : v; };
    var b = { profile: get('profile'), rc: get('rc'), code: get('code'), supplier: get('supplier'), variety: get('variety'), skin: get('skin'), shape: get('shape'), season: get('season'), source: get('source'), storageTemp: n('storageTemp'), pallets: n('pallets'), netsPerPallet: n('netsPerPallet'), netKg: n('netKg'), massT: n('massT'), sortedAt: get('sortedAt') ? new Date(get('sortedAt')).toISOString() : null, truck: get('truck') };
    var err = !b.code ? 'Укажите номер партии' : !b.supplier ? 'Укажите поставщика' : !Number.isInteger(b.pallets) || b.pallets < 1 || b.pallets > 60 ? 'Число паллет от 1 до 60' : null;
    if (err) { var e = document.getElementById('form-error'); e.textContent = err; e.hidden = false; return; }
    if (S) {
      var replan = b.pallets !== S.batch.pallets;
      b.tempC = S.batch.tempC; b.example = false; S.batch = b;
      if (replan) { S.plan = Calc.makePlan(b.pallets); S.points = {}; }
      S.decision = null;
    } else { b.tempC = null; S = Calc.emptyState(b); }
    save(); go('home');
  }

  function stepRow(n, title, plain, sum, done, route) {
    return '<button class="p-step" type="button" data-go="' + route + '"><span class="p-num' + (done ? ' done' : '') + '">' + (done ? '✓' : n) + '</span><span class="cl-text"><span class="cl-title">' + title + '</span><span class="cl-plain">' + plain + '</span><span class="cl-sum">' + sum + '</span></span><span class="cl-chev" aria-hidden="true">›</span></button>';
  }
  function lightCard(r) {
    var cls = r.light || 'none';
    var head = r.light ? LIGHT[r.light] : 'Пока нет данных';
    return '<div class="p-light ' + cls + '"><span class="small muted">' + (r.complete ? 'Вердикт по пробе' : 'Предварительно: проба не закончена') + '</span><strong>' + head + '</strong>' + (r.reason ? '<span class="small">' + esc(r.reason) + '</span>' : '') + '</div>';
  }
  function screenHome() {
    var b = S.batch, r = Calc.evaluate(S), sl = S.slice;
    var sinceSort = b.sortedAt ? (Date.now() - Date.parse(b.sortedAt)) / 3600000 : null;
    return '<section class="screen">' + topbar(null, '<button class="text-link" type="button" data-go="form">Партия</button>') + seg('sup') +
      '<header class="head"><h1 class="title">' + esc(b.variety || 'Картофель') + ', ' + fmt(b.massT, 0) + ' т</h1><p class="sub">' + esc(b.supplier) + ' → ' + esc(r.profile.name) + (b.rc ? ', ' + esc(b.rc) : '') + '</p><p class="small muted">Партия ' + esc(b.code) + '. ' + b.pallets + ' паллет по ' + b.netsPerPallet + ' сеток. ' + (b.source === 'storage' ? 'Из хранилища' : 'С поля') + '.' + (b.example ? ' Пример: первые 9 точек заданы заранее.' : '') + '</p></header>' +
      lightCard(r) +
      '<div class="p-steps">' +
      stepRow(1, 'План отбора', 'Apron случайно назначил ' + Calc.SAMPLE.points + ' точек по ' + Calc.SAMPLE.perPoint + ' клубней', 'Снято ' + r.done + ' из ' + r.total + ', ' + fmt(r.kg) + ' кг', r.done >= r.total, 'plan') +
      stepRow(2, 'Срез', 'Не меньше ' + Calc.SAMPLE.slice + ' клубней, не раньше чем через 4 часа после сортировки', 'Разрезано ' + (sl.cut || 0) + ' из ' + Calc.SAMPLE.slice + (sinceSort !== null ? '. После сортировки прошло ' + fmt(sinceSort, 0) + ' ч' : ''), (sl.cut || 0) >= Calc.SAMPLE.slice, 'slice') +
      stepRow(3, 'Погрузка', 'Температура клубней щупом и признаки карантина', b.tempC !== null && b.tempC !== undefined ? 'Клубни ' + fmt(b.tempC) + ' °C' : 'Не измерено', b.tempC !== null && b.tempC !== undefined, 'load') +
      stepRow(4, 'Отчёт для РЦ', 'Светофор, доли по массе и тепловая карта', S.decision ? 'Решение РЦ: ' + esc(S.decision) : 'Ждёт решения РЦ', !!S.decision, 'rc') +
      '</div>' + heatCard(r) +
      '<div class="actions mt18 no-print"><button class="btn-text muted" type="button" data-act="reset">Начать новую партию</button></div></section>';
  }

  function heatCard(r) {
    var tiles = '';
    for (var p = 1; p <= S.batch.pallets; p++) {
      var pts = S.plan.filter(function (x) { return x.p === p; });
      var cls = '', sub = '';
      if (pts.length) {
        var levels = pts.map(function (x) { var pt = S.points[x.n]; return pt && pt.labelPallet && pt.labelPallet !== x.p ? 'wrong' : Calc.pointLevel(pt); });
        cls = levels.indexOf('wrong') >= 0 ? 'wrong' : levels.indexOf('defect') >= 0 ? 'defect' : levels.indexOf('nonstd') >= 0 ? 'nonstd' : levels.indexOf('clean') >= 0 ? 'clean' : 'planned';
        sub = pts.map(function (x) { return x.level; }).join(', ');
      }
      tiles += '<div class="p-tile ' + cls + '" title="Паллета ' + p + (sub ? ': ' + sub : '') + '"><b>' + p + '</b>' + (pts.length ? '<span>' + pts.map(function (x) { return 'т' + x.n; }).join(' ') + '</span>' : '') + '</div>';
    }
    return '<section class="card"><div class="card-head"><h2 class="h2">Где брали пробу</h2><span class="small muted">' + r.done + ' из ' + r.total + '</span></div>' +
      '<p class="small muted">Квадрат — паллета в машине. Цвет показывает, нашли ли в точке клубни с дефектами. По 25 клубням паллету не оценить: вердикт считается по всей машине.</p>' +
      '<div class="p-map">' + tiles + '</div><div class="p-legend"><span class="clean">без дефектов</span><span class="nonstd">нестандарт</span><span class="defect">есть брак</span><span class="planned">ещё не сняли</span></div></section>';
  }

  function screenPlan() {
    var rows = S.plan.map(function (x) {
      var pt = S.points[x.n], lvl = Calc.pointLevel(pt);
      var badge = lvl === 'empty' ? 'снять' : lvl === 'clean' ? 'без дефектов' : lvl === 'nonstd' ? 'нестандарт' : 'брак';
      return '<button class="p-point" type="button" data-go="point-' + x.n + '"><span class="row-l"><span class="row-t">Точка ' + x.n + ': паллета ' + x.p + ', ' + x.level + '</span><span class="row-s small muted">' + (Calc.pointDone(pt) ? fmt(pt.kg, 2) + ' кг, ' + (pt.tubers || 25) + ' клубней' + (pt.manual ? ', вручную' : '') : 'Возьмите 25 клубней с глубины не меньше 15 см') + '</span></span><span class="p-badge ' + (lvl === 'empty' ? '' : lvl) + '">' + badge + '</span></button>';
    }).join('');
    return '<section class="screen">' + topbar('home', S.batch.code) +
      '<header class="head"><h1 class="title">План отбора</h1><p class="sub">Apron выбрал точки случайно: поставщик не решает, какие клубни показать. Одна точка — один лоток, 25 клубней.</p></header>' +
      '<div class="p-points">' + rows + '</div></section>';
  }

  function chips(name, list, selected) {
    return '<div class="p-chips" data-chips="' + name + '">' + list.map(function (t) { return '<button type="button" class="p-chip" aria-pressed="' + (selected.indexOf(t) >= 0) + '" data-chip="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') + '</div>';
  }
  function photoBlock(photo, label) {
    return (photo ? '<img class="p-photo" src="' + photo + '" alt="' + esc(label) + '">' : '<div class="p-photo p-photo-empty">Фото ещё нет</div>') +
      '<label class="btn-line" style="position:relative">' + (photo ? 'Переснять' : 'Снять камерой телефона') + '<input class="p-file" type="file" accept="image/*" capture="environment" data-photo="1"></label>';
  }
  function screenPoint(n) {
    var x = S.plan.find(function (p) { return p.n === n; });
    if (!x) return screenPlan();
    var pt = S.points[n] || { tubers: 25, types: [] };
    draft = draft && draft.key === 'point-' + n ? draft : { key: 'point-' + n, photo: pt.photo || null, types: (pt.types || []).slice() };
    return '<section class="screen">' + topbar('plan', 'Точка ' + n + ' из ' + S.plan.length) +
      '<header class="head"><h1 class="title">Паллета ' + x.p + ', ' + x.level + '</h1><p class="sub">Возьмите 25 клубней из сеток этого места, с глубины не меньше 15 см. Помойте, разложите на лотке в один слой, рядом положите линейку и карточку с номером паллеты. Снимите сверху, переверните клубни и снимите ещё раз.</p></header>' +
      '<section class="card">' + photoBlock(draft.photo, 'Лоток точки ' + n) + '<p class="small muted mt18">Номер паллеты на фото сверит модель, когда её подключим. Сейчас фото уходит в отчёт для РЦ как доказательство.</p></section>' +
      '<form class="edit-form mt18" id="point-form" novalidate><fieldset><legend>Вес на весах</legend><p class="field-help">Взвесьте весь лоток, затем отдельно кучки по классам. Доли считаются по массе.</p><div class="form-grid">' +
      field('Весь лоток, кг', 'kg', pt.kg, 'number', ' step="0.01" min="0" inputmode="decimal"') + field('Клубней на лотке', 'tubers', pt.tubers || 25, 'number', ' min="1" inputmode="numeric"') +
      field('Брак, кг', 'defectKg', pt.defectKg || '', 'number', ' step="0.01" min="0" inputmode="decimal"') + field('Брак, штук', 'defectCount', pt.defectCount || '', 'number', ' min="0" inputmode="numeric"') +
      field('Нестандарт, кг', 'nonstdKg', pt.nonstdKg || '', 'number', ' step="0.01" min="0" inputmode="decimal"') + field('Нестандарт, штук', 'nonstdCount', pt.nonstdCount || '', 'number', ' min="0" inputmode="numeric"') +
      field('Некалибр, кг', 'offsizeKg', pt.offsizeKg || '', 'number', ' step="0.01" min="0" inputmode="decimal"') +
      '</div><p class="field-help">Калибр по профилю: ' + Calc.PROFILES[S.batch.profile].caliber[S.batch.shape][0] + '–' + Calc.PROFILES[S.batch.profile].caliber[S.batch.shape][1] + ' мм по квадратному отверстию. Если у клубня несколько дефектов, он идёт по самому тяжёлому.</p></fieldset>' +
      '<fieldset><legend>Что нашли</legend>' + chips('types', Calc.TYPES, draft.types) + '</fieldset>' +
      '<p class="form-error small s-high" id="form-error" hidden></p><div class="actions"><button class="btn" type="submit">Сохранить точку</button></div></form></section>';
  }
  function numIn(d, k) { var s = String(d.get(k) || '').trim().replace(',', '.'); if (!s) return 0; var v = Number(s); return Number.isFinite(v) && v >= 0 ? v : NaN; }
  function submitPoint(form, n) {
    var d = new FormData(form);
    var pt = { kg: numIn(d, 'kg'), tubers: numIn(d, 'tubers'), defectKg: numIn(d, 'defectKg'), defectCount: numIn(d, 'defectCount'), nonstdKg: numIn(d, 'nonstdKg'), nonstdCount: numIn(d, 'nonstdCount'), offsizeKg: numIn(d, 'offsizeKg') };
    var bad = Object.keys(pt).some(function (k) { return Number.isNaN(pt[k]); });
    var err = bad ? 'Проверьте числа' : !(pt.kg > 0) ? 'Укажите вес лотка' : pt.defectKg + pt.nonstdKg + pt.offsizeKg > pt.kg + 1e-9 ? 'Кучки по классам весят больше всего лотка' : pt.defectCount + pt.nonstdCount > pt.tubers ? 'Отмечено больше клубней, чем на лотке' : null;
    if (err) { var e = document.getElementById('form-error'); e.textContent = err; e.hidden = false; return; }
    pt.tubers = Math.round(pt.tubers) || 25; pt.types = draft.types.slice(); pt.photo = draft.photo; pt.manual = true; pt.ts = Date.now();
    S.points[n] = pt; S.decision = null; draft = null; save();
    var next = S.plan.find(function (p) { return !Calc.pointDone(S.points[p.n]); });
    toast('Точка ' + n + ' сохранена'); go(next ? 'point-' + next.n : 'home');
  }

  function screenSlice() {
    var sl = S.slice, b = S.batch;
    draft = draft && draft.key === 'slice' ? draft : { key: 'slice', photo: sl.photo || null, types: (sl.types || []).slice() };
    var since = b.sortedAt ? (Date.now() - Date.parse(b.sortedAt)) / 3600000 : null;
    var wait = since !== null && since < 4 ? '<p class="p-flag">После сортировки прошло ' + fmt(since) + ' ч. Синяки проявляются за 4–24 часа: лучше подождать, иначе в отчёте будет пометка.</p>' : '';
    return '<section class="screen">' + topbar('home', S.batch.code) +
      '<header class="head"><h1 class="title">Срез</h1><p class="sub">Снаружи синяки и гнили часто не видны. Возьмите из пробы не меньше 50 клубней, разрежьте вдоль через центр и положите обе половинки срезом вверх, рядом линейку. Снимайте в первые 2–3 минуты, пока срез не потемнел.</p></header>' + wait +
      '<section class="card">' + photoBlock(draft.photo, 'Срезы клубней') + '</section>' +
      '<form class="edit-form mt18" id="slice-form" novalidate><fieldset><legend>Результат</legend><div class="form-grid">' +
      field('Разрезано клубней', 'cut', sl.cut || '', 'number', ' min="0" inputmode="numeric"') + field('Брак внутри, штук', 'defect', sl.defect || '', 'number', ' min="0" inputmode="numeric"') +
      field('Нестандарт внутри, штук', 'nonstd', sl.nonstd || '', 'number', ' min="0" inputmode="numeric"') +
      '</div><p class="field-help">Брак: пятна и синяки больше 5 мм в глубину и ширину, гнили, чёрное сердечко, подмороженные. Нестандарт: пятна до 5 мм без разложения, пустоты без загнивания. Если нашли скрытую гниль, разрежьте ещё не меньше 10 % пробы.</p></fieldset>' +
      '<fieldset><legend>Что нашли</legend>' + chips('types', Calc.SLICE_TYPES, draft.types) + '</fieldset>' +
      '<p class="form-error small s-high" id="form-error" hidden></p><div class="actions"><button class="btn" type="submit">Сохранить срез</button></div></form></section>';
  }
  function submitSlice(form) {
    var d = new FormData(form), cut = numIn(d, 'cut'), defect = numIn(d, 'defect'), nonstd = numIn(d, 'nonstd');
    var err = [cut, defect, nonstd].some(Number.isNaN) ? 'Проверьте числа' : defect + nonstd > cut ? 'Отмечено больше клубней, чем разрезано' : null;
    if (err) { var e = document.getElementById('form-error'); e.textContent = err; e.hidden = false; return; }
    S.slice = { cut: Math.round(cut), defect: Math.round(defect), nonstd: Math.round(nonstd), types: draft.types.slice(), photo: draft.photo, cutAt: S.slice.cutAt && S.slice.cut === Math.round(cut) ? S.slice.cutAt : new Date().toISOString() };
    S.decision = null; draft = null; save(); toast('Срез сохранён'); go('home');
  }

  function screenLoad() {
    var b = S.batch, f = S.flags, prof = Calc.PROFILES[b.profile];
    function box(name, text) { return '<label class="check-label"><input type="checkbox" name="' + name + '"' + (f[name] ? ' checked' : '') + '> ' + text + '</label>'; }
    return '<section class="screen">' + topbar('home', b.code) +
      '<header class="head"><h1 class="title">Погрузка</h1><p class="sub">Температура внутри клубня щупом. ' + (prof.temperature ? 'Сеть принимает от ' + prof.temperature[0] + ' до +' + prof.temperature[1] + ' °C.' : 'В этом профиле температура не задана.') + (b.source === 'field' ? ' С поля: воздух в кузове на 1–2 °C ниже температуры клубней, иначе конденсат.' : ' Из хранилища: держать температуру хранилища.') + '</p></header>' +
      '<form class="edit-form mt18" id="load-form" novalidate><fieldset><legend>Замер</legend>' + field('Температура клубней, °C', 'tempC', b.tempC === null || b.tempC === undefined ? '' : b.tempC, 'number', ' step="0.1" inputmode="decimal"') + '</fieldset>' +
      '<fieldset><legend>Найдено при отборе</legend><p class="field-help">Любая отметка делает партию красной независимо от долей.</p>' + box('moth', 'Картофельная моль (карантин)') + box('bacterial', 'Мокрая или кольцевая бактериальная гниль больше 1 %') + box('frozen', 'Подмороженные клубни') + '</fieldset>' +
      '<div class="actions"><button class="btn" type="submit">Сохранить</button></div></form></section>';
  }
  function submitLoad(form) {
    var d = new FormData(form), s = String(d.get('tempC') || '').trim().replace(',', '.'), t = s === '' ? null : Number(s);
    if (t !== null && !Number.isFinite(t)) { toast('Проверьте температуру'); return; }
    S.batch.tempC = t; S.flags = { moth: !!d.get('moth'), bacterial: !!d.get('bacterial'), frozen: !!d.get('frozen') };
    S.decision = null; save(); toast('Погрузка сохранена'); go('home');
  }

  function screenRC() {
    var b = S.batch, r = Calc.evaluate(S), prof = r.profile;
    var rows = [['defect', 'Брак'], ['nonstd', 'Нестандарт'], ['offsize', 'Некалибр']].map(function (x) {
      var rule = prof.lights[x[0]], v = r.shares ? r.shares[x[0]] : null, l = r.lights ? r.lights[x[0]] : null;
      var lim = rule.green === rule.yellow ? 'до ' + fmt(rule.green, 0) + ' %' : 'до ' + fmt(rule.green, 0) + ' / ' + fmt(rule.yellow, 0) + ' %';
      var how = x[0] === 'offsize' ? 'по массе' : 'по массе' + (r.slice ? ' + срез' : '');
      return '<tr><td>' + (l ? '<span class="p-dot ' + l + '"></span>' : '') + x[1] + '<br><span class="small muted">' + how + '</span></td><td class="v">' + (v === null ? '—' : pct(v)) + '</td><td>' + lim + '<span class="p-tag">' + SRC[rule.source] + '</span></td></tr>';
    }).join('');
    var flags = r.flags.map(function (f) { return '<p class="p-flag' + (f.red ? ' red' : '') + '">' + esc(f.text) + '</p>'; }).join('');
    var photos = S.plan.filter(function (x) { return S.points[x.n] && S.points[x.n].photo; }).slice(0, 4).map(function (x) { return '<img class="p-photo" src="' + S.points[x.n].photo + '" alt="Лоток, точка ' + x.n + '">'; }).join('') + (S.slice.photo ? '<img class="p-photo" src="' + S.slice.photo + '" alt="Срезы клубней">' : '');
    var decisions = ['Принять', 'Перебрать', 'Заменить паллеты', 'Не везти'];
    var above = r.above === null ? '' : '<p class="small muted mt18">Вероятность, что брака в партии больше ' + fmt(prof.lights.defect.yellow, 0) + ' %: <b>' + fmt(r.above * 100, 0) + ' %</b>. Считается по ' + (r.tubers + r.cut) + ' клубням: чем больше проба, тем точнее.</p>';
    return '<section class="screen">' + topbar(null, esc(b.rc || 'РЦ')) + seg('rc') +
      '<header class="head"><h1 class="title">Отчёт до выезда машины</h1><p class="sub">' + esc(b.variety || 'Картофель') + ', ' + fmt(b.massT, 0) + ' т, ' + esc(b.supplier) + '. Партия ' + esc(b.code) + '. ' + (b.source === 'storage' ? 'Из хранилища' : 'С поля') + '. ' + esc(b.truck || '') + '</p></header>' +
      lightCard(r) +
      '<section class="card"><div class="card-head"><h2 class="h2">Доли по массе пробы</h2><span class="small muted">' + fmt(r.kg) + ' кг, ' + r.tubers + ' клубней</span></div><table class="p-table"><thead><tr><th>Показатель</th><th>Факт</th><th>Порог ' + esc(prof.name) + '</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      (r.slice ? '<p class="small muted mt18">Срез: ' + r.cut + ' клубней, брак внутри ' + pct(r.slice.defect) + ', нестандарт ' + pct(r.slice.nonstd) + ' по штукам. Перенесено на партию как доля клубней, целых снаружи, но плохих внутри.</p>' : '') +
      (r.top.length ? '<p class="small mt18">Чаще всего: ' + esc(r.top.join(', ')) + '</p>' : '') + above + '</section>' +
      (flags ? '<section class="card"><h2 class="h2">Флаги</h2>' + flags + '</section>' : '') +
      heatCard(r) +
      (photos ? '<section class="card"><h2 class="h2">Фото</h2><div class="mt18">' + photos + '</div></section>' : '') +
      '<section class="card"><h2 class="h2">Не проверено удалённо</h2><ul class="p-list"><li>Запах и вкус, в том числе застуженность</li><li>Нитраты и пестициды: по документам поставщика</li><li>Паллеты, из которых не брали пробу</li><li>Синяки от погрузки и дороги: проявятся за 24–48 часов</li><li>Твёрдость и слизь: со слов поставщика</li></ul></section>' +
      '<section class="card no-print"><h2 class="h2">Решение эксперта РЦ</h2><p class="small muted">' + (r.complete ? 'Проба закончена.' : 'Проба ещё не закончена: решение можно принять, но отчёт предварительный.') + ' Последнее слово за вами.</p><div class="p-decisions">' + decisions.map(function (d) { return '<button class="btn-line" type="button" data-decide="' + d + '" aria-pressed="' + (S.decision === d) + '">' + d + '</button>'; }).join('') + '</div>' +
      '<button class="btn-text mt18" type="button" data-act="print">Скачать отчёт PDF</button></section></section>';
  }

  // ---------- Router and events ----------
  function render() {
    var route = location.hash.slice(1) || (S ? 'home' : 'start');
    if (!S && route !== 'form') route = 'start';
    var m = route.match(/^point-(\d+)$/);
    if (!m && !(route === 'slice') && draft) draft = null;
    app.innerHTML = route === 'start' ? screenStart() : route === 'form' ? screenForm() : route === 'plan' ? screenPlan() : m ? screenPoint(Number(m[1])) : route === 'slice' ? screenSlice() : route === 'load' ? screenLoad() : route === 'rc' ? screenRC() : screenHome();
    window.scrollTo(0, 0);
    var h = app.querySelector('h1'); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }
  async function readPhoto(file) {
    var url = URL.createObjectURL(file);
    try {
      var img = new Image(); img.src = url; await img.decode();
      var scale = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.75);
    } finally { URL.revokeObjectURL(url); }
  }
  app.addEventListener('click', function (e) {
    var t = e.target.closest('[data-go],[data-act],[data-chip],[data-decide]');
    if (!t) return;
    if (t.dataset.go) { go(t.dataset.go); return; }
    if (t.dataset.chip) { var on = t.getAttribute('aria-pressed') !== 'true'; t.setAttribute('aria-pressed', String(on)); var list = draft.types, i = list.indexOf(t.dataset.chip); if (on && i < 0) list.push(t.dataset.chip); if (!on && i >= 0) list.splice(i, 1); return; }
    if (t.dataset.decide) { S.decision = t.dataset.decide; save(); render(); toast('Решение РЦ: ' + S.decision); return; }
    var act = t.dataset.act;
    if (act === 'example') { S = Calc.example(); save(); go('home'); }
    if (act === 'reset' && confirm('Удалить эту партию и все её точки с этого устройства?')) { S = null; save(); go('start'); }
    if (act === 'print') window.print();
  });
  app.addEventListener('change', async function (e) {
    if (!e.target.matches('[data-photo]') || !e.target.files[0]) return;
    // Swap only the picture: a full render would drop what the supplier has already typed.
    try {
      draft.photo = await readPhoto(e.target.files[0]);
      var old = app.querySelector('.p-photo'), img = document.createElement('img');
      img.className = 'p-photo'; img.src = draft.photo; img.alt = 'Снимок пробы'; old.replaceWith(img);
      e.target.parentNode.firstChild.textContent = 'Переснять';
    }
    catch (err) { toast('Не удалось прочитать фото'); }
  });
  app.addEventListener('submit', function (e) {
    e.preventDefault();
    var id = e.target.id, m = location.hash.match(/^#point-(\d+)$/);
    if (id === 'batch-form') submitForm(e.target);
    if (id === 'point-form' && m) submitPoint(e.target, Number(m[1]));
    if (id === 'slice-form') submitSlice(e.target);
    if (id === 'load-form') submitLoad(e.target);
  });
  window.addEventListener('hashchange', render);
  render();
})();
