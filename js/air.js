/* Vault: what moves in the air over the campaign map. Sparks off land where habits were proved today, the light that walks
 * your trail, and dust that slides past faster than the ground so the map has depth. js/map.js decides, this draws.
 * Same round dot as the ground. Nothing is remembered between frames: every dot's place comes from the clock.
 *
 * VaultAir.create(el) -> { draw({ cam, view, dpr, time, land, walk }), burst(land, n), dispose } */
(function (root, make) { root.VaultAir = make(root); })(self, function (root) {
  'use strict';
  const A = root.VaultAtlas, DOT = 0.95, GOLD = '#ffcf7a', PALE = '#eef3fa', TAU = Math.PI * 2;
  const rnd = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

  function create(el) {
    const c = document.createElement('canvas'), g = c.getContext('2d'); if (!g) return null;
    c.className = 'cm-air'; c.setAttribute('aria-hidden', 'true'); el.append(c);
    let bursts = [];
    const dot = (x, y, r, a) => { g.globalAlpha = a; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
    // one spark: leaves the slope, drifts, fades. t 0..1
    function spark(i, key, t, s, far) {
      const p = i.parts ? i.parts[Math.floor(rnd(key + 5) * i.parts.length)] : null, a = rnd(key) * TAU, d = Math.sqrt(rnd(key + 1)) * (p ? p.r : i.r) * 0.45;
      const x = i.x + (p ? p.x : 0) + Math.cos(a) * d + Math.sin(t * 4 + key) * 1.3 + Math.cos(a) * far * t, y = i.y + (p ? p.y : 0) + Math.sin(a) * d + Math.sin(a) * far * t;
      const q = A.project({ x, y }, i.h * 0.6, s.cam, s.view), up = t * (9 + 12 * rnd(key + 2)) * A.unit(s.cam, s.view);
      q.x += (q.x - s.view.w / 2) * 0.03 * t; q.y -= up;
      if (q.x < -4 || q.y < -4 || q.x > s.view.w + 4 || q.y > s.view.h + 4) return;
      g.fillStyle = rnd(key + 3) < i.heat * 1.1 ? GOLD : PALE; dot(q.x, q.y, DOT * (0.8 + 0.5 * rnd(key + 4)), Math.pow(Math.sin(Math.PI * Math.min(1, t)), 0.8) * 0.9);
    }
    return {
      burst(land, n) { bursts.push({ i: land, n, at: null, key: rnd(bursts.length + performance.now()) * 999 }); if (bursts.length > 4) bursts.shift(); },
      busy: () => bursts.length > 0,
      draw(s) {
        const { cam, view, dpr, time } = s, W = Math.round(view.w * dpr), H = Math.round(view.h * dpr);
        if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
        g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, view.w, view.h);
        // dust: in front of the ground, so it moves further when you do
        const u = A.unit(cam, view), n = view.w < 700 ? 16 : 34, wrap = (v, m) => ((v % m) + m) % m; g.fillStyle = PALE;
        for (let k = 0; k < n; k++) {
          const z = 1.25 + 0.7 * rnd(k + 0.3), w = view.w + 40, h = view.h + 40;
          dot(wrap(rnd(k) * w - cam.x * u * z + time * (3 + 5 * rnd(k + 0.6)), w) - 20, wrap(rnd(k + 0.5) * h - cam.y * u * z - time * (2 + 3 * rnd(k + 0.8)), h) - 20, DOT * z * 0.62, 0.1 + 0.16 * (0.5 + 0.5 * Math.sin(time * 0.8 + k * 2.4)));
        }
        for (const i of s.land) for (let k = 0; k < (i.sparks || 0); k++) { const life = 2.6 + 2.2 * rnd(k + 0.17), t = time / life + rnd(k + 0.71), turn = Math.floor(t); spark(i, k * 7.3 + turn * 1.7 + (i.seed || 0), t - turn, s, 0); }
        bursts = bursts.filter(b => { if (b.at == null) b.at = time; const t = (time - b.at) / 1.25; if (t >= 1) return false; for (let k = 0; k < b.n; k++) spark(b.i, b.key + k * 3.1, Math.min(1, t * (0.8 + 0.4 * rnd(k))), s, 9); return true; });
        if (s.walk) { g.fillStyle = '#fff'; s.walk.forEach((p, k) => dot(p.x, p.y, 2.5 - k * 0.2, p.a * (1 - k / s.walk.length))); }
        g.globalAlpha = 1;
      },
      dispose() { c.remove(); }
    };
  }
  return { create };
});
