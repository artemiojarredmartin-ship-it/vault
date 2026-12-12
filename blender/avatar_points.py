# Samples Blender Studio's realistic male + female base meshes (Human Base Meshes bundle v1.4.1, CC0) into
# light point clouds for the Avatar tab (js/avatar.js): assets/avatar/male.bin and female.bin.
# Run from blender/basemesh:
#   Blender -b src/human_base_meshes_bundle.blend --python ../avatar_points.py
# Format: 'AVT1', uint32 n, then n records of int16 x,y,z (/8000, metres, y up, feet at 0) + int8 normal x,y,z (/127).
# Points are shuffled, so the first k of them are an even subset of the body (the avatar "fills in" by drawing more).
import bpy, numpy as np, struct, os
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'avatar')
os.makedirs(OUT, exist_ok=True)
N = 30000
rng = np.random.default_rng(11)

def body(name):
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
    # centre on x/y, feet on the floor
    V[:, 0] -= (V[:, 0].min() + V[:, 0].max()) / 2; V[:, 1] -= (V[:, 1].min() + V[:, 1].max()) / 2; V[:, 2] -= V[:, 2].min()
    H = V[:, 2].max()
    # featureless head: Taubin smoothing above the chin, so the face reads as a calm mask of light
    w = np.clip((V[:, 2] - 0.852 * H) / (0.03 * H), 0, 1)[:, None]; w = w * w * (3 - 2 * w)
    deg = np.bincount(E.ravel(), minlength=len(V)).astype(np.float64)[:, None]
    def lap(X):
        S = np.zeros_like(X); np.add.at(S, E[:, 0], X[E[:, 1]]); np.add.at(S, E[:, 1], X[E[:, 0]])
        return S / np.maximum(deg, 1) - X
    for _ in range(80):
        V = V + 0.6 * w * lap(V); V = V - 0.62 * w * lap(V)
    # lower the arms a little from the A-pose (rotate about each shoulder), so the figure looks relaxed
    sh = 0.815 * H
    for s in (1, -1):
        piv = np.array([s * 0.19 * H / 1.69, 0, sh])
        m = (s * V[:, 0] > 0.17 * H / 1.69) & (V[:, 2] < sh + 0.05)
        wgt = np.clip((s * V[m, 0] - 0.15 * H / 1.69) / (0.06 * H / 1.69), 0, 1)
        a = -s * 0.32 * wgt
        d = V[m] - piv
        c, si = np.cos(a), np.sin(a)
        x = d[:, 0] * c - d[:, 2] * si; z = d[:, 0] * si + d[:, 2] * c
        V[m, 0] = piv[0] + x; V[m, 2] = piv[2] + z
    return V, T, H

def sample(V, T):
    A, B, C = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]
    cr = np.cross(B - A, C - A); area = np.linalg.norm(cr, axis=1)
    nrm = cr / np.maximum(area[:, None], 1e-12)
    pick = rng.choice(len(T), N, p=area / area.sum())
    u, v = rng.random(N), rng.random(N); f = u + v > 1; u[f], v[f] = 1 - u[f], 1 - v[f]
    P = A[pick] + (B[pick] - A[pick]) * u[:, None] + (C[pick] - A[pick]) * v[:, None]
    return P, nrm[pick]

for name, out in [('GEO-body_male_realistic', 'male.bin'), ('GEO-body_female_realistic', 'female.bin')]:
    V, T, H = body(name)
    P, Nn = sample(V, T)
    # make sure normals point outward (away from the local centre line)
    ctr = np.c_[np.zeros(len(P)), np.zeros(len(P)), P[:, 2]]
    flip = np.einsum('ij,ij->i', Nn, P - ctr) < 0
    Nn[flip] *= -1
    order = rng.permutation(N); P, Nn = P[order], Nn[order]
    # Blender z-up, -y front  ->  three.js y-up, +z front
    xyz = np.stack([P[:, 0], P[:, 2], -P[:, 1]], 1); nn = np.stack([Nn[:, 0], Nn[:, 2], -Nn[:, 1]], 1)
    with open(os.path.join(OUT, out), 'wb') as f:
        f.write(b'AVT1'); f.write(struct.pack('<I', N))
        rec = np.zeros(N, dtype=[('p', '<i2', 3), ('n', 'i1', 3)])
        rec['p'] = np.round(xyz * 8000).astype(np.int16); rec['n'] = np.round(nn * 127).astype(np.int8)
        f.write(rec.tobytes())
    print('WROTE', out, N, 'height', round(H, 3), 'width', round(float(np.ptp(xyz[:, 0])), 3))
