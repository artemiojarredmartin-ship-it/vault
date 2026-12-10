# Samples the posed man (man_posed.blend) into particles for js/halo.js -> assets/hero/figure.bin
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np, struct, math
import rigpose
from mathutils.bvhtree import BVHTree
from mathutils import Vector
rng = np.random.default_rng(7)
O = bpy.data.objects['GEO-body_male_realistic']
for m in O.modifiers:
    if m.type == 'SMOOTH': m.show_viewport = False
armmod = [m for m in O.modifiers if m.type == 'ARMATURE'][0]
def grab():
    dg = bpy.context.evaluated_depsgraph_get(); ev = O.evaluated_get(dg); me = ev.to_mesh()
    V = np.empty(len(me.vertices)*3, np.float32); me.vertices.foreach_get('co', V); V = V.reshape(-1,3).astype(np.float64)
    LV = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', LV)
    LS = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('loop_start', LS)
    LT = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('loop_total', LT)
    tl = []
    for k in range(1, LT.max() - 1):
        m = LT > k + 1
        tl.append(np.stack([LV[LS[m]], LV[LS[m] + k], LV[LS[m] + k + 1]], 1))
    T = np.concatenate(tl)
    E = np.empty(len(me.edges)*2, np.int32); me.edges.foreach_get('vertices', E); E = E.reshape(-1,2)
    ev.to_mesh_clear(); return V, T, E
P, T, E = grab()
# second pose (the offer, for the last chapter of the scroll story): same mesh, so the same samples map across
rigpose.apply(bpy.data.objects['rig'], rigpose.OFFER)
PB, TB, _ = grab()
assert (TB == T).all()
# third pose (the fall, for the home intro): same mesh again
rigpose.apply(bpy.data.objects['rig'], rigpose.FALL)
PF, TF, _ = grab()
assert (TF == T).all()
rigpose.apply(bpy.data.objects['rig'], rigpose.FALL2)
PG, TG, _ = grab()
assert (TG == T).all()
armmod.show_viewport = False; bpy.context.view_layer.update()
Q, T2, _ = grab()
assert len(Q) == len(P) and (T2 == T).all()
print('verts', len(P), 'tris', len(T))
# featureless head: Taubin smoothing weighted by rest height (above the chin)
w = np.clip((Q[:,2] - 1.44) / 0.05, 0, 1)[:,None]; w = w*w*(3-2*w)
deg = np.bincount(E.ravel(), minlength=len(P)).astype(np.float64)[:,None]
def lap(X):
    S = np.zeros_like(X); np.add.at(S, E[:,0], X[E[:,1]]); np.add.at(S, E[:,1], X[E[:,0]])
    return S / np.maximum(deg, 1) - X
P0 = P.copy()
for _ in range(60):
    P = P + 0.6 * w * lap(P); P = P - 0.62 * w * lap(P)
# then iron the face flat: diffuse each head vertex's distance from the head centre over the surface
c = P[Q[:,2] > 1.56].mean(0); c[2] -= 0.01
R = P - c; r = np.linalg.norm(R, axis=1, keepdims=True); Dn = R / r
def avg(X):
    S = np.zeros_like(X); np.add.at(S, E[:,0], X[E[:,1]]); np.add.at(S, E[:,1], X[E[:,0]]); return S / np.maximum(deg, 1)
# fit a smooth low-order shape r(direction) to the head (ignoring the eye sockets and mouth, which sit inside it)
def basis(D):
    x, y, z = D[:,0], D[:,1], D[:,2]; cols = []
    for i in range(5):
        for j in range(5 - i):
            for k in range(5 - i - j): cols.append(x**i * y**j * z**k)
    return np.stack(cols, 1)
sel = (Q[:,2] > 1.47)
M = basis(Dn[sel]); rr = r[sel,0]; keepm = np.ones(len(rr), bool)
for it in range(4):
    coef, *_ = np.linalg.lstsq(M[keepm], rr[keepm], rcond=None)
    fit = M @ coef; keepm = rr > fit - 0.004
rf = (basis(Dn) @ coef)[:,None]
r = r + (rf - r) * w
print('DBG fit rms', float(np.sqrt(((rr - fit)**2)[keepm].mean())))
P = c + Dn * r
PB = PB + (P - P0)      # same smoothing offsets on the offer pose (the head only turns a few degrees)
PF = PF + (P - P0); PG = PG + (P - P0)      # and on the fall poses (small: the face ironing only moves the head surface a little)
# vertex normals
A, B, C = P[T[:,0]], P[T[:,1]], P[T[:,2]]
FN = np.cross(B - A, C - A); area = np.linalg.norm(FN, axis=1) * 0.5
VN = np.zeros_like(P); [np.add.at(VN, T[:,k], FN) for k in range(3)]
VN /= np.linalg.norm(VN, axis=1, keepdims=True) + 1e-12
bvh = BVHTree.FromPolygons([tuple(p) for p in P], [tuple(t) for t in T])
FNB = np.cross(PB[T[:,1]] - PB[T[:,0]], PB[T[:,2]] - PB[T[:,0]])
VNB = np.zeros_like(PB); [np.add.at(VNB, T[:,k], FNB) for k in range(3)]
VNB /= np.linalg.norm(VNB, axis=1, keepdims=True) + 1e-12
bvhB = BVHTree.FromPolygons([tuple(p) for p in PB], [tuple(t) for t in T])
def prep(PX):
    FN_ = np.cross(PX[T[:,1]] - PX[T[:,0]], PX[T[:,2]] - PX[T[:,0]])
    VN_ = np.zeros_like(PX); [np.add.at(VN_, T[:,k], FN_) for k in range(3)]
    VN_ /= np.linalg.norm(VN_, axis=1, keepdims=True) + 1e-12
    return PX, VN_, BVHTree.FromPolygons([tuple(p) for p in PX], [tuple(t) for t in T])
def onX(X, tri, b):
    PX, VN_, _ = X
    p = (PX[T[tri]] * b[:,:,None]).sum(1)
    nn = (VN_[T[tri]] * b[:,:,None]).sum(1); nn /= np.linalg.norm(nn, axis=1, keepdims=True) + 1e-12
    return p, nn
XF, XG = prep(PF), prep(PG)
def onB(tri, b):
    p = (PB[T[tri]] * b[:,:,None]).sum(1)
    nn = (VNB[T[tri]] * b[:,:,None]).sum(1); nn /= np.linalg.norm(nn, axis=1, keepdims=True) + 1e-12
    return p, nn
def surf(n):
    tri = rng.choice(len(T), n, p=area / area.sum())
    r1, r2 = rng.random(n), rng.random(n); s = np.sqrt(r1)
    b = np.stack([1 - s, s * (1 - r2), s * r2], 1)
    p = (P[T[tri]] * b[:,:,None]).sum(1); q = (Q[T[tri]] * b[:,:,None]).sum(1)
    nn = (VN[T[tri]] * b[:,:,None]).sum(1); nn /= np.linalg.norm(nn, axis=1, keepdims=True) + 1e-12
    return p, nn, q, tri, b
def part(q):
    x, z = np.abs(q[:,0]), q[:,2]
    pr = np.ones(len(q), np.uint8)
    pr[z < 0.88] = 3
    pr[(x > 0.19) & (z > 0.62) & (z < 1.42)] = 2
    pr[(z > 1.43) & (x < 0.13)] = 0
    return pr
NS, NV = 34000, 90000
sp, sn, sq, stri, sb = surf(NS)
vp, vn, vq, vtri, vb = surf(int(NV * 1.15))
spB, snB = onB(stri, sb)
vpB, vnB = onB(vtri, vb)
dep = np.zeros(len(vp)); keep = np.zeros(len(vp), bool)
for i in range(len(vp)):
    o = Vector(vp[i] - vn[i] * 1e-4); hit = bvh.ray_cast(o, Vector(-vn[i]), 0.5)
    if hit[0] is not None: dep[i] = hit[3]; keep[i] = True
u = rng.random(len(vp)) ** 1.15            # a little denser toward the skin
d = u * dep
vol = vp - vn * d[:,None]
# the same point in the offer pose: same spot on the skin, same fraction of the way through the body
dB = d.copy()
for i in np.nonzero(keep)[0]:
    o = Vector(vpB[i] - vnB[i] * 1e-4); hit = bvhB.ray_cast(o, Vector(-vnB[i]), 0.5)
    if hit[0] is not None: dB[i] = u[i] * hit[3]
volB = vpB - vnB * dB[:,None]
def volX(X):
    sp_, sn_ = onX(X, stri, sb); vp_, vn_ = onX(X, vtri, vb); d_ = d.copy()
    for i in np.nonzero(keep)[0]:
        o = Vector(vp_[i] - vn_[i] * 1e-4); hit = X[2].ray_cast(o, Vector(-vn_[i]), 0.5)
        if hit[0] is not None: d_[i] = u[i] * hit[3]
    v_ = vp_ - vn_ * d_[:,None]
    return v_[keep][:NV], vn_[keep][:NV], sp_, sn_
FA, FB = volX(XF), volX(XG)
volB, vnB = volB[keep][:NV], vnB[keep][:NV]
vol, vn, vq, d, chord = vol[keep][:NV], vn[keep][:NV], vq[keep][:NV], d[keep][:NV], dep[keep][:NV]
print('volume', len(vol), 'surface', len(sp))
zmin, zmax = P[:,2].min(), P[:,2].max(); S = 7.9 / (zmax - zmin)
def js(p): return np.stack([p[:,0] * S, (p[:,2] - zmin) * S - 3.9, -p[:,1] * S], 1)
def jn(n): return np.stack([n[:,0], n[:,2], -n[:,1]], 1)
head = P[Q[:,2] > 1.52]; hc = js(head.mean(0, keepdims=True))[0]
print('scale', S, 'head centre js', hc.round(3), 'head top', ((head[:,2].max()-zmin)*S-3.9).round(3))
sh = P[(Q[:,2] > 1.33) & (Q[:,2] < 1.39) & (np.abs(Q[:,0]) > 0.17)]
print('shoulder y js', ((sh[:,2].mean()-zmin)*S-3.9).round(3), 'x', (np.abs(sh[:,0]).mean()*S).round(3))
orders = []
def pack(p, n, prt, depth, ch):
    k = len(p); o = rng.permutation(k); orders.append(o)
    p, n, prt, depth, ch = js(p)[o], jn(n)[o], prt[o], depth[o] * S, ch[o]
    rec = np.zeros(k, dtype=[('p','<i2',3),('n','i1',3),('d','u1'),('t','u1'),('x','u1')])
    rec['p'] = np.clip(np.round(p * 7000), -32767, 32767); rec['n'] = np.clip(np.round(n * 127), -127, 127)
    rec['d'] = np.clip(np.round(depth / 0.6 * 255), 0, 255); rec['t'] = prt; rec['x'] = np.clip(np.round(ch / 0.4 * 255), 0, 255)   # body thickness through this point (m)
    return rec.tobytes()
out = struct.pack('<4sII', b'HALO', len(vol), len(sp)) + pack(vol, vn, part(vq), d, chord) + pack(sp, sn, part(sq), np.zeros(len(sp)), np.zeros(len(sp)))
open('/Users/jarredmartin/vault/assets/hero/figure.bin', 'wb').write(out)
print('bytes', len(out))
# figure_offer.bin: 'HOFR', count, then per point (same order as figure.bin) int16 xyz /7000 + int8 normal /127
def packB(p, n, o):
    rec = np.zeros(len(p), dtype=[('p','<i2',3),('n','i1',3)])
    rec['p'] = np.clip(np.round(js(p)[o] * 7000), -32767, 32767); rec['n'] = np.clip(np.round(jn(n)[o] * 127), -127, 127)
    return rec.tobytes()
outB = struct.pack('<4sI', b'HOFR', len(vol) + len(sp)) + packB(volB, vnB, orders[0]) + packB(spB, snB, orders[1])
open('/Users/jarredmartin/vault/assets/hero/figure_offer.bin', 'wb').write(outB)
print('offer bytes', len(outB))
outF = struct.pack('<4sI', b'HFL2', len(vol) + len(sp))
for (vF, nF, sF, snF_) in (FA, FB): outF += packB(vF, nF, orders[0]) + packB(sF, snF_, orders[1])
open('/Users/jarredmartin/vault/assets/hero/figure_fall.bin', 'wb').write(outF)
print('fall bytes', len(outF))
# preview render of the smoothed, posed surface for checking
me = bpy.data.meshes.new('chk'); me.from_pydata(P.tolist(), [], T.tolist()); me.shade_smooth()
ob = bpy.data.objects.new('chk', me); bpy.context.scene.collection.objects.link(ob); O.hide_render = True
sc = bpy.context.scene; cam = bpy.data.cameras.new('c'); cam.type='ORTHO'; cam.ortho_scale=2.0
co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
sc.render.engine='BLENDER_WORKBENCH'; sc.render.resolution_x=500; sc.render.resolution_y=600
co.location=(0,-5,0.88); cam.ortho_scale=2.0; co.rotation_euler=(1.5708,0,0)
sc.render.filepath='/private/tmp/claude-501/-Users-jarredmartin/e3516425-3d7c-4d3e-90da-1d28bdb7d051/scratchpad/final_front.png'; bpy.ops.render.render(write_still=True)
