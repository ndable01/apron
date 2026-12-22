"""Synthetic skin for training the tuber classifier: russet netting, brown stains, specks, light and shadow, sharpening.

The open datasets have only smooth-skinned varieties, so the model took coarse healthy skin for rot. The pattern is drawn
over healthy and rotten tubers alike and never changes the label. x: batch N,3,H,W in 0..1, the tuber on black.
"""
import torch, torch.nn.functional as F


def skin(x):
    n, _, H, W = x.shape; dev = x.device
    r = lambda a, b, *s: torch.rand(n, *(s or (1, 1, 1)), device=dev) * (b - a) + a
    on = lambda p: (torch.rand(n, 1, 1, 1, device=dev) < p).float()
    def noise(k):  # smooth field with details about H / k pixels wide, zero mean, unit spread
        z = F.interpolate(torch.randn(n, 1, k, k, device=dev), size=(H, W), mode='bicubic', align_corners=False)
        return (z - z.mean((2, 3), keepdim=True)) / z.std((2, 3), keepdim=True)
    pick = lambda a, b: int(torch.randint(a, b, (1,)))
    mask = (x.max(1, keepdim=True).values > .05).float()
    red = r(.55, .92); green = red * r(.74, .92); brown = torch.cat([red, green, green * r(.6, .9)], 1)   # always brown, never greenish
    patchy = torch.sigmoid(2 * noise(pick(3, 7)) + r(-1, 1.5))                      # the net does not cover a tuber evenly
    net = torch.exp(-(noise(pick(28, 90)) / r(.15, .5)) ** 2) * patchy * r(.2, .8) * on(.6)
    stain = torch.sigmoid(r(1.5, 5) * (noise(pick(5, 16)) - r(.2, 1.4))) * r(.2, .85) * on(.6)
    speck = torch.sigmoid(8 * (noise(pick(60, 150)) - r(1.4, 2.4))) * r(.3, .9) * on(.5)
    for a in (stain, net, speck): x = x * (1 - a * (1 - brown))
    yy, xx = torch.meshgrid(torch.linspace(-1, 1, H, device=dev), torch.linspace(-1, 1, W, device=dev), indexing='ij')
    ang = r(0, 6.2832); side = (xx * ang.cos() + yy * ang.sin())
    x = x * (1 + side * r(0, .45) * on(.6))                                         # lamp on one side
    cx, cy = r(-.4, .4), r(-.4, .4)
    x = x + torch.exp(-((xx - cx) ** 2 + (yy - cy) ** 2) / r(.02, .15)) * r(.05, .3) * on(.3) * mask
    soft = F.avg_pool2d(F.pad(x, (2, 2, 2, 2), mode='reflect'), 5, 1)
    x = x + (x - soft) * r(0, 1.8) * on(.4)                                         # phone sharpening
    return x.clamp(0, 1) * mask
