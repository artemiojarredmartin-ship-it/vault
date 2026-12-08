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
    scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
  window.Story = { measure: ask };
  ask();
})();
