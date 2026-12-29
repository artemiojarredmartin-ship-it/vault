/* Vault — stage: motion helpers for the card-room UI.
 *  Stage.ambient(variant)      the animated page background (room | felt | chips | lounge)
 *  Stage.transition(fn, opts)  page change through a short dark veil (opts.brand: with the logo)
 *  Stage.resolve(from, sel, fn) "dissolve and resolve": the element scatters and blurs out, fn() re-renders,
 *                               then the element at `sel` travels in from where `from` was (FLIP)
 *  Stage.stagger(root)         staggered entrance for [data-stagger] children
 *  Stage.arrive(main, items)   a page's animation fades in first, then its content, one piece at a time (done by 1.2 s)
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
  // Quiet by default: the page dips into a dark veil and the next one rises out of it (about half a second).
  // For the big moments (opening a new league, landing in it) opts.brand shows the mark and wordmark on the veil
  // with a fine line drawing under them while the next page gets ready.
  let swapping = false;
  function transition(fn, opts) {
    opts = opts || {};
    const html = document.documentElement;
    const finish = () => { if (opts.after) opts.after(); };
    if (html.classList.contains('no-vt') || reduced() || swapping) { const r = fn(); if (r && r.then) r.then(finish); else finish(); return; }
    swapping = true;
    const v = document.createElement('div');
    v.className = 'pg-veil' + (opts.brand ? ' brand' : '');
    v.setAttribute('aria-hidden', 'true');
    if (opts.brand) {
      const mk = document.querySelector('.site-header .brand-mark'), wm = document.querySelector('.site-header .brand-text');
      v.innerHTML = `<div class="pg-brand">${mk ? mk.innerHTML : ''}${wm ? wm.innerHTML : ''}</div><i class="pg-line"></i>`;
    }
    document.body.appendChild(v);
    const inMs = opts.brand ? 320 : 190, outMs = opts.brand ? 520 : 300, hold = opts.brand ? 700 : 0;
    const t0 = performance.now();
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    v.animate([{ opacity: 0 }, { opacity: 1 }], { duration: inMs, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' });
    wait(inMs + 10)
      .then(() => fn())
      .then(() => wait(Math.max(0, hold - (performance.now() - t0))))
      .then(() => { window.scrollTo({ top: 0 }); finish(); v.classList.add('out');
        const a = document.getElementById('app');
        if (a) a.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: outMs + 160, easing: EASE });
        v.animate([{ opacity: 1 }, { opacity: 0 }], { duration: outMs, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' });
        return wait(outMs + 20); })
      .catch(() => {})
      .finally(() => { v.remove(); swapping = false; });
  }
  function pixelSwap(fn, opts) { transition(fn, opts); }   // older name, kept for callers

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

  // glide: an answer travels from where it was typed to where it now lives (the layer's label), in one
  // smooth move. The real label stays hidden until the travelling copy lands on it, then they swap.
  function glide(from, sel, fn) {
    let ghost = null, r0 = null;
    if (from && !reduced()) {
      r0 = from.getBoundingClientRect();
      const cs = getComputedStyle(from);
      const text = from.matches('input, textarea') ? from.value : from.textContent;
      ghost = document.createElement('div');
      ghost.className = 'stage-glide';
      ghost.textContent = text;
      const padL = parseFloat(cs.paddingLeft) || 0, padT = parseFloat(cs.paddingTop) || 0;
      Object.assign(ghost.style, { position: 'fixed', left: (r0.left + padL) + 'px', top: (r0.top + padT) + 'px', margin: 0, zIndex: 80, pointerEvents: 'none',
        font: cs.font, letterSpacing: cs.letterSpacing, color: cs.color, whiteSpace: 'nowrap', transformOrigin: '0 0', lineHeight: cs.lineHeight });
      document.body.appendChild(ghost);
      if (from.matches('input, textarea')) from.style.color = 'transparent';
    }
    fn();
    const host = sel && document.querySelector(sel);
    const to = host && (host.querySelector('.stk-v') || host);
    if (!to) { if (ghost) ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' }).finished.then(() => ghost.remove()); return; }
    if (!ghost) { to.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 }); return; }
    // wait a frame so the label has been placed beside its layer (timer fallback for background tabs)
    let went = false;
    const run = () => { if (went) return; went = true; land(); };
    requestAnimationFrame(run); setTimeout(run, 60);
    function land() {
      const r1 = to.getBoundingClientRect(), g = ghost.getBoundingClientRect();
      const k = Math.max(.3, Math.min(1.5, r1.height / Math.max(1, g.height)));
      const dx = (r1.right - g.width * k) - g.left, dy = r1.top - g.top;   // labels are right-aligned
      const toCol = getComputedStyle(to).color;
      const dur = 900;
      to.animate([{ opacity: 0 }, { opacity: 0, offset: .86 }, { opacity: 1 }], { duration: dur, easing: 'linear' });
      ghost.animate([
        { transform: 'translate(0,0) scale(1)', color: ghost.style.color },
        { transform: `translate(${dx}px, ${dy}px) scale(${k})`, color: toCol }
      ], { duration: dur * .9, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'forwards' });
      ghost.animate([{ opacity: 1 }, { opacity: 1, offset: .85 }, { opacity: 0 }], { duration: dur, fill: 'forwards' }).finished.then(() => ghost.remove());
      setTimeout(() => ghost.remove(), dur + 400);
    }
  }

  // ---------- staggered entrance ----------
  function stagger(root) {
    if (!root || reduced()) return;
    root.querySelectorAll('[data-stagger]').forEach((el, i) => {
      el.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 40 + i * 35, easing: EASE, fill: 'backwards' });
    });
  }
  // The page's own animation gets a head start, then each piece of content follows it in. It runs on the clock, not on a
  // signal from the animation, so a slow or missing 3D scene can never hold the content back.
  const ARRIVE = { lead: 420, each: 420, gap: 70, total: 1200 };
  function arriveDelays(n) { const g = Math.min(ARRIVE.gap, (ARRIVE.total - ARRIVE.lead - ARRIVE.each) / Math.max(1, n - 1)); return Array.from({ length: n }, (_, i) => Math.round(ARRIVE.lead + i * g)); }
  function arrive(main, items) {
    if (reduced()) return;
    const all = [], play = (el, kf, o) => { const a = el.animate(kf, Object.assign({ fill: 'backwards' }, o)); a.pause(); all.push(a); };
    (main || []).forEach(el => el && play(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'ease-out' }));
    const list = (items || []).filter(el => el && el.getClientRects().length), at = arriveDelays(list.length);
    // `translate`, not `transform`: a piece may already be placed with a transform of its own
    list.forEach((el, i) => play(el, [{ opacity: 0, translate: '0 10px' }, { opacity: 1, translate: '0 0' }], { duration: ARRIVE.each, delay: at[i], easing: EASE }));
    // building a 3D scene can hold up the first frame or two: start once that is over (or after 200 ms, whatever happens)
    let went = false; const go = () => { if (went) return; went = true; all.forEach(a => a.play()); };
    requestAnimationFrame(() => requestAnimationFrame(go)); setTimeout(go, 200);
  }
  function enter(el, delay) {
    if (!el || reduced()) return;
    el.animate([{ opacity: 0, transform: 'translateY(14px)', filter: 'blur(4px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 520, delay: delay || 0, easing: EASE, fill: 'backwards' });
  }

  global.Stage = { ambient, transition, pixelSwap, resolve, glide, stagger, arrive, arriveDelays, enter, reduced, EASE };
})(window);
