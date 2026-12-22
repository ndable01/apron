// Exam for the potato prompt on the Diamant dataset (CC BY 4.0, data.mendeley.com/datasets/4vty9rz7zw).
// Each Diamant photo is one tuber with defect masks in YOLO format: 0 scab, 1 rot, 2 greening, 3 mechanical.
// Usage: node eval/potato.mjs <diamant>/defect_dataset test 20 [relay=http://127.0.0.1:8799]
// Trays: node eval/potato.mjs --trays <folder> 3 [relay]. The folder holds JPEG photos as the page sends them (900 px) and truth.json:
//   {"photo-name": {"n": 25 or null, "retake": true or false, "mode": "tray" or "slice", "declared": 25}}
// The relay must run locally: node --env-file=relay/.env relay/server.mjs
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

if (process.argv[2] === '--trays') { await trays(...process.argv.slice(3)); process.exit(0); }
// Answers vary, so every photo is asked several times: is the count right, and is a bad photo sent back.
async function trays(dir, runs = '3', relay = 'http://127.0.0.1:8799') {
  const truth = JSON.parse(readFileSync(join(dir, 'truth.json'), 'utf8')), rows = [];
  const jobs = Object.keys(truth).flatMap(name => Array.from({ length: Number(runs) }, () => name));
  await Promise.all(Array.from({ length: Number(process.env.CONC || 4) }, async () => {
    while (jobs.length) {
      const name = jobs.shift(), t = truth[name], mode = t.mode || 'tray', t0 = Date.now();
      const image = 'data:image/jpeg;base64,' + readFileSync(join(dir, name + '.jpg')).toString('base64');
      const res = await fetch(relay + '/inspect-potato', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:8000' }, body: JSON.stringify({ image, mode, expected_pallet: null, tubers: t.declared, caliber_mm: [55, 80], profile: 'Магнит' }) });
      const out = await res.json().catch(() => ({})), r = out.result;
      rows.push({ name, right: !!r && (t.retake ? !r.photo_ok : r.photo_ok && r.tubers_visible === t.n), ms: Date.now() - t0, error: r ? null : out.error, result: r || null });
    }
  }));
  for (const name of Object.keys(truth)) {
    const mine = rows.filter(r => r.name === name);
    console.log(name.padEnd(18), 'надо:', truth[name].retake ? 'переснять' : String(truth[name].n), '| верно', mine.filter(r => r.right).length, 'из', mine.length, '|', mine.map(r => !r.result ? 'нет ответа' : r.result.photo_ok ? r.result.tubers_visible : 'переснять').join(', '), '| среднее', (mine.reduce((a, r) => a + r.ms, 0) / mine.length / 1000).toFixed(1), 'с');
  }
  if (!existsSync(join('eval', 'results'))) mkdirSync(join('eval', 'results'), { recursive: true });
  writeFileSync(join('eval', 'results', 'potato-trays-' + Date.now() + '.json'), JSON.stringify(rows, null, 1));
}

const [root, split = 'test', count = '20', relay = 'http://127.0.0.1:8799'] = process.argv.slice(2);
const TYPES = { 0: 'парша', 1: 'гниль', 2: 'позеленение', 3: 'механика' };
const names = readdirSync(join(root, 'images', split)).filter(f => /\.(png|jpe?g)$/i.test(f)).sort();
// Every k-th photo, so the sample is spread over the split and the same on each run.
const n = Math.min(Number(count), names.length), step = names.length / n;
const pick = Array.from({ length: n }, (_, i) => names[Math.floor(i * step)]);
const tmp = join(tmpdir(), 'apron-eval'); if (!existsSync(tmp)) mkdirSync(tmp);

// A defect counts as "noticeable" when its masks cover at least MIN_SHARE of the photo (the tuber fills about 60 % of it):
// a single scab dot is within the standard anyway, and the exam should not punish the model for skipping it.
const MIN_SHARE = Number(process.env.MIN_SHARE || 0.005);
function polygonArea(xy) { let a = 0; for (let i = 0; i < xy.length; i += 2) { const j = (i + 2) % xy.length; a += xy[i] * xy[j + 1] - xy[j] * xy[i + 1]; } return Math.abs(a) / 2; }
function truth(name) {
  const file = join(root, 'labels', split, name.replace(/\.\w+$/, '.txt'));
  const area = {};
  if (existsSync(file)) for (const line of readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
    const [id, ...xy] = line.trim().split(/\s+/).map(Number);
    if (TYPES[id]) area[TYPES[id]] = (area[TYPES[id]] || 0) + polygonArea(xy);
  }
  return { all: Object.keys(area), big: Object.keys(area).filter(t => area[t] >= MIN_SHARE) };
}
function jpeg(name) {
  const out = join(tmp, name.replace(/\.\w+$/, '.jpg'));
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '80', '-Z', String(process.env.SIZE || 1024), join(root, 'images', split, name), '--out', out], { stdio: 'ignore' });
  return 'data:image/jpeg;base64,' + readFileSync(out).toString('base64');
}
// TILES=1: the photo is cut 2 x 2 at full resolution with 10 % overlap, so every spot is four times larger for the model.
// Python runs from the temp folder (only our own crops there), so nothing in the repo or dataset can shadow its modules.
const CUT = `import sys
from PIL import Image
img = Image.open(sys.argv[1]).convert('RGB'); W, H = img.size; tw, th = int(W * .55), int(H * .55)
for i, (x, y) in enumerate([(0, 0), (W - tw, 0), (0, H - th), (W - tw, H - th)]):
    t = img.crop((x, y, x + tw, y + th)); t.thumbnail((1024, 1024)); t.save(sys.argv[2] + '-' + str(i) + '.jpg', quality=85)`;
function tiles(name) {
  const base = join(tmp, name.replace(/\.\w+$/, ''));
  execFileSync('python3', ['-c', CUT, join(root, 'images', split, name), base], { stdio: 'ignore', cwd: tmp });
  return [0, 1, 2, 3].map(i => 'data:image/jpeg;base64,' + readFileSync(base + '-' + i + '.jpg').toString('base64'));
}
// One tuber fills the whole Diamant photo, so it is asked as a close-up: in tray mode the relay would call it cropped.
async function ask(image, mode = 'close') {
  const res = await fetch(relay + '/inspect-potato', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:8000' },
    body: JSON.stringify({ image, mode, expected_pallet: null, tubers: 1, caliber_mm: [55, 80], profile: 'Магнит' })
  });
  return res.json().catch(() => ({}));
}

const rows = [];
async function one(name) {
  const t0 = Date.now();
  const parts = process.env.TILES === '1' ? await Promise.all(tiles(name).map(t => ask(t, 'close'))) : [await ask(jpeg(name))];
  const okParts = parts.filter(p => p.ok);
  // A part that is mostly black background may come back as "photo not usable": it simply adds no defects.
  const out = okParts.length ? { ok: true, result: { defects: okParts.flatMap(p => p.result.defects), defect: okParts.some(p => p.result.defect), nonstd: okParts.some(p => p.result.nonstd), confidence: Math.min(...okParts.map(p => p.result.confidence)) } } : parts[0];
  const truthOf = truth(name), want = truthOf.big;
  const got = out.ok ? [...new Set(out.result.defects.map(d => d.type))] : null;
  rows.push({ name, want, all: truthOf.all, got, cls: out.ok ? (out.result.defect ? 'defect' : out.result.nonstd ? 'nonstd' : 'standard') : null, conf: out.ok ? out.result.confidence : null, ms: Date.now() - t0, error: out.ok ? null : out.error });
  console.log(name.padEnd(12), 'заметное:', (want.join(', ') || 'нет').padEnd(28), 'модель:', got ? (got.join(', ') || 'чистый') : 'ОШИБКА ' + out.error);
}
const queue = pick.slice(), CONC = Number(process.env.CONC || 4);
await Promise.all(Array.from({ length: CONC }, async () => { while (queue.length) await one(queue.shift()); }));

// Per type: did the model name the defect that the masks show, and did it name defects that are not there.
const ok = rows.filter(r => r.got);
const report = { model: 'через relay, см. relay/.env', photos: rows.length, answered: ok.length, types: {} };
for (const type of Object.values(TYPES)) {
  const tp = ok.filter(r => r.want.includes(type) && r.got.includes(type)).length;
  const fn = ok.filter(r => r.want.includes(type) && !r.got.includes(type)).length;
  const fp = ok.filter(r => !r.all.includes(type) && r.got.includes(type)).length;
  report.types[type] = { есть_в_разметке: tp + fn, нашла: tp, пропустила: fn, лишние: fp };
}
const anyWant = r => r.want.length > 0, anyGot = r => r.got.length > 0;
report.с_дефектом_найдено = ok.filter(r => anyWant(r) && anyGot(r)).length + ' из ' + ok.filter(anyWant).length;
report.чистые_признаны_чистыми = ok.filter(r => !r.all.length && !anyGot(r)).length + ' из ' + ok.filter(r => !r.all.length).length;
report.порог_заметности = MIN_SHARE;
report.среднее_время_мс = Math.round(ok.reduce((a, r) => a + r.ms, 0) / Math.max(1, ok.length));
console.log(JSON.stringify(report, null, 2));
writeFileSync(join('eval', 'results', 'potato-' + split + '-' + n + '-' + Date.now() + '.json'), JSON.stringify({ report, rows }, null, 1));
