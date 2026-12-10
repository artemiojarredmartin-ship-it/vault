# Vault – Solo page: an hourglass drawn in contour lines, in the same language as the Settings lock.
# Glass = a surface of revolution sliced into horizontal rings (plus a few meridians); frame = two hexagon plates
# (the Vault mark's hexagon) hatched with parallel slices, three posts with collars. The sand is NOT modelled here:
# js/glass.js fills the glass profile (written to the json) with points, so the sand can show real time left.
# Run: Blender -b -P blender/hourglass_scene.py -- assets/solo     (writes hourglass.bin/.json, saves blender/hourglass.blend)
import bpy, math, sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import contour

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else 'assets/solo')
TAU = math.pi * 2
for ob in list(bpy.data.objects): bpy.data.objects.remove(ob, do_unlink=True)

# ---------- glass profile r(z): two bulbs meeting at a narrow neck ----------
KEYS = [(0.0, 0.075), (0.10, 0.10), (0.25, 0.26), (0.45, 0.53), (0.70, 0.76), (0.95, 0.84), (1.18, 0.79), (1.36, 0.64), (1.47, 0.46), (1.53, 0.0)]
def radius(z):
    u = abs(z); ks = KEYS
    if u >= ks[-1][0]: return 0.0
    for i in range(1, len(ks)):
        if u <= ks[i][0]:
            (z0, r0), (z1, r1) = ks[i - 1], ks[i]
            t = (u - z0) / (z1 - z0); t = t * t * (3 - 2 * t)          # smooth between keys
            return r0 + (r1 - r0) * t
    return 0.0
ZT = KEYS[-1][0]

def revolve(nz=150, na=128):
    zs = np.linspace(-ZT, ZT, nz)
    V = []
    for z in zs:
        r = max(radius(z), 1e-4)
        for k in range(na):
            a = TAU * k / na; V.append((r * math.cos(a), r * math.sin(a), z))
    V = np.array(V); T = []
    for i in range(nz - 1):
        for k in range(na):
            a, b = i * na + k, i * na + (k + 1) % na
            c, d = a + na, b + na
            T += [(a, b, d), (a, d, c)]
    return V, np.array(T, np.int32)

# ---------- 2D shapes for the frame (curves: filled + extruded, holes allowed) ----------
def circle(r, n=96, cx=0.0, cy=0.0): return [(cx + r * math.cos(TAU * k / n), cy + r * math.sin(TAU * k / n)) for k in range(n)]
def hexagon(R, rot=TAU / 12): return [(R * math.cos(rot + TAU * k / 6), R * math.sin(rot + TAU * k / 6)) for k in range(6)]
def shape(name, loops, depth, z=0.0):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'; cu.extrude = depth / 2; cu.resolution_u = 1
    for lp in loops:
        sp = cu.splines.new('POLY'); sp.points.add(len(lp) - 1)
        for i, (x, y) in enumerate(lp): sp.points[i].co = (x, y, 0, 1)
        sp.use_cyclic_u = True
    ob = bpy.data.objects.new(name, cu); bpy.context.scene.collection.objects.link(ob); ob.location.z = z
    return ob
def arrays(ob):
    dg = bpy.context.evaluated_depsgraph_get(); ev = ob.evaluated_get(dg); me = ev.to_mesh(); me.calc_loop_triangles()
    V = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3).astype(np.float64)
    T = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('vertices', T); T = T.reshape(-1, 3)
    ev.to_mesh_clear(); V[:, 2] += ob.location.z
    return V, T

PZ = ZT + 0.13                                    # plate centre height
post_a = [math.radians(a) for a in (90, 210, 330)]
frame_obs = [
    shape('plate_top', [hexagon(1.16), circle(0.50, 72)], 0.14, PZ),
    shape('plate_bot', [hexagon(1.16), circle(0.50, 72)], 0.14, -PZ),
    shape('lip_top', [hexagon(1.24), hexagon(1.10)], 0.05, PZ + 0.095),
    shape('lip_bot', [hexagon(1.24), hexagon(1.10)], 0.05, -PZ - 0.095),
    shape('cap_top', [circle(0.50, 72), circle(0.16, 40)], 0.06, PZ - 0.10),
    shape('cap_bot', [circle(0.50, 72), circle(0.16, 40)], 0.06, -PZ + 0.10),
]
posts = []
for a in post_a:
    cx, cy = 1.0 * math.cos(a), 1.0 * math.sin(a)
    posts.append(shape('post', [circle(0.045, 28, cx, cy)], 2 * PZ, 0.0))
    for z in (-ZT + 0.12, 0.0, ZT - 0.12):
        posts.append(shape('collar', [circle(0.075, 28, cx, cy)], 0.09, z))
bpy.context.view_layer.update()

# ---------- slice ----------
gV, gT = revolve()
glass_segs = contour.slice_tris(gV, gT, 'z', 0.042, eps=0.0007)
meridians = []
for k in range(16):
    a = TAU * k / 16; zs = np.linspace(-ZT, ZT, 120)
    P = [np.array((radius(z) * math.cos(a), radius(z) * math.sin(a), z)) for z in zs]
    meridians += [(P[i], P[i + 1]) for i in range(len(P) - 1)]
frame_segs, frame_k = [], []
for ob in frame_obs:
    V, T = arrays(ob)
    c = contour.slice_tris(V, T, 'x', 0.028); frame_segs += c; frame_k += [0] * len(c)
    e = contour.feature_edges(V, T); frame_segs += e; frame_k += [1] * len(e)
for ob in posts:
    V, T = arrays(ob)
    c = contour.slice_tris(V, T, 'z', 0.07); frame_segs += c; frame_k += [0] * len(c)
    e = contour.feature_edges(V, T); frame_segs += e; frame_k += [1] * len(e)

profile = [[round(z, 4), round(radius(z), 4)] for z in np.linspace(-ZT, ZT, 154)]
n, size = contour.export(OUT, 'hourglass', [
    dict(name='glass', segs=glass_segs + meridians, kinds=[0] * len(glass_segs) + [1] * len(meridians)),
    dict(name='frame', segs=frame_segs, kinds=frame_k, profile=profile, plate=PZ),
])
print('GLASS', len(glass_segs), 'FRAME', len(frame_segs), 'TOTAL', n, 'bytes', size)

# keep an editable .blend with the glass as a real mesh too
me = bpy.data.meshes.new('glass'); me.from_pydata(gV.tolist(), [], gT.tolist()); g = bpy.data.objects.new('glass', me)
bpy.context.scene.collection.objects.link(g)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'hourglass.blend'))
