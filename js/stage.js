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
  function transition(fn) {
    if (reduced() || !document.startViewTransition || document.documentElement.classList.contains('no-vt')) { fn(); return; }
    try { document.startViewTransition(() => { fn(); }); } catch (e) { fn(); }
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

  global.Stage = { ambient, transition, resolve, stagger, enter, reduced, EASE };
})(window);
