# Shared helpers for contour-line models (used by hourglass_scene.py): slice triangles into parallel contour
# lines, keep the feature edges, chain + simplify, and write the int16 segment file read by the page.
import math, json, os
import numpy as np

def slice_tris(V, T, axis, sp, eps=0.0035):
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
    for k, ss in segs.items(): out += simplify(ss, eps)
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


def export(out_dir, stem, parts):
    """parts: list of dict(name, segs=[(a,b)...], kinds=[0|1...], **extra meta). Writes stem.bin + stem.json."""
    all_pos, all_kind, meta = [], [], []
    for p in parts:
        m = {k: v for k, v in p.items() if k not in ('segs', 'kinds')}
        m.update(start=len(all_kind), count=len(p['segs'])); meta.append(m)
        all_pos += p['segs']; all_kind += p['kinds']
    pos = np.array([[*a, *b] for (a, b) in all_pos], np.float64)
    S = float(np.abs(pos).max()) * 1.001
    q = np.round(pos / S * 32767).astype('<i2')
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, stem + '.bin'), 'wb') as f:
        f.write(q.tobytes()); f.write(np.array(all_kind, np.uint8).tobytes())
    with open(os.path.join(out_dir, stem + '.json'), 'w') as f:
        json.dump(dict(scale=S, segments=len(all_kind), parts=meta), f, indent=1)
    return len(all_kind), q.nbytes + len(all_kind)
