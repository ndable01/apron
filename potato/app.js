// Apron, potato: raw prototype without a model. The supplier weighs and marks tubers by hand,
// Apron plans the sample, counts shares by mass and shows the traffic light for the distribution centre.
(function () {
  'use strict';
  var Calc = window.PotatoCalc, Tuber = window.PotatoTuber;
  var KEY = 'apron-potato-v1';
  var app = document.getElementById('app');
  var PARAMS = new URLSearchParams(location.search);
  var ROOM_RE = /^apron-[a-z0-9]{6,20}$/;
  var RC_ROOM = PARAMS.get('role') === 'rc' && ROOM_RE.test(PARAMS.get('room') || '') ? PARAMS.get('room') : null;
  var S = RC_ROOM ? null : load();
  var draft = null;
  // The same relay as for tomatoes, potato route. Until it answers, the supplier marks everything by hand.
  var MODEL_URL = window.ApronCore ? window.ApronCore.CONFIG.analyzeUrl.replace(/\/inspect$/, '/inspect-potato') : null;
  var MODEL_TIMEOUT = 30000;

  function load() {
    try { var s = JSON.parse(localStorage.getItem(KEY)); if (s && s.v === 1 && s.batch && Array.isArray(s.plan)) return s; } catch (e) { /* Private mode or broken data: start over. */ }
    return null;
  }
  function save() {
    if (RC_ROOM) return;
    schedulePublish();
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
  var LIGHT = { green: ['Зелёный', 'Можно отгружать'], yellow: ['Жёлтый', 'По согласованию с РЦ или после переборки'], red: ['Красный', 'Не отгружать как есть'] };
  var SRC = { spec: 'из спецификации', assumption: 'допущение' };

  // ---------- Screens ----------
  function screenStart() {
    return '<section class="screen p-start">' + topbar() +
      '<h1 class="p-hero">Проверяем картофель <em>до отгрузки</em></h1>' +
      '<div class="p-stage" aria-hidden="true"><svg viewBox="0 0 390 300" preserveAspectRatio="none"><path d="M-30 282C120 282 130 60 420 44" fill="none" stroke="currentColor" stroke-width="58"/></svg><img src="tuber.webp" alt="" width="860" height="521"></div>' +
      '<p class="p-lead">Apron говорит, откуда взять пробу, считает брак по массе и показывает светофор. Решение принимает эксперт распределительного центра (РЦ) сети.</p>' +
      '<div class="actions"><button class="btn" type="button" data-act="example">Открыть пример партии</button><button class="btn-line" type="button" data-go="form">Новая партия</button></div><p class="p-credit">Фото клубня: <a href="https://data.mendeley.com/datasets/4vty9rz7zw" target="_blank" rel="noopener">датасет Diamant</a>, CC BY 4.0, фон убран</p></section>';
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

  function stepRow(n, title, plain, sum, done, route, extra) {
    return '<button class="p-step' + (done ? ' done' : '') + '" type="button" data-go="' + route + '"><span class="p-num">' + (done ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg><span class="p-sr">Готово</span>' : n) + '</span><span class="p-step-text"><b>' + title + '</b><span>' + sum + '</span>' + (done ? '' : '<span class="p-plain">' + plain + '</span>') + (extra || '') + '</span><span class="p-chev" aria-hidden="true"></span></button>';
  }
  function planBar() {
    return '<span class="p-bar" aria-hidden="true">' + S.plan.map(function (x) { var pt = S.points[x.n]; return '<i class="' + (pt && pt.labelPallet && pt.labelPallet !== x.p ? 'wrong' : Calc.pointLevel(pt)) + '"></i>'; }).join('') + '</span>';
  }
  function hero(role, right, title, sub, meta) {
    return '<div class="p-top">' + topbar(null, right) + (role ? seg(role) : '<p class="small">' + esc(syncLine()) + '</p>') + '<header class="head"><h1 class="title">' + title + '</h1><p class="sub">' + sub + '</p>' + (meta ? '<p class="p-meta">' + meta + '</p>' : '') + '</header></div>';
  }
  function lightCard(r) {
    var head = r.light ? LIGHT[r.light] : ['Пока нет данных', 'Снимите первую точку по плану отбора'];
    return '<section class="p-verdict ' + (r.light || 'none') + '"><span class="p-lamps" aria-hidden="true"><i></i><i></i><i></i></span><div><h2>' + head[0] + '</h2><p>' + head[1] + '</p>' +
      (r.reason ? '<p class="p-why">' + esc(r.reason) + '</p>' : '') + '<p class="p-state">' + (r.complete ? 'Вердикт по пробе' : 'Предварительно: проба не закончена') + '</p></div></section>';
  }
  function screenHome() {
    var b = S.batch, r = Calc.evaluate(S), sl = S.slice;
    var sinceSort = b.sortedAt ? (Date.now() - Date.parse(b.sortedAt)) / 3600000 : null;
    return '<section class="screen">' + hero('sup', '<button class="text-link" type="button" data-go="form">Изменить партию</button>', esc(b.variety || 'Картофель') + ', ' + fmt(b.massT, 0) + ' т',
        esc(b.supplier) + ' → ' + esc(r.profile.name) + (b.rc ? ', ' + esc(b.rc) : ''),
        'Партия ' + esc(b.code) + ', ' + b.pallets + ' паллет по ' + b.netsPerPallet + ' сеток, ' + (b.source === 'storage' ? 'из хранилища' : 'с поля') + (b.example ? '. Это пример, 9 точек уже сняты' : '')) +
      lightCard(r) +
      '<div class="p-steps">' +
      stepRow(1, 'План отбора', Calc.SAMPLE.points + ' случайных точек по ' + Calc.SAMPLE.perPoint + ' клубней', 'Снято ' + r.done + ' из ' + r.total + ', ' + fmt(r.kg) + ' кг', r.done >= r.total, 'plan', planBar()) +
      stepRow(2, 'Срез', 'Не раньше чем через 4 часа после сортировки' + (sinceSort !== null ? ', прошло ' + fmt(sinceSort, 0) + ' ч' : ''), 'Разрезано ' + (sl.cut || 0) + ' из ' + Calc.SAMPLE.slice, (sl.cut || 0) >= Calc.SAMPLE.slice, 'slice') +
      stepRow(3, 'Погрузка', 'Температура клубней щупом и признаки карантина', b.tempC !== null && b.tempC !== undefined ? 'Клубни ' + fmt(b.tempC) + ' °C' : 'Не измерено', b.tempC !== null && b.tempC !== undefined, 'load') +
      stepRow(4, 'Отчёт для РЦ', 'Светофор, доли по массе и карта машины', S.decision ? 'Решение РЦ: ' + esc(S.decision) : 'Ждёт решения РЦ', !!S.decision, 'rc') +
      '</div><button class="p-feature no-print" type="button" data-go="tuber"><span><b>Проверить клубень на гниль</b><span>Модель подскажет по фото, решаете вы</span></span><img src="tuber.webp" alt="" width="860" height="521"></button>' + heatCard(r) + shareCard() +
      '<div class="actions mt18 no-print"><button class="btn-text muted" type="button" data-act="reset">Начать новую партию</button></div></section>';
  }

  function heatCard(r) {
    var tiles = '', count = { clean: 0, nonstd: 0, defect: 0, planned: 0, wrong: 0 };
    for (var p = 1; p <= S.batch.pallets; p++) {
      var pts = S.plan.filter(function (x) { return x.p === p; });
      var cls = '', sub = '';
      if (pts.length) {
        var levels = pts.map(function (x) { var pt = S.points[x.n]; return pt && pt.labelPallet && pt.labelPallet !== x.p ? 'wrong' : Calc.pointLevel(pt); });
        cls = levels.indexOf('wrong') >= 0 ? 'wrong' : levels.indexOf('defect') >= 0 ? 'defect' : levels.indexOf('nonstd') >= 0 ? 'nonstd' : levels.indexOf('clean') >= 0 ? 'clean' : 'planned';
        sub = pts.map(function (x) { return 'точка ' + x.n + ', ' + x.level; }).join('; '); count[cls]++;
      }
      tiles += '<span class="p-tile ' + cls + '" title="Паллета ' + p + (sub ? ': ' + sub : ', пробу не брали') + '">' + p + '</span>';
    }
    var legend = [['clean', 'без дефектов'], ['nonstd', 'нестандарт'], ['defect', 'есть брак'], ['planned', 'ещё не сняли'], ['wrong', 'не та паллета']].filter(function (x) { return count[x[0]]; }).map(function (x) { return '<span class="' + x[0] + '">' + x[1] + ' <b>' + count[x[0]] + '</b></span>'; }).join('');
    return '<section class="card p-truck-card"><div class="card-head"><h2 class="h2">Где брали пробу</h2><span class="small muted">' + r.done + ' из ' + r.total + '</span></div>' +
      '<div class="p-truck"><div class="p-map">' + tiles + '</div><span class="p-cab" aria-hidden="true"></span></div><div class="p-legend">' + legend + '</div>' +
      '<p class="small muted p-note">Номера паллет в машине. По 25 клубням паллету не оценить, поэтому вердикт считается по всей машине.</p></section>';
  }

  function screenPlan() {
    var rows = S.plan.map(function (x) {
      var pt = S.points[x.n], lvl = Calc.pointLevel(pt);
      var badge = lvl === 'empty' ? 'снять' : lvl === 'clean' ? 'чисто' : lvl === 'nonstd' ? 'нестандарт' : 'брак';
      return '<button class="p-point" type="button" data-go="point-' + x.n + '"><span class="p-pallet ' + (lvl === 'empty' ? 'planned' : lvl) + '">' + x.p + '</span><span class="row-l"><b>Паллета ' + x.p + ', ' + x.level + '</b><span class="small muted">' + (Calc.pointDone(pt) ? 'Точка ' + x.n + (pt.manual ? ', вручную' : ', с моделью') : 'Точка ' + x.n + ': возьмите 25 клубней') + '</span></span><span class="p-badge ' + (lvl === 'empty' ? '' : lvl) + '">' + badge + '</span></button>';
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
      '<label class="btn p-cam">' + (photo ? 'Переснять' : 'Снять камерой телефона') + '<input class="p-file" type="file" accept="image/*" capture="environment" data-photo="1"></label>';
  }
  function weighRow(title, kg, kgValue, count, countValue) {
    return '<b>' + title + '</b><input name="' + kg + '" type="number" step="0.01" min="0" inputmode="decimal" aria-label="' + title + ', кг" value="' + esc(kgValue || '') + '">' +
      (count ? '<input name="' + count + '" type="number" min="' + (count === 'tubers' ? 1 : 0) + '" inputmode="numeric" aria-label="' + title + ', штук" value="' + esc(countValue || '') + '">' : '<span></span>');
  }
  function screenPoint(n) {
    var x = S.plan.find(function (p) { return p.n === n; });
    if (!x) return screenPlan();
    var pt = S.points[n] || { tubers: 25, types: [] };
    draft = draft && draft.key === 'point-' + n ? draft : { key: 'point-' + n, mode: 'tray', expected: x.p, tubers: pt.tubers || 25, photo: pt.photo || null, types: (pt.types || []).slice(), model: pt.model || null, labelPallet: pt.labelPallet || null };
    return '<section class="screen">' + topbar('plan', 'Точка ' + n + ' из ' + S.plan.length) +
      '<header class="head"><h1 class="title">Паллета ' + x.p + ', ' + x.level + '</h1></header><ol class="p-how"><li>Возьмите 25 клубней из сеток этого места, с глубины не меньше 15 см</li><li>Помойте и разложите на лотке в один слой</li><li>Рядом положите линейку и карточку с номером паллеты</li><li>Снимите сверху, переверните клубни и снимите ещё раз</li></ol>' +
      '<section class="card">' + photoBlock(draft.photo, 'Лоток точки ' + n) + '<div id="model-box">' + modelBox() + '</div></section>' +
      '<form class="edit-form mt18" id="point-form" novalidate><fieldset><legend>Вес на весах</legend><p class="field-help">Взвесьте весь лоток, затем отдельно кучки по классам.</p><div class="p-weigh">' +
      '<span></span><span class="p-col">кг</span><span class="p-col">штук</span>' +
      weighRow('Весь лоток', 'kg', pt.kg, 'tubers', pt.tubers || 25) + weighRow('Брак', 'defectKg', pt.defectKg, 'defectCount', pt.defectCount) + weighRow('Нестандарт', 'nonstdKg', pt.nonstdKg, 'nonstdCount', pt.nonstdCount) + weighRow('Некалибр', 'offsizeKg', pt.offsizeKg) +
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
    pt.tubers = Math.round(pt.tubers) || 25; pt.types = draft.types.slice(); pt.photo = draft.photo; pt.ts = Date.now();
    pt.model = draft.model; pt.manual = !draft.model; pt.labelPallet = draft.labelPallet || null;
    S.points[n] = pt; S.decision = null; draft = null; save();
    var next = S.plan.find(function (p) { return !Calc.pointDone(S.points[p.n]); });
    toast('Точка ' + n + ' сохранена'); go(next ? 'point-' + next.n : 'home');
  }

  function screenSlice() {
    var sl = S.slice, b = S.batch;
    draft = draft && draft.key === 'slice' ? draft : { key: 'slice', mode: 'slice', expected: null, tubers: sl.cut || Calc.SAMPLE.slice, photo: sl.photo || null, types: (sl.types || []).slice(), model: sl.model || null };
    var since = b.sortedAt ? (Date.now() - Date.parse(b.sortedAt)) / 3600000 : null;
    var wait = since !== null && since < 4 ? '<p class="p-flag">После сортировки прошло ' + fmt(since) + ' ч. Синяки проявляются за 4–24 часа: лучше подождать, иначе в отчёте будет пометка.</p>' : '';
    return '<section class="screen">' + topbar('home', S.batch.code) +
      '<header class="head"><h1 class="title">Срез</h1><p class="sub">Снаружи синяки и гнили часто не видны.</p></header><ol class="p-how"><li>Возьмите из пробы не меньше 50 клубней</li><li>Разрежьте вдоль через центр, положите половинки срезом вверх, рядом линейку</li><li>Снимайте в первые 2–3 минуты, пока срез не потемнел</li></ol>' + wait +
      '<section class="card">' + photoBlock(draft.photo, 'Срезы клубней') + '<div id="model-box">' + modelBox() + '</div></section>' +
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
    S.slice = { cut: Math.round(cut), defect: Math.round(defect), nonstd: Math.round(nonstd), types: draft.types.slice(), photo: draft.photo, model: draft.model, cutAt: S.slice.cutAt && S.slice.cut === Math.round(cut) ? S.slice.cutAt : new Date().toISOString() };
    S.decision = null; draft = null; save(); toast('Срез сохранён'); go('home');
  }

  // ---------- One tuber close up: a local hint about rot, the person decides ----------
  var tuber = null, sample = null, modelReady = false;
  var HINT = {
    rot: ['red', 'Похоже на гниль, проверьте', 'Осмотрите пятно, нажмите пальцем, при сомнении разрежьте.'],
    unsure: ['yellow', 'Не уверена', 'Переснимите при ровном свете или разрежьте клубень.'],
    clear: ['green', 'Признаков гнили не видно', 'Это подсказка только про гниль и только по видимой стороне. Переверните клубень и проверьте ещё раз.']
  };
  var SAID = { rot: 'гниль', fine: 'гнили нет' };
  var EXAMPLES = ['zdorovyy-1', 'gnil-legkaya', 'ne-uverena', 'gnil-srednyaya', 'zdorovyy-2', 'zdorovyy-gryaznyy'];
  function exampleRow() {
    return '<section class="card"><h2 class="h2">Нет картошки под рукой?</h2><p class="small muted">Нажмите на фото: модель проверит его по-настоящему.</p><div class="p-examples">' + EXAMPLES.map(function (n, i) { return '<button type="button" data-example="' + n + '"><img src="examples/' + n + '.jpg" alt="Пример ' + (i + 1) + '" loading="lazy"></button>'; }).join('') + '</div>' +
      '<p class="small muted">Фото: <a class="text-link" href="https://data.mendeley.com/datasets/rgn2d2jb7f" target="_blank" rel="noopener">открытый датасет</a>, CC BY 4.0, поля обрезаны.</p></section>';
  }
  function limitsNow() { return Tuber.limits(S.healthy || []); }
  function tuberHint() {
    if (!tuber) return '<p class="small muted mt18">Фото не отправляется в интернет: модель работает на этом устройстве. При первом открытии она загружается, это около 12 МБ.</p>';
    if (tuber.busy) return '<p class="p-model" role="status">' + (modelReady ? 'Модель смотрит клубень…' : 'Загружаем модель, около 12 МБ. Первый раз это может занять до минуты, потом ответ приходит быстро.') + '</p>';
    if (tuber.error) return '<p class="p-model p-warn"><b>Переснимите.</b> ' + esc(tuber.error) + '</p>';
    var lim = limitsNow(), v = Tuber.verdict(tuber.p, lim), h = HINT[v];
    return '<div class="p-light p-answer ' + h[0] + '" role="status"><span class="small muted">Подсказка модели</span><strong>' + h[1] + '</strong><span class="small">' + (lim.reliable ? h[2] : 'На этом сорте модель путает здоровые клубни с гнилыми. Осматривайте и разрезайте сами.') + '</span></div>' +
      '<p class="small muted mt18">Что решили вы? В отчёт пойдёт ваш ответ рядом с подсказкой.</p><div class="p-decisions two"><button class="btn-line" type="button" data-act="tuber-rot">Это гниль</button><button class="btn-line" type="button" data-act="tuber-fine">Гнили нет</button></div>';
  }
  function sampleCard() {
    var lim = limitsNow(), body;
    if (sample) body = '<p class="small" role="status">Обработано ' + sample.done + ' из ' + sample.total + '…</p>';
    else if (!lim.tuned) body = '<p class="small muted">Снимите ' + Tuber.SAMPLE + ' клубней, в которых вы уверены, каждый на отдельном фото. Модель привыкнет к сорту и свету.' + (lim.n ? ' Уже есть ' + lim.n + '.' : '') + '</p>';
    else if (lim.reliable) body = '<p class="small">Настроено по ' + lim.n + ' здоровым клубням этой партии.</p>';
    else body = '<p class="p-flag">На этом сорте модель ненадёжна: даже здоровые клубни она принимает за гнилые. Подсказка отключена, осматривайте клубни сами.</p>';
    return '<section class="card"><h2 class="h2">Настройка под партию</h2><div class="mt18">' + body + '</div>' +
      (sample ? '' : '<label class="btn-line mt18" style="position:relative">Добавить фото здоровых<input class="p-file" type="file" accept="image/*" multiple data-sample="1"></label>' + (lim.n ? '<button class="btn-text muted" type="button" data-act="sample-reset">Сбросить настройку</button>' : '')) + '</section>';
  }
  function screenTuber() {
    if (!modelReady) Tuber.prepare().then(function () { modelReady = true; if (tuber && tuber.busy) redrawTuber(); }, function () { /* The error is shown when a photo is checked. */ });
    var log = S.tubers || [];
    return '<section class="screen">' + topbar('home', S.batch.code) +
      '<header class="head"><h1 class="title">Проверить клубень</h1><p class="sub">Положите клубень на белый лист и снимите сверху целиком. Модель подскажет, похоже ли на гниль.</p></header>' +
      '<section class="card" id="tuber-card">' + (tuber && tuber.photo ? '<img class="p-photo p-tuber" src="' + tuber.photo + '" alt="Снимок клубня">' : '<div class="p-photo p-photo-empty">Фото ещё нет</div>') +
      '<label class="btn p-cam">' + (tuber ? 'Снять другой' : 'Снять камерой телефона') + '<input class="p-file" type="file" accept="image/*" capture="environment" data-tuber="1"></label>' +
      '<label class="btn-line p-pick">Выбрать готовое фото<input class="p-file" type="file" accept="image/*" data-tuber="1"></label>' + tuberHint() + '</section>' + exampleRow() +
      (log.length ? '<section class="card"><div class="card-head"><h2 class="h2">Проверено клубней</h2><span class="small muted">' + log.length + '</span></div><ul class="p-list">' + log.slice(-5).reverse().map(function (x) { return '<li>Модель: ' + esc(HINT[x.v][1].toLowerCase()) + '. Вы: ' + SAID[x.h] + '.</li>'; }).join('') + '</ul></section>' : '') +
      sampleCard() +
      '<p class="small muted mt18">Лучше всего модель работает на жёлтом картофеле. На мелком красном сорте она часто ошибалась. Паршу, позеленение и внутренние дефекты здесь не определяет. На вердикт по машине подсказка не влияет.</p></section>';
  }
  async function photoCanvas(file) {
    var url = URL.createObjectURL(file);
    try {
      var img = new Image(); img.src = url; await img.decode();
      var k = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      var g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
      return c;
    } finally { URL.revokeObjectURL(url); }
  }
  // Redraw in place: keep the scroll position so that the answer appears where the person is looking.
  function redrawTuber() { if (location.hash === '#tuber') { var y = window.scrollY; app.innerHTML = screenTuber(); window.scrollTo(0, y); } }
  async function checkTuber(file) {
    var mine = tuber = { busy: true, photo: null };
    redrawTuber();
    try {
      var c = await photoCanvas(file); mine.photo = c.toDataURL('image/jpeg', 0.8); redrawTuber();
      await new Promise(function (ok) { setTimeout(ok, 30); });
      var r = await Tuber.check(c); if (r.ok) mine.p = r.p; else mine.error = r.issue;
    } catch (e) { mine.error = mine.photo ? 'Модель не загрузилась. Проверьте связь и попробуйте ещё раз.' : 'Не удалось прочитать фото.'; }
    mine.busy = false;
    if (tuber === mine) redrawTuber();
  }
  async function addSample(files) {
    var batch = S, bad = 0; sample = { done: 0, total: files.length }; redrawTuber();
    for (var i = 0; i < files.length; i++) {
      try { var r = await Tuber.check(await photoCanvas(files[i])); if (r.ok) (batch.healthy = batch.healthy || []).push(Math.round(r.p * 1e4) / 1e4); else bad++; } catch (e) { bad++; }
      sample.done++; redrawTuber(); await new Promise(function (ok) { setTimeout(ok, 0); });
    }
    sample = null; if (S !== batch) return;
    batch.healthy = (batch.healthy || []).slice(-200); save(); redrawTuber();
    if (bad) toast('Не подошло фото: ' + bad + '. Нужен один клубень на ровном листе');
  }
  function saveTuber(h) {
    if (!tuber || typeof tuber.p !== 'number') return;
    S.tubers = (S.tubers || []).concat({ v: Tuber.verdict(tuber.p, limitsNow()), h: h, ts: Date.now() }).slice(-60);
    tuber = null; save(); toast('Записано: ' + SAID[h]); render();
  }
  function tuberReport() {
    // At the distribution centre this comes from the network: trust only known values.
    var log = (Array.isArray(S.tubers) ? S.tubers : []).filter(function (x) { return x && HINT.hasOwnProperty(x.v) && SAID.hasOwnProperty(x.h); });
    if (!log.length) return '';
    var n = function (f) { return log.filter(f).length; }, missed = n(function (x) { return x.v === 'clear' && x.h === 'rot'; });
    return '<section class="card"><div class="card-head"><h2 class="h2">Клубни крупным планом</h2><span class="small muted">' + log.length + '</span></div><table class="p-table"><tbody>' +
      '<tr><td>Модель: похоже на гниль</td><td class="v">' + n(function (x) { return x.v === 'rot'; }) + '</td></tr><tr><td>Модель не уверена</td><td class="v">' + n(function (x) { return x.v === 'unsure'; }) + '</td></tr>' +
      '<tr><td>Поставщик подтвердил гниль</td><td class="v">' + n(function (x) { return x.h === 'rot'; }) + '</td></tr></tbody></table>' +
      (missed ? '<p class="small mt18">Из них модель не заметила: ' + missed + '</p>' : '') + '<p class="small muted mt18">Выборочные клубни, а не проба: в доли и светофор они не входят.</p></section>';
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
      var LV = { green: 'в норме', yellow: 'на грани', red: 'выше порога' };
      var rule = prof.lights[x[0]], v = r.shares ? r.shares[x[0]] : null, l = r.lights ? r.lights[x[0]] : null;
      // The scale ends at 1.5 of the red line; a larger value sticks to the right edge.
      var top = rule.yellow * 1.5, at = function (n) { return Math.min(100, n / top * 100).toFixed(1) + '%'; };
      var lim = rule.green === rule.yellow ? 'порог ' + fmt(rule.green, 0) + ' %' : 'норма до ' + fmt(rule.green, 0) + ' %, красный выше ' + fmt(rule.yellow, 0) + ' %';
      return '<div class="p-metric ' + (l || '') + '"><div class="p-metric-head"><b>' + x[1] + '</b><span class="p-value">' + (v === null ? '—' : pct(v)) + '</span>' + (l ? '<span class="p-badge ' + { green: 'clean', yellow: 'nonstd', red: 'defect' }[l] + '">' + LV[l] + '</span>' : '') + '</div>' +
        '<div class="p-gauge" aria-hidden="true" style="--g:' + at(rule.green) + ';--y:' + at(rule.yellow) + '">' + (v === null ? '' : '<i style="left:' + at(v) + '"></i>') + '</div><p class="small muted">' + lim + ' <span class="p-tag">' + SRC[rule.source] + '</span></p></div>';
    }).join('');
    var flags = r.flags.map(function (f) { return '<p class="p-flag' + (f.red ? ' red' : '') + '">' + esc(f.text) + '</p>'; }).join('');
    var pic = function (o) { return o && (o.photo || o.photoUrl) || null; };
    var photos = S.plan.filter(function (x) { return pic(S.points[x.n]); }).slice(0, 4).map(function (x) { return '<img class="p-photo" src="' + esc(pic(S.points[x.n])) + '" alt="Лоток, точка ' + x.n + '">'; }).join('') + (pic(S.slice) ? '<img class="p-photo" src="' + esc(pic(S.slice)) + '" alt="Срезы клубней">' : '');
    var decisions = ['Принять', 'Перебрать', 'Заменить паллеты', 'Не везти'];
    var above = r.above === null ? '' : '<p class="small muted mt18">Вероятность, что брака в партии больше ' + fmt(prof.lights.defect.yellow, 0) + ' %: <b>' + fmt(r.above * 100, 0) + ' %</b>. Считается по ' + (r.tubers + r.cut) + ' клубням: чем больше проба, тем точнее.</p>';
    return '<section class="screen p-rc">' + hero(RC_ROOM ? null : 'rc', esc(b.rc || 'РЦ'), 'Отчёт до выезда машины', esc(b.variety || 'Картофель') + ', ' + fmt(b.massT, 0) + ' т, ' + esc(b.supplier),
        'Партия ' + esc(b.code) + ', ' + (b.source === 'storage' ? 'из хранилища' : 'с поля') + (b.truck ? '. ' + esc(b.truck) : '')) +
      lightCard(r) +
      '<section class="card"><h2 class="h2">Доли по массе пробы</h2><p class="small muted">' + fmt(r.kg) + ' кг, ' + r.tubers + ' клубней. Пороги: ' + esc(prof.name) + '</p>' + rows +
      (r.slice ? '<p class="small muted mt18">Срез учтён: ' + r.cut + ' клубней, брак внутри ' + pct(r.slice.defect) + ', нестандарт ' + pct(r.slice.nonstd) + ' по штукам.</p>' : '') +
      (r.top.length ? '<p class="small mt18">Чаще всего: ' + esc(r.top.join(', ')) + '</p>' : '') + above + '</section>' +
      (flags ? '<section class="card"><h2 class="h2">Флаги</h2>' + flags + '</section>' : '') +
      heatCard(r) + tuberReport() +
      (photos ? '<section class="card"><h2 class="h2">Фото</h2><div class="mt18">' + photos + '</div></section>' : '') +
      '<section class="card"><h2 class="h2">Не проверено удалённо</h2><ul class="p-list"><li>Запах и вкус, в том числе застуженность</li><li>Нитраты и пестициды: по документам поставщика</li><li>Паллеты, из которых не брали пробу</li><li>Синяки от погрузки и дороги: проявятся за 24–48 часов</li><li>Твёрдость и слизь: со слов поставщика</li></ul></section>' +
      '<section class="card no-print p-decide"><h2 class="h2">Решение эксперта РЦ</h2><p class="small muted">' + (r.complete ? 'Проба закончена.' : 'Проба ещё не закончена: решение можно принять, но отчёт предварительный.') + ' Последнее слово за вами.</p><div class="p-decisions two">' + decisions.map(function (d) { return '<button class="btn-line" type="button" data-decide="' + d + '" aria-pressed="' + (S.decision === d) + '">' + d + '</button>'; }).join('') + '</div>' +
      '<button class="btn-text mt18" type="button" data-act="print">Скачать отчёт PDF</button></section></section>';
  }

  // ---------- Model ----------
  function modelBox() {
    if (!draft) return '';
    if (draft.busy) return '<p class="p-model">Модель смотрит фото…</p>';
    if (draft.modelError) return '<p class="p-model">' + esc(draft.modelError) + ' Отметьте клубни вручную.</p>';
    var m = draft.model;
    if (!m) return '<p class="small muted mt18">' + (MODEL_URL ? 'После снимка модель подскажет, сколько клубней с браком и нестандартом, и сверит номер паллеты на карточке. Цифры вы проверяете сами.' : 'Модель не подключена: отметьте клубни вручную.') + '</p>';
    if (!m.photo_ok) return '<p class="p-model p-warn"><b>Переснимите.</b> ' + esc(m.photo_issue || '') + '</p>';
    var q = m.quarantine, quar = [q.moth && 'похоже на моль', q.bacterial_rot && 'похоже на бактериальную гниль', q.frozen && 'похоже на подмороженные клубни'].filter(Boolean);
    var label = '';
    if (draft.mode === 'tray') {
      if (draft.labelPallet && draft.labelPallet !== draft.expected) label = '<p class="p-model p-bad"><b>На карточке паллета ' + draft.labelPallet + ', а по плану ' + draft.expected + '.</b> Точка не будет засчитана. Возьмите пробу с паллеты ' + draft.expected + '. <button class="text-link" type="button" data-act="label-ok">Модель ошиблась, номер верный</button></p>';
      else if (m.pallet_label === draft.expected) label = '<p class="small s-low">Номер паллеты на карточке совпал с планом: ' + draft.expected + '.</p>';
      else label = '<p class="small muted">Номер паллеты на фото не прочитан: положите карточку цифрами к камере.</p>';
    }
    return '<div class="p-model"><b>Подсказка модели</b> <span class="small muted">уверенность ' + Math.round(m.confidence * 100) + ' %</span>' +
      '<p class="small">Видно клубней: ' + m.tubers_visible + '. Брак: ' + m.defect + ', нестандарт: ' + m.nonstd + (m.offsize ? ', вне калибра: ' + m.offsize : '') + '.</p>' +
      '<p class="small">' + esc(m.explanation) + '</p>' + label +
      (quar.length ? '<p class="p-model p-bad">' + esc(quar.join(', ')) + '. Проверьте клубни и отметьте на экране «Погрузка».</p>' : '') +
      '<p class="small muted">Штуки и виды дефектов модель вписала в форму ниже. Проверьте их и взвесьте кучки: доли считаются по массе.</p></div>';
  }
  function refreshModelBox() { var b = document.getElementById('model-box'); if (b) b.innerHTML = modelBox(); }
  function fillFromModel(m) {
    var f = document.getElementById(draft.mode === 'tray' ? 'point-form' : 'slice-form');
    if (!f || !m.photo_ok) return;
    var set = function (name, v) { if (f[name] && !f[name].value) f[name].value = v ? String(v) : ''; };
    if (draft.mode === 'tray') { set('defectCount', m.defect); set('nonstdCount', m.nonstd); }
    else { set('defect', m.defect); set('nonstd', m.nonstd); }
    m.defects.forEach(function (d) {
      if (draft.types.indexOf(d.type) >= 0) return;
      var chip = f.querySelector('[data-chip="' + d.type.replace(/"/g, '') + '"]');
      if (chip) { draft.types.push(d.type); chip.setAttribute('aria-pressed', 'true'); }
    });
  }
  async function askModel() {
    if (!MODEL_URL || !draft || !draft.photo) return;
    var mine = draft, prof = Calc.PROFILES[S.batch.profile];
    mine.busy = true; mine.modelError = null; refreshModelBox();
    var ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, MODEL_TIMEOUT);
    try {
      var res = await fetch(MODEL_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal, body: JSON.stringify({
        image: mine.photo, mode: mine.mode, expected_pallet: mine.expected, tubers: Math.max(1, Math.min(200, mine.tubers || 25)),
        caliber_mm: prof.caliber[S.batch.shape], profile: prof.name }) });
      var out = await res.json().catch(function () { return null; });
      if (!res.ok || !out || !out.ok) throw new Error(out && out.error === 'timeout' ? 'Модель не успела ответить.' : 'Модель недоступна.');
      mine.model = out.result;
      mine.labelPallet = mine.mode === 'tray' && out.result.pallet_label && out.result.pallet_label !== mine.expected ? out.result.pallet_label : null;
    } catch (e) {
      mine.model = null; mine.modelError = e.name === 'AbortError' ? 'Модель не успела ответить.' : e.message === 'Failed to fetch' ? 'Нет связи с моделью.' : e.message;
    } finally { clearTimeout(timer); mine.busy = false; }
    if (draft === mine) { refreshModelBox(); if (mine.model) fillFromModel(mine.model); }
  }

  // ---------- Sync with the distribution centre: one ntfy topic per batch ----------
  // The supplier publishes a snapshot without photos (photos go as ntfy attachments), the RC sends back its decision.
  var NTFY = 'https://ntfy.sh', syncState = 'off', lastId = null, pubTimer = null, uploading = {};
  function newRoom() { var c = 'abcdefghjkmnpqrstuvwxyz23456789', r = 'apron-'; for (var i = 0; i < 10; i++) r += c[Math.floor(Math.random() * c.length)]; return r; }
  function room() { return RC_ROOM || (S && S.room) || null; }
  function rcLink() { return location.origin + location.pathname + '?role=rc&room=' + encodeURIComponent(S.room); }
  function syncLine() { return syncState === 'online' ? 'На связи с ' + (RC_ROOM ? 'поставщиком' : 'РЦ') : syncState === 'offline' ? 'Нет связи, повторяем' : 'Подключаемся…'; }
  function shareCard() {
    if (!S.room) return '<section class="card no-print"><h2 class="h2">Отправить в РЦ</h2><p class="small muted">РЦ увидит отчёт на своём устройстве и пришлёт решение сюда. Данные идут через открытый сервис ntfy.sh: в них нет ничего, кроме этой партии.</p><button class="btn-line mt18" type="button" data-act="share">Создать ссылку для РЦ</button></section>';
    return '<section class="card no-print"><div class="card-head"><h2 class="h2">Ссылка для РЦ</h2><span class="small muted">' + esc(syncLine()) + '</span></div><p class="small" style="overflow-wrap:anywhere">' + esc(rcLink()) + '</p><button class="btn-line mt18" type="button" data-act="copy-link">Скопировать ссылку</button>' + (S.decision ? '<p class="small mt18">Решение РЦ: <b>' + esc(S.decision) + '</b></p>' : '') + '</section>';
  }
  async function post(obj) {
    try { var res = await fetch(NTFY + '/' + room(), { method: 'POST', body: JSON.stringify(obj) }); syncState = res.ok ? 'online' : 'offline'; return res.ok; }
    catch (e) { syncState = 'offline'; return false; }
  }
  function slim(o) {
    if (!o) return o;
    var out = {}; Object.keys(o).forEach(function (k) { if (k !== 'photo' && k !== 'model') out[k] = o[k]; });
    if (o.model) out.model = { c: o.model.confidence, d: o.model.defect, n: o.model.nonstd };
    return out;
  }
  function snapshot() {
    var pts = {}; Object.keys(S.points).forEach(function (k) { pts[k] = slim(S.points[k]); });
    return { t: 'snap', ts: Date.now(), s: { v: 1, batch: S.batch, plan: S.plan, points: pts, slice: slim(S.slice), flags: S.flags, decision: S.decision, tubers: S.tubers || [] } };
  }
  async function uploadPhoto(o, name) {
    if (!o || !o.photo || o.photoUrl || uploading[name]) return false;
    uploading[name] = true;
    try {
      var blob = await (await fetch(o.photo)).blob();
      var res = await fetch(NTFY + '/' + room() + '?filename=' + encodeURIComponent(name + '.jpg'), { method: 'PUT', body: blob });
      var body = res.ok ? await res.json() : null, url = body && body.attachment && body.attachment.url;
      if (url && url.indexOf(NTFY + '/') === 0) { o.photoUrl = url; return true; }
    } catch (e) { /* The report goes without this photo. */ }
    finally { uploading[name] = false; }
    return false;
  }
  function schedulePublish() {
    if (!S || !S.room) return;
    clearTimeout(pubTimer);
    pubTimer = setTimeout(async function () {
      var changed = false;
      for (var i = 0; i < S.plan.length; i++) changed = (await uploadPhoto(S.points[S.plan[i].n], 'tochka-' + S.plan[i].n)) || changed;
      changed = (await uploadPhoto(S.slice, 'srez')) || changed;
      if (changed) { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* Numbers are already saved. */ } }
      await post(snapshot());
      refreshShare();
    }, 800);
  }
  function refreshShare() { if (!RC_ROOM && location.hash.slice(1) === 'home' || (!RC_ROOM && !location.hash)) render(); }
  async function readSnap(m) {
    if (m.message) { try { return JSON.parse(m.message); } catch (e) { /* Big snapshots arrive as an attachment. */ } }
    if (m.attachment && m.attachment.url && m.attachment.url.indexOf(NTFY + '/') === 0) { try { return await (await fetch(m.attachment.url)).json(); } catch (e) { return null; } }
    return null;
  }
  function validSnap(x) { return x && x.t === 'snap' && x.s && x.s.v === 1 && x.s.batch && Array.isArray(x.s.plan) && x.s.plan.length <= 60 && x.s.points && typeof x.s.points === 'object' && x.s.slice && x.s.flags && Calc.PROFILES[x.s.batch.profile]; }
  async function poll() {
    if (!room()) return;
    try {
      var res = await fetch(NTFY + '/' + room() + '/json?poll=1&since=' + (lastId || '12h'), { cache: 'no-store' });
      if (!res.ok) throw new Error('poll');
      var lines = (await res.text()).split('\n').filter(Boolean), dirty = false;
      for (var i = 0; i < lines.length; i++) {
        var m; try { m = JSON.parse(lines[i]); } catch (e) { continue; }
        if (m.event !== 'message') continue;
        lastId = m.id;
        if (RC_ROOM) {
          if (m.attachment && /^(tochka|srez)/.test(m.attachment.name || '')) continue;
          var x = await readSnap(m);
          if (validSnap(x)) { var mine = S && S.decision; S = x.s; if (mine && !S.decision) S.decision = mine; dirty = true; }
          else if (x && x.t === 'decision' && S) { S.decision = String(x.d).slice(0, 40); dirty = true; }
        } else if (S) {
          var y = null; try { y = JSON.parse(m.message); } catch (e) { /* Not a decision. */ }
          if (y && y.t === 'decision' && typeof y.d === 'string' && S.decision !== y.d.slice(0, 40)) { S.decision = y.d.slice(0, 40); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } dirty = true; toast('РЦ решил: ' + S.decision); }
        }
      }
      var was = syncState; syncState = 'online';
      // The supplier may be typing on a form: redraw only the overview screens.
      if (dirty || was !== 'online') { if (RC_ROOM || ['', 'home', 'rc'].indexOf(location.hash.slice(1)) >= 0) render(); }
    } catch (e) { if (syncState !== 'offline') { syncState = 'offline'; if (RC_ROOM) render(); } }
  }
  setInterval(poll, 4000);
  if (room()) { poll(); if (!RC_ROOM) schedulePublish(); }

  // ---------- Router and events ----------
  function render() {
    if (RC_ROOM) {
      app.innerHTML = S ? screenRC() : '<section class="screen">' + topbar(null, 'РЦ') + '<header class="head"><h1 class="title">Ждём поставщика</h1><p class="sub">Отчёт появится здесь, как только поставщик сохранит данные партии. Страницу можно не обновлять.</p><p class="small muted">' + esc(syncLine()) + '</p></header></section>';
      return;
    }
    var route = location.hash.slice(1) || (S ? 'home' : 'start');
    if (!S && route !== 'form') route = 'start';
    var m = route.match(/^point-(\d+)$/);
    if (!m && !(route === 'slice') && draft) draft = null;
    if (route !== 'tuber') tuber = null;
    app.innerHTML = route === 'start' ? screenStart() : route === 'form' ? screenForm() : route === 'plan' ? screenPlan() : m ? screenPoint(Number(m[1])) : route === 'slice' ? screenSlice() : route === 'load' ? screenLoad() : route === 'tuber' ? screenTuber() : route === 'rc' ? screenRC() : screenHome();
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
    var t = e.target.closest('[data-go],[data-act],[data-chip],[data-decide],[data-example]');
    if (!t) return;
    if (t.dataset.go) { go(t.dataset.go); return; }
    if (t.dataset.example) {
      fetch('examples/' + t.dataset.example + '.jpg').then(function (res) { if (!res.ok) throw new Error('example'); return res.blob(); }).then(function (b) { window.scrollTo(0, 0); return checkTuber(b); }).catch(function () { toast('Пример не загрузился, проверьте связь'); });
      return;
    }
    if (t.dataset.chip) { var on = t.getAttribute('aria-pressed') !== 'true'; t.setAttribute('aria-pressed', String(on)); var list = draft.types, i = list.indexOf(t.dataset.chip); if (on && i < 0) list.push(t.dataset.chip); if (!on && i >= 0) list.splice(i, 1); return; }
    if (t.dataset.decide) {
      S.decision = t.dataset.decide;
      if (RC_ROOM) { post({ t: 'decision', d: S.decision, ts: Date.now() }).then(function (ok) { toast(ok ? 'Решение отправлено поставщику' : 'Нет связи: решение не отправлено'); }); }
      else { save(); toast('Решение РЦ: ' + S.decision); }
      render(); return;
    }
    var act = t.dataset.act;
    if (act === 'example') { S = Calc.example(); save(); go('home'); }
    if (act === 'share') { S.room = S.room || newRoom(); save(); render(); }
    if (act === 'copy-link') { navigator.clipboard.writeText(rcLink()).then(function () { toast('Ссылка для РЦ скопирована'); }, function () { toast('Скопируйте ссылку вручную'); }); }
    if (act === 'reset' && confirm('Удалить эту партию и все её точки с этого устройства?')) { S = null; save(); go('start'); }
    if (act === 'print') window.print();
    if (act === 'tuber-rot') saveTuber('rot');
    if (act === 'tuber-fine') saveTuber('fine');
    if (act === 'sample-reset') { S.healthy = []; save(); redrawTuber(); }
    if (act === 'label-ok') { draft.labelPallet = null; refreshModelBox(); }
  });
  app.addEventListener('change', async function (e) {
    if (e.target.matches('[data-tuber]') && e.target.files[0]) { checkTuber(e.target.files[0]); return; }
    if (e.target.matches('[data-sample]') && e.target.files.length) { addSample(Array.from(e.target.files)); return; }
    if (!e.target.matches('[data-photo]') || !e.target.files[0]) return;
    // Swap only the picture: a full render would drop what the supplier has already typed.
    try {
      draft.photo = await readPhoto(e.target.files[0]);
      var old = app.querySelector('.p-photo'), img = document.createElement('img');
      img.className = 'p-photo'; img.src = draft.photo; img.alt = 'Снимок пробы'; old.replaceWith(img);
      e.target.parentNode.firstChild.textContent = 'Переснять';
      draft.model = null; draft.labelPallet = null; askModel();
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
  app.addEventListener('input', function (e) { if (draft && e.target.name === (draft.mode === 'slice' ? 'cut' : 'tubers')) draft.tubers = Number(e.target.value) || draft.tubers; });
  window.addEventListener('hashchange', render);
  // Link for a first look: ?try=tuber opens the check of one tuber on the example batch.
  if (!RC_ROOM && PARAMS.get('try') === 'tuber') {
    if (!S) { S = Calc.example(); save(); }
    history.replaceState(null, '', location.pathname + '#tuber');
  }
  render();
})();
