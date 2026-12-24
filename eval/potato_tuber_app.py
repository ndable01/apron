"""Exam of exactly what the app does: potato/tuber.js cuts the tuber out of the raw photo, the .onnx file scores it.

BARI_Alu_7_Diamant of Multi-view was left out of training of tuber-v4h.onnx completely.
Usage: python eval/potato_tuber_app.py <data dir> <work dir> [variety=BARI_Alu_7_Diamant]
"""
import json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import cv2, numpy as np, onnxruntime as ort

ROOT, WORK = Path(sys.argv[1]), Path(sys.argv[2]); VAR = sys.argv[3] if len(sys.argv) > 3 else 'BARI_Alu_7_Diamant'
REPO = Path(__file__).resolve().parent.parent; WORK.mkdir(parents=True, exist_ok=True)
JS = """
const fs=require('fs'),T=require(process.argv[1]);const list=JSON.parse(fs.readFileSync(process.argv[2]));
for(const x of list){const b=fs.readFileSync(x.raw),r=T.cutout(new Uint8ClampedArray(b.buffer,b.byteOffset,b.length),x.w,x.h);
x.ok=r.ok;x.issue=r.issue;x.wide=!!r.wide;if(r.ok)fs.writeFileSync(x.raw,Buffer.concat([...T.views(r.data),...(r.wide?T.views(r.wide):[])].map(v=>Buffer.from(Uint8Array.from(v)))));}
fs.writeFileSync(process.argv[2],JSON.stringify(list));
"""


def unpad(im):
    g = im.astype(np.float32); r = g.std(axis=1).max(axis=1) > 2.5; c = g.std(axis=0).max(axis=1) > 2.5
    def span(v): i = np.where(v)[0]; return (i[0], i[-1] + 1) if len(i) > 100 else (0, len(v))
    (a, b), (x, y) = span(r), span(c); return im[a:b, x:y]


rows = []
for d in sorted((ROOT / 'multiview/data').rglob('*__*')):
    if d.is_dir() and d.name.startswith(VAR):
        for p in sorted(d.glob('*.jpg')):
            im = unpad(cv2.imread(str(p))); raw = WORK / f'{len(rows)}.raw'
            raw.write_bytes(cv2.cvtColor(im, cv2.COLOR_BGR2RGBA).tobytes())
            rows.append({'photo': str(p), 'cond': d.name.split('__')[1], 'raw': str(raw), 'w': im.shape[1], 'h': im.shape[0]})
parts = [rows[i::8] for i in range(8)]
def run(i):
    f = WORK / f'list{i}.json'; f.write_text(json.dumps(parts[i]))
    subprocess.run(['node', '-e', JS, str(REPO / 'potato/tuber.js'), str(f)], check=True); return json.loads(f.read_text())
with ThreadPoolExecutor(8) as ex: rows = [x for part in ex.map(run, range(8)) for x in part]
opt = ort.SessionOptions(); opt.intra_op_num_threads = 2
s = ort.InferenceSession(str(REPO / 'potato/tuber/tuber-v4h.onnx'), opt)
def score(x):
    def ask(two): r = [s.run(None, {'photo': v[None].astype(np.float32)}) for v in two]; return np.mean([q[0][0] for q in r], 0).tolist(), float(np.mean([q[1] for q in r]))
    if x['ok']:
        v = np.fromfile(x['raw'], np.uint8).reshape(-1, 448, 448, 3); x['p'], x['other'] = ask(v[:2])
        # Rotten tubers look little like potatoes: an answer "rot" is dropped only on a much stronger signal (alien in tuber.js).
        if x['other'] > (2 if x['p'][1] < .8 else 6): x['ok'] = False; x['issue'] = 'Не похоже на картофель (модель)'
        # The second look of tuber.js (check, settle): a clean answer must hold for the whole outline too.
        if x['ok'] and x['p'][1] < .4 and x['wide']: x['first'] = x['p'][1]; q = ask(v[2:])[0][1]; x['p'][1] = x['first'] if q < .4 else min(q, .8 - x['first'] / 100)
    Path(x['raw']).unlink()
with ThreadPoolExecutor(5) as ex: list(ex.map(score, rows))
(WORK / f'{VAR}.json').write_text(json.dumps(rows, ensure_ascii=False))
for c in sorted({x['cond'] for x in rows}):
    r = [x for x in rows if x['cond'] == c]; p = np.array([x['p'][1] for x in r if x['ok']])
    print(c.ljust(18), len(r), 'не вырезал', len(r) - len(p), '| гниль ≥0.8', (p >= .8).sum(), '| не уверена', ((p >= .4) & (p < .8)).sum(), '| нет подозрений', (p < .4).sum(), '| ≥0.5', (p >= .5).sum())
