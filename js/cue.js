/* Vault — "Scroll" cue for phones: the word and the dripping line from desktop home, shown on any screen that goes on below.
 * It appears only while there is more underneath and you haven't scrolled; once you scroll it is gone for the visit.
 * It is fixed and can't be tapped, so it never moves the page, and it looks for an empty spot above the tab bar, so it
 * never sits on a button or on words. If there is none it becomes a bare line in the side margin.
 * window.VaultCue: update(key, paused). pick() and more() are pure and also work in node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(null);
  else root.VaultCue = factory(root);
})(typeof self !== 'undefined' ? self : this, function (win) {
  'use strict';
  const FULL = { w: 58, h: 66 }, LINE = { w: 7, h: 44 }, MORE = 56, MOVED = 12, STORE = 'vault.cue';
  const hit = (a, b, pad) => a.x < b.x + b.w + pad && a.x + a.w > b.x - pad && a.y < b.y + b.h + pad && a.y + a.h > b.y - pad;
  // is there enough below to be worth pointing at?
  const more = (full, seen, top) => full - seen - top > MORE && top <= MOVED;
  // area: the visible part of the screen {x, y, w, h}. taken: [{x, y, w, h, act}] words and controls (act = can be tapped).
  function pick(area, taken) {
    const low = area.y + area.h - 12, mid = area.x + area.w / 2 - FULL.w / 2;
    for (let up = 0; up <= 200; up += 20) for (const x of [mid, area.x + area.w - FULL.w - 8, area.x + 8]) {
      const s = { x, y: low - FULL.h - up, w: FULL.w, h: FULL.h };
      if (s.y >= area.y && !taken.some(t => hit(s, t, 6))) return Object.assign(s, { line: false });
    }
    for (let up = 0; up <= 320; up += 16) {
      const s = { x: area.x + area.w - LINE.w - 2, y: low - LINE.h - up, w: LINE.w, h: LINE.h };
      if (s.y >= area.y && !taken.some(t => t.act && hit(s, t, 1))) return Object.assign(s, { line: true });
    }
    return null;
  }
  if (!win) return { pick, more, FULL, LINE };

  const doc = win.document, PHONE = win.matchMedia('(max-width: 760px)');
  let el = null, key = '', paused = false, timer = 0, box = null, gone = new Set();
  try { gone = new Set(JSON.parse(win.sessionStorage.getItem(STORE) || '[]')); } catch (e) { /* private mode: this page only */ }
  const pageEl = () => doc.scrollingElement || doc.documentElement;
  // an open sheet scrolls by itself, and then it is the screen
  function scroller() { const all = doc.querySelectorAll('.sheet'), s = all[all.length - 1]; return s || pageEl(); }
  const nameOf = (s) => s === pageEl() ? key : key + '|' + (s.getAttribute('aria-labelledby') || s.className);
  const topOf = (s) => s === pageEl() ? win.scrollY : s.scrollTop;
  const seen = (e) => !e.checkVisibility || e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  function area(s) {
    const tabs = doc.querySelector('.tabs'), t = tabs && tabs.getClientRects().length ? tabs.getBoundingClientRect().top : win.innerHeight;
    if (s === pageEl()) return { x: 0, y: 70, w: doc.documentElement.clientWidth, h: Math.min(t, win.innerHeight) - 70 };
    const r = s.getBoundingClientRect(), b = Math.min(r.bottom, win.innerHeight, t > r.top + 80 ? t : win.innerHeight);
    return { x: r.left, y: r.top + 40, w: r.width, h: b - r.top - 40 };
  }
  // everything drawn in the strip above the tab bar: controls by their box, words by the ink of each line
  function taken(s, a) {
    const host = s === pageEl() ? doc.getElementById('app') : s, from = a.y + a.h - 400, out = []; if (!host) return out;
    const add = (r, act) => { if (r.width && r.height && r.bottom > from && r.top < a.y + a.h) out.push({ x: r.left, y: r.top, w: r.width, h: r.height, act }); };
    host.querySelectorAll('a, button, input, select, textarea, label, [role="button"], [role="radio"], .cf-nav').forEach(e => { if (seen(e)) add(e.getBoundingClientRect(), true); });
    const walk = doc.createTreeWalker(host, win.NodeFilter.SHOW_TEXT), range = doc.createRange(); let n;
    while ((n = walk.nextNode())) { if (!n.nodeValue.trim() || !seen(n.parentElement)) continue; range.selectNodeContents(n); for (const r of range.getClientRects()) add(r, false); }
    return out;
  }
  function make() {
    el = doc.createElement('div'); el.className = 'sd-cue'; el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<span>Scroll</span><i></i>'; doc.body.appendChild(el);
  }
  function hide() { if (el) el.classList.remove('on'); box = null; }
  function typing() { const f = doc.activeElement; return !!f && (/^(TEXTAREA|SELECT)$/.test(f.tagName) || (f.tagName === 'INPUT' && !/^(range|checkbox|radio|file)$/.test(f.type))); }
  const moving = (e) => !!e && !!e.getAnimations && e.getAnimations().some(a => a.playState !== 'finished');
  function look() {
    timer = 0;
    if (doc.querySelector('.pg-veil')) { hide(); soon(400); return; }                      // the next page is still arriving
    const s = scroller();
    if (s === pageEl() && win.Ridge && win.Ridge.rising()) { hide(); soon(150); return; }   // the names on the mountains come last, and they count as words
    if (s !== pageEl() && [s, s.parentElement].some(moving)) { hide(); soon(120); return; }   // a sheet on its first frame is see-through, so its words would count as empty space
    if (!PHONE.matches || paused || win.__booting || typing() || doc.body.classList.contains('touring') || gone.has(nameOf(s))
      || !more(s.scrollHeight, s === pageEl() ? win.innerHeight : s.clientHeight, topOf(s))) { hide(); return; }
    const a = area(s), at = pick(a, taken(s, a)); if (!at) { hide(); return; }
    if (!el) make();
    if (box && box.x === at.x && box.y === at.y && box.line === at.line) return;
    box = at; el.classList.toggle('line', at.line);
    Object.assign(el.style, { left: at.x + 'px', top: at.y + 'px', width: at.w + 'px', height: at.h + 'px' });
    void el.offsetWidth; el.classList.add('on');
  }
  function soon(ms) { if (timer) clearTimeout(timer); timer = setTimeout(look, ms); }
  let ready = 0;   // a new screen brings its content in first, so the cue waits for that
  function update(k, stop) {
    if (k !== key) { key = k; hide(); ready = Date.now() + 1350; }
    paused = !!stop; soon(Math.max(300, ready - Date.now()));
  }
  win.addEventListener('scroll', (e) => {
    const s = scroller(), t = e.target === doc ? pageEl() : e.target;
    if (t !== s || topOf(s) <= MOVED) return;
    const k = nameOf(s); hide(); if (gone.has(k)) return;
    gone.add(k); try { win.sessionStorage.setItem(STORE, JSON.stringify([...gone].slice(-80))); } catch (err) { /* ignore */ }
  }, { passive: true, capture: true });
  win.addEventListener('resize', () => { hide(); soon(300); }, { passive: true });
  win.addEventListener('boot-done', () => soon(1600));
  doc.addEventListener('focusin', () => { if (typing()) hide(); }); doc.addEventListener('focusout', () => soon(400));
  doc.addEventListener('transitionend', (e) => { if (e.propertyName === 'grid-template-rows') soon(60); });   // a section opened or closed
  return { update, pick, more, FULL, LINE };
});
