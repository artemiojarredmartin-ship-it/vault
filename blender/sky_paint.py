# Home intro sky (v3.29), painted procedurally to match the user's reference image (dark storm clouds, a bright
# opening near the top, one soft shaft of light falling straight down, thin silver edges where the light catches
# the cloud tops). Layout is in height units: Y = 0 top .. 1 bottom, X = 0 at the centre (the tall reference is
# about X -0.35..0.35). Each cloud bank = a billowy top edge + a dark body; light = the opening's glow + the shaft.
# Writes assets/intro/sky_wide.webp (1600x900), sky_tall.webp (900x1600) and sky.json (opening + shaft foot).
# Run: Blender -b -P blender/sky_paint.py -- assets/intro
import bpy, sys, os, json
import numpy as np
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else 'assets/intro'); os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)
LAT = rng.random((512, 512)).astype(np.float32)
def vnoise(x, y):
    xi = np.floor(x).astype(int); yi = np.floor(y).astype(int); fx = x - xi; fy = y - yi
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy)
    g = lambda a, b: LAT[(b) % 512, (a) % 512]
    return (g(xi, yi) * (1 - fx) + g(xi + 1, yi) * fx) * (1 - fy) + (g(xi, yi + 1) * (1 - fx) + g(xi + 1, yi + 1) * fx) * fy
def fbm(x, y, oct=6, lac=2.03, gain=0.5):
    s = 0; a = 0.5; f = 1.0; n = 0
    for i in range(oct):
        s = s + a * vnoise(x * f + 17.3 * i, y * f + 9.1 * i); n += a; a *= gain; f *= lac
    return s / n
def sstep(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

OPEN = (-0.02, 0.255)          # the bright gap
SHAFT_X = -0.03                # centre of the shaft (it leans very slightly right going down)
# banks, back to front: (top Y at its middle, X start, X end, billow height, light gain, seed)
BANKS = [
    (0.255, 0.02, 0.36, 0.030, 1.6, 1),     # the bright streak right under the opening
    (0.40, -0.06, 0.95, 0.075, 1.25, 2),    # middle bank right of the shaft: its top goes silver near the shaft
    (0.45, -0.95, 0.0, 0.060, 0.5, 3),    # middle bank left, mostly dark
    (0.62, -0.10, 0.95, 0.095, 1.0, 4),     # lower bank: one long lit edge running down to the right
    (0.70, -0.95, -0.05, 0.070, 0.35, 5),   # lower left mass
    (0.80, -0.95, 0.95, 0.080, 0.22, 6),    # the dark floor of clouds
]

def paint(W, H):
    px = 1.0 / H
    Y, X = np.mgrid[0:H, 0:W].astype(np.float32)
    Y = Y / H; X = (X - W / 2) / H
    # light field: glow round the opening + the shaft column, fading down
    dxo = X - OPEN[0]; dyo = (Y - OPEN[1])
    glow = np.exp(-((dxo * 0.8) ** 2 + (dyo * 1.6) ** 2) / 0.0016) * 1.0 + np.exp(-(dxo ** 2 + dyo ** 2) / 0.02) * 0.22
    sx = SHAFT_X + (Y - OPEN[1]) * 0.03
    half = 0.045 + np.clip(Y - OPEN[1], 0, 1) * 0.08
    below = sstep(OPEN[1] - 0.04, OPEN[1] + 0.02, Y) * (1 - sstep(0.62, 0.95, Y))
    streaks = 0.65 + 0.35 * fbm(X * 60, Y * 1.5, 3)
    shaft = np.exp(-((X - sx) / half) ** 2 * 1.6) * below * streaks
    light = glow + shaft * 0.9
    spread = np.exp(-((X - sx) / 0.11) ** 2) * below * 0.45 + np.exp(-((X - sx) / 0.08) ** 2) * sstep(0.2, 0.3, Y) * (1 - sstep(0.75, 0.9, Y)) * 0.4
    # the dark sky behind: near-black with a slow mottled cloud texture, a touch lighter near the light
    tex = fbm(X * 3.2 + 5, Y * 4.0, 6)
    img = 0.04 + 0.11 * sstep(0.3, 0.85, tex) + 0.05 * np.exp(-(dxo ** 2 + dyo ** 2) / 0.09)
    # ceiling: clouds over the top with the opening cut out
    ceil = sstep(0.42, 0.62, fbm(X * 4 + 2, Y * 6, 6) + (0.28 - Y) * 2.2)
    hole = np.exp(-(dxo ** 2 / 0.006 + (dyo + 0.02) ** 2 / 0.004))
    ceil = ceil * (1 - hole)
    cm = fbm(X * 6, Y * 7, 6)
    cb = 0.03 + 0.12 * cm * cm
    img = img * (1 - ceil) + ceil * (cb + glow * 0.35 * (0.4 + cm))
    # banks
    rim_total = np.zeros_like(X)
    for (ty, x0, x1, bh, gain, seed) in BANKS:
        o = seed * 13.7
        # billowy top edge: rounded bumps (abs of noise) + fine ragged detail; dips toward its ends
        bump = 0.7 * np.abs(fbm(X * 4.5 + o, np.full_like(X, o), 4) - 0.5) * 2 + 0.3 * np.abs(fbm(X * 16 + o, np.full_like(X, o + 3), 3) - 0.5) * 2
        rag = fbm(X * 55 + o, Y * 30 + o, 4) - 0.5
        Xr = X + 0.06 * (fbm(Y * 20 + o, X * 3, 3) - 0.5)
        ends = sstep(x0 - 0.03, x0 + 0.05, Xr) * (1 - sstep(x1 - 0.05, x1 + 0.03, Xr))
        top = ty - bh * bump - 0.022 * rag
        d = Y - top                                   # >0 inside the bank
        mask = sstep(-1.2 * px, 1.2 * px, d) * (1 - sstep(0.10, 0.20, d)) * ends
        # body: dark, mottled, a little lighter just under the edge where the light reaches
        mott = fbm(X * 7 + o, Y * 9, 6)
        body = 0.035 + 0.17 * mott * mott + 0.22 * np.exp(-np.clip(d, 0, 1) / 0.03) * np.clip(light, 0, 1.2) * gain * (0.5 + mott)
        # silver rim: a thin bright line on the top edge, strong only where the light hits
        rimw = (2.2 + 2.5 * gain) * px
        rim = np.exp(-(d / rimw) ** 2) * np.clip(light * 1.3 + spread, 0, 1.4) * gain * ends * (0.55 + 0.9 * fbm(X * 30 + o, Y * 30, 2))
        img = img * (1 - mask) + body * mask
        rim_total = np.maximum(rim_total, rim * sstep(-4 * px, 0, d))
        # the shaft shows through a little in front of the lower banks
    img = img + rim_total * 0.85
    img = img + shaft * 0.3 + glow * 0.6
    # vignette + grain
    vig = 1 - 0.55 * sstep(0.35, 1.1, np.sqrt((X * 0.9) ** 2 + ((Y - 0.42) * 1.2) ** 2))
    img = img * vig + (rng.random(img.shape).astype(np.float32) - 0.5) * 0.012
    img = np.clip(img, 0, 1) ** 1.08
    return img

meta = {}
SIZES = {'wide': (1600, 900), 'tall': (900, 1600)}
if 'preview' in argv: SIZES = {'tall': (450, 800)}
for name, (W, H) in SIZES.items():
    a = paint(W, H)
    rgba = np.ones((H, W, 4), np.float32); rgba[..., 0] = a; rgba[..., 1] = a * 1.005; rgba[..., 2] = a * 1.02
    rgba = np.clip(rgba[::-1], 0, 1)           # Blender images are bottom-up
    im = bpy.data.images.new('sky_' + name, W, H, alpha=False); im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(rgba.ravel())
    sc = bpy.context.scene; sc.render.image_settings.file_format = 'WEBP'; sc.render.image_settings.quality = 88; sc.render.image_settings.color_mode = 'RGB'
    sc.view_settings.view_transform = 'Standard'
    im.filepath_raw = os.path.join(OUT, f'sky_{name}.webp'); im.file_format = 'WEBP'; im.save()
    meta[name] = {'open': [round(OPEN[0] * H / W + 0.5, 4), OPEN[1]], 'foot': [round((SHAFT_X + 0.012) * H / W + 0.5, 4), 0.86]}
    print('PAINTED', name, flush=True)
json.dump(meta, open(os.path.join(OUT, 'sky.json'), 'w')); print('META', meta)
