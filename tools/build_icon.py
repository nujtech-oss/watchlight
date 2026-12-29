# Copyright 2026 Nujtech
# SPDX-License-Identifier: Apache-2.0
#
# Draws the Watchlight icon: a hand-inked watchtower at dusk keeping its lamp lit over a
# path of code, with a thin moon overhead and the dashed halo rings of Halflight and
# Lamplighter. One beam sweeps the lines below; the one it lands on is struck through.
# Same paper-cut, ink and grain method as the other Nujtech icons.
# usage: python3 tools/build_icon.py images
import sys, math, numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

D = sys.argv[1].rstrip('/') + '/'; S = 4; N = 512 * S
rng = np.random.default_rng(1208)
NAME, TAGLINE = 'Watchlight', 'Checks what your AI agent wrote, before it merges'

def hexc(h): return np.array([int(h[i:i+2], 16) for i in (1, 3, 5)], np.float32)
def smooth(cells, amp, seed=None):
    r = rng if seed is None else np.random.default_rng(seed)
    g = r.standard_normal((cells, cells)).astype(np.float32)
    g = (g - g.min()) / (g.max() - g.min()) * 255
    im = Image.fromarray(g.astype(np.uint8)).resize((N, N), Image.BICUBIC)
    return (np.asarray(im, np.float32) / 255 - .5) * 2 * amp

yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / S
DX = smooth(22, 2.4) + smooth(80, .8); DY = smooth(22, 2.4) + smooth(80, .8)
X, Y = xx + DX, yy + DY

canvas = np.zeros((N, N, 3), np.float32)
def lay(mask, color, a=1.0):
    m = np.clip(mask, 0, 1)[..., None] * a
    c = hexc(color) if isinstance(color, str) else color
    canvas[:] = canvas * (1 - m) + c * m
def L(): return Image.new('L', (N, N), 0)
def arr(im): return np.asarray(im, np.float32) / 255
def P(x, y): return (x * S, y * S)

def stroke(d, pts, w0, w1=None, jit=.6, taper=True):
    w1 = w0 if w1 is None else w1
    pts = np.array(pts, np.float32)
    seg = np.r_[0, np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]
    n = max(8, int(seg[-1] / 2)); t = np.linspace(0, seg[-1], n)
    x = np.interp(t, seg, pts[:, 0]); y = np.interp(t, seg, pts[:, 1])
    ph = rng.uniform(0, 6.28, 3); u = t / seg[-1]
    x += jit * np.sin(u * 7 + ph[0]); y += jit * np.sin(u * 9 + ph[1])
    w = (w0 + (w1 - w0) * u) * (1 + .16 * np.sin(u * 11 + ph[2]))
    if taper: w *= np.clip(np.minimum(u, 1 - u) * 6 + .25, 0, 1)
    tx = np.gradient(x); ty = np.gradient(y); l = np.hypot(tx, ty) + 1e-6
    nx, ny = -ty / l, tx / l
    left = [P(a + b * c / 2, e + f * c / 2) for a, b, e, f, c in zip(x, nx, y, ny, w)]
    right = [P(a - b * c / 2, e - f * c / 2) for a, b, e, f, c in zip(x, nx, y, ny, w)]
    d.polygon(left + right[::-1], fill=255)
def dot(d, x, y, r): d.ellipse([P(x - r, y - r), P(x + r, y + r)], fill=255)
def poly(pts, blur=1.2):
    m = L(); ImageDraw.Draw(m).polygon([P(*p) for p in pts], fill=255)
    return np.asarray(m.filter(ImageFilter.GaussianBlur(blur)), np.float32) / 255
def glow(cx, cy, r, color, a):
    g = np.clip(1 - np.hypot(xx - cx, yy - cy) / r, 0, 1) ** 2.2
    lay(g, color, a)

INK = '#1b1c30'

# ---------- dusk sky, as on Lamplighter
HZ = 330
gy = np.clip(yy / HZ, 0, 1)[..., None]
top, mid, low = hexc('#232745'), hexc('#4b3e66'), hexc('#d08f68')
canvas[:] = np.where(gy < .6, top * (1 - gy / .6) + mid * (gy / .6), mid * (1 - (gy - .6) / .4) + low * ((gy - .6) / .4))

m = L(); d = ImageDraw.Draw(m)
for _ in range(80):
    x, y = rng.uniform(8, 504), rng.uniform(8, 230)
    if y < rng.uniform(0, 240): dot(d, x, y, rng.choice([.8, 1.1, 1.5, 2.0], p=[.45, .3, .17, .08]))
lay(arr(m), '#cfe0f2', .75)
ms = L(); ds = ImageDraw.Draw(ms)
for x, y, s in [(58, 64, 9), (300, 40, 6), (474, 214, 5)]:
    stroke(ds, [(x - s, y), (x, y), (x + s, y)], s * .3, jit=.2)
    stroke(ds, [(x, y - s * 1.3), (x, y), (x, y + s * 1.3)], s * .3, jit=.2)
lay(arr(ms), '#ecd59a', 1)

# thin moon, top-right
mcx, mcy, mr = 426, 84, 28
moon = ((X - mcx) ** 2 + (Y - mcy) ** 2 < mr * mr) & ((X - mcx - 12) ** 2 + (Y - mcy + 7) ** 2 > (mr - 2) ** 2)
lay(moon.astype(np.float32), '#f3d6bb', 1)
m = L(); d = ImageDraw.Draw(m)
aa = np.linspace(1.2, 5.2, 60); stroke(d, list(zip(mcx + mr * np.cos(aa), mcy + mr * np.sin(aa))), 1.3, 2.2, jit=.4)
lay(arr(m), '#7a5a64', .6)

# ---------- ground: the "page" of code the tower watches, hand-cut ridge
ridge = HZ + 5 * np.sin(xx / 55) + 3 * np.sin(xx / 21 + 1.1)
ground = (Y > ridge).astype(np.float32)
gcol = hexc('#30324a') * (1 - np.clip((yy - HZ) / 160, 0, 1))[..., None] + hexc('#1f2133') * np.clip((yy - HZ) / 160, 0, 1)[..., None]
canvas[:] = canvas * (1 - ground[..., None]) + gcol * ground[..., None]

# ---------- the beam: a soft cone from the lamp down to the right, over the code lines
LX, LY = 176, 150   # lamp centre
beam = poly([(LX + 10, LY - 8), (LX + 10, LY + 10), (600, 540), (600, 380)], blur=10)
lay(beam, '#ffd99a', .22)

# code lines in the field: inked dashes like a diff; the one in the beam is struck in amber
rows = [(352, [(250, 300), (310, 372), (384, 420)]),
        (380, [(262, 330), (342, 452)]),
        (408, [(250, 286), (298, 360), (372, 404), (416, 470)]),
        (436, [(262, 352), (364, 430)]),
        (464, [(250, 318), (330, 380)])]
m = L(); d = ImageDraw.Draw(m)
hl = L(); dh = ImageDraw.Draw(hl)
for i, (y, segs) in enumerate(rows):
    for a, b in segs:
        stroke(dh if i == 2 else d, [(a, y + rng.uniform(-1, 1)), ((a + b) / 2, y + rng.uniform(-1.5, 1.5)), (b, y + rng.uniform(-1, 1))], 5.2, jit=.5, taper=False)
lay(arr(m) * ground, '#6a6c8c', .85)
lay(arr(hl) * ground, '#f0a557', 1)
m = L(); d = ImageDraw.Draw(m)   # the strike-through mark on the caught line
stroke(d, [(240, 418), (346, 404), (486, 396)], 3.2, jit=.9)
lay(arr(m), '#fff1c9', .9)

# ---------- the watchtower: tapered stone shaft, gallery, lantern room, cap
glow(LX, LY, 150, '#ffcf8a', .5)
glow(LX, LY, 62, '#fff1c9', .5)
base_y, top_y = 470, 196
lay(poly([(LX - 54, base_y), (LX - 30, top_y), (LX + 30, top_y), (LX + 54, base_y)]), INK, 1)
# stone courses: light inked lines across the shaft
m = L(); d = ImageDraw.Draw(m)
for y in np.arange(top_y + 26, base_y - 6, 24):
    half = 30 + (y - top_y) / (base_y - top_y) * 24
    stroke(d, [(LX - half + 4, y), (LX, y + rng.uniform(-1, 1)), (LX + half - 4, y)], 1.4, jit=.4)
lay(arr(m), '#3b3e5c', .9)
# lit window and door
lay(poly([(LX - 7, 300), (LX + 7, 300), (LX + 7, 324), (LX - 7, 324)], blur=.8), '#f2b27a', 1)
lay(poly([(LX - 12, base_y), (LX - 12, 438), (LX, 428), (LX + 12, 438), (LX + 12, base_y)], blur=.8), '#2c2e48', 1)
# gallery: a wide railing deck
lay(poly([(LX - 50, top_y + 4), (LX + 50, top_y + 4), (LX + 44, top_y - 8), (LX - 44, top_y - 8)]), INK, 1)
m = L(); d = ImageDraw.Draw(m)
for x in np.linspace(LX - 40, LX + 40, 7): stroke(d, [(x, top_y - 8), (x, top_y - 30)], 2.4, jit=.2, taper=False)
stroke(d, [(LX - 46, top_y - 30), (LX + 46, top_y - 30)], 3.6, jit=.3, taper=False)
lay(arr(m), INK, 1)
# lantern room glass, glowing
gl = poly([(LX - 28, top_y - 30), (LX + 28, top_y - 30), (LX + 28, LY - 26), (LX - 28, LY - 26)])
rr = np.clip(np.hypot(xx - LX, yy - LY) / 40, 0, 1)[..., None]
face = hexc('#fff3cf') * (1 - rr) + hexc('#f0a557') * rr
canvas[:] = canvas * (1 - gl[..., None]) + face * gl[..., None]
m = L(); d = ImageDraw.Draw(m)
for x in (LX - 28, LX - 9, LX + 9, LX + 28): stroke(d, [(x, top_y - 30), (x, LY - 26)], 2.6, jit=.2, taper=False)
lay(arr(m), INK, 1)
# cap and finial
lay(poly([(LX - 40, LY - 24), (LX, LY - 62), (LX + 40, LY - 24)]), INK, 1)
m = L(); d = ImageDraw.Draw(m); dot(d, LX, LY - 66, 5); stroke(d, [(LX, LY - 70), (LX, LY - 84)], 2.2, jit=.2, taper=False); lay(arr(m), INK, 1)
# shield emblem on the shaft: the "guard" in Watchlight, inked in warm cream
sx, sy = LX, 372
m = L(); d = ImageDraw.Draw(m)
pts = [(sx - 17, sy - 20), (sx, sy - 25), (sx + 17, sy - 20), (sx + 15, sy + 2), (sx, sy + 20), (sx - 15, sy + 2), (sx - 17, sy - 20)]
stroke(d, pts, 3.4, jit=.4, taper=False)
stroke(d, [(sx - 8, sy - 2), (sx - 2, sy + 6), (sx + 9, sy - 9)], 3.6, jit=.3)
lay(arr(m), '#ecd59a', 1)
# crosshatch on the shadow side of the shaft
m = L(); d = ImageDraw.Draw(m)
for o in np.arange(top_y + 14, base_y - 10, 7):
    half = 30 + (o - top_y) / (base_y - top_y) * 24
    stroke(d, [(LX + half - 16, o), (LX + half - 6, o - 6)], 1.0, jit=.2, taper=False)
lay(arr(m), '#4b4d6e', .7)
# stipple of light spilling from the lantern
m = L(); d = ImageDraw.Draw(m)
for _ in range(480):
    a = rng.uniform(0, 6.28); r = 46 + abs(rng.standard_normal()) * 34
    dot(d, LX + r * math.cos(a), LY + r * math.sin(a) * .9, rng.uniform(.6, 1.4))
lay(arr(m) * (1 - ground), '#ffe2a8', .4)

# ---------- halo: dashed hand-drawn rings around the lantern, as on Halflight and Lamplighter
m = L(); d = ImageDraw.Draw(m)
for rr_, w, gap in [(86, 2.6, .1), (108, 1.4, .5)]:
    a = rng.uniform(0, 6.28); a0 = a
    while a < a0 + 6.28:
        da = rng.uniform(.5, 1.3)
        if rng.uniform() > gap:
            aa = np.linspace(a, a + da, 20); rj = rr_ + rng.uniform(-2, 2)
            stroke(d, list(zip(LX + rj * np.cos(aa), LY + rj * np.sin(aa))), w, jit=.7)
        a += da + rng.uniform(.08, .25)
lay(arr(m) * (1 - ground), '#e9c58c', .7)

# ---------- tile mask, print texture, paper grain
Rr = 112
qx = np.clip(np.abs(xx - 256) - (256 - Rr), 0, None); qy = np.clip(np.abs(yy - 256) - (256 - Rr), 0, None)
alpha = ((qx ** 2 + qy ** 2) <= Rr * Rr).astype(np.float32)
big = Image.fromarray(np.dstack([canvas.clip(0, 255), alpha * 255]).astype(np.uint8), 'RGBA')
icon = big.resize((512, 512), Image.LANCZOS)
a = np.asarray(icon, np.float32)
g = rng.standard_normal((512, 512)).astype(np.float32)
gi = np.asarray(Image.fromarray(np.clip(128 + g * 40, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.6)), np.float32) / 255
blot = (smooth(12, 1, seed=9)[::S, ::S] * .5 + .5)
a[..., :3] *= (1 + (gi[..., None] - .5) * .28) * (0.97 + 0.06 * blot[..., None])
icon = Image.fromarray(a.clip(0, 255).astype(np.uint8), 'RGBA')
icon.save(D + 'icon.png', optimize=True)
icon.resize((128, 128), Image.LANCZOS).save(D + 'icon-128.png', optimize=True)

# ---------- README lockups (light and dark) and the 1280x640 social preview
def font(names, size):
    for n in names:
        try: return ImageFont.truetype(n, size)
        except OSError: pass
    return ImageFont.load_default()
BOLD = ['/usr/share/fonts/opentype/inter/InterDisplay-Bold.otf', '/System/Library/Fonts/Supplemental/Arial Bold.ttf', 'DejaVuSans-Bold.ttf']
MED = ['/usr/share/fonts/opentype/inter/Inter-Medium.otf', '/System/Library/Fonts/Supplemental/Arial.ttf', 'DejaVuSans.ttf']
ic = lambda s: icon.resize((s, s), Image.LANCZOS)
def nujtech(dark, h):
    nl = Image.open(D + ('nujtech-logo-white-400w.png' if dark else 'nujtech-logo-color-400w.png')).convert('RGBA')
    return nl.resize((int(nl.width * h / nl.height), h), Image.LANCZOS)

for name, fg, mute in [('watchlight-logo.png', (35, 39, 69, 255), (90, 94, 120, 255)),
                       ('watchlight-logo-dark.png', (236, 227, 210, 255), (180, 184, 200, 255))]:
    im = Image.new('RGBA', (1280, 380), (0, 0, 0, 0))
    im.alpha_composite(ic(280), (48, 50))
    dr = ImageDraw.Draw(im)
    dr.text((370, 92), NAME, font=font(BOLD, 120), fill=fg)
    dr.text((374, 236), TAGLINE, font=font(MED, 36), fill=mute)
    small = font(MED, 26)
    dr.text((376, 302), 'Powered by', font=small, fill=mute)
    im.alpha_composite(nujtech('dark' in name, 38), (int(376 + dr.textlength('Powered by', font=small) + 12), 298))
    im.save(D + name, optimize=True)

grad = np.linspace(0, 1, 640)[:, None, None]
sp_arr = (hexc('#232745') * (1 - grad) + hexc('#3b3557') * grad) * np.ones((640, 1280, 1))
sp = Image.fromarray(np.dstack([sp_arr, np.full((640, 1280), 255)]).astype(np.uint8), 'RGBA')
sp.alpha_composite(ic(360), (100, 140))
dr = ImageDraw.Draw(sp)
dr.text((520, 190), NAME, font=font(BOLD, 112), fill=(236, 227, 210, 255))
sub2 = font(MED, 32)
dr.text((524, 330), 'Catches leaked secrets, invented packages', font=sub2, fill=(214, 200, 180, 255))
dr.text((524, 376), 'and hidden Unicode before agent PRs merge', font=sub2, fill=(214, 200, 180, 255))
dr.text((524, 428), 'GitHub Action · pre-commit hook · CLI', font=sub2, fill=(180, 184, 200, 255))
small = font(MED, 28)
dr.text((524, 500), 'Free, powered by', font=small, fill=(240, 180, 120, 255))
sp.alpha_composite(nujtech(True, 44), (int(524 + dr.textlength('Free, powered by', font=small) + 14), 496))
sp.convert('RGB').save(D + 'social-preview.png', optimize=True)
print('ok')
