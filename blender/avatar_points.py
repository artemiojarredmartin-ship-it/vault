# Samples Blender Studio's realistic male + female base meshes (Human Base Meshes bundle v1.4.1, CC0) into
# light point clouds for the Avatar tab (js/avatar.js): assets/avatar/male.bin and female.bin.
# Run from blender/basemesh:
#   Blender -b src/human-base-meshes-bundle-v1.4.1/human_base_meshes_bundle.blend --python ../avatar_points.py [-- PREVIEW_DIR]
# Female: softer shoulders, a defined waist, wider hips, a bust and long hair (hair = extra points, made here).
# Male: two builds of the same points — his starting build and an athletic one (broad shoulders, chest, lats,
# arms, thighs). avatar.js blends A -> B as he levels up.
# Format 'AVT2': uint32 n, uint32 hasB, then n records: int16 xyz A (/8000, metres, y up, feet at 0) + int8 normal A,
# then (if hasB) n records of int16 xyz B + int8 normal B. Points are shuffled, so the first k are an even subset.
import bpy, numpy as np, struct, os, sys
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'avatar')
os.makedirs(OUT, exist_ok=True)
PREVIEW = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else None
N = 30000
rng = np.random.default_rng(11)
def sm(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def bump(x, c, w):
    return np.exp(-((x - c) / w) ** 2)

def load(name):
    O = bpy.data.objects[name]
    dg = bpy.context.evaluated_depsgraph_get(); ev = O.evaluated_get(dg); me = ev.to_mesh()
    V = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3)
    V = (np.array(O.matrix_world) @ np.c_[V, np.ones(len(V))].T).T[:, :3]
    LV = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', LV)
    LS = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('loop_start', LS)
    LT = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('loop_total', LT)
    tl = []
    for k in range(1, LT.max() - 1):
        m = LT > k + 1
        tl.append(np.stack([LV[LS[m]], LV[LS[m] + k], LV[LS[m] + k + 1]], 1))
    T = np.concatenate(tl)
    E = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', E); E = E.reshape(-1, 2)
    ev.to_mesh_clear()
    V[:, 0] -= (V[:, 0].min() + V[:, 0].max()) / 2; V[:, 1] -= (V[:, 1].min() + V[:, 1].max()) / 2; V[:, 2] -= V[:, 2].min()
    H = V[:, 2].max()
    # featureless head: Taubin smoothing above the chin
    w = np.clip((V[:, 2] - 0.852 * H) / (0.03 * H), 0, 1)[:, None]; w = w * w * (3 - 2 * w)
    deg = np.bincount(E.ravel(), minlength=len(V)).astype(np.float64)[:, None]
    def lap(X):
        S = np.zeros_like(X); np.add.at(S, E[:, 0], X[E[:, 1]]); np.add.at(S, E[:, 1], X[E[:, 0]])
        return S / np.maximum(deg, 1) - X
    for _ in range(80):
        V = V + 0.6 * w * lap(V); V = V - 0.62 * w * lap(V)
    return V, T, H

def arm_mask(V, H, s):
    u = H / 1.69; x = s * V[:, 0]; z = V[:, 2]
    # the arm above the hips, plus the hands (far out to the side in the A-pose); never the feet
    return (z < 0.815 * H + 0.05) & (((x > 0.17 * u) & (z > 0.46 * H)) | ((x > 0.26 * u) & (z > 0.3 * H)))

def thicken(V, m, bins, k):
    """push the vertices in mask m away from their limb's centre line (binned along the limb's own main axis), by k(t), t 0..1"""
    idx = np.where(m)[0]
    if len(idx) < 10: return V
    X = V[idx]; mu = X.mean(0); ax = np.linalg.svd(X - mu, full_matrices=False)[2][0]
    if ax[2] > 0: ax = -ax                       # t = 0 at the top of the limb (shoulder / hip)
    a = (X - mu) @ ax; lo, hi = a.min(), a.max(); t = (a - lo) / max(hi - lo, 1e-9)
    b = np.minimum((t * bins).astype(int), bins - 1)
    for j in range(bins):
        q = b == j
        if q.sum() < 4: continue
        Y = X[q]; along = ((Y - mu) @ ax)[:, None] * ax; c = (Y - along).mean(0)
        perp = (Y - along) - c
        X[q] = along + c + perp * k(t[q])[:, None]
    V[idx] = X
    return V

def stance(V, H, deg):
    """turn each leg out from the hip by `deg` degrees so the legs read apart"""
    z = V[:, 2]; hip = 0.47 * H; tn = np.tan(np.radians(deg))
    w = np.clip(np.abs(V[:, 0]) / 0.02, 0, 1)
    V[:, 0] += np.sign(V[:, 0]) * np.clip(hip - z, 0, None) * tn * w
    return V

def rot(V, m, piv, a, ax):
    """rotate the masked vertices about piv by angle a (array or scalar) in the plane of axes ax=(i, j)"""
    i, j = ax; d = V[m] - piv; c, si = np.cos(a), np.sin(a)
    p = d[:, i] * c - d[:, j] * si; q = d[:, i] * si + d[:, j] * c
    V[m, i] = piv[i] + p; V[m, j] = piv[j] + q
    return V

def lower_arms(V, H):
    """A-pose -> a relaxed natural stance: arms down by the sides, a little in front of the body, elbows softly bent,
    so the hands sit beside the thighs where you can see them (not behind the back)."""
    sh = 0.815 * H; u = H / 1.69
    for s in (1, -1):
        piv = np.array([s * 0.19 * u, 0, sh])
        m = arm_mask(V, H, s)
        wgt = np.clip((s * V[m, 0] - 0.15 * u) / (0.06 * u), 0, 1)
        V = rot(V, m, piv, -s * 0.34 * wgt, (0, 2))                  # down toward the sides
        # swing the whole arm forward from the shoulder so the hands come out in front of the hips
        piv2 = np.array([0, V[m, 1].mean(), sh])
        V = rot(V, m, piv2, -0.05 * wgt, (1, 2))   # negative = toward the front (-y)
        # soft elbow: the forearm bends forward a little, eased in below the elbow so the mesh never tears
        ze = 0.62 * H
        near = m & (np.abs(V[:, 2] - ze) < 0.02 * H)
        el = V[near].mean(0) if near.any() else np.array([s * 0.22 * u, 0, ze])
        ang = -0.18 * np.clip((ze + 0.02 * H - V[m, 2]) / (0.07 * H), 0, 1)
        V = rot(V, m, el, ang, (1, 2))
    return V

def athletic(V, H):
    """Blender coords: x across, -y = front, z up. Returns a broader, more muscular copy (same vertices)."""
    V = V.copy(); x, y, z = V[:, 0].copy(), V[:, 1].copy(), V[:, 2].copy(); ax = np.abs(x); u = H / 1.69
    torso = ~(arm_mask(V, H, 1) | arm_mask(V, H, -1))
    # limbs first, around their own centre lines: arms (upper arm most), thighs, calves
    for s in (1, -1):
        V = thicken(V, arm_mask(V, H, s), 24, lambda t: 1.0 + 0.2 * bump(t, 0.28, 0.2) + 0.12 * bump(t, 0.62, 0.15))
        leg = torso & (s * x > 0.005) & (z < 0.5 * H)
        V = thicken(V, leg, 30, lambda t: 1.0 + 0.1 * bump(1 - t, 0.78, 0.18) + 0.08 * bump(1 - t, 0.3, 0.12))
    x, y, z = V[:, 0], V[:, 1], V[:, 2]; ax = np.abs(x); sg = np.sign(x)
    # shoulders + lats: a V from the armpits down to the waist; the arms move out with the shoulders
    spread = 0.03 * u * sm(0.6 * H, 0.75 * H, z) * (1 - sm(0.84 * H, 0.88 * H, z)) * sm(0.02 * u, 0.12 * u, ax)
    V[:, 0] += sg * np.where(torso, spread, 0.03 * u)
    waist = 0.03 * sm(0.5 * H, 0.56 * H, z) * (1 - sm(0.6 * H, 0.66 * H, z))
    V[torso, 0] *= (1 - waist[torso])
    # chest forward, upper back and traps
    chest = 0.022 * u * bump(z, 0.735 * H, 0.04 * H) * (1 - sm(0.12 * u, 0.2 * u, ax))
    V[torso & (y < 0), 1] -= chest[torso & (y < 0)]
    back = 0.012 * u * bump(z, 0.76 * H, 0.05 * H) * (1 - sm(0.14 * u, 0.22 * u, ax))
    V[torso & (y > 0), 1] += back[torso & (y > 0)]
    traps = 0.012 * u * bump(z, 0.83 * H, 0.02 * H) * bump(ax, 0.07 * u, 0.04 * u)
    V[torso, 2] += traps[torso]
    # thicker neck
    neck = (z > 0.83 * H) & (z < 0.87 * H)
    V[neck, 0] *= 1.08; V[neck, 1] *= 1.06
    return V

def feminine(V, H):
    V = V.copy(); x, y, z = V[:, 0], V[:, 1], V[:, 2]; ax = np.abs(x); u = H / 1.64
    torso = ~(arm_mask(V, H, 1) | arm_mask(V, H, -1))
    # narrower, softer shoulders (arms come in with them)
    V[:, 0] -= np.sign(x) * np.where(torso, 0.012 * u * sm(0.74 * H, 0.8 * H, z) * sm(0.06 * u, 0.14 * u, ax) * (1 - sm(0.86 * H, 0.9 * H, z)), 0.012 * u)
    # waist in, hips out
    w = bump(z, 0.615 * H, 0.04 * H); hip = bump(z, 0.52 * H, 0.045 * H)
    V[torso, 0] *= (1 - 0.1 * w[torso] + 0.08 * hip[torso]); V[torso, 1] *= (1 - 0.07 * w[torso])
    # seat a little fuller
    V[torso & (y > 0), 1] += (0.016 * u * bump(z, 0.5 * H, 0.04 * H))[torso & (y > 0)]
    # bust: two soft bumps on the front of the chest
    for s in (1, -1):
        g = bump(x, s * 0.085 * u, 0.05 * u) * bump(z, 0.72 * H, 0.032 * H)
        V[torso & (y < 0), 1] -= (0.032 * u * g)[torso & (y < 0)]
    return V

def hair(V, H, n):
    """long hair: a cap over the skull and a soft fall down the back to the shoulder blades (points + outward normals)"""
    head = V[V[:, 2] > 0.9 * H]; c = head.mean(0); c[2] += 0.005 * H
    r = np.percentile(np.linalg.norm(head - c, axis=1), 92)
    pts, nrm = [], []
    # cap
    k = int(n * 0.45); d = rng.normal(size=(k * 3, 3)); d /= np.linalg.norm(d, axis=1)[:, None]
    face = (d[:, 1] < -0.35) & (d[:, 2] > -0.6)   # leave the face and forehead open
    chin = d[:, 2] < -0.55
    d = d[~face & ~chin][:k]
    # hug the real skull: in each direction take the head's own surface distance, then sit a little outside it
    hv = head - c; hd = np.linalg.norm(hv, axis=1); hu = hv / hd[:, None]
    sub = rng.choice(len(hu), min(len(hu), 6000), replace=False); hu, hd = hu[sub], hd[sub]
    surf = np.array([hd[(hu @ q) > 0.96].max(initial=r) for q in d])
    rr = surf + 0.012 * H * (0.6 + 0.6 * np.clip(d[:, 1], 0, 1)) + 0.006 * H * np.clip(d[:, 2], 0, 1)
    rr = np.minimum(rr, r * (1.06 + 0.06 * np.clip(d[:, 1], 0, 1)))     # never a visor at the front
    pts.append(c + d * rr[:, None]); nrm.append(d)
    # fall: half-cylinders behind the neck and upper back, gently tapering, a little wave at the ends
    k = n - len(pts[0]); t = rng.random(k) ** 0.8; ang = (rng.random(k) - 0.5) * np.pi * 1.25
    z = c[2] - 0.15 * r - t * (c[2] - 0.7 * H)
    rad = r * (1.08 - 0.12 * t) + 0.01 * H * np.sin(t * 9 + ang * 3) * t
    bodyback = np.array([V[(np.abs(V[:, 2] - zz) < 0.01 * H) & (np.abs(V[:, 0]) < 0.08 * H)][:, 1].max(initial=0) for zz in z])
    cy = np.maximum(c[1] + 0.25 * r, bodyback - 0.55 * rad)
    px = np.sin(ang) * rad * (1.0 + 0.25 * t); py = cy + np.cos(ang) * rad
    pts.append(np.stack([c[0] + px, py, z], 1)); nrm.append(np.stack([np.sin(ang), np.cos(ang), np.zeros(k)], 1))
    return np.concatenate(pts), np.concatenate(nrm)

def tri_sample(T, A, n):
    """area-weighted samples on triangles T of vertex set A; returns (face, u, v) so another build can reuse them"""
    a, b, c = A[T[:, 0]], A[T[:, 1]], A[T[:, 2]]
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1)
    f = rng.choice(len(T), n, p=area / area.sum())
    u, v = rng.random(n), rng.random(n); fl = u + v > 1; u[fl], v[fl] = 1 - u[fl], 1 - v[fl]
    return f, u, v
def eval_samples(T, V, f, u, v):
    a, b, c = V[T[f, 0]], V[T[f, 1]], V[T[f, 2]]
    P = a + (b - a) * u[:, None] + (c - a) * v[:, None]
    nr = np.cross(b - a, c - a); nr /= np.maximum(np.linalg.norm(nr, axis=1)[:, None], 1e-12)
    ctr = np.c_[np.zeros(len(P)), np.zeros(len(P)), P[:, 2]]
    nr[np.einsum('ij,ij->i', nr, P - ctr) < 0] *= -1
    return P, nr

def preview(path, sets, H):
    W, Hh = 300 * len(sets) * 2, 600
    img = np.zeros((Hh, W)); s = Hh / (H * 1.1)
    for i, P in enumerate(sets):
        for j, (ax, sgn) in enumerate([(0, 1), (1, -1)]):
            cx = (i * 2 + j) * 300 + 150
            px = (cx + sgn * P[:, ax] * s).astype(int); py = (Hh - 20 - P[:, 2] * s).astype(int)
            ok = (px >= 0) & (px < W) & (py >= 0) & (py < Hh); np.add.at(img, (py[ok], px[ok]), 1)
    img = np.clip(img / 3, 0, 1)
    im = bpy.data.images.new('pv', W, Hh); px = np.ones((Hh, W, 4)); px[..., 0] = px[..., 1] = px[..., 2] = img[::-1]
    im.pixels = px.ravel(); im.filepath_raw = path; im.file_format = 'PNG'; im.save()

def write(out, A, NA, B=None, NB=None):
    order = rng.permutation(len(A))
    def conv(P, Nn):
        P, Nn = P[order], Nn[order]
        return np.stack([P[:, 0], P[:, 2], -P[:, 1]], 1), np.stack([Nn[:, 0], Nn[:, 2], -Nn[:, 1]], 1)
    with open(os.path.join(OUT, out), 'wb') as f:
        f.write(b'AVT2'); f.write(struct.pack('<II', len(A), 1 if B is not None else 0))
        for P, Nn in ([(A, NA)] + ([(B, NB)] if B is not None else [])):
            xyz, nn = conv(P, Nn)
            rec = np.zeros(len(A), dtype=[('p', '<i2', 3), ('n', 'i1', 3)])
            rec['p'] = np.round(xyz * 8000).astype(np.int16); rec['n'] = np.round(np.clip(nn, -1, 1) * 127).astype(np.int8)
            f.write(rec.tobytes())
    print('WROTE', out, len(A), 'B' if B is not None else '')

# male: starting build A and athletic build B, same samples
if not os.environ.get('ONLY_FEMALE'):
    V, T, H = load('GEO-body_male_realistic')
    VB = athletic(V, H)
    VA, VB = stance(lower_arms(V.copy(), H), H, 1.6), stance(lower_arms(VB, H), H, 1.6)
    f, u, v = tri_sample(T, VA, N)
    PA, NA = eval_samples(T, VA, f, u, v); PB, NB = eval_samples(T, VB, f, u, v)
    write('male.bin', PA, NA, PB, NB)
    if PREVIEW: preview(os.path.join(PREVIEW, 'male.png'), [PA, PB], H)

# female: feminine shape + long hair
V, T, H = load('GEO-body_female_realistic')
V = stance(lower_arms(feminine(V, H), H), H, 1.0)
# no hair (by request; hair() is kept above in case it comes back: sample N - NH body points and append hair(V, H, NH))
f, u, v = tri_sample(T, V, N)
P, Nn = eval_samples(T, V, f, u, v)
write('female.bin', P, Nn)
if PREVIEW: preview(os.path.join(PREVIEW, 'female.png'), [P], H)
