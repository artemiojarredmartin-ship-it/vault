# Vault – Settings page: an exploded combination lock drawn as contour lines (like a data poster).
# Builds every part in Blender from 2D outlines (curves, filled + extruded), slices each one with many
# parallel planes and keeps the feature edges, then writes the line segments for js/lock.js.
# Run: Blender -b -P blender/lock_scene.py -- OUTDIR      (writes OUTDIR/lock.bin + lock.json, saves blender/lock.blend)
import bpy, math, sys, os, json, struct
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else 'assets/settings')
os.makedirs(OUT, exist_ok=True)
TAU = math.pi * 2

for ob in list(bpy.data.objects): bpy.data.objects.remove(ob, do_unlink=True)
for cu in list(bpy.data.curves): bpy.data.curves.remove(cu)

# ---------- 2D outline helpers ----------
def circle(r, n=96, cx=0.0, cy=0.0, a0=0.0):
    return [(cx + r * math.cos(a0 + TAU * k / n), cy + r * math.sin(a0 + TAU * k / n)) for k in range(n)]

def knurl(r_out, r_in, teeth, per=4):
    pts = []
    for t in range(teeth):
        for k in range(per):
            a = TAU * (t + k / per) / teeth
            r = r_out if k < per // 2 else r_in
            pts.append((r * math.cos(a), r * math.sin(a)))
    return pts

def notched(r, n, gates):
    """circle of radius r with rectangular gates cut into the rim: gates = [(angle, width, depth)]"""
    pts = []
    for k in range(n):
        a = TAU * k / n
        cut = None
        for (ga, gw, gd) in gates:
            d = math.atan2(math.sin(a - ga), math.cos(a - ga))
            if abs(d) * r < gw / 2: cut = gd
        rr = r - cut if cut is not None else r
        pts.append((rr * math.cos(a), rr * math.sin(a)))
    return pts

def rect(cx, cy, w, h, ang=0.0):
    c, s = math.cos(ang), math.sin(ang)
    return [(cx + x * c - y * s, cy + x * s + y * c) for (x, y) in [(-w/2, -h/2), (w/2, -h/2), (w/2, h/2), (-w/2, h/2)]]

def hexagon(R, rot=0.0): return [(R * math.cos(rot + TAU * k / 6), R * math.sin(rot + TAU * k / 6)) for k in range(6)]

def shape(name, loops, depth, z=0.0):
    """loops[0] = outline, the rest = holes (or separate islands). Filled and extruded to `depth`, centred on z."""
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
    cu.extrude = depth / 2; cu.resolution_u = 1
    for lp in loops:
        sp = cu.splines.new('POLY'); sp.points.add(len(lp) - 1)
        for i, (x, y) in enumerate(lp): sp.points[i].co = (x, y, 0, 1)
        sp.use_cyclic_u = True
    ob = bpy.data.objects.new(name, cu); bpy.context.scene.collection.objects.link(ob)
    ob.location.z = z
    return ob

PARTS = {}
def part(name, obs, slice_dir, spacing, assembled, exploded, anchor, extra=None):
    col = bpy.data.collections.new(name); bpy.context.scene.collection.children.link(col)
    for ob in obs:
        for c in ob.users_collection: c.objects.unlink(ob)
        col.objects.link(ob)
    PARTS[name] = dict(obs=obs, dir=slice_dir, sp=spacing, assembled=assembled, exploded=exploded, anchor=anchor, extra=extra or [])

# ---------- the parts (local frame: the lock's spindle axis is +Z, front = +Z) ----------
# 1 dial: knurled body, raised index ring, 100 ticks, knurled knob + cap
ticks = [rect(0.80 if k % 10 else 0.77, 0, 0.16 if k % 10 else 0.22, 0.012 if k % 10 else 0.022, 0) for k in range(100)]
ticks = [[(x * math.cos(TAU * k / 100) - y * math.sin(TAU * k / 100), x * math.sin(TAU * k / 100) + y * math.cos(TAU * k / 100)) for (x, y) in t] for k, t in enumerate(ticks)]
dial = [
    shape('dial_body', [knurl(1.15, 1.115, 120)], 0.28),
    shape('dial_ring', [circle(1.0, 160), circle(0.92, 160)], 0.06, 0.17),
    shape('dial_ticks', ticks, 0.03, 0.155),
    shape('dial_knob', [knurl(0.42, 0.40, 48)], 0.30, 0.29),
    shape('dial_cap', [circle(0.30, 72), circle(0.06, 24)], 0.05, 0.465),
]
part('dial', dial, 'x', 0.021, (0, 0, 0.95), (0, 0, 3.05), (0.0, 1.16, 0.0))

# 2 spindle: long threaded shaft with a square drive at the back (threads added as a helix of lines)
spindle = [shape('spindle', [circle(0.09, 32)], 4.6, 0.0), shape('spindle_drive', [rect(0, 0, 0.2, 0.2)], 0.35, -2.2)]
helix = []
for k in range(900):
    a0, a1 = k * 0.22, (k + 1) * 0.22
    z0, z1 = -1.6 + k * 0.0042, -1.6 + (k + 1) * 0.0042
    if z1 > 2.2: break
    helix.append(((0.095 * math.cos(a0), 0.095 * math.sin(a0), z0), (0.095 * math.cos(a1), 0.095 * math.sin(a1), z1)))
part('spindle', spindle, 'z', 0.06, (0, 0, 0.2), (0, 0, 0.75), (0.1, 0.0, 2.1), extra=helix)

# 3 tumblers: three wheels, each with its gate at a different angle, lightening holes, a drive pin
tum = []
for i, ga in enumerate([1.2, 3.4, 5.3]):
    holes = [circle(0.2, 40)] + [circle(0.13, 32, 0.56 * math.cos(ga + 1.6 + TAU * j / 3), 0.56 * math.sin(ga + 1.6 + TAU * j / 3)) for j in range(3)]
    z = (0.55, 0.0, -0.55)[i]
    tum.append(shape(f'tumbler{i}', [notched(0.95, 220, [(ga, 0.2, 0.2)])] + holes, 0.10, z))
    tum.append(shape(f'tumbler{i}_pin', [circle(0.05, 20, 0.3 * math.cos(ga + 3.1), 0.3 * math.sin(ga + 3.1))], 0.22, z + 0.1))
part('tumblers', tum, 'x', 0.021, (0, 0, 0.35), (0, 0, 1.55), (-0.95, 0.0, 0.55))

# 4 cam: drive cam with a lever nose and a keyed hub
cam_out = []
for k in range(200):
    a = TAU * k / 200
    d = math.atan2(math.sin(a - math.pi / 2), math.cos(a - math.pi / 2))
    r = 0.8 if abs(d) > 0.18 else 1.18 - abs(d) * 1.2
    cam_out.append((r * math.cos(a), r * math.sin(a)))
cam = [shape('cam', [cam_out, circle(0.14, 32), rect(0, 0.17, 0.06, 0.08)], 0.14),
       shape('cam_hub', [circle(0.26, 48), circle(0.14, 32)], 0.3, -0.05)]
part('cam', cam, 'x', 0.021, (0, 0, -0.25), (0, 0, -0.05), (0.0, 1.18, 0.0))

# 5 housing: the hexagon box from the Vault mark, hollow, with mounting holes and a front lip
hx_holes = [circle(0.045, 16, 1.4 * math.cos(TAU * k / 6 + TAU / 12), 1.4 * math.sin(TAU * k / 6 + TAU / 12)) for k in range(6)]
housing = [shape('housing', [hexagon(1.62, TAU / 12), hexagon(1.30, TAU / 12)] + hx_holes, 1.0),
           shape('housing_lip', [hexagon(1.72, TAU / 12), hexagon(1.55, TAU / 12)], 0.05, 0.52),
           shape('housing_back', [hexagon(1.62, TAU / 12), circle(0.3, 48)], 0.05, -0.52)]
part('housing', housing, 'z', 0.034, (0, 0, 0.0), (0, 0, -1.35), (-1.62, 0.0, 0.0))

# 6 bolt bar: a bar with four bolts that shoot out sideways (+X); built along Z then turned onto X
bolts = []
for j, y in enumerate([-0.9, -0.3, 0.3, 0.9]):
    b = shape(f'bolt{j}', [circle(0.13, 40, 0.0, y)], 1.2, 0.0); bolts.append(b)
bar = shape('bolt_bar', [rect(0, 0, 0.3, 2.5)], 0.22, 0.0)
for b in bolts: b['turn'] = 1
part('bolts', [bar] + bolts, 'x', 0.026, (1.1, 0, -0.25), (2.05, 0, -1.2), (0.0, 1.25, 0.0))

bpy.context.view_layer.update()

# ---------- slicing ----------
def mesh_arrays(ob):
    dg = bpy.context.evaluated_depsgraph_get(); ev = ob.evaluated_get(dg); me = ev.to_mesh()
    me.calc_loop_triangles()
    V = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3).astype(np.float64)
    T = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('vertices', T); T = T.reshape(-1, 3)
    ev.to_mesh_clear()
    V[:, 2] += ob.location.z
    if ob.get('turn'):            # bolts: lie along +X, starting at the bar
        x, z = V[:, 0].copy(), V[:, 2].copy()
        V[:, 0] = z + 0.6 + 0.1; V[:, 2] = -x
    return V, T

def slice_tris(V, T, axis, sp):
    d = V[:, 'xyz'.index(axis)]
    segs = {}
    tri_d = d[T]
    lo = np.floor(tri_d.min(1) / sp).astype(int) + 1; hi = np.floor(tri_d.max(1) / sp).astype(int)
    for ti in np.nonzero(hi >= lo)[0]:
        a, b, c = T[ti]; P = V[[a, b, c]]; D = tri_d[ti]
        for k in range(lo[ti], hi[ti] + 1):
            h = k * sp; pts = []
            for (i, j) in ((0, 1), (1, 2), (2, 0)):
                di, dj = D[i] - h, D[j] - h
                if (di < 0) != (dj < 0):
                    t = di / (di - dj); pts.append(P[i] + (P[j] - P[i]) * t)
            if len(pts) == 2: segs.setdefault(k, []).append((pts[0], pts[1]))
    out = []
    for k, ss in segs.items(): out += simplify(ss)
    return out

def rdp(P, eps):
    if len(P) < 3: return P
    a, b = P[0], P[-1]; ab = b - a; L = np.linalg.norm(ab)
    d = np.linalg.norm(np.cross(P - a, ab), axis=1) / L if L > 1e-9 else np.linalg.norm(P - a, axis=1)
    i = int(np.argmax(d))
    if d[i] > eps: return np.vstack([rdp(P[:i + 1], eps)[:-1], rdp(P[i:], eps)])
    return np.array([a, b])

def simplify(ss, eps=0.0035):
    # chain the pieces of one slice into polylines, then drop the points that sit on a straight run
    key = lambda p: (round(p[0], 5), round(p[1], 5), round(p[2], 5))
    adj, pt = {}, {}
    for i, (a, b) in enumerate(ss):
        ka, kb = key(a), key(b); pt[ka] = a; pt[kb] = b
        adj.setdefault(ka, []).append((kb, i)); adj.setdefault(kb, []).append((ka, i))
    used = set(); out = []
    starts = [k for k, v in adj.items() if len(v) != 2] + list(adj.keys())
    for s0 in starts:
        for (nb, ei) in adj[s0]:
            if ei in used: continue
            chain = [s0]; cur = s0; e = ei; nxt = nb
            while True:
                used.add(e); chain.append(nxt); cur = nxt
                cand = [(n2, e2) for (n2, e2) in adj[cur] if e2 not in used]
                if len(adj[cur]) != 2 or not cand: break
                nxt, e = cand[0]
            P = rdp(np.array([pt[c] for c in chain]), eps)
            out += [(P[j], P[j + 1]) for j in range(len(P) - 1)]
    return out

def feature_edges(V, T, deg=40):
    n = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    em = {}
    for ti, (a, b, c) in enumerate(T):
        for (i, j) in ((a, b), (b, c), (c, a)):
            k = (min(i, j), max(i, j)); em.setdefault(k, []).append(ti)
    cos = math.cos(math.radians(deg)); out = []
    for (i, j), ts in em.items():
        if len(ts) == 1 or float(np.dot(n[ts[0]], n[ts[1]])) < cos: out.append((V[i], V[j]))
    return simplify(out, 0.002)

all_pos, all_kind, meta = [], [], []
for name, P in PARTS.items():
    segs, kinds = [], []
    for ob in P['obs']:
        V, T = mesh_arrays(ob)
        c = slice_tris(V, T, P['dir'], P['sp']); segs += c; kinds += [0] * len(c)
        e = feature_edges(V, T); segs += e; kinds += [1] * len(e)
    for (a, b) in P['extra']: segs.append((np.array(a), np.array(b))); kinds.append(1)
    meta.append(dict(name=name, start=len(all_kind), count=len(segs), assembled=P['assembled'], exploded=P['exploded'], anchor=P['anchor']))
    all_pos += segs; all_kind += kinds
    print('PART', name, len(segs))

pos = np.array([[*a, *b] for (a, b) in all_pos], np.float64)
S = float(np.abs(pos).max()) * 1.001
q = np.round(pos / S * 32767).astype('<i2')
with open(os.path.join(OUT, 'lock.bin'), 'wb') as f:
    f.write(q.tobytes()); f.write(np.array(all_kind, np.uint8).tobytes())
with open(os.path.join(OUT, 'lock.json'), 'w') as f:
    json.dump(dict(scale=S, segments=len(all_kind), parts=meta), f, indent=1)
print('TOTAL', len(all_kind), 'bytes', q.nbytes + len(all_kind))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lock.blend'))
