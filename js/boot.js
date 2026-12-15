/* Vault — loading screen.
 * A sphere split by a vertical data spine: the right half dark and cratered with a bright limb, the left half
 * breaking into drifting cells. Glitching blocks on the spine, data streaks, moons, orbit arcs, a live clock and
 * a progress readout; the VAULT wordmark rises in letter by letter. When the site is ready it closes into the spine and reveals it.
 * Plain canvas 2D, runs before everything else. Signals: window 'halo-figure' (hero figure loaded) or page load
 * when there is no hero. Dispatches 'boot-done' when it is gone.
 */
(function () {
  const root = document.getElementById('boot');
  if (!root) return;
  // ?noboot skips the loading screen (handy when testing)
  // invite links and deep links go straight to their page: the show is for the front door only (v3.36)
  if (/[?&]noboot\b/.test(location.search) || !/^(#\/?)?$/.test(location.hash)) { root.remove(); window.__booting = false; addEventListener('load', () => window.dispatchEvent(new Event('boot-done'))); return; }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.__booting = true;
  document.body.classList.add('booting');

  const cv = root.querySelector('canvas'), ctx = cv.getContext('2d');
  const word = root.querySelector('.bt-word');
  const lblTop = root.querySelector('.bt-tr'), lblBot = root.querySelector('.bt-br');
  const small = Math.min(screen.width, screen.height) < 700;
  let W = 0, H = 0, dpr = 1, cx = 0, cy = 0, R = 0, sx = 0, rx = 0, lx = 0;

  // ---------- seeded random so the composition is the same every visit ----------
  let seed = 41;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const rr = (a, b) => a + rnd() * (b - a);

  // ---------- the sphere ----------
  const N = small ? 2200 : 4200;
  const P = [];
  const craters = Array.from({ length: 30 }, () => {
    const u = rr(-1, 1), a = rr(0, Math.PI * 2), s = Math.sqrt(1 - u * u);
    return { x: s * Math.cos(a), y: u, z: s * Math.sin(a), r: rr(0.06, 0.26) };
  });
  for (let i = 0; i < N; i++) {
    // golden-spiral points, nudged off the spiral so no grid shows
    const y0 = 1 - (i + 0.5) / N * 2, a = i * 2.39996323 + rr(-0.35, 0.35) / Math.sqrt(N) * 6;
    const y = Math.max(-1, Math.min(1, y0 + rr(-1, 1) / N * 1.6)), s = Math.sqrt(1 - y * y);
    const p = { x: s * Math.cos(a), y, z: s * Math.sin(a) };
    let v = 1;
    for (const c of craters) {
      const d = Math.acos(Math.max(-1, Math.min(1, p.x * c.x + p.y * c.y + p.z * c.z)));
      if (d < c.r) v *= 0.45 + 0.55 * Math.pow(d / c.r, 2);
      else if (d < c.r * 1.3) v *= 1.22;
    }
    p.v = Math.min(1.3, v * rr(0.75, 1.1));
    p.s = rr(0.45, 1.25);            // fragment size
    p.rot = rr(0, Math.PI);           // fragment rotation
    p.k = rnd();                      // drift seed
    P.push(p);
  }
  // loose particles streaming off the broken side
  const DUST = Array.from({ length: small ? 110 : 200 }, () => ({ y: rr(-1, 1), k: rnd(), sp: rr(0.04, 0.12), s: rr(0.6, 1.8) }));

  // ---------- spine blocks and data streaks ----------
  const BLOCKS = [];
  function makeBlocks() {
    BLOCKS.length = 0;
    const n = small ? 34 : 52;
    for (let i = 0; i < n; i++) {
      // denser across the sphere's height
      const t = rnd();
      // never down in the bottom band, where the tagline and the progress label sit
      const y = Math.min(H * 0.78, rnd() < 0.7 ? cy + (t * 2 - 1) * R * 1.25 : t * H);
      BLOCKS.push({ y, w: 0, h: 0, dx: 0, kind: 0, on: true, next: 0 });
      reroll(BLOCKS[i], 0);
    }
  }
  function reroll(b, now) {
    const u = Math.max(4, R * 0.02);
    b.w = Math.round(rr(1.2, 4.2) * u); b.h = Math.round(rr(0.7, 1.9) * u);
    b.dx = Math.round(rr(-b.w + 2, 2)); b.kind = rnd() * 4 | 0; b.on = rnd() > 0.18;
    b.next = now + rr(0.12, 1.4);
  }
  const ROWS = [];
  function makeRows() {
    ROWS.length = 0;
    const n = small ? 22 : 38;
    for (let i = 0; i < n; i++) {
      const y = Math.min(H * 0.8, rnd() < 0.65 ? cy + rr(-1.15, 1.15) * R : rr(0.05, 0.95) * H);
      ROWS.push({ y: Math.round(y) + 0.5, side: rnd() < 0.55 ? -1 : 1, type: rnd() * 3 | 0, len: 0, target: rr(0.1, 0.9), sp: rr(0.6, 2.2), next: 0, a: rr(0.18, 0.5) });
    }
  }

  function layout() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    R = Math.min(W * 0.34, H * 0.29);
    cx = W * 0.5 + R * 0.12; cy = H * 0.47;
    sx = Math.round(W * 0.5 - R * 0.06) + 0.5;      // the spine
    rx = Math.round(Math.min(W - 28, cx + R * 1.5)) + 0.5; // right hairline
    lx = Math.round(Math.max(20, cx - R * 1.38)) + 0.5;   // left hairline
    root.style.setProperty('--sx', sx + 'px');
    root.style.setProperty('--wy', cy + 'px');
    seed = 97; makeBlocks(); makeRows(); cellKeys = null;
    lblTop.style.left = (rx + 14) + 'px'; lblBot.style.left = (rx + 14) + 'px';
    if (rx + 96 > W) { lblTop.style.left = (rx - 84) + 'px'; lblBot.style.left = (rx - 52) + 'px'; }
  }

  // ---------- drawing ----------
  const BINS = 9;
  const bins = Array.from({ length: BINS }, () => []);
  function sphere(t, intro) {
    const a = t * 0.07 + 0.6, ca = Math.cos(a), sa = Math.sin(a);
    const tilt = 0.32, ct = Math.cos(tilt), st = Math.sin(tilt);
    const L = [0.75, 0.25, 0.62];
    bins.forEach(b => (b.length = 0));
    const frags = [[], [], []];
    const dot = Math.max(1, R * 0.0055);
    for (const p of P) {
      // spin about y, tilt about x
      let x = p.x * ca + p.z * sa, z = -p.x * sa + p.z * ca, y = p.y;
      const y2 = y * ct - z * st; z = y * st + z * ct; y = y2;
      if (z < -0.05) continue;
      const X = cx + x * R, Y = cy - y * R;
      const lam = Math.max(0, x * L[0] + y * L[1] + z * L[2]);
      const limb = Math.pow(1 - Math.max(0, z), 3.2);
      if (X >= sx) {
        // the intact half: dark, cratered, a bright edge
        const b = (0.1 + 0.5 * lam * lam + 0.85 * limb) * p.v * intro;
        bins[Math.max(0, Math.min(BINS - 1, b * BINS | 0))].push(X, Y);
      } else {
        // the breaking half: cells that loosen and drift left the further they are from the spine
        const far = Math.min(1.6, (sx - X) / R);
        const wob = 0.6 + 0.4 * Math.sin(t * 0.5 + p.k * 6.28);
        const off = far * far * R * 0.22 * (0.3 + p.k) * wob;
        const dX = X - off - (1 - intro) * R * 0.4 * p.k, dY = Y + Math.sin(t * 0.7 + p.k * 9) * far * R * 0.03;
        const b = (0.42 + 0.6 * lam + 0.3 * limb) * p.v * (1 - Math.max(0, far - 0.9) * 0.9) * intro;
        if (b <= 0.02) continue;
        frags[b > 0.75 ? 2 : b > 0.45 ? 1 : 0].push(dX, dY, p.s * R * 0.026 * (0.7 + 0.5 * z), p.rot + t * 0.1 * (p.k - 0.5));
      }
    }
    for (let i = 1; i < BINS; i++) {
      const arr = bins[i]; if (!arr.length) continue;
      ctx.fillStyle = `rgba(235,237,240,${(i / BINS) * 0.95})`;
      for (let k = 0; k < arr.length; k += 2) ctx.fillRect(arr[k], arr[k + 1], dot, dot);
    }
    const tone = [0.3, 0.55, 0.85];
    frags.forEach((arr, bi) => {
      if (!arr.length) return;
      ctx.beginPath();
      for (let k = 0; k < arr.length; k += 4) {
        const X = arr[k], Y = arr[k + 1], s = arr[k + 2], r0 = arr[k + 3];
        for (let j = 0; j < 6; j++) {
          const an = r0 + j * Math.PI / 3, px = X + Math.cos(an) * s, py = Y + Math.sin(an) * s * 0.86;
          j ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.closePath();
      }
      ctx.fillStyle = `rgba(205,208,212,${tone[bi] * 0.42})`; ctx.fill();
      ctx.strokeStyle = `rgba(230,232,236,${tone[bi] * 0.85})`; ctx.lineWidth = 0.7; ctx.stroke();
    });
    // dust leaving the broken side
    ctx.fillStyle = 'rgba(225,228,232,0.55)';
    for (const d of DUST) {
      const life = (t * d.sp + d.k) % 1;
      const X = sx - R * (0.55 + life * 1.5) - d.k * R * 0.3, Y = cy + d.y * R * Math.sqrt(1 - d.y * d.y * 0.5) + Math.sin(t + d.k * 9) * 4;
      ctx.globalAlpha = Math.sin(life * Math.PI) * 0.7 * intro;
      ctx.fillRect(X, Y, d.s, d.s);
    }
    ctx.globalAlpha = 1;
  }

  function hairlines(t, prog) {
    ctx.strokeStyle = 'rgba(255,255,255,0.13)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(rx, 0); ctx.lineTo(rx, H); ctx.moveTo(lx, cy - R * 0.2); ctx.lineTo(lx, H); ctx.stroke();
    // dots riding the right hairline; one of them is the progress marker
    ctx.fillStyle = 'rgba(240,240,240,0.8)';
    for (let k = 0; k < 9; k++) { const y = H * (0.13 + k * 0.095); ctx.beginPath(); ctx.arc(rx, y, k % 3 === 0 ? 2.6 : 1.7, 0, 6.283); ctx.fill(); }
    for (let k = 0; k < 6; k++) { const y = cy - R * 0.1 + k * (H - cy) / 6.2; ctx.beginPath(); ctx.arc(lx, y, 1.6, 0, 6.283); ctx.fill(); }
    const py = H * 0.1 + (H * 0.8) * prog;
    ctx.fillStyle = '#f4f4f4'; ctx.fillRect(rx - 4, py - 4, 8, 8);
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath(); ctx.moveTo(rx - 16, py + 0.5); ctx.lineTo(rx - 7, py + 0.5); ctx.stroke();
  }

  function arcs(t, intro) {
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.32)';
    const span = 2.5 * intro;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.13, -1.3, -1.3 + span); ctx.stroke();
    ctx.setLineDash([2, 7]); ctx.lineDashOffset = -t * 6;
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.26, -2.6, -2.6 + 4.4 * intro); ctx.stroke();
    ctx.setLineDash([]);
    // a small arc hugging the lower moon
    const my = cy + R * 1.18;
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.beginPath(); ctx.arc(sx, my, R * 0.2, -1.4, -1.4 + 2.8 * intro); ctx.stroke();
  }

  function moon(x, y, r, phase) {
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
    g.addColorStop(0, '#fbfbfb'); g.addColorStop(0.7, '#cfd1d4'); g.addColorStop(1, '#7d8085');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
    // terminator: a soft dark side that slowly moves
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.clip();
    ctx.fillStyle = 'rgba(10,10,11,0.78)';
    ctx.beginPath(); ctx.ellipse(x - r * (0.9 + 0.25 * Math.sin(phase)), y, r * 0.95, r * 1.05, 0, 0, 6.283); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.stroke();
  }

  function spine(t, dt) {
    ctx.strokeStyle = 'rgba(255,255,255,0.42)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, H); ctx.stroke();
    // data streaks: dotted runs and bars that reach out and pull back
    for (const r of ROWS) {
      if (t > r.next) { r.target = rnd() < 0.15 ? 0 : rr(0.08, 1); r.next = t + rr(0.6, 2.6); }
      r.len += (r.target - r.len) * Math.min(1, dt * r.sp * 3);
      const L = r.len * (r.side < 0 ? sx - lx * 0.4 : W - sx) * 0.62;
      if (L < 2) continue;
      ctx.fillStyle = `rgba(235,236,238,${r.a})`;
      if (r.type === 0) { for (let d = 6; d < L; d += 5) ctx.fillRect(sx + r.side * d, r.y - 0.5, 1.2, 1.2); }
      else if (r.type === 1) { for (let d = 6; d < L; d += 14) ctx.fillRect(sx + r.side * d - (r.side < 0 ? 8 : 0), r.y - 0.5, 8, 1); }
      else { ctx.fillRect(r.side < 0 ? sx - L : sx + 6, r.y - 0.5, L - 6, 1); ctx.fillRect(sx + r.side * L - 1, r.y - 2, 2, 3); }
    }
    // glitch blocks sitting on the spine
    for (const b of BLOCKS) {
      if (t > b.next) reroll(b, t);
      if (!b.on) continue;
      const x = Math.round(sx + b.dx - 0.5) + 0.5, y = Math.round(b.y) + 0.5;
      ctx.fillStyle = '#0b0b0c'; ctx.fillRect(x - 1, y - 1, b.w + 2, b.h + 2);
      ctx.strokeStyle = 'rgba(245,245,246,0.85)'; ctx.lineWidth = 1; ctx.strokeRect(x, y, b.w, b.h);
      ctx.fillStyle = 'rgba(245,245,246,0.8)';
      if (b.kind === 0) ctx.fillRect(x + 2, y + 2, Math.max(1, b.w * 0.35), b.h - 4);
      else if (b.kind === 1) { for (let k = 3; k < b.w - 2; k += 3) ctx.fillRect(x + k, y + 2, 1, b.h - 4); }
      else if (b.kind === 2) { ctx.fillRect(x + b.w - 4, y + 2, 2, 2); ctx.fillRect(x + 2, y + b.h - 3, b.w - 4, 1); }
      else { ctx.fillStyle = 'rgba(245,245,246,0.95)'; ctx.fillRect(x, y, b.w, b.h); }
    }
  }

  // ---------- the word ----------
  // each letter rises out of a soft blur in turn; then a slow band of light passes across the mark
  const letters = [...word.querySelectorAll('.wm-l')];
  const grad = word.querySelector('linearGradient');
  function reveal(t) {
    letters.forEach((el, i) => {
      const r = reduced ? 1 : Math.min(1, Math.max(0, (t - 0.9 - i * 0.13) / 0.75));
      const e = 1 - Math.pow(1 - r, 3);
      el.style.opacity = e;
      el.style.transform = `translateY(${(1 - e) * 14}px)`;
      el.style.filter = r < 1 ? `blur(${(1 - e) * 5}px)` : '';
    });
    if (grad) {
      const x = ((t - 2.0) % 4.2) / 4.2 * 1300 - 350;      // every ~4s
      grad.setAttribute('x1', x); grad.setAttribute('x2', x + 220);
    }
  }

  // ---------- labels ----------
  const pad = n => String(n).padStart(2, '0');
  let lastLbl = '';
  function labels(prog) {
    // top right: today's date
    const d = new Date(), M = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'], D = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    const s = `// ${D[d.getDay()]}\n// ${pad(d.getDate())} ${M[d.getMonth()]}\n// ${d.getFullYear()}|${String(Math.round(prog * 100)).padStart(3, '0')}\n100\n//`;
    if (s === lastLbl) return; lastLbl = s;
    const [a, b] = s.split('|'); lblTop.textContent = a; lblBot.textContent = b;
  }

  // ---------- timing ----------
  // the screen always plays in full (it's part of the site, not a wait), and stays longer only if the hero isn't ready
  // first visit plays the full show; returning visitors get a short version (~2.2 s) so the site isn't a wait
  let back = false; try { back = !!localStorage.getItem('vault.booted'); localStorage.setItem('vault.booted', '1'); } catch (e) { /* private mode */ }
  const SHOW = reduced ? 900 : back ? 1800 : 3200, MAX = back ? 4000 : 6000;
  const t0 = performance.now();
  const stats = window.__bootStats = { frames: 0, slow: 0, worst: 0, at: [] };
  let clock = 0, ready = false, prog = 0, leaving = false, last = t0, raf = 0;
  const markReady = () => { ready = true; };
  window.addEventListener('halo-figure', markReady);
  window.addEventListener('load', () => { if (!document.querySelector('.halo-stage')) markReady(); });
  setTimeout(markReady, MAX);
  const ease = x => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;

  function frame(now) {
    raf = 0;
    try { step(now); } catch (err) { if (!leaving) leave(); }
    if (!reduced || !leaving) raf = requestAnimationFrame(frame);
  }
  function step(now) {
    const gap = now - last;
    stats.frames++; if (gap > 34) { stats.slow++; stats.worst = Math.max(stats.worst, Math.round(gap)); stats.at.push(Math.round(now - t0)); }
    // the clock only runs while frames are on screen, so a background tab still gets the whole show
    const dt = Math.max(0, Math.min(0.05, gap / 1000)); last = now; clock += dt;
    const t = clock;
    // progress follows time on a smooth curve; it only pauses short of 100 if the hero is still loading
    const timeProg = ease(Math.min(1, clock * 1000 / (SHOW - 450)));
    prog = Math.max(prog, Math.min(timeProg, ready ? 1 : 0.97));
    const intro = reduced ? 1 : 1 - Math.pow(1 - Math.min(1, Math.max(0, t - 0.25) / 2.2), 3);
    ctx.fillStyle = '#0a0a0b'; ctx.fillRect(0, 0, W, H);   // the canvas paints its own ground so it can dissolve to the page
    hairlines(t, prog);
    arcs(t, intro);
    sphere(reduced ? 3 : t, intro);
    spine(t, dt);
    moon(sx, H * 0.085 + Math.sin(t * 0.5) * 3, R * 0.065, t * 0.3);
    moon(sx, cy - R * 0.36 + Math.sin(t * 0.4 + 1) * 4, R * 0.07, t * 0.25 + 2);
    moon(sx, cy + R * 1.18, R * 0.075, t * 0.2 + 4);
    reveal(t);
    if (!leaving) word.style.opacity = 1;
    labels(prog);
    if (!leaving && ready && prog >= 1 && clock * 1000 > SHOW) leave();
    if (leaving) dissolve((now - leftAt) / OUT_MS);
  }
  // the exit: the screen breaks into fine pixels that clear away top to bottom behind a soft scan line
  const OUT_MS = 950;
  let leftAt = 0, cellKeys = null, cellN = 0, cellC = 0, cellR = 0;
  function cells() {
    cellN = small ? 9 : 12; cellC = Math.ceil(W / cellN); cellR = Math.ceil(H / cellN);
    cellKeys = new Float32Array(cellC * cellR);
    for (let r = 0; r < cellR; r++) for (let c = 0; c < cellC; c++) cellKeys[r * cellC + c] = (r / cellR) * 0.78 + rnd() * 0.22;
  }
  function dissolve(p) {
    if (!cellKeys) cells();
    const e = p < 0 ? 0 : p > 1 ? 1 : p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
    const front = e * 1.06;
    ctx.fillStyle = 'rgba(243,236,222,0.07)';
    for (let r = 0; r < cellR; r++) for (let c = 0; c < cellC; c++) {
      const k = cellKeys[r * cellC + c];
      if (k < front - 0.03) ctx.clearRect(c * cellN, r * cellN, cellN, cellN);
      else if (k < front) { ctx.clearRect(c * cellN, r * cellN, cellN, cellN); ctx.fillRect(c * cellN + 1, r * cellN + 1, cellN - 2, cellN - 2); }
    }
    const y = Math.max(0, Math.min(H, ((front - 0.11) / 0.78) * H));
    if (e > 0 && e < 1) {
      const g = ctx.createLinearGradient(0, y - 26, 0, y + 2);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,248,236,0.10)');
      ctx.fillStyle = g; ctx.fillRect(0, y - 26, W, 28);
      ctx.fillStyle = 'rgba(255,250,240,0.5)'; ctx.fillRect(0, y, W, 1);
    }
  }

  function leave() {
    leaving = true; leftAt = performance.now();
    root.classList.add('out');
    word.style.opacity = 0;
    // the hero waits behind the curtain and starts its own entrance once the curtain has fully opened
    setTimeout(() => {
      cancelAnimationFrame(raf); root.remove();
      document.body.classList.remove('booting');
      window.__booting = false;
      window.dispatchEvent(new Event('boot-done'));
    }, reduced ? 520 : OUT_MS + 120);
  }

  // failsafe: whatever happens, the page is never left covered and the hero text never stays hidden
  (function failsafe() {
    if (leaving) return;
    if (performance.now() - t0 > SHOW + 3500) { leave(); return; }   // wall clock: a slow phone never waits past this
    setTimeout(failsafe, 2000);
  })();
  window.addEventListener('error', e => { if (String(e.filename || '').includes('boot.js') && !leaving) leave(); });
  // tap anywhere to skip
  root.addEventListener('pointerdown', () => { if (!leaving) leave(); }, { once: true });

  layout();
  let lw = innerWidth, lh = innerHeight;
  addEventListener('resize', () => {
    // phones resize a little as the address bar slides; only re-lay out for real changes
    if (innerWidth === lw && Math.abs(innerHeight - lh) < 140) return;
    lw = innerWidth; lh = innerHeight; layout();
  });
  raf = requestAnimationFrame(frame);
})();
