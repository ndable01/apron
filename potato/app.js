// Apron, potato: Apron plans the sample, checks the supplier's figures against photos and devices,
// counts shares by mass and shows the distribution centre what each figure is based on.
(function () {
  'use strict';
  var Calc = window.PotatoCalc, Tuber = window.PotatoTuber;
  var KEY = 'apron-potato-v1', DEMO = 'apron-potato-demo', OPEN = 'apron-potato-open';
  var app = document.getElementById('app');
  var PARAMS = new URLSearchParams(location.search);
  var ROOM_RE = /^apron-[a-z0-9]{6,20}$/;
  var RC_ROOM = PARAMS.get('role') === 'rc' && ROOM_RE.test(PARAMS.get('room') || '') ? PARAMS.get('room') : null;
  var S = RC_ROOM ? null : load();
  var draft = null, change = null;
  function phone() { return window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 700; }
  // The same relay as for tomatoes, potato route. Until it answers, the supplier marks everything by hand.
  var MODEL_URL = window.ApronCore ? window.ApronCore.CONFIG.analyzeUrl.replace(/\/inspect$/, '/inspect-potato') : null;
  var MODEL_TIMEOUT = 30000;

  function stored(key) {
    try { var s = JSON.parse(localStorage.getItem(key)); if (s && s.v === 1 && s.batch && Array.isArray(s.plan)) return s; } catch (e) { /* Private mode or broken data: start over. */ }
    return null;
  }
  function put(key, value) { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); return true; } catch (e) { return false; } }
  function keyOf(s) { return s.demo ? DEMO : KEY; }
  function load() {
    var old = stored(KEY);
    // Before the split the example lived in the working slot.
    if (old && (old.demo || old.batch.example)) { if (old.demo && !stored(DEMO)) put(DEMO, JSON.stringify(old)); put(KEY, null); old = null; }
    var last = null; try { last = localStorage.getItem(OPEN); } catch (e) { /* ignore */ }
    return last === 'demo' ? stored(DEMO) : last === 'work' || last === null ? old : null;
  }
  function openBatch(state) {
    S = state; draft = tuber = sample = change = null; lastId = S && S.lastId || null; syncState = 'off'; uploading = {}; unsent = false; tries = 0; lost = false;
    put(OPEN, S ? S.demo ? 'demo' : 'work' : '');
    if (S) { save(); if (S.demo) warm(); }
  }
  function save() {
    if (RC_ROOM || !S) return;
    schedulePublish();
    if (put(keyOf(S), JSON.stringify(S))) return;
    // Photos are the heavy part: keep the numbers even if the photos do not fit.
    Object.keys(S.points).forEach(function (k) { S.points[k].photo = null; }); S.slice.photo = null;
    toast(put(keyOf(S), JSON.stringify(S)) ? 'Места в браузере мало: фото не сохранились, цифры сохранены' : 'Не удалось сохранить партию');
  }
  function esc(v) { return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(x, d) { if (x === null || x === undefined || !Number.isFinite(x)) return '—'; return x.toFixed(d === undefined ? 1 : d).replace('.', ','); }
  function pct(x) { return fmt(x) + ' %'; }
  function toast(text) { var t = document.getElementById('toast'); t.textContent = text; t.hidden = false; clearTimeout(toast.timer); toast.timer = setTimeout(function () { t.hidden = true; }, 3200); }
  function go(route) { if (location.hash.slice(1) === route) render(); else location.hash = route; }
  function mark() { return S && !RC_ROOM ? '<button class="wordmark" type="button" data-go="start" aria-label="Apron, на первый экран">Apron</button>' : '<span class="wordmark">Apron</span>'; }
  function topbar(back, right, mid) {
    return '<div class="topbar">' + (back ? '<button class="back" type="button" data-go="' + back + '">' + (back === 'home' ? 'К партии' : 'Назад') + '</button>' : mark()) + (mid ? '<b class="p-mid">' + mid + '</b>' : '') + '<span class="small muted">' + (right || '') + '</span></div>';
  }
  function seg(active) {
    return '<nav class="seg no-print" aria-label="Роль"><' + (active === 'sup' ? 'span aria-current="page"' : 'button type="button" data-go="home"') + '>Поставщик</' + (active === 'sup' ? 'span' : 'button') + '><' + (active === 'rc' ? 'span aria-current="page"' : 'button type="button" data-go="rc"') + '>Отчёт РЦ</' + (active === 'rc' ? 'span' : 'button') + '></nav>';
  }
  var LIGHT = { green: 'Зелёный', yellow: 'Жёлтый', red: 'Красный' };
  var SRC = { spec: 'спецификация', assumption: 'допущение команды' };
  var INNER = { clean: 'чисто', nonstd: 'нестандарт', defect: 'брак' };
  function cap(t) { return t ? t.charAt(0).toUpperCase() + t.slice(1) : ''; }

  // ---------- Screens ----------
  function screenStart() {
    var work = stored(KEY), demo = stored(DEMO), d = demo || Calc.example(), r = Calc.evaluate(d);
    return '<section class="screen p-start"><div class="topbar"><span class="wordmark">Apron</span>' + (work ? '<button class="p-ghost" type="button" data-act="open-work">Продолжить партию ' + esc(work.batch.code) + '</button>' : '<button class="p-ghost" type="button" data-go="new">Новая партия</button>') + '</div>' +
      '<div class="p-intro"><h1 class="p-hero">Проверка картофеля <em>до отгрузки</em></h1>' +
      '<p class="p-lead">Apron выбирает точки отбора и рассчитывает долю брака. Эксперт РЦ решает, отправлять ли машину.</p>' +
      '<div class="actions"><button class="btn" type="button" data-act="open-demo"><span>Открыть демо-партию<small>' + esc(d.batch.variety) + ' · ' + fmt(d.batch.massT, 0) + ' т · ' + r.done + ' из ' + r.total + ' точек</small></span></button><button class="btn-line" type="button" data-act="demo-tuber">Проверить клубень по фото</button></div>' +
      (demo ? '<button class="p-ghost p-again" type="button" data-act="demo-new">Начать демо заново</button>' : '') + '</div>' +
      '<div class="p-stage" aria-hidden="true"><svg viewBox="0 0 390 300" preserveAspectRatio="none"><path d="M-30 282C120 282 130 60 420 44" fill="none" stroke="currentColor" stroke-width="58"/></svg><img src="tuber.webp" alt="" width="860" height="521"></div>' +
      '<p class="p-credit">РЦ — распределительный центр сети. Фото клубня: <a href="https://data.mendeley.com/datasets/4vty9rz7zw" target="_blank" rel="noopener">датасет Diamant</a>, CC BY 4.0, фон убран</p></section>';
  }
  function field(label, name, value, type, extra) {
    return '<label>' + label + '<input name="' + name + '" type="' + (type || 'text') + '" value="' + esc(value) + '"' + (extra || '') + '></label>';
  }
  function select(label, name, value, options) {
    return '<label>' + label + '<select name="' + name + '">' + options.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === value ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></label>';
  }
  function screenForm(edit) {
    var b = edit ? S.batch : { profile: 'magnit', code: '', supplier: '', variety: '', skin: 'белая', shape: 'round', season: 'late', source: 'storage', storageTemp: '', pallets: 20, netsPerPallet: 40, netKg: 25, massT: 20, sortedAt: '', tempC: '', truck: '', rc: '' };
    var sorted = b.sortedAt ? new Date(Date.parse(b.sortedAt) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
    return '<section class="screen p-narrow">' + topbar(edit ? 'home' : 'start') +
      '<header class="head"><h1 class="title">' + (edit ? 'Партия' : 'Новая партия') + '</h1><p class="sub">От сети зависят пороги, от формы клубня — калибр, от числа паллет — план отбора.</p></header>' +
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
      '</fieldset>' + (edit ? '<p class="field-help">Если поменять число паллет, план отбора составится заново, и снятые точки сбросятся.</p>' : '') +
      '<p class="form-error small s-high" id="form-error" hidden></p><div class="actions"><button class="btn" type="submit">' + (edit ? 'Сохранить' : 'Создать партию и план отбора') + '</button></div></form></section>';
  }
  function submitForm(form) {
    var d = new FormData(form), get = function (k) { return String(d.get(k) || '').trim(); }, n = function (k) { var v = Number(get(k).replace(',', '.')); return get(k) === '' || !Number.isFinite(v) ? null : v; };
    var b = { profile: get('profile'), rc: get('rc'), code: get('code'), supplier: get('supplier'), variety: get('variety'), skin: get('skin'), shape: get('shape'), season: get('season'), source: get('source'), storageTemp: n('storageTemp'), pallets: n('pallets'), netsPerPallet: n('netsPerPallet'), netKg: n('netKg'), massT: n('massT'), sortedAt: get('sortedAt') ? new Date(get('sortedAt')).toISOString() : null, truck: get('truck') };
    var err = !b.code ? 'Укажите номер партии' : !b.supplier ? 'Укажите поставщика' : !Number.isInteger(b.pallets) || b.pallets < 1 || b.pallets > 60 ? 'Число паллет от 1 до 60' : null;
    if (err) { var e = document.getElementById('form-error'); e.textContent = err; e.hidden = false; return; }
    if (S && location.hash === '#form') {
      var replan = b.pallets !== S.batch.pallets;
      b.tempC = S.batch.tempC; b.tempSrc = S.batch.tempSrc; S.batch = b;
      if (replan) { S.plan = Calc.makePlan(b.pallets); S.points = {}; }
      changed(); save();
    } else { b.tempC = null; openBatch(Calc.emptyState(b)); }
    go('home');
  }

  function changed() { S.decision = null; S.decisionVia = null; change = null; }
  function nextPoint() { return S.plan.find(function (p) { return !Calc.pointCounted(S.points[p.n], p.p); }) || null; }

  function stepRow(n, title, plain, sum, done, route, extra) {
    return '<button class="p-step' + (done ? ' done' : '') + '" type="button" data-go="' + route + '"><span class="p-num">' + (done ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg><span class="p-sr">Готово</span>' : n) + '</span><span class="p-step-text"><b>' + title + '</b><span>' + sum + '</span>' + (done ? '' : '<span class="p-plain">' + plain + '</span>') + (extra || '') + '</span><span class="p-chev" aria-hidden="true"></span></button>';
  }
  function planBar() {
    return '<span class="p-bar" aria-hidden="true">' + S.plan.map(function (x) { var pt = S.points[x.n]; return '<i class="' + (pt && pt.labelPallet && pt.labelPallet !== x.p ? 'wrong' : Calc.pointLevel(pt)) + '"></i>'; }).join('') + '</span>';
  }
  function hero(role, right, title, sub, meta) {
    return '<div class="p-top"><div class="p-nav">' + mark() + (role ? seg(role) : '<span class="p-sync">' + esc(syncLine()) + '</span>') + '<span class="p-right">' + right + '</span></div><header class="head"><h1 class="title">' + title + (S.demo ? ' <span class="p-demo">Демо</span>' : '') + '</h1><p class="sub">' + sub + '</p>' + (meta ? '<p class="p-meta">' + meta + '</p>' : '') + '</header></div>';
  }
  // What to do with the truck. The colour only supports the words.
  function advice(r, rc) {
    if (!r.light) return ['Снимите первую точку', 'Рекомендация появится после первого взвешивания.'];
    var why = cap(r.reason || '');
    if (r.light === 'red') return [rc ? 'Не отгружать как есть' : 'Не отгружайте партию как есть', why];
    if (r.quality === 'green' && !r.complete && !r.inside) return ['Пока в пределах нормы', why || 'Проба ещё не закончена'];
    if (r.light === 'yellow') return [rc ? 'Нужно ваше согласование' : 'Согласуйте отгрузку с РЦ', why + (r.held ? '' : ' · Возможна переборка')];
    return ['Можно отгружать', why];
  }
  function decisionNote() {
    if (!S.decision) return '';
    var via = RC_ROOM ? { sending: 'отправляем поставщику…', failed: 'не отправлено, нет связи' }[sent] || 'отправлено поставщику' : S.decisionVia === 'link' ? 'получено по ссылке от РЦ' : 'выбрано на этом устройстве' + (S.room ? '' : ', по ссылке не отправлялось');
    return '<p class="p-decided" id="decided">Решение РЦ: <b>' + esc(S.decision) + '</b> <span>· ' + via + '</span>' + (RC_ROOM && sent === 'failed' ? ' <button class="text-link no-print" type="button" data-decide="' + esc(S.decision) + '">Повторить</button>' : '') + '</p>';
  }
  function lightCard(r, rc) {
    var a = advice(r, rc), soft = r.flags.filter(function (f) { return f.text !== r.reason; });
    return '<section class="p-verdict ' + (r.light || 'none') + '"><span class="p-lamps" aria-hidden="true"><i></i><i></i><i></i></span><div class="p-verdict-text"><p class="p-state">' + (r.light ? '<b>' + LIGHT[r.light] + '</b> · ' : '') + (r.complete ? 'Вердикт по пробе' : 'Предварительно: проба не закончена') + '</p><h2>' + a[0] + '</h2>' +
      (a[1] ? '<p class="p-why">' + esc(a[1]) + '</p>' : '') + (change && !rc ? '<p class="p-change">' + esc(change) + '</p>' : '') + (rc ? decisionNote().replace('class="p-decided"', 'class="p-decided p-print"') : decisionNote()) +
      soft.map(function (f) { return '<p class="p-soft' + (f.red ? ' red' : '') + '">' + esc(f.text) + '</p>'; }).join('') + '</div>' +
      '<dl class="p-facts"><div><dt>точек снято</dt><dd>' + r.done + '/' + r.total + '</dd></div><div><dt>проба</dt><dd>' + (r.kg ? fmt(r.kg) + ' кг' : '—') + '</dd></div><div><dt>клубней</dt><dd>' + (r.tubers || '—') + '</dd></div></dl></section>';
  }
  var PROOF = { proved: ['clean', 'подтверждено'], doubt: ['defect', 'расхождение'], word: ['nonstd', 'со слов поставщика'] };
  function badge(state) { return '<span class="p-badge ' + PROOF[state][0] + '">' + PROOF[state][1] + '</span>'; }
  function proofLine(p) { return 'Подтверждено точек: ' + p.proved + ' из ' + p.points.length + (p.doubt ? ', расхождений: ' + p.doubt : ''); }
  // What the figures are based on: a device, a photo checked by the model, or the supplier's word alone.
  function proofCard(r) {
    var p = r.proof; if (!p.points.length) return '';
    var issues = p.points.filter(function (x) { return x.state !== 'proved'; }).sort(function (a, b) { return (a.state === 'doubt' ? 0 : 1) - (b.state === 'doubt' ? 0 : 1); });
    var row = function (title, state, gaps) { return '<div class="p-proof-row"><div><b>' + title + '</b>' + badge(state) + '</div>' + (gaps && gaps.length ? '<p class="small">' + esc(gaps.join('; ')) + '</p>' : '') + '</div>'; };
    var n = p.points.length, w = function (k) { return p[k] ? '<i class="' + PROOF[k][0] + '" style="flex:' + p[k] + '"></i>' : ''; };
    return '<section class="card p-proof"><h2 class="h2">Чем подтверждены цифры</h2><p class="p-proof-sum"><b>' + p.proved + ' из ' + n + '</b> точек подтверждены фото, моделью и весами</p><div class="p-proof-bar" aria-hidden="true">' + w('proved') + w('doubt') + w('word') + '</div>' +
      issues.map(function (x) { return row('Паллета ' + Number(x.p) + ', ' + esc(x.level), x.state, x.gaps); }).join('') +
      (p.slice ? row('Срез', p.slice.state, p.slice.state === 'proved' ? ['фото проверила модель'] : p.slice.gaps) : '') +
      (p.temp ? row('Температура клубней', p.temp, [p.temp === 'proved' ? 'показание термощупа' : 'вписана вручную']) : '') +
      '<p class="small muted p-note">Без полного подтверждения партия не получает зелёный. ' + (S.demo ? 'Показания приборов здесь демонстрационные, как и ответы модели в готовых точках примера.' : '') + '</p></section>';
  }
  // Pallets to weigh again at the gate. The choice is made on the centre's side and is not sent to the supplier.
  var control = null;
  function controlCard(r) {
    var id = String(S.batch.code) + '|' + S.plan.map(function (x) { return x.p; }).join();
    if (!control || control.id !== id || control.pick.length < 2) {
      var pool = r.proof.points.map(function (x) { return x.p; }).filter(function (v, i, a) { return a.indexOf(v) === i; }), pick = [];
      while (pick.length < 2 && pool.length) pick.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      control = { id: id, pick: pick };
    }
    var doubt = r.proof.points.filter(function (x) { return x.state === 'doubt'; }).map(function (x) { return x.p; });
    var list = doubt.concat(control.pick).filter(function (v, i, a) { return a.indexOf(v) === i; });
    if (!list.length) return '';
    return '<section class="card"><h2 class="h2">Проверить при приёмке</h2><div class="p-control">' + list.map(function (v) { return '<span class="p-pallet ' + (doubt.indexOf(v) >= 0 ? 'defect' : 'planned') + '">' + Number(v) + '</span>'; }).join('') + '</div><p class="small muted">' + (doubt.length ? 'Красные: паллеты с расхождением. Остальные Apron выбрал случайно' : 'Паллеты Apron выбрал случайно') + ', в ссылке РЦ поставщик их не видит. Сверьте пробу с отчётом.</p></section>';
  }
  function nextStep(r) {
    var p = nextPoint(), t = S.batch.tempC;
    if (p) return [(r.done ? 'Завершить точку ' : 'Снять точку ') + p.n, 'Паллета ' + p.p + ', ' + p.level + ' · 25 клубней', 'point-' + p.n];
    if (!S.slice.cut) return ['Сделать срез', 'Один клубень, одно фото', 'slice'];
    if (t === null || t === undefined) return ['Измерить температуру', 'Последний шаг перед отчётом', 'load'];
    return ['Открыть отчёт РЦ', 'Проба закончена', 'rc'];
  }
  function screenHome() {
    var b = S.batch, r = Calc.evaluate(S), sl = S.slice, next = nextStep(r), hot = b.tempC !== null && b.tempC !== undefined;
    var sinceSort = b.sortedAt ? (Date.now() - Date.parse(b.sortedAt)) / 3600000 : null;
    return '<section class="screen p-home">' + hero('sup', '<button class="text-link" type="button" data-go="form">Изменить партию</button>', esc(b.variety || 'Картофель') + ' · ' + fmt(b.massT, 0) + ' т',
        esc(b.supplier) + ' → ' + esc(r.profile.name) + (b.rc ? ', ' + esc(b.rc) : ''),
        'Партия ' + esc(b.code) + ' · ' + b.pallets + ' паллет по ' + b.netsPerPallet + ' сеток · ' + (b.source === 'storage' ? 'из хранилища' : 'с поля')) +
      lightCard(r) +
      '<button class="p-next no-print" type="button" data-go="' + next[2] + '"><span><b>' + esc(next[0]) + '</b><span>' + esc(next[1]) + '</span></span><span class="p-chev" aria-hidden="true"></span></button>' +
      '<button class="p-feature no-print" type="button" data-go="tuber"><span><b>Проверить клубень по фото</b><span>Модель ищет гниль, решаете вы</span></span><img src="tuber.webp" alt="" width="860" height="521"></button>' +
      '<div class="p-steps">' +
      stepRow(1, 'План отбора', Calc.SAMPLE.points + ' случайных точек по ' + Calc.SAMPLE.perPoint + ' клубней', 'Снято ' + r.done + ' из ' + r.total, r.done >= r.total, 'plan', planBar()) +
      stepRow(2, 'Срез', 'Не раньше чем через 4 часа после сортировки' + (sinceSort !== null ? ', прошло ' + fmt(sinceSort, 0) + ' ч' : ''), sl.cut ? 'Внутри: ' + INNER[r.sliceSeen] : 'Один клубень, одно фото', (sl.cut || 0) >= Calc.SAMPLE.slice, 'slice') +
      stepRow(3, 'Погрузка', 'Температура с термощупа и признаки карантина', hot ? 'Клубни ' + fmt(b.tempC) + ' °C' : 'Не измерено', hot, 'load') +
      stepRow(4, 'Отчёт для РЦ', 'Рекомендация, доли по массе, карта машины', S.decision ? 'Решение РЦ: ' + esc(S.decision) : 'Ждёт решения РЦ', !!S.decision, 'rc') +
      '</div>' + heatCard(r) + proofCard(r) + shareCard() +
      '<div class="actions mt18 no-print">' + (S.demo ? '<button class="btn-text muted" type="button" data-act="demo-new">Начать демо заново</button>' : '<button class="btn-text muted" type="button" data-act="reset">Удалить партию</button>') + '</div></section>';
  }
  function heatCard(r) {
    var tiles = '', many = [], count = { clean: 0, nonstd: 0, defect: 0, planned: 0, wrong: 0, doubt: 0, off: 0 };
    for (var p = 1; p <= Math.min(60, S.batch.pallets); p++) {
      var pts = S.plan.filter(function (x) { return x.p === p; });
      var cls = '', sub = '';
      if (pts.length) {
        var levels = pts.map(function (x) { var pt = S.points[x.n]; return pt && pt.labelPallet && pt.labelPallet !== x.p ? 'wrong' : Calc.pointLevel(pt); });
        cls = levels.indexOf('wrong') >= 0 ? 'wrong' : levels.indexOf('defect') >= 0 ? 'defect' : levels.indexOf('nonstd') >= 0 ? 'nonstd' : levels.indexOf('clean') >= 0 ? 'clean' : 'planned';
        if (cls !== 'wrong' && r.proof.points.some(function (x) { return x.p === p && x.state === 'doubt'; })) cls = 'doubt';
        sub = pts.map(function (x) { return 'точка ' + esc(x.n) + ', ' + esc(x.level); }).join('; '); count[cls]++;
        if (pts.length > 1) many.push('Паллета ' + p + ': ' + sub);
      } else count.off++;
      tiles += '<span class="p-tile ' + cls + '" title="Паллета ' + p + (sub ? ': ' + sub : ', пробу не брали') + '">' + p + '</span>';
    }
    var legend = [['clean', 'дефектов не нашли'], ['nonstd', 'нестандарт'], ['defect', 'есть брак'], ['planned', 'ждёт отбора'], ['wrong', 'не та паллета'], ['doubt', 'модель спорит с поставщиком'], ['off', 'вне плана']].filter(function (x) { return count[x[0]]; }).map(function (x) { return '<span class="' + x[0] + '">' + x[1] + ' <b>' + count[x[0]] + '</b></span>'; }).join('');
    return '<section class="card p-truck-card"><div class="card-head"><h2 class="h2">Где брали пробу</h2><span class="small muted">' + r.done + ' из ' + r.total + '</span></div>' +
      '<div class="p-truck"><div class="p-map">' + tiles + '</div><span class="p-cab" aria-hidden="true"></span></div><div class="p-legend">' + legend + '</div>' +
      (many.length ? '<ul class="p-list">' + many.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>' : '') +
      '<p class="small muted p-note">Карта показывает, что нашли в пробе, а не качество всей паллеты. Рекомендация считается по всей машине.</p></section>';
  }

  function screenPlan() {
    var next = nextPoint(), done = 0;
    var rows = S.plan.map(function (x) {
      var pt = S.points[x.n], ok = Calc.pointCounted(pt, x.p), wrong = Calc.pointDone(pt) && !ok, lvl = wrong ? 'wrong' : Calc.pointLevel(pt), proof = ok ? Calc.pointProof(pt, x.p).state : null; if (ok) done++;
      if (proof === 'doubt') lvl = 'doubt';
      var say = { empty: 'снять', wrong: 'не засчитана', doubt: 'расхождение', clean: 'чисто', nonstd: 'нестандарт', defect: 'брак' }[lvl];
      return '<button class="p-point" type="button" data-go="point-' + x.n + '"><span class="p-pallet ' + (lvl === 'empty' ? 'planned' : lvl) + '">' + x.p + '</span><span class="row-l"><b>Точка ' + x.n + ' · паллета ' + x.p + ', ' + x.level + '</b><span class="small muted">' + (wrong ? 'Сняли паллету ' + Number(pt.labelPallet) + ', повторите' : proof ? proof === 'doubt' ? 'Модель видит больше дефектов' : cap(PROOF[proof][1]) : 'Возьмите 25 клубней') + '</span></span><span class="p-badge ' + { empty: '', wrong: 'defect', doubt: 'defect', clean: 'clean', nonstd: 'nonstd', defect: 'defect' }[lvl] + '">' + say + '</span></button>';
    }).join('');
    return '<section class="screen p-plan">' + topbar('home', esc(S.batch.code), 'План отбора') +
      '<header class="head"><h1 class="title">' + (next ? 'Осталось точек: ' + (S.plan.length - done) : 'Все точки сняты') + '</h1><p class="sub">Apron выбрал точки случайно: поставщик не решает, какие клубни показать.</p></header>' +
      (next ? '<button class="p-next" type="button" data-go="point-' + next.n + '"><span><b>' + (done ? 'Завершить' : 'Снять') + ' точку ' + next.n + '</b><span>Паллета ' + next.p + ', ' + next.level + ' · 25 клубней</span></span><span class="p-chev" aria-hidden="true"></span></button>' : '<button class="p-next" type="button" data-go="home"><span><b>К партии</b><span>Дальше срез, погрузка и отчёт</span></span><span class="p-chev" aria-hidden="true"></span></button>') +
      '<div class="p-points">' + rows + '</div></section>';
  }
  function chips(name, list, selected) {
    return '<div class="p-chips" data-chips="' + name + '">' + list.map(function (t) { return '<button type="button" class="p-chip" aria-pressed="' + (selected.indexOf(t) >= 0) + '" data-chip="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') + '</div>';
  }
  function shotName(again) { return phone() ? again ? 'Переснять' : 'Снять фото' : again ? 'Заменить фото' : 'Выбрать фото'; }
  function photoBlock(photo, label) {
    return (photo ? '<img class="p-photo' + (badShot() ? ' bad' : '') + '" src="' + photo + '" alt="' + esc(label) + '">' : '<div class="p-photo p-photo-empty">' + (draft && draft.model && 'd' in draft.model && S.demo ? 'В примере снимок не приложен' : 'Фото ещё нет') + '</div>') +
      '<label class="btn p-cam">' + shotName(!!photo) + '<input class="p-file" type="file" accept="image/*"' + (phone() ? ' capture="environment"' : '') + ' data-photo="1"></label>';
  }
  function weighRow(title, kg, kgValue, count, countValue) {
    return '<b>' + title + '</b><input name="' + kg + '" type="number" step="0.01" min="0" inputmode="decimal" aria-label="' + title + ', кг" value="' + esc(kgValue || '') + '">' +
      (count ? '<input name="' + count + '" type="number" min="' + (count === 'tubers' ? 1 : 0) + '" inputmode="numeric" aria-label="' + title + ', штук" value="' + esc(countValue || '') + '">' : '<span></span>');
  }
  // Devices are simulated, so they exist only in the demo batch: a working report never gets an invented figure.
  function deviceButton(act, text) { return S.demo ? '<button class="btn-line p-device" type="button" data-act="' + act + '">' + text + '</button>' : ''; }
  function srcLine(what, src) {
    if (src === 'sensor') return '<span class="p-badge clean">с прибора</span> ' + (what === 'kg' ? 'Весы, демо-показание' : 'Термощуп, демо-показание');
    if (src === 'manual') return '<span class="p-badge nonstd">вручную</span> РЦ увидит, что число не подтверждено прибором';
    return S.demo ? 'Можно вписать и вручную, но РЦ увидит, что число не подтверждено' : 'Впишите показание прибора. РЦ увидит пометку «вручную»: приборы подключим в пилоте';
  }
  function setSrc(what, src) { if (what === 'kg') draft.kgSrc = src; else loadSrc = src; var e = document.getElementById('src'); if (e) e.innerHTML = srcLine(what, src); }
  function samePhoto(photo, n) { return S.plan.some(function (p) { return p.n !== n && S.points[p.n] && S.points[p.n].photo === photo; }); }
  // Stand-in for a Bluetooth scale and probe: a plausible reading for this tray, always labelled as a demo.
  function readScale() {
    var f = document.getElementById('point-form'), n = function (k) { return Math.max(0, Math.round(Number(f[k].value) || 0)); }, pile = function (c) { var g = 0; for (var i = 0; i < c; i++) g += 0.165 + Math.random() * 0.04; return g; };
    var bad = pile(n('defectCount')), non = pile(n('nonstdCount')), rest = pile(Math.max(0, (n('tubers') || 25) - n('defectCount') - n('nonstdCount')));
    f.kg.value = (bad + non + rest).toFixed(2); f.defectKg.value = bad.toFixed(2); f.nonstdKg.value = non.toFixed(2); f.offsizeKg.value = '0.00';
    setSrc('kg', 'sensor');
  }
  function readProbe() {
    var f = document.getElementById('load-form'), base = typeof S.batch.storageTemp === 'number' ? S.batch.storageTemp + 1 : 5;
    f.tempC.value = (base + Math.random() * 0.6 - 0.3).toFixed(1); setSrc('temp', 'sensor');
  }
  var loadSrc = null;
  function screenPoint(n) {
    var x = S.plan.find(function (p) { return p.n === n; });
    if (!x) return screenPlan();
    var pt = S.points[n] || { tubers: 25, types: [] };
    draft = draft && draft.key === 'point-' + n ? draft : { key: 'point-' + n, mode: 'tray', expected: x.p, tubers: pt.tubers || 25, photo: pt.photo || null, types: (pt.types || []).slice(), model: pt.model || null, labelPallet: pt.labelPallet || null, fresh: pt.fresh, kgSrc: pt.kgSrc || null };
    return '<section class="screen p-two">' + topbar('plan', esc(S.batch.code), 'Точка ' + n + ' из ' + S.plan.length) +
      '<header class="head"><h1 class="title">Паллета ' + x.p + ', ' + x.level + '</h1></header><div class="p-left"><ol class="p-how"><li>Возьмите 25 клубней из сеток этого места, с глубины не меньше 15 см</li><li>Помойте и разложите на лотке в один слой</li><li>Рядом положите линейку и карточку с номером паллеты</li><li>Снимите сверху целиком. Переверните клубни и осмотрите вторую сторону: в отчёт идёт одно фото</li></ol>' +
      '<section class="card">' + photoBlock(draft.photo, 'Лоток точки ' + n) + '<div id="model-box">' + modelBox() + '</div><p class="small muted p-note">Фото лотка проверяет модель на сервере, для этого нужна связь.</p></section></div>' +
      '<form class="edit-form mt18" id="point-form" novalidate><fieldset><legend>Взвешивание</legend><p class="field-help">Поставьте на весы весь лоток, затем кучки по классам.</p>' + deviceButton('scale', 'Получить вес с весов') + '<p class="p-src" id="src">' + srcLine('kg', draft.kgSrc) + '</p><div class="p-weigh">' +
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
    var err = bad ? 'Проверьте числа' : !(pt.kg > 0) ? 'Укажите вес лотка' : pt.defectKg + pt.nonstdKg + pt.offsizeKg > pt.kg + 1e-9 ? 'Кучки по классам весят больше всего лотка' : pt.defectCount + pt.nonstdCount > pt.tubers ? 'Отмечено больше клубней, чем на лотке' : pt.defectCount > 0 && !pt.defectKg ? 'Брак отмечен, но не взвешен' : pt.nonstdCount > 0 && !pt.nonstdKg ? 'Нестандарт отмечен, но не взвешен' : null;
    if (err) { var e = document.getElementById('form-error'); e.textContent = err; e.hidden = false; return; }
    pt.tubers = Math.round(pt.tubers) || 25; pt.types = draft.types.slice(); pt.photo = draft.photo; pt.ts = Date.now();
    pt.model = draft.model; pt.fresh = draft.fresh; pt.kgSrc = draft.kgSrc || 'manual'; pt.hasPhoto = !!draft.photo || !!(S.points[n] && S.points[n].hasPhoto); pt.dup = !!draft.photo && samePhoto(draft.photo, n); pt.labelPallet = draft.labelPallet || null;
    var was = Calc.evaluate(S), counted = Calc.pointCounted(pt, S.plan.find(function (p) { return p.n === n; }).p);
    S.points[n] = pt; changed(); draft = null; save();
    var now = Calc.evaluate(S);
    if (was.shares && now.shares && counted) change = 'После точки ' + n + ': брак ' + pct(was.shares.defect) + ' → ' + pct(now.shares.defect);
    var next = nextPoint();
    toast(counted ? 'Точка ' + n + ' сохранена' : 'Точка ' + n + ' не засчитана: проба не с той паллеты'); go(!next ? 'home' : next.n === n ? 'plan' : 'point-' + next.n);
  }

  var INSIDE = [['clean', 'Чисто'], ['nonstd', 'Нестандарт'], ['defect', 'Брак']];
  function screenSlice() {
    var sl = S.slice, b = S.batch;
    draft = draft && draft.key === 'slice' ? draft : { key: 'slice', mode: 'slice', expected: null, tubers: Calc.SAMPLE.slice, photo: sl.photo || null, types: (sl.types || []).slice(), model: sl.model || null, fresh: sl.fresh };
    var since = b.sortedAt ? (Date.now() - Date.parse(b.sortedAt)) / 3600000 : null;
    var wait = since !== null && since < 4 ? '<p class="p-flag">После сортировки прошло ' + fmt(since) + ' ч. Синяки проявляются за 4–24 часа: лучше подождать, иначе в отчёте будет пометка.</p>' : '';
    return '<section class="screen p-two">' + topbar('home', esc(S.batch.code), 'Срез') +
      '<header class="head"><h1 class="title">Разрежьте один клубень</h1><p class="sub">Снаружи синяки и гнили часто не видны.</p></header><div class="p-left"><ol class="p-how"><li>Возьмите из пробы один клубень</li><li>Разрежьте вдоль через центр, положите обе половинки срезом вверх</li><li>Снимите в первые 2–3 минуты, пока срез не потемнел</li></ol>' + wait +
      '<section class="card">' + photoBlock(draft.photo, 'Срезы клубней') + '<div id="model-box">' + modelBox() + '</div><p class="small muted p-note">Фото среза проверяет модель на сервере, для этого нужна связь.</p></section></div>' +
      '<form class="edit-form mt18" id="slice-form" novalidate><fieldset><legend>Что внутри</legend><div class="p-chips p-inside">' + INSIDE.map(function (x) { return '<label class="p-chip"><input type="radio" name="inside" value="' + x[0] + '"' + (sl.cut && (sl.defect ? 'defect' : sl.nonstd ? 'nonstd' : 'clean') === x[0] ? ' checked' : '') + '>' + x[1] + '</label>'; }).join('') + '</div>' +
      '<p class="field-help">Брак: гниль, чёрное сердечко, пятна и синяки больше 5 мм. Нестандарт: пятна до 5 мм без гнили, пустоты.</p></fieldset>' +
      '<fieldset><legend>Что нашли</legend>' + chips('types', Calc.SLICE_TYPES, draft.types) + '</fieldset>' +
      '<p class="form-error small s-high" id="form-error" hidden></p><div class="actions"><button class="btn" type="submit">Сохранить срез</button></div></form></section>';
  }
  function submitSlice(form) {
    var inside = new FormData(form).get('inside');
    if (!inside) { var e = document.getElementById('form-error'); e.textContent = 'Отметьте, что внутри клубня'; e.hidden = false; return; }
    S.slice = { cut: Calc.SAMPLE.slice, defect: inside === 'defect' ? 1 : 0, nonstd: inside === 'nonstd' ? 1 : 0, types: draft.types.slice(), photo: draft.photo, hasPhoto: !!draft.photo || S.slice.hasPhoto, fresh: draft.fresh, model: draft.model, cutAt: draft.photo && draft.photo === S.slice.photo ? S.slice.cutAt : new Date().toISOString() };
    changed(); draft = null; save(); toast('Срез сохранён'); go('home');
  }

  // ---------- One tuber close up: a local hint about rot, the person decides ----------
  // tuber.state: load, look, done, retake (tuber not found on the photo), fail (model or file did not load).
  var tuber = null, sample = null, modelReady = false, tuneOpen = false;
  var HINT = {
    rot: ['red', 'Есть признаки гнили', 'Осмотрите пятно и нажмите пальцем. При сомнении разрежьте.'],
    unsure: ['yellow', 'Нужна ручная проверка', 'Модель не уверена. Осмотрите клубень со всех сторон или разрежьте.'],
    clear: ['green', 'Видимых признаков гнили нет', 'Переверните клубень и осмотрите вторую сторону.']
  };
  var SAID = { rot: 'подтвердил гниль', fine: 'отметил, что гнили нет' };
  var EXAMPLES = ['zdorovyy-1', 'gnil-legkaya', 'somnenie', 'gnil-srednyaya', 'zdorovyy-2', 'zdorovyy-gryaznyy'];
  function exampleRow() {
    return '<div class="p-examples" role="group" aria-label="Фото для примера">' + EXAMPLES.map(function (n, i) { return '<button type="button" data-example="' + n + '" aria-pressed="' + !!(tuber && tuber.example === n) + '"><img src="examples/' + n + '.jpg" alt="Фото ' + (i + 1) + '"></button>'; }).join('') + '</div>' +
      '<p class="small muted p-source">Фото: <a class="text-link" href="https://data.mendeley.com/datasets/rgn2d2jb7f" target="_blank" rel="noopener">открытый датасет</a>, CC BY 4.0, поля обрезаны</p>';
  }
  function limitsNow() { return Tuber.limits(S.healthy || []); }
  function pickers(first) {
    var input = function (camera) { return '<input class="p-file" type="file" accept="image/*"' + (camera ? ' capture="environment"' : '') + ' data-tuber="1">'; }, main = first ? 'btn' : 'btn-line';
    return phone() ? '<label class="' + main + ' p-cam">Снять ' + (first ? 'клубень' : 'другой клубень') + input(true) + '</label><label class="btn-line p-pick">Выбрать фото' + input(false) + '</label>' : '<label class="' + main + '">' + (first ? 'Выбрать фото' : 'Выбрать другое фото') + input(false) + '</label>';
  }
  var STATE = { load: 'Загружаем модель, около 12 МБ', look: 'Анализируем фото', done: 'Готово', retake: 'Нужно другое фото', fail: 'Не удалось загрузить' };
  function tuberHint() {
    var t = tuber, scope = '<p class="p-scope">Один клубень · не входит в расчёт партии</p>';
    if (t.state === 'load' || t.state === 'look') return '<div class="p-light wait" role="status"><strong>' + (t.state === 'load' ? 'Загружаем модель' : 'Анализируем фото') + '</strong><span class="small">' + (t.state === 'load' ? 'Около 12 МБ, только в первый раз. Потом ответ приходит быстро.' : 'Фото остаётся на этом устройстве.') + '</span></div>';
    if (t.state === 'fail') return '<div class="p-light yellow" role="status"><strong>Не удалось загрузить</strong><span class="small">' + esc(t.error) + '</span></div><button class="btn mt18" type="button" data-act="tuber-retry">Повторить</button>';
    if (t.state === 'retake') return '<div class="p-light yellow" role="status"><strong>Переснимите клубень</strong><span class="small">' + esc(t.error) + '</span></div>';
    var lim = limitsNow(), v = t.v || Tuber.verdict(t.p, lim), h = HINT[v];
    return '<div class="p-light p-answer ' + h[0] + '" role="status"><span class="small muted">Подсказка модели</span><strong>' + h[1] + '</strong><span class="small">' + (lim.reliable ? h[2] : 'Подсказка отключена: на этом сорте модель путает здоровые клубни с гнилыми. Осматривайте и разрезайте сами.') + '</span></div>' + scope +
      (t.saved ? '<p class="p-saved" id="tuber-saved" tabindex="-1"><b>В отчёте</b> · поставщик ' + SAID[t.saved] + '</p><div class="p-decisions two"><button class="btn" type="button" data-act="tuber-next">Следующий клубень</button><button class="btn-line" type="button" data-go="home">К партии</button></div>'
        : '<div class="p-decisions two"><button class="btn-line" type="button" data-act="tuber-rot">Подтверждаю гниль</button><button class="btn-line" type="button" data-act="tuber-fine">Гнили нет</button></div>' + (v === 'unsure' ? '<button class="btn-text p-skip" type="button" data-act="tuber-next">Пропустить без записи</button>' : ''));
  }
  function sampleBody() {
    var lim = limitsNow(), body;
    if (sample) body = '<p class="small" role="status">Обработано ' + sample.done + ' из ' + sample.total + '…</p>';
    else if (!lim.tuned) body = '<p class="small muted">Снимите ' + Tuber.SAMPLE + ' клубней, в которых вы уверены, каждый на отдельном фото. Модель привыкнет к сорту и свету.' + (lim.n ? ' Уже есть ' + lim.n + '.' : '') + '</p>';
    else if (lim.reliable) body = '<p class="small">Настроено по ' + lim.n + ' здоровым клубням этой партии.</p>';
    else body = '<p class="p-flag">На этом сорте модель ненадёжна: даже здоровые клубни она принимает за гнилые. Подсказка отключена, осматривайте клубни сами.</p>';
    return body +
      (sample ? '' : '<label class="btn-line mt18" style="position:relative">Добавить фото здоровых<input class="p-file" type="file" accept="image/*" multiple data-sample="1"></label>' + (lim.n ? '<button class="btn-text muted" type="button" data-act="sample-reset">Сбросить настройку</button>' : ''));
  }
  function warm() { return Tuber.prepare().then(function () { modelReady = true; }, function () { /* The error is shown when a photo is checked. */ }); }
  function screenTuber() {
    if (!modelReady) warm();
    var log = S.tubers || [], t = tuber, off = !limitsNow().reliable;
    var gallery = '<section class="card p-gallery"><h2 class="h2">Проверить на примере</h2>' + exampleRow() + '</section>';
    var own = '<section class="card p-own"><h2 class="h2">Свой клубень</h2><p class="p-tip">Один клубень на белом листе. Снимите сверху целиком.</p>' + pickers(true) + '<p class="small muted p-note">Модель ищет видимые признаки гнили. Она работает на этом устройстве, фото никуда не уходит.</p></section>';
    return '<section class="screen p-tuber-screen' + (t ? ' has-photo' : '') + '">' + topbar('home', esc(S.batch.code), 'Проверка клубня') + '<h1 class="p-sr">Проверка клубня</h1>' +
      (off && !t ? '<p class="p-flag">Подсказка отключена: на этом сорте модель путает здоровые клубни с гнилыми. Осматривайте и разрезайте сами.</p>' : '') +
      (t ? '<figure class="p-shot">' + (t.photo ? '<img src="' + t.photo + '" alt="Снимок клубня">' : '') + '<figcaption class="' + t.state + '">' + STATE[t.state] + (t.state === 'fail' ? ' · <button type="button" data-act="tuber-retry">Повторить</button>' : '') + '</figcaption></figure>' +
        '<section class="card p-side" id="tuber-card">' + tuberHint() + '<div class="p-swap">' + pickers(false) + '</div></section><div class="p-strip">' + exampleRow() + '</div>'
        : S.demo ? gallery + own : own + gallery) +
      (log.length ? '<section class="card p-wide"><div class="card-head"><h2 class="h2">Записано в отчёт</h2><span class="small muted">' + log.length + '</span></div><ul class="p-list">' + log.slice(-5).reverse().map(function (x) { return '<li>Модель: ' + esc(HINT[x.v][1].toLowerCase()) + '. Поставщик ' + SAID[x.h] + '.</li>'; }).join('') + '</ul></section>' : '') +
      '<details class="card p-wide p-tune"' + (tuneOpen ? ' open' : '') + '><summary>Настройка и ограничения</summary>' + sampleBody() +
      '<p class="small muted mt18">Лучше всего модель работает на жёлтом картофеле. На мелком красном сорте она часто ошибалась. Паршу, позеленение и внутренние дефекты здесь не определяет. На рекомендацию по машине подсказка не влияет.</p></details></section>';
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
  // One model run at a time; a photo that was replaced while waiting is skipped.
  var queue = Promise.resolve();
  function inTurn(job) { var p = queue.then(job); queue = p.catch(function () { /* Reported to the caller. */ }); return p; }
  function pause(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  async function checkTuber(source, example) {
    var mine = tuber = { state: modelReady ? 'look' : 'load', photo: example ? 'examples/' + example + '.jpg' : null, source: source, example: example || null }, live = function () { return tuber === mine; };
    redrawTuber(); window.scrollTo(0, 0);
    try {
      var blob = source;
      if (example) { var res = await fetch('examples/' + example + '.jpg'); if (!res.ok) throw new Error('example'); blob = await res.blob(); }
      if (!live()) return;
      var c = await photoCanvas(blob); if (!live()) return;
      if (!example) { mine.photo = c.toDataURL('image/jpeg', 0.8); redrawTuber(); }
      await inTurn(async function () {
        if (!live()) return;
        if (!modelReady) { await Tuber.prepare(); modelReady = true; }
        if (!live()) return;
        mine.state = 'look'; redrawTuber(); await pause(40);
        var out = await Tuber.check(c);
        if (out.ok) { mine.p = out.p; mine.state = 'done'; } else { mine.error = out.issue; mine.state = 'retake'; }
      });
    } catch (e) { mine.state = 'fail'; mine.error = mine.photo ? 'Проверьте связь и попробуйте ещё раз.' : 'Файл не похож на фото. Выберите другой.'; }
    if (live()) redrawTuber();
  }
  async function addSample(files) {
    var batch = S, bad = 0, mine = sample = { done: 0, total: files.length }; redrawTuber();
    for (var i = 0; i < files.length; i++) {
      try { var c = await photoCanvas(files[i]), r = await inTurn(function () { return Tuber.check(c); }); if (r.ok) (batch.healthy = batch.healthy || []).push(Math.round(r.p * 1e4) / 1e4); else bad++; } catch (e) { bad++; }
      if (sample !== mine) return;
      mine.done++; redrawTuber(); await pause(0);
    }
    sample = null;
    batch.healthy = (batch.healthy || []).slice(-200); save(); redrawTuber();
    if (bad) toast('Не подошло фото: ' + bad + '. Нужен один клубень на ровном листе');
  }
  function saveTuber(h) {
    if (!tuber || tuber.state !== 'done' || tuber.saved) return;
    tuber.v = Tuber.verdict(tuber.p, limitsNow()); tuber.saved = h;
    S.tubers = (S.tubers || []).concat({ v: tuber.v, h: h, ts: Date.now() }).slice(-60);
    save(); redrawTuber();
    var e = document.getElementById('tuber-saved'); if (e) e.focus({ preventScroll: true });
  }
  // At the distribution centre this comes from the network: trust only known values.
  function tuberLog() { return (Array.isArray(S.tubers) ? S.tubers : []).filter(function (x) { return x && HINT.hasOwnProperty(x.v) && SAID.hasOwnProperty(x.h); }); }
  function tuberReport() {
    var log = tuberLog();
    if (!log.length) return '';
    var n = function (f) { return log.filter(f).length; }, missed = n(function (x) { return x.v === 'clear' && x.h === 'rot'; });
    return '<section class="card" id="tuber-log" tabindex="-1"><div class="card-head"><h2 class="h2">Дополнительные проверки по фото</h2><span class="small muted">' + log.length + '</span></div><table class="p-table"><tbody>' +
      '<tr><td>Модель: есть признаки гнили</td><td class="v">' + n(function (x) { return x.v === 'rot'; }) + '</td></tr><tr><td>Модель не уверена</td><td class="v">' + n(function (x) { return x.v === 'unsure'; }) + '</td></tr>' +
      '<tr><td>Поставщик подтвердил гниль</td><td class="v">' + n(function (x) { return x.h === 'rot'; }) + '</td></tr></tbody></table>' +
      (missed ? '<p class="small mt18">Из них модель не заметила: ' + missed + '</p>' : '') + '<p class="small muted mt18">Отдельные клубни, а не проба: в доли и рекомендацию они не входят.</p></section>';
  }

  function screenLoad() {
    var b = S.batch, f = S.flags, prof = Calc.PROFILES[b.profile];
    loadSrc = b.tempC === null || b.tempC === undefined ? null : b.tempSrc || 'manual';
    var seen = S.plan.map(function (x) { return S.points[x.n]; }).concat(S.slice).map(Calc.modelOf).filter(function (m) { return m && m.ok; }), hit = seen.filter(function (m) { return m.quarantine.length; }).length;
    function box(name, text) { return '<label class="check-label"><input type="checkbox" name="' + name + '"' + (f[name] ? ' checked' : '') + '> ' + text + '</label>'; }
    return '<section class="screen p-narrow">' + topbar('home', esc(b.code), 'Погрузка') +
      '<header class="head"><h1 class="title">Погрузка</h1><p class="sub">Температура внутри клубня щупом. ' + (prof.temperature ? 'Сеть принимает от ' + prof.temperature[0] + ' до +' + prof.temperature[1] + ' °C.' : 'В этом профиле температура не задана.') + (b.source === 'field' ? ' С поля: воздух в кузове на 1–2 °C ниже температуры клубней, иначе конденсат.' : ' Из хранилища: держать температуру хранилища.') + '</p></header>' +
      '<form class="edit-form mt18" id="load-form" novalidate><fieldset><legend>Замер</legend>' + deviceButton('probe', 'Получить с термощупа') + '<p class="p-src" id="src">' + srcLine('temp', loadSrc) + '</p>' + field('Температура клубней, °C', 'tempC', b.tempC === null || b.tempC === undefined ? '' : b.tempC, 'number', ' step="0.1" inputmode="decimal"') + '</fieldset>' +
      '<fieldset><legend>Карантин и заморозка</legend><p class="p-model' + (hit ? ' p-bad' : '') + '">' + (seen.length ? 'Модель проверила фото: ' + seen.length + '. ' + (hit ? 'Подозрительных: ' + hit + ', РЦ это увидит.' : 'Признаков не заметила.') : 'Модель ещё не проверила ни одного фото.') + '</p><p class="field-help">Нашли сами? Отметьте: партия сразу станет красной.</p>' + box('moth', 'Картофельная моль (карантин)') + box('bacterial', 'Мокрая или кольцевая бактериальная гниль больше 1 %') + box('frozen', 'Подмороженные клубни') + '</fieldset>' +
      '<div class="actions"><button class="btn" type="submit">Сохранить</button></div></form></section>';
  }
  function submitLoad(form) {
    var d = new FormData(form), s = String(d.get('tempC') || '').trim().replace(',', '.'), t = s === '' ? null : Number(s);
    if (t !== null && !Number.isFinite(t)) { toast('Проверьте температуру'); return; }
    S.batch.tempC = t; S.batch.tempSrc = t === null ? null : loadSrc || 'manual'; S.flags = { moth: !!d.get('moth'), bacterial: !!d.get('bacterial'), frozen: !!d.get('frozen') };
    changed(); save(); toast('Погрузка сохранена'); go('home');
  }

  function limitText(rule) { return rule.green === rule.yellow ? 'До ' + fmt(rule.green, 0) + ' % · Стоп свыше ' + fmt(rule.green, 0) + ' %' : 'До ' + fmt(rule.green, 0) + ' % · Согласование свыше ' + fmt(rule.green, 0) + ' до ' + fmt(rule.yellow, 0) + ' % · Стоп свыше ' + fmt(rule.yellow, 0) + ' %'; }
  function screenRC() {
    var b = S.batch, r = Calc.evaluate(S), prof = r.profile, LV = { green: 'в норме', yellow: 'на грани', red: 'выше порога' };
    var rows = [['defect', 'Брак'], ['nonstd', 'Нестандарт'], ['offsize', 'Некалибр']].map(function (x) {
      var rule = prof.lights[x[0]], v = r.shares ? r.shares[x[0]] : null, l = r.lights ? r.lights[x[0]] : null, sum = x[0] === 'defect' && r.over !== null && v <= rule.yellow;
      // The scale ends at 1.5 of the red line; a larger value sticks to the right edge.
      var top = rule.yellow * 1.5, at = function (n) { return Math.min(100, n / top * 100).toFixed(1) + '%'; };
      return '<div class="p-metric ' + (l || '') + '"><div class="p-metric-head"><b>' + x[1] + '</b>' + (l ? '<span class="p-badge ' + { green: 'clean', yellow: 'nonstd', red: 'defect' }[l] + '">' + (sum ? 'сумма выше предела' : LV[l]) + '</span>' : '') + '<span class="p-value">' + (v === null ? 'нет замеров' : pct(v)) + '</span></div>' +
        '<div class="p-gauge" aria-hidden="true" style="--g:' + at(rule.green) + ';--y:' + at(rule.yellow) + '">' + (v === null ? '' : '<i style="left:' + at(v) + '"></i>') + '</div><p class="small muted">' + limitText(rule) + ' <span class="p-tag">' + SRC[rule.source] + '</span></p>' +
        (sum ? '<p class="small s-high">Брак и нестандарт вместе ' + pct(r.over) + ', а предел ГОСТ на их сумму ' + prof.combined + ' %.</p>' : '') + '</div>';
    }).join('');
    var pic = function (o) { return o && (!RC_ROOM && o.photo || ours(o.photoUrl) && o.photoUrl) || null; };
    var photos = S.plan.filter(function (x) { return pic(S.points[x.n]); }).slice(0, 4).map(function (x) { return '<img class="p-photo" src="' + esc(pic(S.points[x.n])) + '" alt="Лоток, точка ' + esc(x.n) + '">'; }).join('') + (pic(S.slice) ? '<img class="p-photo" src="' + esc(pic(S.slice)) + '" alt="Срез клубня">' : '');
    var decisions = ['Принять', 'Перебрать', 'Заменить паллеты', 'Не везти'], extra = tuberLog().length;
    var how = [r.slice ? 'Доля брака сочетает массу клубней с дефектами снаружи и число клубней с дефектами на срезе: ' + r.cut + ' разрезано, брак внутри ' + pct(r.slice.defect) + '.' : 'Доли считаются по массе пробы.' + (r.sliceSeen ? ' Срез одного клубня (внутри ' + INNER[r.sliceSeen] + ') в доли не входит: для них режут не меньше ' + Calc.SAMPLE.sliceFull + ' клубней.' : ''),
      r.top.length ? 'Чаще всего встречались: ' + esc(r.top.join(', ')) + '.' : '',
      r.above === null ? '' : 'Вероятность, что брака в партии больше ' + fmt(prof.lights.defect.yellow, 0) + ' %: <b>' + fmt(r.above * 100, 0) + ' %</b>. Считается по ' + (r.tubers + (r.slice ? r.cut : 0)) + ' клубням: чем больше проба, тем точнее.'].filter(Boolean);
    return '<section class="screen p-rc">' + hero(RC_ROOM ? null : 'rc', esc(b.rc || 'РЦ'), esc(b.variety || 'Картофель') + ' · ' + fmt(b.massT, 0) + ' т', 'Отчёт до выезда машины · ' + esc(b.supplier),
        'Партия ' + esc(b.code) + ' · ' + (b.source === 'storage' ? 'из хранилища' : 'с поля') + (b.truck ? ' · ' + esc(b.truck) : '')) +
      '<div class="p-main">' + lightCard(r, true) + '<button class="btn-text p-jump no-print" type="button" data-jump="decide">Перейти к решению</button>' +
      '<section class="card p-metrics"><div class="card-head"><h2 class="h2">Замеры пробы</h2><span class="small muted">Пороги: ' + esc(prof.name) + '</span></div>' + rows +
      '<p class="small p-extra">' + (r.done ? proofLine(r.proof) + '. ' : '') + 'Дополнительно проверено по фото: ' + extra + (extra ? ' <button class="text-link no-print" type="button" data-jump="tuber-log">Открыть журнал</button>' : '') + '</p></section></div>' +
      '<section class="card p-decide" id="decide" tabindex="-1"><h2 class="h2">Решение эксперта РЦ</h2><p class="small ' + (r.complete ? 'muted' : 'p-early') + '">' + (r.complete ? 'Проба закончена. Последнее слово за вами.' : 'Проба не закончена: снято ' + r.done + ' из ' + r.total + '. Отчёт предварительный.') + '</p><div class="p-decisions two no-print">' + decisions.map(function (d) { return '<button class="btn-line" type="button" data-decide="' + d + '" aria-pressed="' + (S.decision === d) + '">' + d + '</button>'; }).join('') + '</div>' +
      (decisionNote().replace(' id="decided"', '') || (stale ? '<p class="p-decided">Поставщик изменил данные после вашего решения. Подтвердите его заново.</p>' : '<p class="p-decided p-print">Решение ещё не принято</p>')) +
      '<button class="btn-text no-print" type="button" data-act="print">Печать / Сохранить PDF</button></section>' +
      proofCard(r) + controlCard(r) + tuberReport() + heatCard(r) +
      (photos ? '<section class="card"><h2 class="h2">Фото</h2><div class="mt18">' + photos + '</div></section>' : '') +
      '<section class="card"><h2 class="h2">Как считали</h2><ul class="p-list">' + how.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul></section>' +
      '<section class="card"><h2 class="h2">Не проверено удалённо</h2><ul class="p-list"><li>Запах и вкус, в том числе застуженность</li><li>Нитраты и пестициды: по документам поставщика</li><li>Паллеты, из которых не брали пробу</li><li>Синяки от погрузки и дороги: проявятся за 24–48 часов</li><li>Твёрдость и слизь: только при приёмке</li></ul></section></section>';
  }
  // ---------- Model ----------
  function modelBox() {
    if (!draft) return '';
    if (draft.busy) return '<p class="p-model">Модель смотрит фото…</p>';
    if (draft.modelError) return '<p class="p-model">' + esc(draft.modelError) + ' Отметьте клубни вручную.</p>';
    var m = draft.model, slice = draft.mode === 'slice', inside = function (d, n) { return 'Внутри: ' + (d > 0 ? 'брак' : n > 0 ? 'нестандарт' : 'чисто'); };
    if (!m) return '<p class="small muted mt18">' + (MODEL_URL && slice ? 'После снимка модель подскажет, что внутри клубня. Если вы укажете лучше, чем увидела модель, РЦ получит оба ответа.' : MODEL_URL ? 'После снимка модель подскажет, сколько клубней с браком и нестандартом, и сверит номер паллеты на карточке. Если вы укажете меньше брака, чем увидела модель, РЦ получит оба числа.' : 'Модель не подключена: отметьте клубни вручную.') + '</p>';
    if ('d' in m) return '<p class="p-model"><b>Модель проверила фото.</b> ' + (slice ? inside(m.d, m.n) : 'Брак: ' + Number(m.d) + ', нестандарт: ' + Number(m.n)) + (S.demo ? '. Это готовая точка примера, ответ демонстрационный.' : '.') + '</p>';
    var checks = Calc.shotChecks(m.shot), failed = checks.some(function (c) { return !c.ok; });
    var shot = checks.length && (failed || !m.photo_ok) ? '<ul class="p-shotlist">' + checks.map(function (c) { return '<li class="' + (c.ok ? 'ok' : 'bad') + '"><span class="p-sr">' + (c.ok ? 'Выполнено: ' : 'Не выполнено: ') + '</span>' + esc(c.text) + '</li>'; }).join('') + '</ul>' : '';
    if (!m.photo_ok) return '<div class="p-model p-bad" role="alert"><b>Переснимите фото</b><p>' + esc(m.photo_issue || '') + '</p>' + shot + '</div>';
    if (failed) shot = '<div class="p-model p-bad" role="alert"><b>Условия съёмки выполнены не все</b>' + shot + '<p class="small">Переснимите лоток. Иначе РЦ увидит, что точка подтверждена не полностью.</p></div>';
    else shot = checks.length ? '<p class="small s-low mt18">Условия съёмки выполнены.</p>' : '';
    var q = m.quarantine, quar = [q.moth && 'похоже на моль', q.bacterial_rot && 'похоже на бактериальную гниль', q.frozen && 'похоже на подмороженные клубни'].filter(Boolean);
    var label = '';
    if (draft.mode === 'tray') {
      if (draft.labelPallet && draft.labelPallet !== draft.expected) label = '<p class="p-model p-bad"><b>На карточке паллета ' + draft.labelPallet + ', а по плану ' + draft.expected + '.</b> Точка не будет засчитана. Возьмите пробу с паллеты ' + draft.expected + '. <button class="text-link" type="button" data-act="label-ok">Модель ошиблась, номер верный</button></p>';
      else if (m.pallet_label === draft.expected) label = '<p class="small s-low">Номер паллеты на карточке совпал с планом: ' + draft.expected + '.</p>';
      else label = '<p class="small muted">Номер паллеты на фото не прочитан: положите карточку цифрами к камере.</p>';
    }
    return shot + '<div class="p-model"><b>Подсказка модели</b> <span class="small muted">уверенность ' + Math.round(m.confidence * 100) + ' %</span>' +
      '<p class="small">' + (slice ? inside(m.defect, m.nonstd) : 'Видно клубней: ' + m.tubers_visible + '. Брак: ' + m.defect + ', нестандарт: ' + m.nonstd + (m.offsize ? ', вне калибра: ' + m.offsize : '')) + '.</p>' +
      '<p class="small">' + esc(m.explanation) + '</p>' + label +
      (quar.length ? '<p class="p-model p-bad">' + esc(quar.join(', ')) + '. Проверьте клубни и отметьте на экране «Погрузка».</p>' : '') +
      '<p class="small muted">' + (slice ? 'Ответ модели отмечен ниже. Если поставите лучше' : 'Штуки и виды дефектов модель вписала в форму ниже. Если исправите в меньшую сторону') + ', РЦ увидит расхождение и фото.</p></div>';
  }
  function badShot() { var m = draft && !draft.busy && draft.model; return !!m && !('d' in m) && (!m.photo_ok || Calc.shotChecks(m.shot).some(function (c) { return !c.ok; })); }
  function refreshModelBox() {
    var b = document.getElementById('model-box'); if (!b) return;
    b.innerHTML = modelBox();
    var i = app.querySelector('.p-left img.p-photo'); if (i) i.classList.toggle('bad', badShot());
  }
  function fillFromModel(m) {
    var f = document.getElementById(draft.mode === 'tray' ? 'point-form' : 'slice-form');
    if (!f || !m.photo_ok) return;
    var set = function (name, v) { if (f[name] && !f[name].value) f[name].value = v ? String(v) : ''; };
    if (draft.mode === 'tray') { set('defectCount', m.defect); set('nonstdCount', m.nonstd); }
    // A new slice photo means a new tuber: take the model's answer, the supplier may still correct it.
    else { var seen = m.defect > 0 ? 'defect' : m.nonstd > 0 ? 'nonstd' : 'clean'; f.querySelector('[name="inside"][value="' + seen + '"]').checked = true; }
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

  // ---------- Sync with the distribution centre: one room per batch on our own server (relay/rooms.mjs) ----------
  // The supplier publishes a snapshot without photos (photos go separately), the RC sends back its decision.
  // sent: what happened to the centre's decision on its way to the supplier. stale: figures changed after it.
  var sent = null, stale = false, signed = null;
  function sign(x) { return JSON.stringify([x.batch.profile, x.batch.tempC, x.flags, x.slice.cut, x.slice.defect, x.slice.nonstd, x.plan.map(function (p) { var o = x.points[p.n] || {}; return [o.kg, o.defectKg, o.nonstdKg, o.offsizeKg, o.defectCount, o.nonstdCount, o.labelPallet || null]; })]); }
  var ROOMS = 'https://apron-rooms-1085045494168.europe-west4.run.app', syncState = 'off', lastId = S && S.lastId || null, pubTimer = null, uploading = {};
  // unsent: the supplier's report has not reached the service yet. Reading can work while sending is refused.
  // lost: the server keeps rooms in memory and has restarted, so both sides send their part again.
  var unsent = false, tries = 0, lost = false, polling = false;
  function ours(url) { return typeof url === 'string' && url.indexOf(ROOMS + '/file/') === 0; }
  function newRoom() { var c = 'abcdefghjkmnpqrstuvwxyz23456789', r = 'apron-'; for (var i = 0; i < 10; i++) r += c[Math.floor(Math.random() * c.length)]; return r; }
  function room() { return RC_ROOM || (S && S.room) || null; }
  function rcLink() { return location.origin + location.pathname + '?role=rc&room=' + encodeURIComponent(S.room); }
  function syncLine() { return unsent && !RC_ROOM ? 'Отчёт не отправлен' : syncState === 'online' ? 'На связи с ' + (RC_ROOM ? 'поставщиком' : 'РЦ') : syncState === 'offline' ? 'Нет связи, повторяем' : 'Подключаемся…'; }
  function shareCard() {
    if (!S.room) return '<section class="card no-print"><h2 class="h2">Отправить в РЦ</h2><p class="small muted">РЦ увидит отчёт на своём устройстве и пришлёт решение сюда. Данные идут через сервер Apron и хранятся там не дольше 12 часов.</p><button class="btn-line mt18" type="button" data-act="share">Создать ссылку для РЦ</button></section>';
    return '<section class="card no-print"><div class="card-head"><h2 class="h2">Ссылка для РЦ</h2><span class="small muted">' + esc(syncLine()) + '</span></div><p class="small" style="overflow-wrap:anywhere">' + esc(rcLink()) + '</p>' + (unsent ? '<p class="p-flag">Сервис обмена не принял отчёт, по ссылке РЦ его пока не увидит. Повторяем сами. Показать отчёт можно здесь, на вкладке «Отчёт РЦ».</p>' : '') + '<button class="btn-line mt18" type="button" data-act="copy-link">Скопировать ссылку</button>' + (S.decision ? '<p class="small mt18">Решение РЦ: <b>' + esc(S.decision) + '</b></p>' : '') + '</section>';
  }
  async function post(obj) {
    try { var res = await fetch(ROOMS + '/' + room(), { method: 'POST', body: JSON.stringify(obj) }); syncState = res.ok ? 'online' : 'offline'; return res.ok; }
    catch (e) { syncState = 'offline'; return false; }
  }
  function slim(o) {
    if (!o) return o;
    var out = {}; Object.keys(o).forEach(function (k) { if (k !== 'photo' && k !== 'model') out[k] = o[k]; });
    out.hasPhoto = !!(o.photo || o.photoUrl || o.hasPhoto);
    if (o.model) { var m = Calc.modelOf(o); out.model = { d: m.defect, n: m.nonstd, ok: m.ok, l: m.label, q: m.quarantine, miss: m.missed }; }
    return out;
  }
  function snapshot() {
    var pts = {}; Object.keys(S.points).forEach(function (k) { pts[k] = slim(S.points[k]); });
    return { t: 'snap', ts: Date.now(), s: { v: 1, batch: S.batch, plan: S.plan, points: pts, slice: slim(S.slice), flags: S.flags, demo: !!S.demo, decision: S.decision, tubers: S.tubers || [] } };
  }
  async function uploadPhoto(o, name) {
    if (!o || !o.photo || ours(o.photoUrl) || uploading[name]) return false;
    uploading[name] = true;
    try {
      var blob = await (await fetch(o.photo)).blob();
      var res = await fetch(ROOMS + '/' + room() + '?filename=' + encodeURIComponent(name + '.jpg'), { method: 'PUT', body: blob });
      var body = res.ok ? await res.json() : null, url = body && body.attachment && body.attachment.url;
      if (ours(url)) { o.photoUrl = url; return true; }
    } catch (e) { /* The report goes without this photo. */ }
    finally { uploading[name] = false; }
    return false;
  }
  function schedulePublish(wait) {
    clearTimeout(pubTimer);
    if (!S || !S.room) return;
    var me = S;
    pubTimer = setTimeout(async function () {
      var fresh = false;
      for (var i = 0; i < me.plan.length && S === me; i++) fresh = (await uploadPhoto(me.points[me.plan[i].n], 'tochka-' + me.plan[i].n)) || fresh;
      if (S !== me) return;
      fresh = (await uploadPhoto(me.slice, 'srez')) || fresh;
      if (S !== me) return;
      if (fresh) put(keyOf(me), JSON.stringify(me));
      var ok = await post(snapshot());
      if (S !== me) return;
      unsent = !ok; tries = ok ? 0 : tries + 1; refreshShare();
      if (!ok) schedulePublish(Math.min(60000, 4000 * Math.pow(2, tries)));
    }, wait || 800);
  }
  function refreshShare() { if (!RC_ROOM && location.hash.slice(1) === 'home' || (!RC_ROOM && !location.hash)) render(true); }
  function readSnap(m) { try { return JSON.parse(m.message); } catch (e) { return null; } }
  function validSnap(x) { return x && x.t === 'snap' && x.s && x.s.v === 1 && x.s.batch && Array.isArray(x.s.plan) && x.s.plan.length <= 60 && x.s.points && typeof x.s.points === 'object' && x.s.slice && x.s.flags && Calc.PROFILES[x.s.batch.profile]; }
  async function poll() {
    // A hidden page asks nothing: it catches up as soon as it is shown again.
    if (!room() || polling || document.hidden) return;
    var at = room(), ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, 15000);
    polling = true;
    try {
      var res = await fetch(ROOMS + '/' + room() + '/json?since=' + (lastId || 'all'), { cache: 'no-store', signal: ctrl.signal });
      if (!res.ok) throw new Error('poll');
      var lines = (await res.text()).split('\n').filter(Boolean), dirty = false;
      if (room() !== at) return;
      for (var i = 0; i < lines.length; i++) {
        var m; try { m = JSON.parse(lines[i]); } catch (e) { continue; }
        if (m.event === 'empty') {
          lastId = null;
          if (RC_ROOM) lost = true;
          else if (S && !unsent) { S.plan.map(function (p) { return S.points[p.n]; }).concat(S.slice).forEach(function (o) { if (o && o.photo) delete o.photoUrl; }); schedulePublish(); }
        }
        if (m.event !== 'message') continue;
        lastId = m.id;
        if (RC_ROOM) {
          if (m.attachment) continue;
          var x = readSnap(m);
          if (validSnap(x)) {
            var mine = S && S.decision; S = x.s; dirty = true;
            // The supplier's snapshot may not know the decision yet; if the figures changed, the old one no longer counts.
            if (mine && signed === sign(S)) { if (lost && sent === 'sent' && S.decision !== mine) post({ t: 'decision', d: mine, ts: Date.now() }); S.decision = mine; }
            else if (mine && !S.decision) { stale = true; sent = signed = null; }
            lost = false;
          } else if (x && x.t === 'decision' && S) { S.decision = String(x.d).slice(0, 40); sent = 'sent'; stale = false; signed = sign(S); dirty = true; }
        } else if (S) {
          var y = null; try { y = JSON.parse(m.message); } catch (e) { /* Not a decision. */ }
          if (y && y.t === 'decision' && typeof y.d === 'string' && S.decision !== y.d.slice(0, 40)) { S.decision = y.d.slice(0, 40); S.decisionVia = 'link'; dirty = true; toast('РЦ решил: ' + S.decision); }
        }
      }
      // Remember the place in the topic: after a reload old decisions must not come back.
      if (!RC_ROOM && S && lines.length) { S.lastId = lastId; put(keyOf(S), JSON.stringify(S)); }
      var was = syncState; syncState = 'online';
      // The supplier may be typing on a form: redraw only the overview screens.
      if (dirty || was !== 'online') { if (RC_ROOM || ['', 'home', 'rc'].indexOf(location.hash.slice(1)) >= 0) render(true); }
    } catch (e) { if (syncState !== 'offline') { syncState = 'offline'; if (RC_ROOM) render(true); } }
    finally { clearTimeout(timer); polling = false; }
  }
  setInterval(poll, 4000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) poll(); });
  if (room()) { poll(); if (!RC_ROOM) schedulePublish(); }

  // ---------- Router and events ----------
  // keep: redraw in place after a small change, without moving the page or the focus to the top.
  function render(keep) {
    var y = window.scrollY;
    if (RC_ROOM) {
      app.innerHTML = S ? screenRC() : '<section class="screen">' + topbar(null, 'РЦ') + '<header class="head"><h1 class="title">Ждём поставщика</h1><p class="sub">Отчёт появится здесь, как только поставщик сохранит данные партии. Страницу можно не обновлять.</p><p class="small muted">' + esc(syncLine()) + '</p></header></section>';
      return;
    }
    var route = location.hash.slice(1) || (S ? 'home' : 'start');
    if (route === 'new' && stored(KEY)) route = 'start';
    if (!S && route !== 'new') route = 'start';
    var m = route.match(/^point-(\d+)$/);
    if (!m && !(route === 'slice') && draft) draft = null;
    if (route !== 'tuber') tuber = null;
    app.innerHTML = route === 'start' ? screenStart() : route === 'new' ? screenForm(false) : route === 'form' ? screenForm(true) : route === 'plan' ? screenPlan() : m ? screenPoint(Number(m[1])) : route === 'slice' ? screenSlice() : route === 'load' ? screenLoad() : route === 'tuber' ? screenTuber() : route === 'rc' ? screenRC() : screenHome();
    if (keep === true) { window.scrollTo(0, y); return; }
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
    var t = e.target.closest('[data-go],[data-act],[data-chip],[data-decide],[data-example],[data-jump]');
    if (!t) return;
    if (t.dataset.go) { go(t.dataset.go); return; }
    if (t.dataset.example) { checkTuber(null, t.dataset.example); return; }
    if (t.dataset.jump) { var to = document.getElementById(t.dataset.jump); if (to) { to.scrollIntoView({ block: 'start' }); to.focus({ preventScroll: true }); } return; }
    if (t.dataset.chip) { var on = t.getAttribute('aria-pressed') !== 'true'; t.setAttribute('aria-pressed', String(on)); var list = draft.types, i = list.indexOf(t.dataset.chip); if (on && i < 0) list.push(t.dataset.chip); if (!on && i >= 0) list.splice(i, 1); return; }
    if (t.dataset.decide) {
      var said = S.decision = t.dataset.decide;
      if (RC_ROOM) {
        sent = 'sending'; stale = false; signed = sign(S);
        post({ t: 'decision', d: said, ts: Date.now() }).then(function (ok) { if (S.decision === said) { sent = ok ? 'sent' : 'failed'; render(true); } });
      } else { S.decisionVia = 'local'; save(); }
      render(true);
      var same = app.querySelector('[data-decide="' + said + '"]'); if (same) same.focus({ preventScroll: true });
      return;
    }
    var act = t.dataset.act;
    if (act === 'open-demo') { openBatch(stored(DEMO) || Calc.example()); go('home'); }
    if (act === 'demo-tuber') { openBatch(stored(DEMO) || Calc.example()); go('tuber'); }
    if (act === 'demo-new') { openBatch(Calc.example()); toast('Демо начато заново'); go('home'); }
    if (act === 'open-work') { openBatch(stored(KEY)); go('home'); }
    if (act === 'share') { S.room = S.room || newRoom(); save(); render(true); }
    if (act === 'copy-link') { navigator.clipboard.writeText(rcLink()).then(function () { toast('Ссылка для РЦ скопирована'); }, function () { toast('Скопируйте ссылку вручную'); }); }
    if (act === 'reset' && confirm('Удалить эту партию и все её точки с этого устройства?')) { put(KEY, null); openBatch(null); go('start'); }
    if (act === 'scale') readScale();
    if (act === 'probe') readProbe();
    if (act === 'print') window.print();
    if (act === 'tuber-rot') saveTuber('rot');
    if (act === 'tuber-fine') saveTuber('fine');
    if (act === 'tuber-next') { tuber = null; redrawTuber(); window.scrollTo(0, 0); }
    if (act === 'tuber-retry' && tuber) checkTuber(tuber.source, tuber.example);
    if (act === 'sample-reset') { S.healthy = []; save(); redrawTuber(); }
    if (act === 'label-ok') { draft.labelPallet = null; refreshModelBox(); }
  });
  app.addEventListener('change', async function (e) {
    if (e.target.matches('[data-tuber]') && e.target.files[0]) { checkTuber(e.target.files[0]); return; }
    if (e.target.matches('[data-sample]') && e.target.files.length) { addSample(Array.from(e.target.files)); return; }
    if (!e.target.matches('[data-photo]') || !e.target.files[0]) return;
    // Swap only the picture: a full render would drop what the supplier has already typed.
    try {
      // A photo taken for this point is minutes old; an older file came from the gallery.
      draft.fresh = Date.now() - e.target.files[0].lastModified < 15 * 60000;
      draft.photo = await readPhoto(e.target.files[0]);
      var old = app.querySelector('.p-photo'), img = document.createElement('img');
      img.className = 'p-photo'; img.src = draft.photo; img.alt = 'Снимок пробы'; old.replaceWith(img);
      e.target.parentNode.firstChild.textContent = shotName(true);
      draft.model = null; draft.labelPallet = null; askModel();
    }
    catch (err) { toast('Не удалось прочитать фото'); }
  });
  // Typing over a device reading makes it the supplier's own figure.
  app.addEventListener('input', function (e) {
    if (/Kg$|^kg$/.test(e.target.name || '') && draft) setSrc('kg', 'manual');
    if (/Count$|^tubers$/.test(e.target.name || '') && draft && draft.kgSrc === 'sensor') { draft.kgSrc = null; var s = document.getElementById('src'); s.textContent = 'Состав лотка изменился: взвесьте ещё раз'; }
    if (e.target.name === 'tempC') setSrc('temp', 'manual');
  });
  app.addEventListener('toggle', function (e) { if (e.target.matches('.p-tune')) tuneOpen = e.target.open; }, true);
  app.addEventListener('submit', function (e) {
    e.preventDefault();
    var id = e.target.id, m = location.hash.match(/^#point-(\d+)$/);
    if (id === 'batch-form') submitForm(e.target);
    if (id === 'point-form' && m) submitPoint(e.target, Number(m[1]));
    if (id === 'slice-form') submitSlice(e.target);
    if (id === 'load-form') submitLoad(e.target);
  });
  app.addEventListener('input', function (e) { if (draft && e.target.name === (draft.mode === 'slice' ? 'cut' : 'tubers')) draft.tubers = Number(e.target.value) || draft.tubers; });
  window.addEventListener('hashchange', function () { render(); });
  // Link for a first look: ?try=tuber opens the check of one tuber on the example batch.
  if (!RC_ROOM && PARAMS.get('try') === 'tuber') {
    openBatch(stored(DEMO) || Calc.example());
    history.replaceState(null, '', location.pathname + '#tuber');
  }
  render();
  if (S && S.demo && !RC_ROOM) warm();
})();
