/* Vault: scroll story on the home hero.
 * The hero (.halo-hero) sits sticky inside a tall .halo-scroll. As you scroll, progress runs 0 → n-1
 * across the chapters. This file only measures and marks: it sets data-ch (the chapter in view) and
 * --p on the section and window.__storyP for halo.js, which moves the camera around the figure.
 * Works without WebGL (the text still changes chapter). Reduced motion: same chapters, no tweening. */
(function () {
  'use strict';
  let raf = 0, el = null, last = -1;
  function measure() {
    raf = 0;
    el = document.querySelector('.halo-scroll');
    if (!el) { window.__storyP = 0; return; }
    const n = +el.dataset.n || 1;
    const hero = el.querySelector('.halo-hero');
    const r = el.getBoundingClientRect();
    const run = Math.max(1, r.height - (hero ? hero.offsetHeight : innerHeight));
    const t = Math.min(1, Math.max(0, -r.top / run));
    const p = t * (n - 1);
    window.__storyP = p; window.__storyN = n;
    el.style.setProperty('--p', (p / Math.max(1, n - 1)).toFixed(4));
    // a chapter takes over a little past halfway through the move, when the camera has mostly arrived
    const ch = Math.min(n - 1, Math.floor(p + 0.42));
    if (ch !== last || el.dataset.ch !== String(ch)) { last = ch; el.dataset.ch = ch; }
  }
  function ask() { if (!raf) raf = requestAnimationFrame(measure); }
  addEventListener('scroll', ask, { passive: true });
  addEventListener('resize', ask);
  // the app re-renders the page; measure again whenever the DOM changes under #app
  const app = document.getElementById('app');
  if (app) new MutationObserver(() => { last = -1; ask(); }).observe(app, { childList: true });
  // the chapter rail: jump to a chapter
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-story-go]');
    if (!b || !el) return;
    const n = +el.dataset.n || 1, i = +b.dataset.storyGo;
    const hero = el.querySelector('.halo-hero');
    const run = el.offsetHeight - (hero ? hero.offsetHeight : innerHeight);
    const top = el.getBoundingClientRect().top + scrollY + run * (i / Math.max(1, n - 1));
    lastWheel = 0; glide(top);
  });
  // v3.8 one gesture = one chapter. Inside the story a wheel flick, swipe or arrow key glides to the
  // next chapter and the page then ignores the rest of that flick (trackpad momentum), so you never
  // overshoot into the chapter after. Past the last chapter scrolling is normal again.
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let anim = 0, busy = false, lastWheel = 0, acc = 0, accAt = 0;
  function geo() {
    if (!el || !el.isConnected) el = document.querySelector('.halo-scroll');
    if (!el) return null;
    const n = +el.dataset.n || 1;
    const hero = el.querySelector('.halo-hero');
    const top = el.getBoundingClientRect().top + scrollY;
    const run = Math.max(1, el.offsetHeight - (hero ? hero.offsetHeight : innerHeight));
    return { n, top, run, step: run / Math.max(1, n - 1) };
  }
  function glide(to) {
    cancelAnimationFrame(anim);
    const from = scrollY, d = to - from;
    if (Math.abs(d) < 2) { busy = false; return; }
    if (reduce.matches) { scrollTo(0, to); settle(); return; }
    const dur = Math.min(1150, 650 + Math.abs(d) * 0.35), t0 = performance.now();
    busy = true;
    const ease = (u) => u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    const tick = (now) => {
      const u = Math.min(1, (now - t0) / dur);
      scrollTo(0, from + d * ease(u));
      if (u < 1) anim = requestAnimationFrame(tick); else settle();
    };
    anim = requestAnimationFrame(tick);
  }
  // stay locked until the wheel has been quiet for a moment, so a flick's momentum can't push on
  function settle() {
    const wait = () => { if (performance.now() - lastWheel > 220) { busy = false; acc = 0; } else setTimeout(wait, 60); };
    wait();
  }
  function go(dir) {
    const g = geo(); if (!g) return false;
    const y = scrollY;
    if (y < g.top - 4 || y > g.top + g.run + 4) return false;          // not inside the story
    const cur = Math.round((y - g.top) / g.step);
    const next = cur + dir;
    if (next < 0 || next > g.n - 1) return false;                        // let the page scroll on
    glide(g.top + next * g.step);
    return true;
  }
  addEventListener('wheel', (e) => {
    if (e.ctrlKey || !document.querySelector('.halo-scroll')) return;
    const g = geo(); if (!g) return;
    const y = scrollY, dir = Math.sign(e.deltaY);
    if (!dir) return;
    const inside = y >= g.top - 4 && y <= g.top + g.run + 4;
    if (!inside) return;
    const cur = Math.round((y - g.top) / g.step);
    // leaving the story at either end scrolls normally (unless we're still finishing a glide)
    if (!busy && ((dir < 0 && cur <= 0 && y <= g.top + 4) || (dir > 0 && cur >= g.n - 1 && y >= g.top + g.run - 4))) return;
    e.preventDefault();
    lastWheel = performance.now();
    if (busy) return;
    if (lastWheel - accAt > 300) acc = 0;
    accAt = lastWheel; acc += e.deltaY;
    if (Math.abs(acc) < 24) return;
    acc = 0;
    if (!go(dir)) busy = false;
  }, { passive: false });
  let ty = null;
  addEventListener('touchstart', (e) => { ty = e.touches[0].clientY; }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (ty == null) return;
    const g = geo(); if (!g) return;
    const y = scrollY, dy = ty - e.touches[0].clientY, dir = Math.sign(dy);
    if (y < g.top - 4 || y > g.top + g.run + 4 || !dir) return;
    const cur = Math.round((y - g.top) / g.step);
    if (!busy && ((dir < 0 && cur <= 0 && y <= g.top + 4) || (dir > 0 && cur >= g.n - 1 && y >= g.top + g.run - 4))) return;
    e.preventDefault();
    if (busy || Math.abs(dy) < 28) return;
    ty = null;
    lastWheel = performance.now();
    go(dir);
  }, { passive: false });
  addEventListener('touchend', () => { ty = null; }, { passive: true });
  addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    const k = e.key, dir = (k === 'ArrowDown' || k === 'PageDown' || (k === ' ' && !e.shiftKey)) ? 1 : (k === 'ArrowUp' || k === 'PageUp' || (k === ' ' && e.shiftKey)) ? -1 : 0;
    if (!dir || busy) { if (dir && busy) e.preventDefault(); return; }
    lastWheel = performance.now();
    if (go(dir)) e.preventDefault();
  });
  window.Story = { measure: ask };
  ask();
})();
