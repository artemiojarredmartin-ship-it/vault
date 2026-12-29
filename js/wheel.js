/* Vault: the campaign wheel. A drum of campaigns that turns inside the ring on My campaigns.
 * The list really scrolls (so phones give it their own momentum, and it snaps), and every frame each row is bent onto
 * the drum by where it sits. The dial around it turns with the drum. Markup: campaignWheel() in app.js.
 * VaultWheel.attach(el, { at, onSettle(id) })   after every render
 * VaultWheel.roll(ms)   after ms, the drum spins in, like a counter landing on its number */
(function (root, make) {
  const api = make(root);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.VaultWheel = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  const ROW = 88, TURN = 30;   // px per row in the list (css .cw-i), degrees of drum per row

  // where a row sits on a drum of radius `drum`, d rows from the middle
  function pose(d, drum) {
    const a = Math.max(-90, Math.min(90, d * TURN)), k = a * Math.PI / 180, off = Math.abs(d);
    return { y: drum * Math.sin(k), tilt: -a * 0.9, scale: 0.66 + 0.34 * Math.cos(k), focus: Math.max(0, 1 - off * 1.7), fade: off > 2.7 ? 0 : off < 0.5 ? 1 : Math.max(0, Math.min(1, 0.72 - (off - 0.5) * 0.34)) };
  }
  // one step of the spring that spins the drum in
  function spring(s, dt) { const v = s.v + (-90 * s.x - 17 * s.v) * dt; return { x: s.x + v * dt, v }; }

  if (!root.document) return { pose, spring, ROW };

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = null;
  const pos = () => W.list.scrollTop / ROW;
  const near = () => Math.max(0, Math.min(W.rows.length - 1, Math.round(pos())));

  function paint() {
    if (!W) return;
    const p = pos(), drum = W.el.clientWidth / 2 * 0.8, at = near();
    W.rows.forEach((li, i) => {
      const d = i - p + W.spin.x, q = pose(d, drum);
      const b = li.firstElementChild;   // the row itself never moves: the browser snaps to where it is
      b.style.transform = `translateY(${(q.y - (i - p) * ROW).toFixed(2)}px) perspective(620px) rotateX(${q.tilt.toFixed(2)}deg) scale(${q.scale.toFixed(3)})`;
      b.style.opacity = q.fade.toFixed(3); b.style.setProperty('--f', q.focus.toFixed(3));
      li.classList.toggle('on', i === at && !W.moving);
    });
    // the drum's own ribs, one between every two rows, so it reads as a wheel past either end of the list
    const turn = p - W.spin.x, frac = turn - Math.floor(turn);
    W.ribs.forEach((r, k) => { const d = k - 3 + 0.5 - frac, q = pose(d, drum), off = Math.abs(d); r.style.transform = `translateY(${q.y.toFixed(2)}px) scaleX(${q.scale.toFixed(3)})`; r.style.opacity = off < 0.62 ? 0 : Math.max(0, Math.min(0.6, (2.1 - off) * 1.2)).toFixed(3); });
    if (W.dial) W.dial.style.transform = `rotate(${((W.spin.x - p) * TURN).toFixed(2)}deg)`;
    if (W.num && !W.rows[at].hasAttribute('data-sample')) W.num.textContent = String(at + 1).padStart(2, '0');
    W.el.classList.toggle('at-sample', W.rows[at].hasAttribute('data-sample'));
  }
  // the drum came to rest: the slot lights up and throws a few sparks
  function settle(force) {
    if (!W || Math.abs(W.spin.x) > 0.02) return;
    const i = near(); W.moving = false; paint();
    if (i === W.at && !force) return;
    W.at = i; W.onSettle(W.rows[i].dataset.id);
    if (!W.el.classList.contains('is-on')) return;
    W.slot.classList.remove('hit'); void W.slot.offsetWidth; W.slot.classList.add('hit');
  }
  function onScroll() {
    if (!W) return;
    const now = performance.now(), p = pos(), v = Math.abs(p - W.lastP) / Math.max(1, now - W.lastT) * 1000; W.lastP = p; W.lastT = now;
    if (Math.abs(p - Math.round(p)) > 0.04) W.moving = true;
    if (root.VaultFlow && W.el.classList.contains('is-on')) root.VaultFlow.boost(v / 9);
    if (!W.raf) W.raf = requestAnimationFrame(() => { if (W) { W.raf = 0; paint(); } });
    clearTimeout(W.rest); W.rest = setTimeout(() => settle(), 130);
  }
  function to(i, jump) {
    if (!W) return;
    i = Math.max(0, Math.min(W.rows.length - 1, i));
    W.list.scrollTo({ top: i * ROW, behavior: jump || reduced ? 'auto' : 'smooth' });
  }
  function focusRow(i) { const a = W.rows[Math.max(0, Math.min(W.rows.length - 1, i))].querySelector('a'); a.focus({ preventScroll: true }); }

  function listen(list) {
    let down = null, drag = null;   // down: the row in the slot when the finger landed, -1 after a drag, null for the keyboard
    const sig = { signal: W.off.signal };
    list.addEventListener('scroll', onScroll, { passive: true });
    list.addEventListener('pointerdown', (e) => {
      down = near(); drag = null;
      if (e.pointerType === 'mouse' && e.button === 0) drag = { y: e.clientY, top: list.scrollTop, on: false };   // a mouse can pull the drum too
    });
    addEventListener('pointermove', (e) => {
      if (!drag || !W || W.list !== list) return;
      const dy = e.clientY - drag.y; if (!drag.on && Math.abs(dy) < 5) return;
      drag.on = true; list.classList.add('drag'); list.scrollTop = drag.top - dy * 1.25;
    }, sig);
    ['pointerup', 'pointercancel'].forEach(t => addEventListener(t, () => {
      if (!drag) return; const was = drag.on; drag = null; if (!was) return;
      const i = W && W.list === list ? near() : 0; list.classList.remove('drag'); to(i); down = -1;
    }, sig));
    list.addEventListener('dragstart', (e) => e.preventDefault());
    list.addEventListener('click', (e) => {
      const li = e.target.closest('.cw-i'); if (!li || !W) return;
      const i = W.rows.indexOf(li);
      // tapping a row above or below turns the drum to it; the one in the slot opens. Keyboard and screen readers (detail 0) open right away
      if (e.detail && i !== down) { e.preventDefault(); e.stopPropagation(); if (down !== -1) to(i); }
      down = null;
    });
    addEventListener('keydown', () => { down = null; }, { signal: W.off.signal, capture: true });
    list.addEventListener('focusin', (e) => { const li = e.target.closest('.cw-i'); if (li && W && down == null) to(W.rows.indexOf(li)); });
    list.addEventListener('keydown', (e) => {
      const li = e.target.closest('.cw-i'); if (!li || !W) return;
      const i = W.rows.indexOf(li), n = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: W.rows.length - 1 }[e.key];
      if (n == null) return; e.preventDefault(); down = null; focusRow(n); to(n);
    });
  }

  function attach(el, opts) {
    if (!el) { if (W) W.off.abort(); W = null; return; }
    const list = el.querySelector('.cw-list'), rows = [...list.children], fresh = !W || W.el !== el;
    if (fresh) { if (W) W.off.abort(); W = { off: new AbortController(), el, list, spin: { x: 0, v: 0 }, at: -1, raf: 0, lastP: 0, lastT: 0, moving: false }; listen(list); }
    const ids = rows.map(r => r.dataset.id).join();
    Object.assign(W, { rows, dial: el.querySelector('.cw-dial'), num: el.querySelector('.cw-num'), ribs: [...el.querySelectorAll('.cw-ribs i')], slot: el.querySelector('.cw-slot'), onSettle: opts.onSettle || (() => {}) });
    if (fresh || ids !== W.ids) { W.ids = ids; const i = Math.max(0, rows.findIndex(r => r.dataset.id === opts.at)); list.scrollTop = i * ROW; W.at = i; }
    paint();
  }
  function roll(wait) {
    if (!W) return;
    if (reduced) { settle(true); return; }
    W.spin = { x: 5, v: 0 }; W.moving = true;
    let last = performance.now() + (wait || 0); const me = W, run = me.run = (me.run || 0) + 1;   // waits for the fade to get going, so the spin is seen
    const go = (now) => {
      if (W !== me || me.run !== run) return;
      if (now < last) { requestAnimationFrame(go); return; }
      let dt = Math.min(0.05, (now - last) / 1000); last = now;
      for (; dt > 0; dt -= 0.008) W.spin = spring(W.spin, Math.min(0.008, dt));
      if (root.VaultFlow) root.VaultFlow.boost(Math.min(0.8, Math.abs(W.spin.v) / 12));
      if (Math.abs(W.spin.x) < 0.01 && Math.abs(W.spin.v) < 0.05) { W.spin = { x: 0, v: 0 }; settle(true); return; }
      paint(); requestAnimationFrame(go);
    };
    paint(); requestAnimationFrame(go);
  }
  return { attach, roll, to, pose, spring, ROW, focus: () => W && focusRow(near()), _W: () => W };
});
