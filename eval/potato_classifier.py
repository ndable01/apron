"""Second model: looks at one whole tuber (cut out on black) and says scab / rot / greening / mechanical, or none.

Data, both CC BY 4.0: Diamant (data.mendeley.com/datasets/4vty9rz7zw) and Multi-view (.../rgn2d2jb7f).
Multi-view does not keep tuber ids, so a random split would put one tuber in both train and test. Therefore the honest
number for rot and healthy comes from a potato variety left out of training completely. Rumana (the only variety with
scab) is split by shooting time, which is weaker. The number of epochs is fixed beforehand, nothing is tuned on the test.

Recipe v2 aims at small pale rot: 448 px instead of 320, Diamant rot shown more often, advanced Multi-view rot less often.
It also scores the Diamant val photos: choose between recipes on val and on held-out varieties, not on the Diamant test.

Recipe v3 is v2 plus synthetic coarse skin (potato_skin.py) on 60 % of the photos, healthy and rotten alike.

Usage: python eval/potato_classifier.py <data dir> <fold: asterix|diamant7|lalpakri|final> [epochs=8] [v1|v2|v3]
"""
import json, re, sys, time
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import cv2, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from torchvision.models import mobilenet_v3_large, MobileNet_V3_Large_Weights
from potato_skin import skin

ROOT, FOLD = Path(sys.argv[1]), sys.argv[2]
EPOCHS = int(sys.argv[3]) if len(sys.argv) > 3 else 8
V3 = len(sys.argv) > 4 and sys.argv[4] == 'v3'
V2 = V3 or len(sys.argv) > 4 and sys.argv[4] == 'v2'
SIZE, DEV, TYPES = 448 if V2 else 320, 'mps', ['парша', 'гниль', 'позеленение', 'механика']
VARIETY = {'asterix': 'BARI_Alu_25_Asterix', 'diamant7': 'BARI_Alu_7_Diamant', 'lalpakri': 'Lal_Pakri', 'final': None}[FOLD]
torch.manual_seed(0); np.random.seed(0)


def load(p):
    im = cv2.cvtColor(cv2.imread(str(p)), cv2.COLOR_BGR2RGB)
    m = im.max(2) > 12
    ys, xs = np.where(m)
    im = im[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    s = (SIZE - 16) / max(im.shape[:2])
    im = cv2.resize(im, None, fx=s, fy=s, interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_LINEAR)
    out = np.zeros((SIZE, SIZE, 3), np.uint8)
    y, x = (SIZE - im.shape[0]) // 2, (SIZE - im.shape[1]) // 2
    out[y:y + im.shape[0], x:x + im.shape[1]] = im
    return out


def diamant_label(p):
    """1 noticeable, 0 absent, -1 present but tiny: neither reward nor punish."""
    share = [0.0] * 4
    for line in p.read_text().splitlines():
        v = line.split()
        if len(v) > 6:
            a = np.array(v[1:], float).reshape(-1, 2); b = np.roll(a, -1, 0)
            share[int(v[0])] += abs((a[:, 0] * b[:, 1] - b[:, 0] * a[:, 1]).sum()) / 2
    return [1 if s >= .005 else (-1 if s > 0 else 0) for s in share]


train, test = [], []  # (path, label, group)
for split in ('train', 'val', 'test'):
    d = ROOT / 'diamant/defect_dataset'
    for p in sorted((d / 'images' / split).iterdir()):
        if p.suffix == '.png':
            lab = diamant_label(d / 'labels' / split / (p.stem + '.txt'))
            (train if split == 'train' else test).append((p, lab, ('DiamantVal:' if split == 'val' else 'Diamant:') + ('гниль' if lab[1] == 1 else 'зелень' if lab[2] == 1 else 'прочее')))
for d in sorted((ROOT / 'multiview/cut').iterdir()):
    variety, cond = d.name.split('__')
    lab = [0, 0, 0, 0] if cond == 'Healthy' else [1, 0, -1, -1] if cond.startswith('Scab') else [-1, 1, -1, -1]
    files = sorted(d.iterdir(), key=lambda p: ''.join(re.findall(r'\d+', p.stem)[:2]))
    rows = [(p, lab, d.name) for p in files]
    if variety == VARIETY: test += rows
    elif variety == 'Rumana': k = int(len(rows) * .8); train += rows[:k]; test += rows[k:]
    else: train += rows
t0 = time.time()
def load_all(rows):
    out = np.empty((len(rows), SIZE, SIZE, 3), np.uint8)
    def put(i): out[i] = load(rows[i][0])
    with ThreadPoolExecutor(8) as pool: list(pool.map(put, range(len(rows))))
    return torch.from_numpy(out)


X = load_all(train); Y = torch.tensor([l for _, l, _ in train]).float()
print(FOLD, 'обучение', len(train), 'экзамен', len(test), 'загрузка', round(time.time() - t0), 'с', flush=True)
groups = [g for _, _, g in train]; count = {g: groups.count(g) for g in set(groups)}
def boost(g):
    if 'Healthy' in g: return 2
    if not V2: return 1
    return 3 if g == 'Diamant:гниль' else .5 if g.endswith(('DryRot_Severe', 'Fully_Rotten')) else 1
W = torch.tensor([count[g] ** -.5 * boost(g) for g in groups]).double()
MEAN, STD = torch.tensor([.485, .456, .406], device=DEV).view(1, 3, 1, 1), torch.tensor([.229, .224, .225], device=DEV).view(1, 3, 1, 1)


def prep(x, aug):
    x = x.to(DEV).permute(0, 3, 1, 2).float() / 255
    if aug:
        n = len(x); r = lambda a, b, *s: torch.rand(n, *s, device=DEV) * (b - a) + a
        th, sc = r(0, 6.2832), r(1.0, 1.3); flip = (torch.rand(n, device=DEV) < .5).float() * 2 - 1
        M = torch.stack([torch.stack([flip * sc * th.cos(), -sc * th.sin(), r(-.08, .08)], 1), torch.stack([flip * sc * th.sin(), sc * th.cos(), r(-.08, .08)], 1)], 1)
        x = F.grid_sample(x, F.affine_grid(M, x.shape, align_corners=False), align_corners=False)
        if V3: x = torch.where(torch.rand(n, 1, 1, 1, device=DEV) < .6, skin(x), x)
        # Light and white balance differ between shooting days, and the days differ between classes: hide that cue.
        x = (x * r(.65, 1.4, 1, 1, 1) * r(.85, 1.15, 3, 1, 1)).clamp(0, 1) ** r(.8, 1.25, 1, 1, 1)
        g = x.mean(1, keepdim=True); x = (g + (x - g) * r(.7, 1.3, 1, 1, 1)).clamp(0, 1)
        if torch.rand(1) < .5:  # sources have different sharpness
            k = int(torch.randint(110, 360 if V2 else 260, (1,))); x = F.interpolate(F.interpolate(x, size=k, mode='bilinear', antialias=False), size=SIZE, mode='bilinear')
    return (x - MEAN) / STD


net = mobilenet_v3_large(weights=MobileNet_V3_Large_Weights.IMAGENET1K_V2)
net.classifier[3] = nn.Linear(1280, 4); net = net.to(DEV)
BATCH = 48; steps = len(train) // BATCH
opt = torch.optim.AdamW(net.parameters(), 1e-3, weight_decay=.02)
sched = torch.optim.lr_scheduler.OneCycleLR(opt, 1e-3, total_steps=steps * EPOCHS, pct_start=.15)
for ep in range(EPOCHS):
    net.train(); tot = 0.0; t = time.time(); order = torch.multinomial(W, steps * BATCH, replacement=True)
    for i in range(steps):
        j = order[i * BATCH:(i + 1) * BATCH]; y = Y[j].to(DEV); known = (y >= 0).float()
        loss = (F.binary_cross_entropy_with_logits(net(prep(X[j], True)), y.clamp(0) * .94 + .03, reduction='none') * known).sum() / known.sum()
        opt.zero_grad(); loss.backward(); nn.utils.clip_grad_norm_(net.parameters(), 5.0); opt.step(); sched.step(); tot += loss.item()
    print(f'эпоха {ep + 1}/{EPOCHS} ошибка {tot / steps:.4f} {time.time() - t:.0f} с', flush=True)
out = ROOT / ('classifier-v3' if V3 else 'classifier-v2' if V2 else 'classifier'); out.mkdir(exist_ok=True); torch.save(net.state_dict(), out / f'{FOLD}.pt')

net.eval(); P = []; del X
with torch.no_grad():
    for i in range(0, len(test), 64):
        P.append(net(prep(load_all(test[i:i + 64]), False)).sigmoid().cpu())
P = torch.cat(P).numpy(); L = np.array([l for _, l, _ in test]); G = np.array([g for _, _, g in test]); dia = np.array([g.startswith('Diamant:') for g in G])
def auc(p, n):
    if not len(p) or not len(n): return None
    r = np.concatenate([p, n]).argsort().argsort() + 1; return round(float((r[:len(p)].sum() - len(p) * (len(p) + 1) / 2) / (len(p) * len(n))), 3)
print('— сорта Multi-view, доля клубней с отметкой (порог 0,5)')
for g in sorted(set(G[~dia])): q = P[G == g]; print('  ', g.ljust(38), len(q), ' '.join(f'{t} {100 * (q[:, k] >= .5).mean():.0f}%' for k, t in enumerate(TYPES[:2])))
for name, mask in (('новый сорт', np.array([VARIETY is not None and g.startswith(VARIETY) for g in G])), ('Rumana по времени', np.array([g.startswith('Rumana') for g in G])), ('Diamant val', np.array([g.startswith('DiamantVal:') for g in G])), ('Diamant', dia)):
    for k, t in enumerate(TYPES):
        p, n = P[mask & (L[:, k] == 1), k], P[mask & (L[:, k] == 0), k]
        if len(p) and len(n): print(f'   {name}, {t}: нашла {(p >= .5).sum()}/{len(p)}, ложных {(n >= .5).sum()}/{len(n)}, AUC {auc(p, n)}')
json.dump([{'photo': str(p.relative_to(ROOT)), 'group': g, 'label': l, 'p': [round(float(v), 4) for v in q]} for (p, l, g), q in zip(test, P)], open(out / f'{FOLD}.json', 'w'), ensure_ascii=False)
