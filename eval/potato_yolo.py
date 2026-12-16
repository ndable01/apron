"""Exam for our own defect detector on Diamant, with the same rules as eval/potato.mjs for DeepSeek.

A defect type counts as present on a photo when its masks cover at least MIN_SHARE of the photo.
The detector "names" a type when it finds at least one box of that type above the confidence threshold.
Several thresholds are tried: a lower one misses less and raises more false alarms.

Usage: ~/apron-tools/yolo/bin/python eval/potato_yolo.py <weights.pt> <diamant>/defect_dataset [split=test] [n=all]
"""
import json, sys, time
from pathlib import Path
from ultralytics import YOLO

TYPES = {0: 'парша', 1: 'гниль', 2: 'позеленение', 3: 'механика'}
MIN_SHARE = 0.005
THRESHOLDS = [0.1, 0.15, 0.2, 0.25, 0.35, 0.5]

weights, root = sys.argv[1], Path(sys.argv[2])
split = sys.argv[3] if len(sys.argv) > 3 else 'test'
names = sorted(p.name for p in (root / 'images' / split).iterdir() if p.suffix.lower() in ('.png', '.jpg', '.jpeg'))
if len(sys.argv) > 4:  # every k-th photo, as in the DeepSeek exam, so the samples match
    n = min(int(sys.argv[4]), len(names)); step = len(names) / n
    names = [names[int(i * step)] for i in range(n)]


def area(xy):
    a = 0.0
    for i in range(0, len(xy), 2):
        j = (i + 2) % len(xy)
        a += xy[i] * xy[j + 1] - xy[j] * xy[i + 1]
    return abs(a) / 2


def truth(name):
    shares = {}
    label = root / 'labels' / split / (Path(name).stem + '.txt')
    if label.exists():
        for line in label.read_text().splitlines():
            parts = line.split()
            if len(parts) < 7:
                continue
            t = TYPES.get(int(parts[0]))
            if t:
                shares[t] = shares.get(t, 0) + area([float(v) for v in parts[1:]])
    return [t for t, s in shares.items() if s >= MIN_SHARE]


model = YOLO(weights)
rows, t0 = [], time.time()
for name in names:
    r = model.predict(str(root / 'images' / split / name), imgsz=1024, conf=min(THRESHOLDS), verbose=False, device='mps')[0]
    boxes = [(TYPES[int(c)], float(p)) for c, p in zip(r.boxes.cls.tolist(), r.boxes.conf.tolist())]
    rows.append({'name': name, 'want': truth(name), 'boxes': boxes})
ms = round((time.time() - t0) * 1000 / max(1, len(names)))

report = {'weights': weights, 'photos': len(rows), 'порог_заметности': MIN_SHARE, 'мс_на_фото_на_маке': ms, 'пороги': {}}
for th in THRESHOLDS:
    got = [sorted({t for t, p in r['boxes'] if p >= th}) for r in rows]
    types = {}
    for t in TYPES.values():
        tp = sum(1 for r, g in zip(rows, got) if t in r['want'] and t in g)
        fn = sum(1 for r, g in zip(rows, got) if t in r['want'] and t not in g)
        fp = sum(1 for r, g in zip(rows, got) if t not in r['want'] and t in g)
        types[t] = f'{tp}/{tp + fn}, лишних {fp}'
    bad = [(r, g) for r, g in zip(rows, got) if r['want']]
    clean = [(r, g) for r, g in zip(rows, got) if not r['want']]
    report['пороги'][th] = {
        **types,
        'с_дефектом_найдено': f"{sum(1 for r, g in bad if g)} из {len(bad)}",
        'чистые_признаны_чистыми': f"{sum(1 for r, g in clean if not g)} из {len(clean)}",
    }
print(json.dumps(report, ensure_ascii=False, indent=1))
out = Path('eval/results') / f'potato-yolo-{split}-{len(rows)}-{int(time.time())}.json'
out.parent.mkdir(exist_ok=True)
out.write_text(json.dumps({'report': report, 'rows': rows}, ensure_ascii=False))
