/* Vault: the lines of light behind My campaigns, drawn live.
 * Same field as the film (blender/flow_scene.py: a stream bending around rings), traced for the rings this screen
 * really has. Phones use it instead of the film: sharp at any density, no 4.8 MB download, and it keeps moving in Low
 * Power Mode, where iPhones refuse to play video. Laptops use it only if the browser blocks the film.
 * VaultFlow.attach(el, { rings: [{ x, y, r }] })   px inside el; call again whenever the layout moves
 * VaultFlow.boost(v)   push the light along faster for a moment (the wheel does this while it spins) */
(function (root, make) {
  const api = make(root);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.VaultFlow = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  const A = -28 * Math.PI / 180, CA = Math.cos(A), SA = Math.sin(A);   // the stream heads right and a little down
  const PER = 13, SPEED = PER / 8, TAIL = 2.4, UNIT = 3.3;             // world units; the big ring's radius is 3.3 of them

  // direction of the flow at a point (world units, y up): uniform stream + a doublet and a swirl per ring
  function dir(x, y, rings) {
    let vx = CA, vy = SA;
    for (const c of rings) {
      const dx = x - c.x, dy = y - c.y, d2 = dx * dx + dy * dy || 1e-9, k = c.r * c.r / d2;
      const dot = (dx * CA + dy * SA) * 2 / d2;
      vx += k * (CA - dot * dx); vy += k * (SA - dot * dy);
      const g = c.g / (2 * Math.PI * d2); vx += -g * dy; vy += g * dx;
    }
    const m = Math.hypot(vx, vy) || 1e-9; return [vx / m, vy / m];
  }
  const inside = (x, y, rings) => rings.some(c => Math.hypot(x - c.x, y - c.y) < c.r * 1.004);
  // walk along the flow from a point; every step is the same length, so index = distance
  function trace(x, y, rings, b, step, sgn) {
    const pts = []; let seen = false;
    for (let i = 0; i < 3000; i++) {
      const h = seen ? step : step * 4;                            // big strides until it reaches the screen
      const [ax, ay] = dir(x, y, rings), [bx, by] = dir(x + sgn * ax * h / 2, y + sgn * ay * h / 2, rings);
      x += sgn * bx * h; y += sgn * by * h;
      if (inside(x, y, rings)) break;
      const out = x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1;
      if (out && seen) break;
      if (!out) { seen = true; pts.push(x, y); }
    }
    return pts;
  }
  const rnd = (s) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  // every line for a box of w x h px. Pure, so it can be tested. rings: px, first one is the big ring
  function lines(w, h, rings) {
    const u = rings[0].r / UNIT, R = rnd(7), step = 5 / u;
    const W = rings.map((c, i) => ({ x: c.x / u, y: -c.y / u, r: c.r / u, g: (i ? 2.56 : -2.42) * c.r / u }));
    const b = { x0: -0.6, x1: w / u + 0.6, y0: -h / u - 0.6, y1: 0.6 }, out = [];
    // a coarse grid of what is already drawn, so new lines only fill the gaps
    const cell = 0.2, used = new Set(), key = (x, y) => Math.round(x / cell) + ',' + Math.round(y / cell);
    const add = (p) => { for (let i = 0; i < p.length; i += 4) used.add(key(p[i], p[i + 1])); out.push({ p, len: p.length / 2 * step, bright: Math.pow(0.15 + 0.85 * R(), 1.8), phase: R(), dots: R() < 0.2 }); };
    const both = (x, y) => { const a = trace(x, y, W, b, step, -1), f = trace(x, y, W, b, step, 1), p = []; for (let i = a.length - 2; i >= 0; i -= 2) p.push(a[i], a[i + 1]); p.push(x, y); return p.concat(f); };
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, half = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2;
    // a row of seeds across the stream, upstream of everything
    const n = Math.round(half * 2 / 0.2);
    for (let i = 0; i < n; i++) {
      const s = (i / (n - 1) - 0.5) * 2 * half + (R() - 0.5) * 0.08;
      const p = trace(cx - CA * (half + 1) - SA * s, cy - SA * (half + 1) + CA * s, W, b, step, 1);
      if (p.length > 30) add(p);
    }
    // then the quiet pockets behind the rings
    for (let k = 0; k < 160; k++) {
      const x = b.x0 + R() * (b.x1 - b.x0), y = b.y0 + R() * (b.y1 - b.y0);
      if (inside(x, y, W.map(c => ({ ...c, r: c.r * 1.05 })))) continue;
      let close = false; for (let i = -1; i <= 1 && !close; i++) for (let j = -1; j <= 1; j++) if (used.has(key(x + i * cell, y + j * cell))) { close = true; break; }
      if (close) continue;
      const p = both(x, y); if (p.length > 60) add(p);
    }
    out.forEach(l => { const q = new Float32Array(l.p.length); for (let i = 0; i < q.length; i += 2) { q[i] = l.p[i] * u; q[i + 1] = -l.p[i + 1] * u; } l.p = q; });
    return { lines: out, u, step };
  }

  if (!root.document) return { lines, dir };

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let S = null, clock = 0, push = 0;
  function path(g, p, a, b) { g.moveTo(p[a * 2], p[a * 2 + 1]); for (let i = a + 1; i <= b; i++) g.lineTo(p[i * 2], p[i * 2 + 1]); }

  function build() {
    const { w, h, rings } = S, f = lines(w, h, rings); S.f = f;
    [S.base, S.top].forEach(c => { c.width = Math.round(w * S.dpr); c.height = Math.round(h * S.dpr); });
    const g = S.base.getContext('2d'); g.setTransform(S.dpr, 0, 0, S.dpr, 0, 0); g.clearRect(0, 0, w, h); g.lineJoin = 'round';
    f.lines.forEach(l => { g.strokeStyle = `rgba(226,228,236,${(0.07 + 0.33 * l.bright).toFixed(3)})`; g.lineWidth = 0.7 + 0.3 * l.bright; g.beginPath(); path(g, l.p, 0, l.p.length / 2 - 1); g.stroke(); });
    rings.forEach((c, i) => {
      [[9, 0.05], [4.5, 0.1], [i ? 1.4 : 1.9, 0.72]].forEach(([lw, a]) => { g.strokeStyle = `rgba(226,228,236,${a})`; g.lineWidth = lw; g.beginPath(); g.arc(c.x, c.y, c.r, 0, Math.PI * 2); g.stroke(); });
    });
  }
  const STEPS = 7;
  function draw() {
    const { w, h, rings, f, top, dpr } = S, g = top.getContext('2d'), T = clock;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.lineCap = 'butt';
    // light running along the lines: a comet with a fading tail
    const tail = TAIL * (1 + push * 0.5), seg = tail / f.step / STEPS;
    f.lines.forEach(l => {
      const n = l.p.length / 2 - 1;
      for (let d = ((T * SPEED + l.phase * PER) % PER); d - tail < l.len; d += PER) {
        const head = d / f.step;
        for (let s = 0; s < STEPS; s++) {
          const a = Math.max(0, Math.round(head - (STEPS - s) * seg)), b = Math.min(n, Math.round(head - (STEPS - s - 1) * seg)); if (b <= a) continue;
          const k = Math.pow((s + 1) / STEPS, 2.2) * (0.35 + 0.65 * l.bright);
          g.beginPath(); path(g, l.p, a, b);
          if (s > STEPS - 4) { g.strokeStyle = `rgba(235,238,250,${(k * 0.13).toFixed(3)})`; g.lineWidth = 5; g.stroke(); }
          g.strokeStyle = `rgba(250,250,255,${k.toFixed(3)})`; g.lineWidth = 1 + 0.6 * l.bright; g.stroke();
        }
      }
    });
    // dust drifting along some of them
    g.lineCap = 'round'; g.lineWidth = 1.5; g.setLineDash([0, 8]); g.strokeStyle = 'rgba(235,236,244,.5)'; g.lineDashOffset = -(T * SPEED * 0.45 * f.u) % 8;
    g.beginPath(); f.lines.forEach(l => { if (l.dots) { g.save(); g.translate(1.5, -3.5); path(g, l.p, 0, l.p.length / 2 - 1); g.restore(); } }); g.stroke(); g.setLineDash([]); g.lineCap = 'butt';
    // two sparks circling each ring
    rings.forEach((c, i) => { for (let q = 0; q < 2; q++) {
      const at = (i ? -1 : 1) * (T * 0.5 + q * Math.PI) + 0.6, len = (i ? -1 : 1) * (0.42 + push * 0.4);
      for (let s = 0; s < 8; s++) { const a0 = at - len * (8 - s) / 8, a1 = at - len * (7 - s) / 8; g.beginPath(); g.arc(c.x, c.y, c.r, Math.min(a0, a1), Math.max(a0, a1) + 0.004); g.strokeStyle = `rgba(255,255,255,${(Math.pow((s + 1) / 8, 2)).toFixed(3)})`; g.lineWidth = 2.4; g.stroke(); }
    } });
  }
  function loop(now) {
    if (!S) return;
    if (!S.el.isConnected) { detach(); return; }
    S.raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - (S.last || now)) / 1000); S.last = now;
    push *= Math.exp(-dt * 2.6); clock += dt * (1 + push * 3);
    S.sharp.tick(now); draw(); S.frames++;
  }
  function attach(el, opts) {
    if (!el) return;
    const w = el.clientWidth, h = el.clientHeight, rings = (opts.rings || []).filter(c => c && c.r > 20);
    if (w < 2 || h < 2 || !rings.length) return;
    if (!S || S.el !== el) {
      detach();
      const mk = (c) => { const e = document.createElement('canvas'); e.className = 'fl-canvas ' + c; el.appendChild(e); return e; };
      const small = Math.min(screen.width, screen.height) < 700, dpr = root.VaultSharp.cap(root.devicePixelRatio, small);
      S = { el, base: mk('fl-base'), top: mk('fl-top'), dpr, sig: '', raf: 0, frames: 0 };
      S.sharp = root.VaultSharp.meter(dpr, Math.min(dpr, 1.5), (r) => { S.dpr = r; build(); });
    }
    const sig = JSON.stringify([w, h, rings.map(c => [Math.round(c.x), Math.round(c.y), Math.round(c.r)])]);
    if (sig !== S.sig) { S.sig = sig; S.w = w; S.h = h; S.rings = rings; build(); draw(); }
    if (!reduced && !S.raf) S.raf = requestAnimationFrame(loop);
  }
  function detach() { if (!S) return; cancelAnimationFrame(S.raf); S.base.remove(); S.top.remove(); S = null; }
  return { attach, detach, boost: (v) => { if (!reduced) push = Math.min(1, Math.max(push, v)); }, lines, dir, _S: () => S };
});
