/* Vault — stage: motion helpers for the card-room UI.
 *  Stage.ambient(variant)      the animated page background (room | felt | chips | lounge)
 *  Stage.transition(fn)        cinematic page change (View Transitions API when available)
 *  Stage.resolve(from, sel, fn) "dissolve and resolve": the element scatters and blurs out, fn() re-renders,
 *                               then the element at `sel` travels in from where `from` was (FLIP)
 *  Stage.stagger(root)         staggered entrance for [data-stagger] children
 * Everything falls back to plain fades when the user prefers reduced motion.
 */
(function (global) {
  'use strict';
  const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const reduced = () => global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- ambient background ----------
  function ambient(variant) {
    let el = document.getElementById('ambient');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ambient'; el.className = 'ambient'; el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<div class="amb-light"></div><div class="amb-felt"></div><div class="amb-chips"><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="amb-vignette"></div><div class="amb-grain"></div>';
      document.body.prepend(el);
    }
    el.dataset.variant = variant || 'room';
    return el;
  }

  // ---------- page transitions ----------
  // Page change: the screen breaks into fine pixels that settle over it (in a sweep, or spreading from a point),
  // the page swaps underneath, then the pixels clear away top to bottom behind a soft scan line.
  function transition(fn) {
    if (document.documentElement.classList.contains('no-vt')) { fn(); return; }
    pixelSwap(fn);
  }
  let swapping = false;
  function pixelSwap(fn, opts) {
    opts = opts || {};
    if (reduced() || swapping) { const r = fn(); if (r && r.then) r.then(() => opts.after && opts.after()); else if (opts.after) opts.after(); return; }
    swapping = true;
    const W = innerWidth, H = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2), n = W < 700 ? 9 : 12;
    const C = Math.ceil(W / n), R = Math.ceil(H / n);
    const cv = document.createElement('canvas'); cv.className = 'px-swap'; cv.width = W * dpr; cv.height = H * dpr; cv.setAttribute('aria-hidden', 'true');
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    document.body.appendChild(cv);
    const o = opts.from, md = o ? Math.max(Math.hypot(o.x, o.y), Math.hypot(W - o.x, o.y), Math.hypot(o.x, H - o.y), Math.hypot(W - o.x, H - o.y)) : 1;
    const inKey = new Float32Array(C * R), outKey = new Float32Array(C * R);
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const i = r * C + c, j = Math.random() * 0.22;
      inKey[i] = (o ? Math.hypot(c * n + n / 2 - o.x, r * n + n / 2 - o.y) / md : r / R) * 0.78 + j;
      outKey[i] = (r / R) * 0.78 + Math.random() * 0.22;
    }
    const bg = opts.bg || '#08080a', edge = 'rgba(243,236,222,0.07)';
    const smooth = x => x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
    function paint(keys, front, covering, scan) {
      g.clearRect(0, 0, W, H);
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        const k = keys[r * C + c], x = c * n, y = r * n;
        const on = covering ? k < front : k >= front;
        if (on) { g.fillStyle = bg; g.fillRect(x, y, n, n); }
        if (Math.abs(k - front) < 0.03) { g.fillStyle = edge; g.fillRect(x + 1, y + 1, n - 2, n - 2); }
      }
      if (scan) {
        const y = Math.max(0, Math.min(H, ((front - 0.11) / 0.78) * H));
        const gr = g.createLinearGradient(0, y - 26, 0, y + 2); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,248,236,0.09)');
        g.fillStyle = gr; g.fillRect(0, y - 26, W, 28); g.fillStyle = 'rgba(255,250,240,0.45)'; g.fillRect(0, y, W, 1);
      }
    }
    const run = (ms, step) => new Promise(res => { const t0 = performance.now(); (function f(now) { const p = Math.min(1, (now - t0) / ms); step(smooth(p)); if (p < 1) requestAnimationFrame(f); else res(); })(t0); });
    run(opts.cover || 300, e => paint(inKey, e * 1.06, true, false))
      .then(() => { g.fillStyle = bg; g.fillRect(0, 0, W, H); return fn(); })
      .then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
      .then(() => { if (opts.after) opts.after(); return run(opts.reveal || 620, e => paint(outKey, e * 1.06, false, true)); })
      .catch(() => {})
      .finally(() => { cv.remove(); swapping = false; });
  }

  // ---------- dissolve and resolve ----------
  function scatterGhost(from) {
    const r = from.getBoundingClientRect();
    const ghost = from.cloneNode(true);
    ghost.removeAttribute('id');
    ghost.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    Object.assign(ghost.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', margin: 0, zIndex: 80, pointerEvents: 'none' });
    ghost.classList.add('stage-ghost');
    // inputs: show their value as plain text so the letters can scatter
    if (from.matches('input, textarea')) {
      const cs = getComputedStyle(from), span = document.createElement('div');
      span.textContent = from.value;
      Object.assign(span.style, { font: cs.font, color: cs.color, textAlign: cs.textAlign, padding: cs.padding, letterSpacing: cs.letterSpacing });
      const wrap = document.createElement('div');
      wrap.style.cssText = ghost.style.cssText; wrap.className = 'stage-ghost'; wrap.appendChild(span);
      document.body.appendChild(wrap); lettersOf(span);
      return { el: wrap, rect: r };
    }
    document.body.appendChild(ghost);
    lettersOf(ghost);
    return { el: ghost, rect: r };
  }
  function lettersOf(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = []; let n; while ((n = walker.nextNode())) if (n.nodeValue.trim()) nodes.push(n);
    nodes.forEach(t => {
      const frag = document.createDocumentFragment();
      for (const ch of t.nodeValue) { const s = document.createElement('span'); s.className = 'stage-l'; s.textContent = ch; frag.appendChild(s); }
      t.parentNode.replaceChild(frag, t);
    });
  }
  function dissolve(g) {
    if (reduced()) return g.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }).finished.then(() => g.el.remove());
    g.el.querySelectorAll('.stage-l').forEach((s, i) => {
      const dx = (Math.random() - .5) * 26, dy = (Math.random() - .7) * 22;
      s.animate([{ transform: 'none', opacity: 1, filter: 'blur(0)' }, { transform: `translate(${dx}px, ${dy}px) rotate(${(Math.random() - .5) * 18}deg)`, opacity: 0, filter: 'blur(6px)' }],
        { duration: 420, delay: i * 6, easing: EASE, fill: 'forwards' });
    });
    return g.el.animate([{ opacity: 1, filter: 'blur(0)', transform: 'scale(1)' }, { opacity: 0, filter: 'blur(8px)', transform: 'scale(.96)' }],
      { duration: 460, easing: EASE, fill: 'forwards' }).finished.then(() => g.el.remove());
  }
  // from: element (or its rect) where the thing was; sel: selector for where it lands after fn() re-renders
  function resolve(from, sel, fn) {
    const g = from ? scatterGhost(from) : null;
    if (g) dissolve(g);
    fn();
    const to = sel && document.querySelector(sel);
    if (!to) return;
    if (reduced() || !g) { to.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240 }); return; }
    const r1 = to.getBoundingClientRect(), r0 = g.rect;
    const sx = Math.max(.4, Math.min(2.4, r0.height / Math.max(1, r1.height)));
    to.style.transformOrigin = 'top left';
    to.animate([
      { transform: `translate(${r0.left - r1.left}px, ${r0.top - r1.top}px) scale(${sx})`, opacity: 0, filter: 'blur(8px)' },
      { opacity: .6, filter: 'blur(3px)', offset: .55 },
      { transform: 'none', opacity: 1, filter: 'blur(0)' }
    ], { duration: 720, delay: 160, easing: EASE, fill: 'backwards' });
  }

  // ---------- staggered entrance ----------
  function stagger(root) {
    if (!root || reduced()) return;
    root.querySelectorAll('[data-stagger]').forEach((el, i) => {
      el.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 40 + i * 35, easing: EASE, fill: 'backwards' });
    });
  }
  function enter(el, delay) {
    if (!el || reduced()) return;
    el.animate([{ opacity: 0, transform: 'translateY(14px)', filter: 'blur(4px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 520, delay: delay || 0, easing: EASE, fill: 'backwards' });
  }

  global.Stage = { ambient, transition, pixelSwap, resolve, stagger, enter, reduced, EASE };
})(window);
