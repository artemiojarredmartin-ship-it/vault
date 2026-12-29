/* Vault — app logic.
 * One state object (see js/core.js for the rules), one render() per change,
 * event delegation on document. Time-based transitions run through Core.tick.
 */
(function () {
  'use strict';

  const { HOUR, DAY, MIN, RULES, TIERS } = Core;

  let state = Storage.load();
  // v3.8: everyone starts with 10,000 credits; top up older saves once
  try {
    const got = Core.balances(state).granted;
    if (got < Core.RULES.STARTING_CREDITS) { Core.grant(state, Core.RULES.STARTING_CREDITS - got, Date.now(), 'Starting credits raised to 10,000'); Storage.save(state); }
  } catch (e) { /* a broken save is handled where it is loaded */ }
  const ui = {
    tab: 'today',
    sheet: null,            // { kind: 'prove-bet'|'prove-redemption'|'redeem', id, shot?, cameraError? }
    vaultHistory: false,
    betFilter: 'active',
    deadlinePick: '24h',
    away: []            // locks/decays that happened since the last visit
  };

  const app = document.getElementById('app');
  const sheetRoot = document.getElementById('sheet-root');
  const GLASS_TABS = ['today', 'prove'];   // declared early: the owner check renders before the Solo section is reached
  const TABS = ['league', 'leagues', 'create', 'room', 'join', 'today', 'prove', 'bets', 'settings', 'avatar'];

  // ---------- time (supports the testing "time machine") ----------
  function now() { return Date.now() + (state.settings.clockOffset || 0); }

  function commit() { Storage.save(state); render(); }

  function tickAndMaybeRender() {
    const events = Core.tick(state, now());
    if (events.length) {
      Storage.save(state);
      handleEvents(events);
      render();
    }
    return events;
  }

  // ---------- helpers ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtCredits(n) { return (Math.round(n * 100) / 100).toLocaleString(); }
  function fmtWhen(ms) {
    const d = new Date(ms);
    const sameYear = d.getFullYear() === new Date(now()).getFullYear();
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', year: sameYear ? undefined : 'numeric' });
  }
  function fmtDur(ms) {
    const neg = ms < 0; ms = Math.abs(ms);
    const d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / HOUR), m = Math.floor((ms % HOUR) / MIN), s = Math.floor((ms % MIN) / 1000);
    let out;
    if (d > 0) out = `${d}d ${h}h`;
    else if (h > 0) out = `${h}h ${m}m`;
    else if (m > 0) out = `${m}m ${s}s`;
    else out = `${s}s`;
    return neg ? out + ' ago' : out;
  }
  function countdown(deadline, label = 'left') {
    const left = deadline - now();
    const cls = left < HOUR ? 'urgent' : left < 6 * HOUR ? 'soon' : '';
    return `<span class="countdown ${cls}" data-countdown="${deadline}" data-label="${esc(label)}">${left < 0 ? 'overdue' : fmtDur(left) + ' ' + label}</span>`;
  }
  function measureText(m) {
    if (!m || m.kind === 'binary') return 'once';
    return `${m.amount} ${m.unit}`;
  }
  function tierPill(t) { return `<span class="pill ${t >= 1 ? 'accent' : ''}">${esc(TIERS[t].name)} proof</span>`; }
  function chances(n, total = RULES.CHANCES) {
    let s = '<span class="chances" title="' + n + ' of ' + total + ' chances left">';
    for (let i = 0; i < total; i++) s += `<i class="${i < n ? 'on' : ''}"></i>`;
    return s + '</span>';
  }
  function toLocalInput(ms) {
    const d = new Date(ms); const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function endOfToday() { const d = new Date(now()); d.setHours(23, 59, 0, 0); return d.getTime(); }
  function quickDeadline(key) {
    const t = now();
    return ({ tonight: endOfToday(), '1h': t + HOUR, '24h': t + 24 * HOUR, '3d': t + 3 * DAY, '7d': t + 7 * DAY })[key];
  }
  function todaysPrompt() { return Content.PROMPTS[Math.floor(now() / DAY) % Content.PROMPTS.length]; }

  let toastTimer;
  function toast(msg, kind = '') {
    const el = document.getElementById('toast');
    el.hidden = true; void el.offsetWidth; // restart the slide-in
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.textContent = msg; el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 3400);
  }

  const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // ---------- credits ----------
  // the credit mark: a hex cell with a lit core and four index ticks
  function chipIco(cls = 'chip-ico') {
    return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none"><path d="M12 1.6 21 6.8v10.4L12 22.4 3 17.2V6.8Z" stroke="#e9e4da" stroke-width="1.1" stroke-linejoin="round"/><path d="M12 6.2 17 9.1v5.8L12 17.8 7 14.9V9.1Z" stroke="#e9e4da" stroke-opacity=".45" stroke-width=".8" stroke-linejoin="round"/><path d="M12 1.6v2.6M12 19.8v2.6M3 6.8l2.2 1.3M21 17.2l-2.2-1.3" stroke="#e9e4da" stroke-opacity=".7" stroke-width=".9"/><circle cx="12" cy="12" r="2.1" fill="#ff5a45"/></svg>`;
  }
  function amt(n, small) { return `<span class="amt${small ? ' small' : ''}">${chipIco()}${fmtCredits(n)}</span>`; }
  function chipstack(n, color) {
    if (!(n > 0)) return '<div class="chipstack empty" aria-hidden="true"></div>';
    const count = Math.min(6, Math.max(1, Math.ceil(Math.log2(n + 1))));
    return `<div class="chipstack" aria-hidden="true" style="--c:${color}">${'<i></i>'.repeat(count)}</div>`;
  }

  // ---------- animated numbers ----------
  const shownCounts = {};
  function countUp(el, from, to, dur) {
    if (reducedMotion() || from === to) { el.textContent = fmtCredits(to); return; }
    const t0 = performance.now();
    el.textContent = fmtCredits(from);
    (function step(t) {
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = p < 1 ? fmtCredits(Math.round(from + (to - from) * e)) : fmtCredits(to);
      if (p < 1 && el.isConnected) requestAnimationFrame(step);
    })(t0);
  }
  function animateCounts() {
    const next = {};
    document.querySelectorAll('[data-count-key]').forEach(el => {
      const key = el.dataset.countKey, to = Number(el.dataset.count);
      const from = key in shownCounts ? shownCounts[key] : to;
      if (from !== to) { el.classList.add(to > from ? 'up' : 'down'); countUp(el, from, to, 800); }
      next[key] = to;
    });
    Object.assign(shownCounts, next);
  }

  // ---------- sound (quiet, synthesized, only after a tap) ----------
  const Sfx = (() => {
    let ctx = null;
    function ac() {
      if (state.settings.sound === false) return null;
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      try { if (!ctx) ctx = new C(); if (ctx.state === 'suspended') ctx.resume(); } catch (e) { return null; }
      return ctx;
    }
    function blip(c, freq, at, dur, type, vol) {
      const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
      o.type = type; o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
    }
    function clack(c, at, vol) {
      const len = Math.floor(c.sampleRate * 0.03), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
      const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      src.buffer = buf; f.type = 'bandpass'; f.frequency.value = 3400; f.Q.value = 1.3; g.gain.value = vol;
      src.connect(f); f.connect(g); g.connect(c.destination); src.start(c.currentTime + at);
    }
    return {
      chip() { const c = ac(); if (c) { clack(c, 0, .45); clack(c, .04, .3); } },
      stake() { const c = ac(); if (c) [0, .06, .12, .17].forEach((t, i) => clack(c, t, .45 - i * .08)); },
      win() { const c = ac(); if (!c) return; [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => blip(c, f, i * .09, .55, 'triangle', .06)); [0, .07, .14, .21, .28, .35].forEach(t => clack(c, .3 + t, .28)); },
      lock() { const c = ac(); if (!c) return; clack(c, 0, .5); blip(c, 170, 0, .2, 'sine', .12); blip(c, 104, .14, .45, 'sine', .14); clack(c, .14, .4); },
      rankUp() { const c = ac(); if (!c) return; [659.25, 783.99, 987.77, 1318.5].forEach((f, i) => blip(c, f, i * .07, .6, 'sine', .05)); }
    };
  })();

  // ---------- big moments ----------
  const DIAL = `<svg class="vault-dial" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="28" fill="none" stroke="#e0b85c" stroke-width="4"/><circle cx="32" cy="32" r="8" fill="#e0b85c"/><path d="M32 6v12M32 46v12M6 32h12M46 32h12" stroke="#e0b85c" stroke-width="4" stroke-linecap="round"/></svg>`;
  // v3.41: proof posted. Nothing is won until midnight, so this shows progress, not credits.
  function posted({ kicker, line, sub, next }) {
    document.querySelectorAll('.payout').forEach(p => p.remove());
    const el = document.createElement('div');
    el.className = 'payout win posted'; el.setAttribute('role', 'status');
    el.innerHTML = `<div class="payout-card"><div class="payout-kicker">${esc(kicker)}</div><div class="payout-amt"><span>${esc(line)}</span></div><div class="payout-sub">${esc(sub)}</div></div>`;
    document.body.appendChild(el);
    const close = () => { if (!el.isConnected || el.classList.contains('out')) return; el.classList.add('out'); setTimeout(() => el.remove(), 350); };
    el.addEventListener('click', close); let life = setTimeout(close, 2400);
    if (next) setTimeout(() => {   // v3.46: jump straight to the next habit still to prove
      const g = document.querySelector('.tk-go'); if (!g || !el.isConnected) return;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'posted-next';
      b.textContent = `Next: ${g.dataset.title || 'next habit'} ›`;
      b.addEventListener('click', (e) => { e.stopPropagation(); close(); g.click(); });
      el.querySelector('.payout-card').appendChild(b); clearTimeout(life); life = setTimeout(close, 5000);
    }, 80);
  }
  function payout({ kicker, amount, sub, kind = 'win' }) {
    document.querySelectorAll('.payout').forEach(p => p.remove());
    const el = document.createElement('div');
    el.className = 'payout ' + kind; el.setAttribute('role', 'status');
    el.innerHTML = `<div class="payout-card">${kind === 'lock' ? DIAL : ''}<div class="payout-kicker">${esc(kicker)}</div>
      <div class="payout-amt">${kind === 'win' ? '+' : ''}${chipIco()}<span>${fmtCredits(amount)}</span></div>
      <div class="payout-sub">${esc(sub)}</div></div>`;
    document.body.appendChild(el);
    countUp(el.querySelector('.payout-amt span'), 0, amount, 900);
    const close = () => { if (!el.isConnected || el.classList.contains('out')) return; el.classList.add('out'); setTimeout(() => el.remove(), 350); };
    el.addEventListener('click', close);
    setTimeout(close, kind === 'lock' ? 2600 : 2200);
  }

  function handleEvents(events) {
    let shown = false;
    for (const ev of events) {
      if (ev.type === 'locked') {
        if (!shown) { payout({ kind: 'lock', kicker: 'Locked, not lost', amount: ev.bet.stake, sub: `"${ev.bet.title}" missed. ${RULES.CHANCES} chances to earn it back.` }); Sfx.lock(); shown = true; }
        else toast(`"${ev.bet.title}" missed. ${ev.bet.stake} credits are in the Vault, not gone.`, 'lock');
      }
      if (ev.type === 'lost') { toast(`"${ev.bet.title}" missed. ${ev.bet.stake} credits lost.`, 'lock'); Sfx.lock(); }
      if (ev.type === 'decayed') toast(`${fmtCredits(ev.entry.amount)} credits went to ${ev.entry.destination}.`, 'lock');
    }
  }

  // ---------- routing ---------- (see routeOf/applyRoute in the v3 block)

  // Everything that can be proved right now, soonest deadline first.
  function dueItems() {
    const bets = state.bets.filter(b => b.status === 'active').map(item => ({ kind: 'prove-bet', item }));
    const reds = state.redemptions.filter(r => r.status === 'active').map(item => ({ kind: 'prove-redemption', item }));
    return bets.concat(reds).sort((a, b) => a.item.deadline - b.item.deadline);
  }
  window.addEventListener('hashchange', () => applyRoute());
  window.addEventListener('stack-ready', () => { if (ui.tab === 'create' && window.Stack) { window.Stack.attach(app.querySelector('.stk-stage')); if (ui.cf) { window.Stack.step(ui.cf.step); window.Stack.severity(cfSeverity(ui.cf)); stackTexts(); } } });

  // ---------- a new screen starts at the top ----------
  // Which screen this is. render() compares it with the last one: a page change or a step inside a flow (create,
  // setup) is a new screen; a countdown, typing, a sheet, a fold or a new lounge message is not.
  function screenKey() {
    if (needsSetup()) return 'setup:' + ob.step;
    if (ui.tab === 'create') return `create:${ui.cf ? `${ui.cf.edit || ''}:${ui.cf.step}` : ':0'}`;
    return [ui.tab, ui.roomId, ui.roomSub, ui.tab === 'join' ? cloud.joinCode : '', ui.lgMode].map(x => x || '').join(':');
  }
  try { history.scrollRestoration = 'manual'; } catch (e) { /* old browser: the scroll below still runs */ }
  let topT = 0, touchedAt = 0;
  ['pointerdown', 'wheel', 'keydown'].forEach(t => addEventListener(t, () => { touchedAt = performance.now(); }, { passive: true, capture: true }));
  function toTop() {
    // an open phone keyboard shifts the page again as it closes, so close it first and look once more when it is gone
    const a = document.activeElement; if (a && a.matches('input, textarea, select') && matchMedia('(pointer: coarse)').matches) a.blur();
    const go = () => scrollTo({ top: 0, left: 0, behavior: 'instant' }), at = performance.now();
    go(); clearTimeout(topT); topT = setTimeout(() => { if (scrollY && touchedAt < at) go(); }, 360);
  }

  // ---------- render ----------
  function render() {
    const screen = screenKey(), fresh = screen !== ui.screen; ui.screen = screen;
    draw(fresh);
    if (fresh) toTop();
  }
  function draw(fresh) {
    Core.tick(state, now());
    const views = { today, prove, bets, settings, avatar: avatarView, league: home, leagues: leaguesView, create: createView, room: roomView, join: joinView };
    const onboarding = needsSetup();
    document.body.classList.toggle('onboarding', onboarding);
    if (onboarding) { app.innerHTML = welcome(); sheetRoot.innerHTML = ''; afterRender(); return; }
    const ae = document.activeElement;
    const keep = ae && app.contains(ae) && ae.id ? { id: ae.id, v: ae.value, s: ae.selectionStart, e: ae.selectionEnd } : null;
    // buttons have no id: find the same control again by its data-* attributes so keyboard focus survives the re-render
    const keepSel = !keep && ae && (app.contains(ae) || sheetRoot.contains(ae)) && ae.dataset && ae.dataset.action
      ? '[' + Object.keys(ae.dataset).map(k => `data-${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${CSS.escape(ae.dataset[k])}"`).join('][') + ']' : null;
    const lg0 = document.getElementById('lounge'); const loungeTop = lg0 ? lg0.scrollTop : null;
    const panelWasOpen = !!app.querySelector('.sheet-backdrop');
    const sp0 = app.querySelector('.stk-panel'), stkTop = sp0 && !fresh ? sp0.scrollTop : null;   // the create form keeps its scroll on re-render
    const html = views[ui.tab]();
    // same page: patch the DOM in place so nothing you didn't touch reloads or replays its entrance.
    // A different page: swap it whole.
    if (ui.morphTab === ui.tab && app.firstElementChild) morph(app, html); else app.innerHTML = html;
    ui.morphTab = ui.tab;
    { const sp1 = app.querySelector('.stk-panel'); if (sp1 && (fresh || stkTop != null)) sp1.scrollTop = stkTop || 0; }
    if (panelWasOpen) app.querySelectorAll('.sheet-backdrop').forEach(b => b.classList.add('still'));
    if (keep) { const n = document.getElementById(keep.id); if (n) { if (typeof keep.v === 'string' && n.type !== 'range' && n.type !== 'file') n.value = keep.v; n.focus({ preventScroll: true }); try { n.setSelectionRange(keep.s, keep.e); } catch (e) { /* not a text field */ } } }
    const lg1 = document.getElementById('lounge'); if (lg1 && loungeTop != null && ui.loungeStick === false) lg1.scrollTo({ top: loungeTop, behavior: 'instant' });
    const sh0 = sheetRoot.querySelector('.sheet'); const sheetTop = sh0 ? sh0.scrollTop : null;
    sheetRoot.innerHTML = ui.sheet ? sheet() : '';
    // a sheet that was already open re-renders in place: no second entrance, same scroll position
    if (sheetTop != null) { const b = sheetRoot.querySelector('.sheet-backdrop'), sh1 = sheetRoot.querySelector('.sheet'); if (b) b.classList.add('still'); if (sh1) sh1.scrollTop = sheetTop; }
    document.body.style.overflow = ui.sheet ? 'hidden' : '';
    if (keepSel) { const n = document.querySelector(keepSel); if (n) n.focus({ preventScroll: true }); }
    // a panel that just opened takes keyboard focus (its first control, usually Close)
    const opened = (sheetTop == null && sheetRoot.querySelector('.sheet')) || (!panelWasOpen && app.querySelector('.sheet-backdrop .sheet'));
    if (opened && !opened.contains(document.activeElement)) { ui.opener = keepSel; const f = opened.querySelector('button, [href], input, select, textarea'); if (f) f.focus({ preventScroll: true }); }
    // and when it closes, focus goes back to whatever opened it
    const anyOpen = sheetRoot.querySelector('.sheet') || app.querySelector('.sheet-backdrop');
    if (!anyOpen && (sheetTop != null || panelWasOpen) && ui.opener) { const n = document.querySelector(ui.opener); if (n) n.focus({ preventScroll: true }); ui.opener = null; }
    const w = state.wallet.credits;
    document.getElementById('wallet-pill').innerHTML = `${chipIco()}<span class="num" data-count="${w}" data-count-key="hdr">${fmtCredits(w)}</span>`;
    document.getElementById('wallet-pill').setAttribute('aria-label', `${fmtCredits(w)} solo credits`);
    const r = Core.rank(state);
    if (ui.lastLevel && r.level > ui.lastLevel) { toast(`Rank up: ${r.name}`, 'win'); Sfx.rankUp(); }
    ui.lastLevel = r.level;
    afterRender();
  }

  // ---------- in-place DOM patching ----------
  // Walks the old and new trees together: same tag → keep the node and fix its attributes and text;
  // anything else is replaced. [data-keep] nodes (WebGL stages, the drawn leader line, the background)
  // are left exactly as they are; [data-keep-style] keeps the inline style that JS writes every frame.
  function morph(root, html) {
    const t = document.createElement('template'); t.innerHTML = html;
    patchKids(root, t.content);
  }
  function patchKids(a, b) {
    const ak = Array.from(a.childNodes), bk = Array.from(b.childNodes);
    for (let i = 0; i < bk.length; i++) {
      const o = ak[i], n = bk[i];
      if (!o) { a.appendChild(n.cloneNode(true)); continue; }
      if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName || (o.nodeType === 1 && (o.id || '') !== (n.id || ''))) { a.replaceChild(n.cloneNode(true), o); continue; }
      if (o.nodeType === 3 || o.nodeType === 8) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; continue; }
      if (o.nodeType !== 1) continue;
      if (o.hasAttribute('data-keep') && n.hasAttribute('data-keep')) continue;
      patchAttrs(o, n);
      if (o.nodeName === 'TEXTAREA') { if (o.defaultValue !== n.defaultValue) o.value = n.defaultValue; continue; }
      patchKids(o, n);
    }
    for (let i = ak.length - 1; i >= bk.length; i--) ak[i].remove();
  }
  function patchAttrs(o, n) {
    const keepStyle = o.hasAttribute('data-keep-style');
    for (const at of Array.from(o.attributes)) if (!n.hasAttribute(at.name) && !(keepStyle && at.name === 'style')) o.removeAttribute(at.name);
    for (const at of Array.from(n.attributes)) {
      if (keepStyle && at.name === 'style') continue;
      if (o.getAttribute(at.name) !== at.value) {
        o.setAttribute(at.name, at.value);
        if (at.name === 'value' && 'value' in o && o.type !== 'file') o.value = at.value;
      }
    }
    if (o.nodeName === 'INPUT') {
      if ((o.type === 'checkbox' || o.type === 'radio')) o.checked = n.hasAttribute('checked');
      if (o.type === 'range' && n.hasAttribute('value') && String(o.value) !== n.getAttribute('value')) o.value = n.getAttribute('value');
    }
  }

  function balancesBlock(extra = '') {
    const b = Core.balances(state);
    const slot = (cls, key, v, label, color) => `<div class="slot ${cls}">${chipstack(v, color)}
      <div class="num" data-count="${v}" data-count-key="${key}">${fmtCredits(v)}</div><div class="label">${label}</div></div>`;
    const simple = state.settings.simple;
    return `<div class="felt"><div class="balances${simple ? ' two' : ''}">
      ${slot('wallet', 'wallet', b.wallet, simple ? 'Credits' : 'Wallet', '#c9ced5')}
      ${slot('stake', 'stake', b.atStake, simple ? 'On the line' : 'In play', '#5a6068')}
      ${simple ? '' : slot('vault', 'vault', b.inVault, 'In the Vault', '#b89b6a')}
    </div>${extra}</div>`;
  }

  function rankBar() {
    const r = Core.rank(state);
    return `<div class="rankbar">
      <div class="top"><span><span class="rank-lvl">Lv ${r.level}</span><span class="rank-name">${esc(r.name)}</span></span>
        <span class="label">${r.next ? `${r.toNext} win${r.toNext === 1 ? '' : 's'} to ${esc(r.next)}` : 'Top rank'}</span></div>
      <div class="xp" role="progressbar" aria-label="Progress to next rank" aria-valuenow="${Math.round(r.progress * 100)}" aria-valuemin="0" aria-valuemax="100"><div data-xp="${Math.round(r.progress * 100)}"></div></div>
    </div>`;
  }

  function betCard(b, opts = {}) {
    const t = now();
    const canCancel = b.status === 'active' && t - b.createdAt <= RULES.COOLING_OFF_MS;
    const proof = b.proofIds.length ? state.proofs.find(p => p.id === b.proofIds[b.proofIds.length - 1]) : null;
    const stampText = { won: 'Kept', lost: 'Lost', locked: 'Lost', cancelled: 'Void' }[b.status];
    const foot = b.status === 'active' ? `
        <button class="primary" data-action="open-prove-bet" data-id="${b.id}">Prove it</button>
        ${canCancel ? `<button class="ghost" data-action="cancel-bet" data-id="${b.id}">Cancel (${fmtDur(RULES.COOLING_OFF_MS - (t - b.createdAt))} left)</button>` : ''}
        ${!canCancel && !b.extended && state.grace.tokens > 0 ? `<button class="ghost" data-action="extend-bet" data-id="${b.id}" title="Spend a grace token">+24h grace</button>` : ''}
        ${b.extended ? '<span class="pill">extended</span>' : ''}`
      : '';
    return `<div class="card bet-card ${b.status}" data-bet="${b.id}">
      <div class="slip-body">
        <div class="top">
          <div><div class="title">${esc(b.title)}</div>${b.why ? `<div class="small muted">${esc(b.why)}</div>` : ''}</div>
          ${amt(b.stake)}
        </div>
        <div class="meta">
          ${b.status === 'active' ? '<span class="pill accent"><span class="status-dot"></span>Live</span>' : ''}
          ${tierPill(b.proofTier)}
          <span>${esc(measureText(b.measure))}</span>
          ${b.status === 'active' ? `<span>· due ${esc(fmtWhen(b.deadline))} · ${countdown(b.deadline)}</span>` : `<span>· ${esc(fmtWhen(b.resolvedAt || b.deadline))}</span>`}
          ${stampText ? `<span class="stamp ${b.status}">${stampText}</span>` : ''}
        </div>
        ${b.status === 'active' && b.proofTier >= 1 ? `<div class="small muted">Proof: a live photo of a random ${esc(Content.challengeCategory(b.title).label.toLowerCase())} challenge, revealed when you tap Prove it.</div>` : ''}
        ${proof && proof.mediaKey ? `<img class="thumb" data-media="${proof.mediaKey}" alt="proof photo">` : ''}
      </div>
      ${foot ? `<div class="slip-foot">${foot}</div>` : ''}
    </div>`;
  }

  // ---------- cinematic intro ----------
  // The Blender film plays INSIDE the home hero, start to finish, untouched. When its last
  // frame lands it simply stays there (that frame is the hero), and only the headline,
  // button and cards fade in around it. No overlay, no swap, so nothing can jump.
  // Testing tools (sample data, time machine) only show with ?dev in the URL
  const DEV = /[?&]dev\b/.test(location.search);
  const HERO_V = 8;
  const intro = { video: null, phase: 'off' }; // off | playing | done
  function playIntro() {
    let seen = false; try { seen = sessionStorage.getItem('vault.intro') === '1'; } catch (e) { /* private mode */ }
    seen = true; // v3.1: the particle figure is the intro now; the vault film is retired
    if (seen || reducedMotion() || ui.tab !== 'league' || needsSetup() || cloud.joinCode) return; // invites go straight to the league
    try { sessionStorage.setItem('vault.intro', '1'); } catch (e) { /* ignore */ }
    window.scrollTo({ top: 0 });
    const big = (screen.width * (devicePixelRatio || 1)) >= 2200 && !(navigator.connection && navigator.connection.saveData);
    const v = document.createElement('video');
    v.className = 'hstill-film'; v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('aria-hidden', 'true');
    v.src = `assets/hero/${big ? 'intro-4k' : 'intro-1080'}.mp4?v=${HERO_V}`;
    intro.video = v; intro.phase = 'playing';
    document.body.classList.add('intro-on');
    const skip = document.createElement('button');
    skip.className = 'intro-skip'; skip.type = 'button'; skip.textContent = 'Skip';
    document.body.appendChild(skip);
    let safety;
    const done = (jump) => {
      if (intro.phase !== 'playing') return; intro.phase = 'done'; clearTimeout(safety);
      if (jump && v.duration) { v.pause(); v.currentTime = v.duration; } // Skip: jump to the final frame
      skip.remove();
      document.body.classList.remove('intro-on'); document.body.classList.add('intro-reveal');
      setTimeout(() => document.body.classList.remove('intro-reveal'), 5000);
    };
    v.addEventListener('ended', () => done(false));
    v.addEventListener('error', () => done(true));
    skip.addEventListener('click', () => done(true));
    safety = setTimeout(() => done(true), 15000); // very slow network: never trap anyone
    // start only once it can play straight through, so every frame is shown
    v.addEventListener('canplaythrough', () => {
      if (intro.phase !== 'playing') return;
      clearTimeout(safety); safety = setTimeout(() => done(true), ((v.duration || 4) + 3) * 1000);
      const p = v.play(); if (p && p.catch) p.catch(() => done(true));
    }, { once: true });
    mountIntro();
  }
  // The hero film sits just below the fixed menu bar; keep its height in a CSS variable
  function setHeaderHeight() {
    const h = document.querySelector('.site-header'); if (!h) return;
    const hdr = h.getBoundingClientRect().height;
    if (!hdr) return;   // the create screen hides it on short phones: keep the real height for the next screen
    const hero = app.querySelector('.hstill');
    const heroTop = hero ? hero.getBoundingClientRect().top + window.scrollY : 0; // where the hero box starts on the page
    document.documentElement.style.setProperty('--hdr', Math.max(0, Math.round(hdr - heroTop)) + 'px');
    document.documentElement.style.setProperty('--hero-extra', Math.max(0, Math.round(-heroTop)) + 'px');
  }
  window.addEventListener('resize', () => setHeaderHeight(), { passive: true });

  // Called after every render: keep the one film element inside whatever hero is on screen
  function mountIntro() {
    const v = intro.video; if (!v) return;
    const box = app.querySelector('.hstill-media');
    if (!box) { if (intro.phase === 'playing') { v.pause(); } return; }
    if (v.parentNode !== box) {
      box.appendChild(v);
      if (intro.phase === 'playing' && v.readyState >= 4) v.play().catch(() => {});
      else if (intro.phase === 'done' && v.duration && !v.ended && v.paused) v.currentTime = v.duration;
    }
  }

  // Home hero: the intro's final frame, so the fade-in is seamless
  // Home hero. With story on, the hero sits sticky in a tall section and the figure is filmed from a
  // new angle at every scroll step while each chapter explains a bit more (js/story.js + js/halo.js);
  // the start button comes at the end. Without it (signed-in pages) it's the single still hero.
  const STORY = [
    { k: 'The campaign', t: 'Start a campaign<br>with your friends.', p: 'Everyone picks the habits they keep putting off: gym, sleep, study, screen time. Send one link and you are in.',
      d: [['Players', '2+'], ['Campaign', 'Up to 1 year'], ['Habits', 'Up to 15']] },
    { k: 'The proof', t: 'Prove it with<br>a live photo.', p: 'Each day you get a random challenge, like holding up three fingers. Two minutes, camera only. Friends can call a proof rigged.',
      d: [['Window', '2 min'], ['Uploads', 'None'], ['Judges', 'Friends']] },
    { k: 'The credits', t: 'Win your day,<br>climb the board.', p: 'Each day you go up against one friend. Finish your habits while they miss theirs and you take their credits: 50 to 200 a habit, by how hard it is. Fewest credits at the end loses.',
      d: [['Per habit', '50–200'], ['Rival', 'New daily'], ['Money', 'None']] },
    { k: 'The forfeit', t: 'Last place<br>does the forfeit.', p: 'Before the campaign starts, your group picks the forfeit. Last place cooks Sunday dinner.', end: true },
  ];
  const BRAND_MARK = `<svg class="vmark" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 2.5 28 9.5v13L16 29.5 4 22.5v-13Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 11.6l8 4.7 8-4.7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 17.6l8 4.7 8-4.7" fill="none" stroke="#ff5a45" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
  const BRAND_LOCKUP = `<span class="hm-icon">${BRAND_MARK}</span><span class="hm-word"><svg class="hm-wm" viewBox="0 0 606 100" fill="currentColor" aria-hidden="true"><g transform="translate(0 0)"><path class="wm-l" d="M0 0H25L50 70L75 0H100L63 100H37Z"/></g><g transform="translate(130 0)"><path class="wm-l" d="M37 0H63L100 100H75L50 30L25 100H0Z"/></g><g transform="translate(260 0)"><path class="wm-l" d="M0 0H24V60Q24 76 40 76H60Q76 76 76 60V0H100V62Q100 100 62 100H38Q0 100 0 62Z"/></g><g transform="translate(390 0)"><path class="wm-l" d="M0 0H24V76H86V100H0Z"/></g><g transform="translate(506 0)"><path class="wm-l" d="M0 0H100V24H62V100H38V24H0Z"/></g></svg></span>`;
  function heroStill(opts) {
    const story = !!(opts && opts.story);
    const solo = (state.settings.profile || {}).mode === 'solo';
    const cta = solo ? 'data-action="hero-solo"' : 'data-action="hero-start"';
    const label = solo ? 'Set my first goal' : 'Start a campaign';
    const codeBit = () => ui.heroCode ? `<form class="halo-code" data-form="cloud-code"><input name="code" maxlength="6" placeholder="Invite code" autocapitalize="characters" autocomplete="off" aria-label="Invite code" required><button type="submit">Join</button></form>`
          : `<button type="button" class="halo-link" data-action="hero-code">Have an invite code?</button>`;
    const act = `<button class="halo-btn" ${cta}>${label}</button>
        ${codeBit()}`;
    // the figure itself is drawn by js/halo.js into .halo-stage (kept alive across re-renders)
    const hero = (inner) => `<section class="hstill halo-hero" aria-label="Vault">
      <div class="halo-stage" aria-hidden="true" data-keep></div>
      <div class="halo-lines" aria-hidden="true"><i class="hl-v"></i><i class="hl-top"></i><i class="hl-mid"></i></div>
      <div class="halo-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <p class="halo-mark" role="img" aria-label="Vault">${BRAND_LOCKUP}</p>
      <div class="halo-copy hs-0">
        <h1 class="halo-title">Bet on yourself.<br>Don’t finish&nbsp;last.</h1>
        ${story ? `<div class="halo-now"><button class="halo-btn" ${cta}>${label}</button><div class="halo-alt">${solo ? '' : codeBit()}<a class="halo-link" href="#/leagues/example">See a live demo</a></div></div>` : ''}
      </div>
      ${inner}
    </section>`;
    if (!story) return hero(`<div class="halo-act">${act}</div>`);
    const n = STORY.length + 1, pad = (i) => String(i).padStart(2, '0');
    const chapters = STORY.map((c, i) => {
      const side = i === 2 ? 'right' : 'left';   // text sits opposite the figure (shots in js/halo.js)
      const lines = c.t.split('<br>').map((l, j) => `<span class="hs-ln" style="--j:${j}"><span>${l}</span></span>`).join('');
      const rows = (c.d || []).map(([a, b], j) => `<div class="hs-row" style="--j:${j}"><dt>${a}</dt><dd>${b}</dd></div>`).join('');
      return `<article class="hs-ch hs-${side}" data-i="${i + 1}">
        <p class="hs-kick"><span>${pad(i + 1)}</span>${c.k}</p>
        <h2 class="hs-title">${lines}</h2>
        <p class="hs-body">${c.p}</p>
        ${rows ? `<dl class="hs-data">${rows}</dl>` : ''}
        ${c.end ? `<div class="hs-act">${act}</div>` : ''}
      </article>`;
    }).join('');
    const rail = Array.from({ length: n }, (_, i) => `<button type="button" data-story-go="${i}" aria-label="Chapter ${i + 1}" style="--k:${i}"><span>${pad(i)}</span></button>`).join('');
    return `<div class="halo-scroll" data-n="${n}" data-ch="0" style="--n:${n}">${hero(`
      <div class="hs-cue" aria-hidden="true"><span>Scroll</span><i></i></div>
      <nav class="hs-rail" aria-label="Story chapters">${rail}<i class="hs-rail-bar"></i></nav>
      ${chapters}`)}</div>`;
  }

  // ---------- setup flow (new users) ----------
  const ob = { step: 0, name: '', goals: [], mode: null, level: null, sex: null };   // order and what each step needs: js/setup.js
  function myIdeas() { const p = state.settings.profile || {}; return Content.suggestionsFor(p.goals || [], p.level || 'steady'); }
  function welcome() {
    ob.step = Setup.at(ob, ob.step);
    const steps = Setup.STEPS.length, dots = Array.from({ length: steps }, (_, i) => `<i class="${i <= ob.step ? 'on' : ''}"></i>`).join('');
    const top = `<div class="ob-top"><div class="ob-dots" aria-hidden="true">${dots}</div>${ob.step ? '<button class="ghost sm" data-action="ob-back">Back</button>' : '<span></span>'}</div>`;
    const opt = (action, value, label, sub, on) => `<button class="ob-opt ${on ? 'on' : ''}" data-action="${action}" data-v="${value}"><strong>${label}</strong>${sub ? `<span>${sub}</span>` : ''}</button>`;
    let body = '';
    if (ob.step === 0) body = `<h1 class="ob-q">What should we call you?</h1>
      <form data-form="ob-name" class="ob-form"><input name="name" maxlength="30" autocomplete="given-name" placeholder="Your first name" value="${esc(ob.name || state.settings.name || '')}" required>
      <button class="primary big-cta" type="submit">Continue</button></form>`;
    else if (ob.step === 1) body = `<h1 class="ob-q">What do you want to get better at?</h1><p class="muted">Pick up to 3, ${esc(ob.name)}.</p>
      <div class="ob-grid">${Content.GOALS.map(g => opt('ob-goal', g.id, g.label, '', ob.goals.includes(g.id))).join('')}</div>
      <button class="primary big-cta" data-action="ob-next" ${ob.goals.length ? '' : 'disabled'}>Continue</button>`;
    else if (ob.step === 2) body = `<h1 class="ob-q">How do you want to play?</h1>
      <div class="ob-list">${opt('ob-mode', 'friends', 'With friends', 'A campaign with my friends.', ob.mode === 'friends')}
        ${opt('ob-mode', 'solo', 'Solo', 'Just me. Put credits on my own goals and keep my streak.', ob.mode === 'solo')}
        ${opt('ob-mode', 'both', 'Both', 'A campaign with friends, plus my own solo goals.', ob.mode === 'both')}</div>`;
    else if (ob.step === 3) body = `<h1 class="ob-q">How hard should it hit?</h1>
      <div class="ob-list">${Content.LEVELS.map(l => opt('ob-level', l.id, l.label, l.sub, ob.level === l.id)).join('')}</div>`;
    else if (ob.step === 4) body = `<h1 class="ob-q">Pick your avatar</h1><p class="muted">It gains a level every day you prove all your habits. Only you see it, and you can switch later.</p>
      ${bodyPick(ob.sex, 'ob-body')}
      <button class="primary big-cta" data-action="ob-next" ${Setup.body(ob.sex) ? '' : 'disabled'}>Continue</button>`;
    else {
      const ideas = Content.suggestionsFor(ob.goals, ob.level).slice(0, Math.min(3, ob.goals.length + 1));
      body = `<h1 class="ob-q">Here's where you start, ${esc(ob.name)}.</h1>
        <div class="ob-plan">${ideas.map((h, i) => `<div class="ob-habit"><span>${esc(h)}</span><span class="chips-tag">daily</span></div>`).join('')}</div>
        <p class="muted small">You can change these anytime. ${ob.mode === 'solo' ? 'Put credits on a goal and prove it before the deadline.' : 'Your campaign splits 10 credits a day across habits like these.'}</p>
        <button class="primary big-cta" data-action="ob-finish">${ob.mode === 'solo' ? 'Set my first goal' : 'Start my campaign'}</button>`;
    }
    const fresh = ob.shown !== ob.step; ob.shown = ob.step; // fade only when arriving at a new question
    return `<section class="ob" aria-live="polite">${top}<div class="ob-body${fresh ? ' ob-in' : ''}">${body}</div>
      <button class="ob-skip" data-action="ob-skip">Skip setup</button></section>`;
  }
  // male or female, with the real figure above the buttons as soon as one is picked (setup step + the avatar page's own question)
  function bodyPick(sex, action) {
    return `<div class="bp"><div class="bp-fig" data-keep aria-hidden="true"><p class="bp-hint">Pick one to see it</p></div>
      <div class="bp-row" role="radiogroup" aria-label="Avatar body">${Setup.BODIES.map(b => `<button type="button" class="bp-opt" role="radio" aria-checked="${sex === b}" data-action="${action}" data-v="${b}">${b === 'male' ? 'Male' : 'Female'}</button>`).join('')}</div></div>`;
  }
  // a pick marks in place (no redraw) and shows that body
  function bodyPicked(sex) {
    app.querySelectorAll('.bp-opt').forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === sex)));
    const go = app.querySelector('[data-action="ob-next"], [data-action="av-pick-go"]'); if (go) go.disabled = false;
    attachPick();
  }
  function attachPick() {
    const fig = app.querySelector('.bp-fig'), sex = Setup.body(needsSetup() ? ob.sex : ui.avPick);
    if (!fig || !sex || !window.Avatar) return;
    fig.classList.add('on'); window.Avatar.attach(fig, { level: 3, sex });
  }
  // Invited friends skip the questions: the invite page asks only what joining needs.
  function needsSetup() { return !!ui.setupOpen && !cloud.joinCode; }
  function finishSetup(skip) {
    state.settings.onboarded = true; ui.setupOpen = false;
    if (skip && ui.prevProfile) { state.settings.profile = ui.prevProfile; }   // v3.43: skipping a redo keeps the old answers
    else if (skip) state.settings.setupSkipped = true;
    ui.prevProfile = null;
    if (Setup.body(ob.sex) && (!skip || !avSex())) setAvSex(ob.sex);
    if (!skip) {
      state.settings.profile = { goals: ob.goals.slice(), mode: ob.mode || 'friends', level: ob.level || 'steady' };
      if (ob.name) state.settings.name = ob.name;
    }
    Storage.save(state);
    ui.lgMode = null; cloud.current = null;
    // first time through: straight into the demo league and its walkthrough
    setTab('league');
    window.scrollTo({ top: 0 });
    playIntro(); // the cinematic reveal, straight after the setup questions
  }

  // ---------- views ----------
  // Solo = a data poster around a contour-line hourglass (js/glass.js) whose sand shows the real time left on a bet.
  function soloBetCol(b, i) {
    const t = now();
    const canCancel = t - b.createdAt <= RULES.COOLING_OFF_MS;
    return `<section class="sl-bet${i === (ui.slFocus || 0) ? ' on' : ''}" data-sl="${i}">
      <p class="stg-k"><span>0${i + 1}</span><span>// Live photo</span></p>
      <h2>${esc(b.title)}</h2>
      <p class="sl-stake">${amt(b.stake, true)}<span>on the line</span></p>
      <p class="stg-note">Due ${esc(fmtWhen(b.deadline))} · ${countdown(b.deadline)}</p>
      <div class="stg-btns"><button type="button" class="sl-prove" data-action="open-prove-bet" data-id="${b.id}">Prove it</button>
        ${canCancel ? `<button type="button" data-action="cancel-bet" data-id="${b.id}">Cancel · ${fmtDur(RULES.COOLING_OFF_MS - (t - b.createdAt))}</button>` : ''}
        ${!canCancel && !b.extended && state.grace.tokens > 0 ? `<button type="button" data-action="extend-bet" data-id="${b.id}" title="Spend a grace token">+24h grace</button>` : ''}</div>
    </section>`;
  }
  function today() {
    const t = now();
    const active = state.bets.filter(b => b.status === 'active').sort((a, b) => a.deadline - b.deadline);
    const st = Core.stats(state), bal = Core.balances(state), r = Core.rank(state);
    const pct = Math.round(r.progress * 100);
    const name = state.settings.name;
    const h = new Date(t).getHours();
    const greet = (h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening') + (name ? ', ' + esc(name) : '');
    const d = new Date(t);
    const stamp = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
    if ((ui.slFocus || 0) >= active.length) ui.slFocus = 0;
    const next = active[0];
    const shown = active.slice(0, 4);
    const tokens = `<span class="sl-tokens" title="Earn one every 3 wins in a row. Spend one to give a goal 24h more.">${Array.from({ length: RULES.GRACE_MAX }, (_, i) => `<i class="${i < state.grace.tokens ? 'on' : ''}"></i>`).join('')}</span>`;
    const ideas = myIdeas().length && state.settings.profile && (state.settings.profile.goals || []).length ? myIdeas().slice(0, 3) : [];
    const row = active.length
      ? shown.map(soloBetCol).join('') + `<section class="sl-new"><p class="stg-k"><span>+</span><span>${active.length > 4 ? `${active.length - 4} more live` : '// new'}</span></p>
          <h2>${active.length > 4 ? 'All goals' : 'New goal'}</h2><p class="stg-note">Small enough to do on a bad day. Clear enough to prove.</p>
          <div class="stg-btns"><button type="button" data-action="nav" data-tab="bets">${active.length > 4 ? 'See all' : 'New goal'}</button></div></section>`
      : `<section class="sl-new sl-wide"><p class="stg-k"><span>01</span><span>// start</span></p><h2>${state.bets.length ? 'Nothing live' : 'Set your first goal'}</h2>
          <p class="stg-note">Put credits on something you'll do. Prove it before the deadline to keep them.</p>
          <div class="stg-btns"><button type="button" class="sl-prove" data-action="nav" data-tab="bets">New goal</button></div></section>
        ${ideas.length ? `<section class="sl-new sl-wide"><p class="stg-k"><span>02</span><span>// from your setup</span></p><h2>Ideas</h2>
          <div class="stg-btns">${ideas.map(g => `<button type="button" data-action="solo-idea" data-g="${esc(g)}">${esc(g)}</button>`).join('')}</div></section>` : ''}
        <section class="sl-new"><p class="stg-k"><span>0${ideas.length ? 3 : 2}</span><span>// today</span></p><h2>Prompt</h2><p class="stg-note">${esc(todaysPrompt())}</p></section>`;
    return `<div class="stg sl${active.length ? ' has-live' : ''}">
      <div class="stg-stage" data-keep aria-hidden="true"></div>
      ${awayCard()}
      <div class="stg-top"><span>${stamp}</span><span>VAULT_SOLO_V3</span><span class="stg-hide-s">&lt;${next ? 'CLOCK RUNNING' : 'NO CLOCK'}&gt;</span><span class="stg-hide-s">${active.length} LIVE // ${state.bets.length} TOTAL</span></div>
      <div class="stg-mid">
        <div class="sl-read">
          <p class="sl-greet">${greet}</p>
          <p class="sl-big"><span class="num" data-count="${bal.wallet}" data-count-key="wallet">${fmtCredits(bal.wallet)}</span><span>credits</span></p>
          <p class="stg-note sl-free">Free play credits. Put some on a goal: prove it to keep them, miss it and they're gone.</p>
          ${!state.bets.length ? '' : `<dl class="sl-dl">
            <div><dt>On the line</dt><dd>${fmtCredits(bal.atStake)}</dd></div>
            <div><dt>Next deadline</dt><dd>${next ? countdown(next.deadline) : '—'}</dd></div>
            <div><dt>Win rate</dt><dd>${st.winRate == null ? '—' : st.winRate + '%'}</dd></div>
            <div><dt>Streak</dt><dd>${st.streak}</dd></div>
            <div><dt>Kept</dt><dd>${fmtCredits(st.saved)}</dd></div>
            <div><dt>Grace</dt><dd>${tokens}</dd></div>
          </dl><p class="stg-note sl-grace">Grace: one token gives a goal 24h more. Earn one every 3 wins in a row.</p>`}
          <div class="sl-rank"><p><span>${esc(r.name)} · Lv ${r.level}</span><span>${r.next ? `${r.toNext} to ${esc(r.next)}` : 'Top'}</span></p>
            <div class="xp" role="progressbar" aria-label="Progress to next rank" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div data-xp="${pct}"></div></div></div>
        </div>
        <div class="stg-frame" data-keep></div>
        <div class="stg-side">
          <p class="stg-desc">Put credits on a goal. The sand is the time you have left. Prove it before it runs out.</p>
          <h1 class="stg-title">Solo</h1>
        </div>
      </div>
      ${state.wallet.credits < 5 && !active.length ? `<div class="sl-refill"><span>Out of credits. They're free, so start fresh.</span><button type="button" data-action="refill">Refill to 100</button></div>` : ''}
      <div class="stg-row sl-row">${row}</div>
    </div>`;
  }
  // v3.42: goals missed while the app was closed, said once, with a way back in
  function awayCard() {
    const list = (ui.away || []).filter(Boolean); if (!list.length) return '';
    const lost = list.reduce((n, b) => n + (b.stake || 0), 0), b0 = list[0];
    return `<section class="sl-away" role="status"><p class="stg-k"><span>!</span><span>// while you were away</span></p>
      <h2>${list.length === 1 ? `Missed: ${esc(b0.title)}` : `${list.length} goals missed`}</h2>
      <p class="stg-note">${fmtCredits(lost)} credits lost. It happens. Pick it back up, or make it smaller so it fits a bad day.</p>
      <div class="stg-btns"><button type="button" class="sl-prove" data-action="solo-idea" data-g="${esc(b0.title)}">Set it again</button>
        <button type="button" data-action="dismiss-away">Got it</button></div></section>`;
  }

  function clearPrefill() { ui.prefillBet = null; }
  function soloTop(tag, right) {
    const d = new Date(now());
    const stamp = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
    return `<div class="stg-top"><span>${stamp}</span><span>${tag}</span><span class="stg-hide-s">${right[0]}</span><span class="stg-hide-s">${right[1]}</span></div>`;
  }
  function prove() {
    const due = dueItems();
    const rows = due.length ? `<ol class="pv-list">${due.map(({ kind, item }, i) => `<li><button type="button" class="pv-row" data-gl="${i}" data-action="${kind === 'prove-bet' ? 'open-prove-bet' : 'open-prove-redemption'}" data-id="${item.id}">
          <span class="pv-n">0${i + 1}</span>
          <span class="pv-main"><span class="pv-t">${esc(item.title)}</span><span class="pv-s">${kind === 'prove-bet' ? 'Goal' : 'Earn back'} · ${countdown(item.deadline)}</span></span>
          ${kind === 'prove-bet' ? amt(item.stake, true) : ''}<span class="pv-go" aria-hidden="true">Prove ›</span></button></li>`).join('')}</ol>`
      : `<div class="pv-empty"><h2>All clear</h2><p class="stg-note">Nothing due right now. Put something in play.</p>
          <div class="stg-btns"><button type="button" class="sl-prove" data-action="nav" data-tab="bets">New goal</button></div></div>`;
    return `<div class="stg sl pv">
      <div class="stg-stage" data-keep aria-hidden="true"></div>
      ${soloTop('VAULT_PROVE_V3', [due.length ? '&lt;PICK ONE&gt;' : '&lt;ALL CLEAR&gt;', `${due.length} DUE`])}
      <div class="stg-mid">
        <div class="pv-col">${rows}</div>
        <div class="stg-frame" data-keep></div>
        <div class="stg-side">
          <p class="stg-desc">Pick one. A live photo challenge opens, you have two minutes to take it. The sand is the time left.</p>
          <h1 class="stg-title">Prove it</h1>
        </div>
      </div>
    </div>`;
  }

  // Place-a-bet page (v3.27.1): no centrepiece animation, no casino feel. A calm numbered form in the
  // middle, a live summary of what you're committing to on the left, the title on the right.
  function bets() {
    const t = now();
    const filters = [['active', 'Live'], ['won', 'Kept'], ['lost', 'Missed'], ['all', 'All']];
    const list = state.bets.filter(b => ui.betFilter === 'all' || b.status === ui.betFilter || (ui.betFilter === 'lost' && b.status === 'locked')).sort((a, b) => (b.createdAt - a.createdAt));
    const dl = ui.deadlinePick === 'custom' ? (ui.customDeadline || t + 24 * HOUR) : quickDeadline(ui.deadlinePick);
    const bal = Core.balances(state);
    const defaultTier = 1;
    const status = (b) => ({ active: 'Live', won: 'Kept', lost: 'Missed', locked: 'Missed', cancelled: 'Void' }[b.status] || b.status);
    const hist = list.slice(0, 12).map((b, i) => `<section class="sl-bet sb-h ${b.status}">
        <p class="stg-k"><span>${String(i + 1).padStart(2, '0')}</span><span>// ${status(b)}</span></p>
        <h2>${esc(b.title)}</h2>
        <p class="sl-stake">${amt(b.stake, true)}<span>${b.status === 'active' ? countdown(b.deadline) : esc(fmtWhen(b.resolvedAt || b.deadline))}</span></p>
        ${b.status === 'active' ? `<div class="stg-btns"><button type="button" class="sl-prove" data-action="open-prove-bet" data-id="${b.id}">Prove it</button></div>` : ''}
      </section>`).join('');
    return `<div class="stg sb">
      ${soloTop('VAULT_NEW_GOAL_V3', [`${fmtCredits(bal.wallet)} CREDITS`, `${fmtCredits(bal.atStake)} ON THE LINE`])}
      <div class="stg-mid">
        <aside class="sb-sum" aria-label="Summary">
          <p class="sb-l">Your commitment</p>
          <p class="sb-sum-t" data-sum="title">${esc(ui.prefillBet || '') || '—'}</p>
          <dl class="sl-dl">
            <div><dt>Credits</dt><dd data-sum="stake">10</dd></div>
            <div><dt>Proof</dt><dd data-sum="proof">Live photo</dd></div>
            <div><dt>Due</dt><dd>${esc(fmtWhen(dl))}</dd></div>
            <div><dt>Time to do it</dt><dd>${countdown(dl)}</dd></div>
          </dl>
          <p class="stg-note">Prove it before the deadline and the credits come back. Miss it and they're gone. Play credits only.</p>
        </aside>
        <form data-form="bet" class="sb-form">
          <div class="sb-f"><span class="sb-l">01 // What will you do?</span>
            <input name="title" required maxlength="120" placeholder="e.g. Run 5 km" autocomplete="off" value="${esc(ui.prefillBet || '')}" aria-label="What will you do?">
            <div class="sb-tags">${Content.TEMPLATES.map((tpl, i) => `<button type="button" data-action="template" data-i="${i}">${esc(tpl.label)}</button>`).join('')}</div></div>
          <div class="sb-f"><span class="sb-l">02 // How you'll prove it</span>
            <input type="hidden" name="proofTier" value="1"><p class="sb-fixed">Live photo with a surprise challenge · up to ${RULES.MAX_STAKE_BY_TIER[1]} credits</p></div>
          <div class="sb-f stake-picker"><label for="bet-stake" class="sb-l">03 // Credits on it <span class="hint" id="stake-hint">up to ${RULES.MAX_STAKE_BY_TIER[defaultTier]} credits</span></label>
            <div class="sb-stake"><div class="stake-input-wrap">${chipIco()}<input id="bet-stake" name="stake" type="number" min="1" step="1" required value="10" inputmode="numeric"></div>
              ${[5, 10, 25].map(v => `<button type="button" data-action="add-chip" data-v="${v}" aria-label="Add ${v} credits">+${v}</button>`).join('')}
              <button type="button" class="stg-link" data-action="clear-chips">Clear</button></div></div>
          <div class="sb-f"><span class="sb-l">04 // Deadline</span>
            <div class="sb-tags">${[['tonight', 'Tonight 11:59'], ['1h', '+1 hour'], ['24h', '+24 hours'], ['3d', '+3 days'], ['7d', '+1 week'], ['custom', 'Custom']].map(([k, l]) =>
              `<button type="button" class="${ui.deadlinePick === k ? 'active' : ''}" data-action="deadline-pick" data-k="${k}">${l}</button>`).join('')}</div>
            <input type="datetime-local" name="deadline" value="${toLocalInput(dl)}" ${ui.deadlinePick === 'custom' ? '' : 'readonly'} aria-label="Deadline"></div>
          <details class="sb-more"><summary>More: how it's measured, and why</summary>
            <div class="sb-f">
              <select name="measureKind" aria-label="Measured as"><option value="binary">Did it / didn't</option><option value="quantity">A quantity</option><option value="duration">A duration</option></select>
              <div class="sb-two"><input name="measureAmount" type="number" min="0.1" step="any" placeholder="Amount, e.g. 5" aria-label="Amount"><input name="measureUnit" placeholder="km / pages / minutes" aria-label="Unit"></div>
              <input name="why" maxlength="200" placeholder="Why it matters (shown on hard days)" aria-label="Why it matters"></div></details>
          <p class="sb-line" data-sum="line">10 credits · ${esc(ui.prefillBet || 'your goal')} · live photo</p><div class="sb-go"><button class="sl-prove" type="submit">Commit</button><span class="stg-note">You can cancel within 10 minutes.</span></div>
        </form>
        <div class="stg-side">
          <p class="stg-desc">Small enough to do on a bad day. Clear enough to prove.</p>
          <h1 class="stg-title">New goal</h1>
        </div>
      </div>
      <div class="sb-hist">
        <div class="sb-hhead"><h2>Your goals</h2><div class="sb-tags">${filters.map(([f, l]) => `<button type="button" class="${ui.betFilter === f ? 'active' : ''}" data-action="bet-filter" data-f="${f}">${l}</button>`).join('')}</div></div>
        ${list.length ? `<div class="stg-row sl-row">${hist}</div>` : `<p class="stg-note">Nothing here yet.</p>`}
      </div>
    </div>`;
  }
  // keep the summary in step with the form while typing
  // v3.42: one sync for typing and for taps (templates, +5/+10/+25, Clear, deadline chips)
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('form[data-form="bet"]')) setTimeout(() => { const f = app.querySelector('form[data-form="bet"]'); if (f) f.dispatchEvent(new Event('input', { bubbles: true })); }, 0); });
  document.addEventListener('input', (e) => {
    const f = e.target.closest && e.target.closest('form[data-form="bet"]'); if (!f) return;
    const set = (k, v) => { const el = app.querySelector(`[data-sum="${k}"]`); if (el) el.textContent = v; };
    set('title', f.elements.title.value.trim() || '—');
    set('stake', f.elements.stake.value || '0');
    set('proof', 'Live photo');
    set('line', `${f.elements.stake.value || 0} credits · ${f.elements.title.value.trim() || 'your goal'} · live photo`);
  });

  // ---------- install / phone setup ----------
  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if (ui.tab === 'settings') render(); });
  window.addEventListener('appinstalled', () => { installPrompt = null; toast('Vault installed. Long-press its icon for "Prove it now".', 'win'); });
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = () => (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const appUrl = () => location.origin + location.pathname;

  // ---------- v3.54 last-call alerts (9 PM campaign time, sent by supabase/functions/last-call) ----------
  const pushOK = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  let alertState = null, alertBusy = false;
  const u8 = (b64) => { const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4)); return Uint8Array.from(s, c => c.charCodeAt(0)); };
  async function alertCheck() {
    let st;
    if (!pushOK()) st = isIOS() && !isStandalone() ? 'install' : 'unsupported';
    else if (!(window.Cloud && Cloud.available() && Cloud.me())) st = 'account';
    else if (Notification.permission === 'denied') st = 'blocked';
    else {
      try { const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && await reg.pushManager.getSubscription(); st = sub ? 'on' : 'off'; }
      catch (e) { st = 'off'; }
    }
    if (st !== alertState) { alertState = st; if (ui.tab === 'settings') { ui.noStagger = true; render(); } }
  }
  function alertBit() {
    const st = alertState || 'off';
    const note = {
      on: 'On. At 9 PM campaign time you get one alert per campaign if habits are still open.',
      off: 'One alert at 9 PM campaign time, only when habits are still open.',
      install: 'On iPhone, add Vault to your Home Screen first (Show me how), then turn this on from there.',
      unsupported: 'This browser can\'t show alerts. Try Chrome, or Vault on your Home Screen.',
      account: 'Join or start a campaign first, then turn this on.',
      blocked: 'Alerts are blocked for Vault. Allow them in your phone or browser settings, then come back.'
    }[st];
    const can = st === 'on' || st === 'off';
    return `<label class="stg-sw stg-alert"><input type="checkbox" data-action="alert-toggle" ${st === 'on' ? 'checked' : ''} ${can && !alertBusy ? '' : 'disabled'}><span class="stg-sw-t" aria-hidden="true"></span><span class="stg-sw-l">9 PM last call</span></label>
          <p class="stg-note">${note}</p>${st === 'on' ? '<button type="button" class="stg-link" data-action="alert-test">Send me a test</button>' : ''}`;
  }
  async function alertSet(on) {
    if (alertBusy) return;
    // ask first, straight from the tap (iPhone only allows the prompt from a tap)
    const perm = on ? Notification.requestPermission() : null;
    alertBusy = true;
    try {
      const reg = await navigator.serviceWorker.ready;
      if (on) {
        if (await perm !== 'granted') { alertBusy = false; alertState = null; await alertCheck(); return; }
        const key = await Cloud.pushKey();
        let sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(key) });
        await Cloud.pushSave(sub);
        toast('Alerts on. You get a last call at 9 PM if habits are still open.', 'win'); stgLog('ALERTS_ON');
      } else {
        const sub = await reg.pushManager.getSubscription();
        if (sub) { await Cloud.pushRemove(sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
        toast('Alerts off.'); stgLog('ALERTS_OFF');
      }
    } catch (e) { console.warn(e); toast(plainErr(e, 'Could not change alerts. Try again.')); }
    alertBusy = false; alertState = null; await alertCheck();
    if (ui.tab === 'settings') { ui.noStagger = true; render(); }
  }

  function phoneCard() {
    const proveUrl = appUrl() + '#prove';
    const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
    const ios = isIOS();
    return `<details class="card phone-card" id="phone">
      <summary><h2 class="mb0">Put Vault on your phone</h2><span class="small muted">Two taps, then it opens like an app.</span></summary>
      ${local ? `<p class="small" style="color:var(--partial)">You're on a local preview. Open the live site on your phone to set this up.</p>` : ''}
      <div class="ph-easy">${!matchMedia('(pointer: coarse)').matches ? `<p><strong>On your phone</strong></p><p class="small">Open <strong>${esc(appUrl())}</strong> on your phone, then follow the steps it shows there (iPhone: Share → Add to Home Screen).</p>` : ios
        ? `<p><strong>On iPhone</strong></p><ol class="steps"><li>Open this page in <strong>Safari</strong>.</li><li>Tap the <strong>Share</strong> button (the square with an arrow, at the bottom).</li><li>Scroll down and tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li></ol>`
        : `<p><strong>On Android</strong></p><ol class="steps"><li>Open this page in <strong>Chrome</strong>.</li><li>Tap the menu <strong>⋮</strong> → <strong>Install app</strong> (or <strong>Add to Home screen</strong>).</li></ol>`}</div>
      <p class="small mt"><strong>Extra (optional):</strong> a one-tap button that opens the camera for whatever is due.</p>
      <label>Quick prove link <span class="hint">opens straight to the camera for whatever is due</span>
        <div class="row" style="flex-wrap:nowrap"><input readonly value="${esc(proveUrl)}" id="prove-url"><button type="button" data-action="copy-prove-url">Copy</button></div></label>
      ${installPrompt ? `<button class="primary big-cta mt" data-action="install">Install Vault</button>` : ''}
      <div class="setup-tabs mt">
        <details ${ios ? 'open' : ''}><summary><strong>iPhone</strong></summary>
          <p class="small mt"><strong>Extra: lock screen button</strong> (iOS 18+)</p>
          <ol class="steps small">
            <li>Tap <strong>Copy</strong> above.</li>
            <li>Open the <strong>Shortcuts</strong> app → <strong>+</strong> → add the action <strong>Open URLs</strong> → paste the link. Name it <strong>Prove it</strong>.</li>
            <li>Lock your phone, then long-press the lock screen → <strong>Customize</strong> → <strong>Lock Screen</strong>.</li>
            <li>Tap the flashlight or camera button at the bottom → remove it → <strong>+</strong> → <strong>Shortcut</strong> → <strong>Prove it</strong>.</li>
          </ol>
          <p class="small mt"><strong>Home screen icon:</strong> in the shortcut's menu, tap <strong>Add to Home Screen</strong>.</p>
          <p class="small muted">Good to know: your campaigns are saved online and show up everywhere. Solo goals live on the device, so pick either Safari or the home screen icon for Solo and stick with it.</p>
        </details>
        <details ${ios ? '' : 'open'}><summary><strong>Android</strong></summary>
          <ol class="steps small mt">
            <li>Open this site in <strong>Chrome</strong> → menu <strong>⋮</strong> → <strong>Install app</strong> (or tap Install above).</li>
            <li>Long-press the Vault icon → drag <strong>Prove it now</strong> onto your home screen for a one-tap button.</li>
          </ol>
        </details>
      </div>
      ${isStandalone() ? '<p class="small mb0 mt" style="color:var(--done)">✓ Running as an installed app.</p>' : ''}
    </details>`;
  }

  // Settings = a data poster around an exploded combination lock (js/lock.js). Each section is tied to one part.
  const STG_PARTS = { profile: 'dial', sound: 'tumblers', phone: 'spindle', backup: 'housing', danger: 'bolts', about: 'cam' };
  function stgLog(msg) { (ui.stgEv = ui.stgEv || []).push({ t: new Date(), msg }); if (ui.stgEv.length > 6) ui.stgEv.shift(); }
  function stgLines() {
    const n = state.bets.length, nm = (state.settings.name || '').trim();
    const ver = ((document.querySelector('script[src*="js/app.js"]') || {}).src || '').match(/v=([\d.]+)/);
    const base = [`VERSION // ${ver ? ver[1] : '—'}`, `PROFILE // ${nm ? esc(nm) : 'NO NAME'}`,
      `SOUND // ${state.settings.sound !== false ? 'ON' : 'OFF'}`, `SOLO_GOALS // ${n} ON DEVICE`, 'CAMPAIGNS // SAVED ONLINE'];
    const ev = (ui.stgEv || []).map(e => `${String(e.t.getHours()).padStart(2, '0')}:${String(e.t.getMinutes()).padStart(2, '0')} ${esc(e.msg)}`);
    return base.concat(ev);
  }
  function settings() {
    const off = state.settings.clockOffset || 0;
    const d = new Date(now());
    const stamp = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
    const soundOn = state.settings.sound !== false, nb = state.bets.length;
    const dev = DEV ? `<div class="card"><h2>Try it <span class="pill">dev</span></h2>
          <p class="small muted">Adds an active bet, a won bet, a locked entry with 2 chances left, and a redeemed entry.</p>
          <button data-action="sample">Load sample data</button></div>
        <div class="card"><h2>Time machine <span class="pill">testing</span></h2>
          <p class="small muted">Jump the app's clock forward to watch deadlines pass. Current offset: <strong>${off ? '+' + fmtDur(off) : 'none'}</strong>.</p>
          <div class="quick">${[[HOUR, '+1 hour'], [6 * HOUR, '+6 hours'], [DAY, '+1 day'], [7 * DAY, '+1 week'], [31 * DAY, '+31 days']].map(([ms, l]) => `<button class="sm" data-action="time" data-ms="${ms}">${l}</button>`).join('')}
            <button class="sm ghost" data-action="time" data-ms="0" ${off ? '' : 'disabled'}>Reset clock</button></div></div>` : '';
    if (alertState === null) Promise.resolve().then(alertCheck);
    // phones: six closed rows with what's set on the right; tap one to open it, which closes the last (v3.62)
    const now1 = { profile: state.settings.name ? esc(state.settings.name) : 'No name yet', sound: soundOn ? 'On' : 'Off', phone: alertState === 'on' ? 'Alerts on' : '', backup: plural(nb, 'goal'), about: '', danger: '' };
    const sec = (i, key, title, body) => { const open = ui.stgOpen === key; return PHONE.matches ? `<section class="stg-sec sa${open ? ' open' : ''}" data-part="${STG_PARTS[key]}" data-sec="${key}">
        <h2><button type="button" class="sa-h" id="sa-h-${key}" data-action="stg-fold" data-k="${key}" aria-expanded="${open}" aria-controls="sa-w-${key}"><span class="sa-n" aria-hidden="true">0${i}</span><span class="sa-t">${title}</span><span class="sa-b">${now1[key]}</span><i class="sa-c" aria-hidden="true"></i></button></h2>
        <div class="sa-w" id="sa-w-${key}" role="region" aria-labelledby="sa-h-${key}"${open ? '' : ' inert'}><div class="sa-i"><div class="sa-p">${body}</div></div></div></section>` : `<section class="stg-sec" data-part="${STG_PARTS[key]}" data-sec="${key}">
        <p class="stg-k"><span>0${i}</span><span aria-hidden="true">// ${STG_PARTS[key]}</span></p><h2>${title}</h2>${body}</section>`; };
    return `<div class="stg st">
      <div class="stg-stage" data-keep aria-hidden="true"></div>
      <div class="stg-top"><span>${stamp}</span><span>VAULT_SETTINGS_V3</span><span class="stg-hide-s">&lt;LOCK // EXPLODED VIEW&gt;</span><span class="stg-hide-s">${state.settings.name ? esc(state.settings.name) : 'NO NAME YET'}</span></div>
      <div class="stg-mid">
        <ol class="stg-log" aria-label="Activity">${stgLines().map(l => `<li>${l}</li>`).join('')}</ol>
        <div class="stg-frame" data-keep></div>
        <div class="stg-side">
          <p class="stg-desc">The controls behind the door. Your name, sound, phone shortcut and backups live here. Nothing on this page changes your campaigns.</p>
          <h1 class="stg-title">Settings</h1>
        </div>
      </div>
      <div class="stg-row">
        ${sec(1, 'profile', 'Profile', `<label class="stg-l" for="stg-name">Your name</label><form data-form="settings" class="stg-f"><input id="stg-name" name="name" maxlength="30" autocapitalize="words" enterkeyhint="done" value="${esc(state.settings.name)}" placeholder="Your name"><button type="submit">Save</button></form>
          <button type="button" class="stg-link" data-action="redo-setup">New habit ideas (redo setup)</button>`)}
        ${sec(2, 'sound', 'Sound', `<label class="stg-sw"><input type="checkbox" data-action="sound-toggle" ${soundOn ? 'checked' : ''}><span class="stg-sw-t" aria-hidden="true"></span><span class="stg-sw-l">${soundOn ? 'On' : 'Off'}</span></label>
          <p class="stg-note">Quiet chimes, only after you tap</p>`)}
        ${sec(3, 'phone', 'Phone', `<input type="hidden" id="prove-url" value="${esc(appUrl() + '#prove')}">
          <p class="stg-note">Put Vault on your home screen, like an app.</p>
          ${installPrompt ? `<button type="button" data-action="install">Install Vault</button>` : ''}
          <button type="button" data-action="stg-phone">${ui.phoneOpen ? 'Hide the steps' : 'Show me how'}</button>
          ${alertBit()}`)}
        ${sec(4, 'backup', 'Backup', `<p class="stg-note">${nb} solo goal${nb === 1 ? '' : 's'} on this device</p>
          <div class="stg-btns"><button type="button" data-action="export">Download</button><button type="button" data-action="import">Restore</button></div>
          <input type="file" id="import-file" accept="application/json,.json" class="hidden">`)}
        ${sec(5, 'about', 'About', `<p class="stg-note">Play credits only. Open source (MIT). Photos: Victor Freitas, Fernando Hernandez / Unsplash.</p>`)}
        ${sec(6, 'danger', 'Danger zone', `<p class="stg-note">Deletes solo goals, settings and photos on this device. Campaigns stay.</p>
          <button type="button" class="stg-danger" data-action="reset">Delete all data</button>`)}
      </div>
    </div>
    ${ui.phoneOpen || DEV ? `<div class="stack stg-more">${ui.phoneOpen ? phoneCard().replace('id="prove-url"', 'id="prove-url-2"') : ''}
      ${dev}</div>` : ''}`;
  }

  // ---------- League (demo) ----------
  // Rules live in js/league.js. This demo keeps its own storage key and never touches credits.
  const LKEY = 'vault.league.demo.v1';
  let lg = (() => { try { return JSON.parse(localStorage.getItem(LKEY)) || null; } catch (e) { return null; } })();
  function saveLeague() { try { if (lg) localStorage.setItem(LKEY, JSON.stringify(lg)); else localStorage.removeItem(LKEY); } catch (e) { /* private mode */ } }
  function ava(m, big) { return `<span class="ava${big ? ' big' : ''}" style="--ava:${m.color}" aria-hidden="true">${esc(m.name[0])}</span>`; }
  function habitTitle(mid, hid) { const m = League.member(lg, mid); const h = m && m.habits.find(x => x.id === hid); return h ? h.title : ''; }
  const nm = (mid) => mid === 'you' ? 'You' : esc(League.member(lg, mid).name);

  function demoLeague() {
    const you = League.member(lg, 'you');
    const wk = Math.min(lg.weeks - 1, League.weekOf(lg.day));
    const mu = League.matchup(lg, wk, 'you');
    const opp = League.member(lg, mu.opp);
    const diff = mu.mine - mu.theirs;
    const table = League.standings(lg);
    const tierLabel = League.PUNISHMENTS[lg.tier].label;
    return `<div class="page-head"><div><h1>${esc(lg.name)}</h1>
        <p class="muted">${lg.finished ? 'Season over' : `Week ${wk + 1} of ${lg.weeks} · Day ${lg.day % 7 + 1} of 7`} · ${tierLabel} punishments</p></div>
        <button class="ghost sm" data-action="lg-mode" data-m="">‹ Real campaigns</button></div>
      ${lg.finished ? finaleCard(table) : ''}
      <div class="felt matchup">
        <div class="eyebrow" style="color:var(--gold-hi)">Week ${wk + 1} matchup${lg.finished ? ' · final' : ''}</div>
        <div class="vs">
          <div class="side">${ava(you, true)}<div class="who">You</div><div class="num" data-count="${mu.mine}" data-count-key="mu-you">${mu.mine}</div></div>
          <div class="vs-mid">VS</div>
          <div class="side">${ava(opp, true)}<div class="who">${esc(opp.name)}</div><div class="num" data-count="${mu.theirs}" data-count-key="mu-opp">${mu.theirs}</div></div>
        </div>
        <div class="mu-status">${diff > 0 ? `You're up by ${diff}` : diff < 0 ? `${esc(opp.name)} is up by ${-diff}` : 'Dead even'}</div>
      </div>
      ${lg.finished ? '' : `<div class="card mt">
        <div class="row spread"><h3 class="mb0">Your habits today</h3><span class="small muted">prove it to keep your credits</span></div>
        <div class="lg-habits">${you.habits.map(h => {
          const done = lg.log.find(e => e.day === lg.day && e.member === 'you' && e.habit === h.id && (e.kind === 'proof' || e.kind === 'fake'));
          const streak = League.streakBefore(lg, 'you', h.id, lg.day);
          return `<div class="lg-habit"><span class="t">${esc(h.title)}${streak ? ` <span class="streak-chip" title="${streak}-day streak">${streak}-day streak</span>` : ''}</span>
            ${done ? `<span class="pill done">✓ +${done.points}</span>` : `<button class="primary sm" data-action="lg-prove" data-id="${h.id}">Prove it</button>`}</div>`;
        }).join('')}</div>
        <div class="sim-row">
          <button data-action="lg-end-day">End day ▸</button>
          <button class="ghost" data-action="lg-sim" data-n="week">Sim a week</button>
          <button class="ghost" data-action="lg-sim" data-n="season">Sim the season</button>
        </div>
        <p class="hint mb0">Demo: your friends are bots. In the real app, Prove it opens the live challenge camera and days end on their own. Sim buttons auto-play you about 75% of the time.</p>
      </div>`}

      <div class="section-title"><h2>Standings</h2><span class="small muted">fewest credits does it</span></div>
      <div class="card ledger-card"><table class="ledger standings">
        <thead><tr><th>#</th><th>Player</th><th>W–L${table.some(r => r.t) ? '–T' : ''}</th><th class="n">Pts</th></tr></thead>
        <tbody>${table.map((r, i) => `<tr class="${r.id === 'you' ? 'me' : ''} ${i === table.length - 1 ? 'zone' : ''}">
          <td class="rk${i === 0 ? ' first' : i === table.length - 1 ? ' last' : ''}">${i === 0 ? '1st' : i === table.length - 1 ? 'Last' : i + 1}</td>
          <td><span class="who-cell">${ava(League.member(lg, r.id))}${r.id === 'you' ? 'You' : esc(r.name)}</span></td>
          <td>${r.w}–${r.l}${table.some(x => x.t) ? '–' + r.t : ''}</td><td class="n">${r.pts}</td></tr>`).join('')}</tbody>
      </table></div>

      <div class="section-title"><h2>Group feed</h2><span class="small muted">call sus on shady proofs</span></div>
      <div class="card feed">${feedHtml()}</div>

      <details class="card mt punish-list"><summary><strong>Punishment list</strong> · ${tierLabel}</summary>
        <ul class="small">${League.pool(lg).map(p => `<li>${esc(p)}</li>`).join('')}</ul>
        <form data-form="lg-custom" class="mt">
          <label>Suggest your own <span class="hint">the campaign votes; nothing unsafe, public or over $${League.MONEY_CAP}</span>
            <div class="row" style="flex-wrap:nowrap"><input name="text" maxlength="120" placeholder="e.g. Wear a cape to class" required>
            <select name="tier" style="max-width:8.5rem">${League.TIER_ORDER.map(t => `<option value="${t}" ${t === lg.tier ? 'selected' : ''}>${League.PUNISHMENTS[t].label}</option>`).join('')}</select></div></label>
          <div><button type="submit">Put it to a vote</button></div>
        </form>
      </details>
      <div class="row mt"><button class="ghost sm danger" data-action="lg-reset">End demo campaign</button></div>`;
  }

  function feedHtml() {
    const items = lg.log.slice(-40).reverse();
    if (!items.length) return '<p class="muted small mb0">Nothing yet. Prove a habit or end the day to get things going.</p>';
    let lastDay = null;
    return items.map(e => {
      const head = e.day !== lastDay ? `<div class="feed-day">Day ${e.day + 1}</div>` : '';
      lastDay = e.day;
      const reacts = ['🔥', '😂', '👀', '💪'].map(r => `<button class="react ${e.reacts && e.reacts[r] ? 'on' : ''}" data-action="lg-react" data-id="${e.id}" data-r="${r}" aria-label="React ${r}">${r}${e.reacts && e.reacts[r] ? ' ' + e.reacts[r] : ''}</button>`).join('');
      let body = '';
      if (e.kind === 'proof' || e.kind === 'fake') {
        const m = League.member(lg, e.member);
        const canSus = !lg.finished && e.member !== 'you' && !e.sus && e.kind === 'proof' && e.day >= lg.day - 1;
        body = `${ava(m)}<div class="fb"><div><strong>${nm(e.member)}</strong> ${e.kind === 'fake' ? '<s>proved</s>' : 'proved'} <em>${esc(habitTitle(e.member, e.habit))}</em>${e.streak > 1 ? ` <span class="streak-chip">${e.streak}-day streak</span>` : ''}</div>
          ${e.sus ? `<div class="small ${e.sus.verdict === 'fake' ? 'neg' : 'pos'}">${nm(e.sus.by)} called sus · vote ${e.sus.yes}–${e.sus.no} · ${e.sus.verdict === 'fake' ? 'FAKE' : 'legit ✓'}</div>` : ''}
          <div class="reacts">${reacts}${canSus ? `<button class="sus" data-action="lg-sus" data-id="${e.id}">Sus?</button>` : ''}</div></div>
          <span class="pts ${e.points >= 0 ? 'pos' : 'neg'}">${e.points > 0 ? '+' : ''}${e.points}</span>`;
      } else if (e.kind === 'miss') {
        body = `${ava(League.member(lg, e.member))}<div class="fb muted"><strong>${nm(e.member)}</strong> missed <em>${esc(habitTitle(e.member, e.habit))}</em></div><span class="pts neg">${e.points}</span>`;
      } else if (e.kind === 'result') {
        const w = e.pa === e.pb ? null : e.pa > e.pb ? e.a : e.b;
        body = `<span class="ava trophy" aria-hidden="true">⚑</span><div class="fb"><strong>Week ${e.week + 1} final:</strong> ${nm(e.a)} ${e.pa} – ${e.pb} ${nm(e.b)}${w ? ` · <span class="gold-text">${nm(w)} win${w === 'you' ? '' : 's'}</span>` : ' · tie'}</div>`;
      } else if (e.kind === 'chat') {
        body = `${ava(League.member(lg, e.member))}<div class="fb"><strong>${nm(e.member)}:</strong> “${esc(e.text)}”<div class="reacts">${reacts}</div></div>`;
      }
      return `${head}<div class="feed-item ${e.kind}">${body}</div>`;
    }).join('');
  }

  function finaleCard(table) {
    const r = lg.result;
    if (!r) {
      return `<div class="felt finale"><div class="eyebrow" style="color:var(--gold-hi)">Season over</div>
        <h2>Who finished last?</h2><p class="muted">${nm(table[0].id)} ${table[0].id === 'you' ? 'win' : 'wins'} the season.</p>
        <button class="primary big-cta" data-action="lg-reveal">Reveal the loser</button></div>`;
    }
    const loser = League.member(lg, r.loser), isYou = r.loser === 'you';
    return `<div class="felt finale"><div class="eyebrow" style="color:var(--gold-hi)">Season over · last place</div>
      <div class="loser">${ava(loser, true)}<h2 class="mb0">${isYou ? 'You' : esc(loser.name)}</h2></div>
      <div class="reel-wrap"><div class="reel-label">${isYou ? 'You have to' : esc(loser.name) + ' has to'}</div>
        <div class="reel" data-reel>${esc(r.punishment)}</div>
        <div class="small muted">${League.PUNISHMENTS[r.tier].label}${r.vetoUsed ? ' · veto used' : ''}</div></div>
      ${r.proved ? `<p class="mb0" style="color:#8dffc6">✓ Punishment served. Proof is in the group feed.</p>` : `<div class="row" style="justify-content:center">
        ${isYou && !r.vetoUsed ? `<button class="ghost" data-action="lg-veto">Use my veto (1 left)</button>` : ''}
        <button class="primary" data-action="lg-served">${isYou ? 'Upload proof I did it' : 'Demand proof'}</button></div>`}
      <div class="row mt" style="justify-content:center"><button class="ghost sm" data-action="lg-new">Start a new season</button></div>
    </div>`;
  }

  function leagueSetup() {
    return `<div class="page-head"><div><h1>Campaign demo</h1><p class="muted">Play a season against 5 pretend friends.</p></div><button class="ghost sm" data-action="lg-mode" data-m="">‹ Real campaigns</button></div>
      <div class="felt intro">
        <div class="eyebrow" style="color:var(--gold-hi)">How it works</div>
        <h2>Your friends. Your habits. One loser.</h2>
        <div class="how-grid">
          <div><b>1</b>Everyone picks daily habits</div>
          <div><b>2</b>Face one friend each week</div>
          <div><b>3</b>Prove it for points, call sus on fakes</div>
          <div><b>4</b>Last place spins the punishment wheel</div>
        </div>
      </div>
      <div class="card mt">
        <form data-form="league-create">
          <label>Campaign name <input name="name" value="The Fellas" maxlength="40" required></label>
          <div class="form-row">
            <label>Your habit 1 <input name="h1" value="Up by 7am" maxlength="60" required></label>
            <label>Your habit 2 <input name="h2" value="Read 20 pages" maxlength="60"></label>
          </div>
          <label>Season length <select name="weeks"><option value="2">2 weeks</option><option value="3" selected>3 weeks</option><option value="4">4 weeks</option></select></label>
          <fieldset class="tier-pick"><legend>Consequence vibe</legend>
            ${League.TIER_ORDER.map(t => `<label class="tier-opt"><input type="radio" name="tier" value="${t}" ${t === 'medium' ? 'checked' : ''}>
              <span><strong>${League.PUNISHMENTS[t].label}</strong><small>${esc(League.PUNISHMENTS[t].items[0])}</small><small>${esc(League.PUNISHMENTS[t].items[1])}</small></span></label>`).join('')}
          </fieldset>
          <div class="card soft small"><strong>House rules.</strong> Everyone sees the punishment list before joining. Punishments stay inside the group. Each loser gets one veto. Nothing dangerous, illegal, sexual or over $${League.MONEY_CAP}. You can suggest your own once the campaign starts.</div>
          <div class="invite"><span class="small muted">Invite link</span><code>vault.app/join/GRIND-7Q2</code><span class="pill">demo</span></div>
          <button class="primary big-cta" type="submit">Start the season with 5 demo friends</button>
        </form>
      </div>`;
  }

  function animateReel() {
    const el = app.querySelector('[data-reel]');
    if (!el || !ui.lgSpin) return;
    const real = ui.lgMode !== 'demo' && cloud.data && cloud.data.league.result;
    const res = real ? cloud.data.league.result : lg && lg.result;
    if (!res) return;
    ui.lgSpin = false;
    const final = res.punishment;
    if (reducedMotion()) { el.textContent = final; return; }
    const options = real ? League.cloudPool(League.fromCloud(cloud.data, Cloud.today(cloud.data.league), me()), res.tier) : League.pool(lg, res.tier);
    let i = 0, delay = 50;
    el.classList.add('spinning');
    (function step() {
      if (!el.isConnected) return;
      if (delay > 420) { el.textContent = final; el.classList.remove('spinning'); el.classList.add('landed'); Sfx.lock(); return; }
      el.textContent = options[i++ % options.length]; Sfx.chip();
      delay *= 1.16; setTimeout(step, delay);
    })();
  }

  function leagueEvents(evs) {
    for (const ev of evs) {
      if (ev.type === 'sus' && ev.entry.member === 'you') toast(`${League.member(lg, ev.by).name} called sus on your proof · vote ${ev.result.yes}–${ev.result.no} · ${ev.result.verdict === 'fake' ? 'ruled FAKE' : 'legit ✓'}`, ev.result.verdict === 'fake' ? 'lock' : 'win');
      if (ev.type === 'week') {
        const mu = League.matchup(lg, ev.week, 'you');
        const won = mu.mine > mu.theirs, tie = mu.mine === mu.theirs;
        toast(`Week ${ev.week + 1}: You ${mu.mine} – ${mu.theirs} ${League.member(lg, mu.opp).name}. ${tie ? 'Tie.' : won ? 'Win.' : 'Loss.'}`, won ? 'win' : 'lock');
        if (won) { Sfx.win(); celebrate(); } else if (!tie) Sfx.lock();
      }
      if (ev.type === 'season') toast('Season over. Who finished last?', 'win');
    }
  }

  // ---------- Real leagues (Supabase) ----------
  const cloud = { ready: false, booting: false, leagues: null, current: null, data: null, photos: {}, joinCode: null, preview: null, preview2: null, previewErr: null, busy: false, summ: {}, summLoading: {}, seen: {}, loadErr: null, opening: null };
  // ?mock (or ?mock=lobby) opens #/leagues/mock: a sample campaign for checking the league screen offline
  const MOCK = /[?&]mock(=lobby|=worst)?\b/.exec(location.search);
  const me = () => ((MOCK && ui.roomId === 'mock') || (ui.tab === 'room' && ui.roomId === 'example')) ? 'u1' : (Cloud.me() || {}).id;
  const isSample = (id) => id === 'mock' || id === 'example' || Demo.isGroup(id);   // made up, only in this browser
  const GOAL_IDEAS = ['Up by 7am', 'Gym 45 min', '8k steps', 'Read 20 pages', 'Study 1 hour', 'No phone after 11pm', 'Drink 2L water', 'In bed by 11', 'Practice 30 min'];
  // Goal helper: up to 3 habits, 10 credits a day split across them.
  const habitInputs = () => {
    const mine = myIdeas(), p = state.settings.profile;
    const first = p && (p.goals || []).length ? mine.slice(0, Math.min(3, p.goals.length + 1)) : ['Up by 7am'];
    const split = League.splitChips(first.length);
    const row = (i, title, chips) => `<div class="goal-row"><input name="t${i}" value="${esc(title)}" maxlength="60" placeholder="${i === 1 ? 'e.g. Up by 7am' : 'Add another (optional)'}" ${i === 1 ? 'required' : ''}>
      <label class="chip-step"><input name="c${i}" type="number" min="${i === 1 ? 1 : 0}" max="10" value="${chips}" inputmode="numeric" aria-label="Credits on habit ${i}"><span>credits</span></label></div>`;
    return `<div class="goal-helper">
      <div class="label-like">Your habits <span class="hint">specific enough to prove with a photo</span></div>
      ${row(1, first[0], split[0])}${row(2, first[1] || '', split[1] || 0)}${row(3, first[2] || '', split[2] || 0)}
      <div class="idea-row">${(p ? mine.filter(g => !first.includes(g)).slice(0, 6) : GOAL_IDEAS.slice(0, 6)).map(g => `<button type="button" class="idea" data-action="goal-idea" data-g="${esc(g)}">${esc(g)}</button>`).join('')}</div>
      <div class="chip-total small muted" data-chip-total>10 of 10 credits placed</div>
    </div>`;
  };
  function readHabits(f) {
    const list = [1, 2, 3].map(i => ({ title: (f['t' + i] || '').trim(), chips: Number(f['c' + i]) || 0 })).filter(h => h.title);
    if (!list.length) throw new Error('Add at least one habit.');
    if (list.some(h => h.chips < 1)) throw new Error('Put at least 1 credit on every habit.');
    const sum = list.reduce((n, h) => n + h.chips, 0);
    if (sum !== 10) throw new Error(`Your credits add up to ${sum}. Split exactly 10.`);
    return list;
  }
  function rebalance(form) {
    const rows = [1, 2, 3].filter(i => form.elements['t' + i].value.trim());
    const split = League.splitChips(rows.length || 1);
    [1, 2, 3].forEach(i => { form.elements['c' + i].value = 0; });
    rows.forEach((i, k) => { form.elements['c' + i].value = split[k]; });
    updateChipTotal(form);
  }
  function updateChipTotal(form) {
    const el = form.querySelector('[data-chip-total]'); if (!el) return;
    const sum = [1, 2, 3].reduce((n, i) => n + (form.elements['t' + i].value.trim() ? Number(form.elements['c' + i].value) || 0 : 0), 0);
    el.textContent = `${sum} of 10 credits placed`; el.classList.toggle('neg', sum !== 10);
  }
  const tierPicker = (sel = 'medium') => `<fieldset class="tier-pick"><legend>Consequence vibe</legend>
      ${League.TIER_ORDER.map(t => `<label class="tier-opt"><input type="radio" name="tier" value="${t}" ${t === sel ? 'checked' : ''}>
        <span><strong>${League.PUNISHMENTS[t].label}</strong><small>${esc(League.PUNISHMENTS[t].items[0])}</small><small>${esc(League.PUNISHMENTS[t].items[1])}</small></span></label>`).join('')}
    </fieldset>`;
  const inviteUrl = (code) => appUrl() + '#join=' + code;

  async function cloudBoot() {
    if (cloud.ready || cloud.booting) return;
    cloud.booting = true; cloud.failed = false;
    try { if (Cloud.available()) { await Cloud.restore(); if (Cloud.profile()) cloud.leagues = await Cloud.myLeagues(); } }
    catch (err) { cloud.failed = true; if (ui.tab !== 'leagues') toast(plainErr(err), 'lock'); }   // My campaigns says it on the map
    cloud.ready = true; cloud.booting = false;
    if (cloud.joinCode) loadPreview();
    render();
  }
  async function loadPreview() {
    const code = cloud.joinCode;
    cloud.preview = null; cloud.preview2 = null; cloud.previewErr = null;
    try {
      const p2 = await Cloud.previewV2(code);
      if (!p2) cloud.previewErr = 'No campaign with that code.';
      else { cloud.preview2 = p2; if (p2.rules !== 2) cloud.preview = await Cloud.preview(code); }
    } catch (err) { cloud.previewErr = err.message; }
    if (cloud.joinCode === code && ui.tab === 'join') render();
  }
  // Guest sign-in from a form's name field; remembers them so they never get sent through setup.
  async function ensureSignedIn(name) {
    const n = String(name || '').trim();
    if (!n) throw new Error('Add your name first.');
    const p = await Cloud.signUp(n);
    if (!state.settings.name) state.settings.name = p.name;
    if (!state.settings.profile) state.settings.profile = { goals: [], mode: 'friends', level: 'steady' };
    Storage.save(state);
    cloud.leagues = await Cloud.myLeagues().catch(() => []);
    return p;
  }
  // v3.41: people see plain words, never a raw JavaScript error
  function plainErr(err, failMsg) {
    const m = String((err && err.message) || '');
    if (!navigator.onLine || /fetch|network|load failed|timeout/i.test(m)) return 'No connection. Check your signal and try again.';
    if (failMsg) return failMsg;
    if (m && m.length < 90 && !/undefined|null|propert|is not a function|TypeError|reading/i.test(m)) return m;
    return 'Something went wrong. Try again.';
  }
  async function cloudDo(fn, ok, failMsg) {
    if (cloud.busy) { toast('One moment, still saving…'); return null; }
    cloud.busy = true;
    try { const r = await fn(); if (ok) toast(ok, 'win'); return r; }
    catch (err) { console.warn(err); toast(plainErr(err, failMsg), 'lock'); return null; }
    finally { cloud.busy = false; }
  }
  async function openLeague(id) {
    cloud.current = id; cloud.data = null; render();
    await refreshLeague();
    Cloud.subscribe(id, refreshLeague);
  }
  function closeLeague() { Cloud.unsubscribe(); cloud.current = null; cloud.data = null; cloud.summ = {}; cloud.summLoading = {}; Cloud.myLeagues().then(l => { cloud.leagues = l; render(); }).catch(() => {}); go('#/leagues'); }
  async function refreshLeague() {
    const id = cloud.current; if (!id || isSample(id)) return;
    try {
      const d = await Cloud.load(id);
      if (cloud.current !== id) return;
      cloud.data = d; cloud.loadErr = null; cloud.summ[id] = summaryOf(d);   // so the map is up to date when you go back to it
      notifyNew(d);
      const need = d.entries.map(e => e.photo_path).filter(p => p && !cloud.photos[p]);
      if (need.length) Object.assign(cloud.photos, await Cloud.photoUrls(need));
    } catch (err) { cloud.loadErr = /JSON object|0 rows|no rows/i.test(err.message) ? 'This campaign doesn’t exist, or you’re not in it.' : err.message; cloud.data = null; }
    if ((ui.tab === 'room') && !(ui.sheet && ui.sheet.kind === 'prove-league')) render();
  }

  // an open tab or home-screen app that sat in the background (realtime sleeps on iPhone) or crossed midnight
  // catches up: reload the open campaign when it comes back to the front, and once a minute check if the day turned
  let wakeDay = null, wakeAt = 0;
  function wakeCheck(force) {
    if (!cloud.current || isSample(cloud.current) || !cloud.data || !cloud.data.league || document.visibilityState !== 'visible') return;
    const d = Cloud.today(cloud.data.league);
    if (force || d !== wakeDay) { wakeDay = d; if (Date.now() - wakeAt > 5000) { wakeAt = Date.now(); refreshLeague(); } }
  }
  document.addEventListener('visibilitychange', () => { wakeCheck(true); if (document.visibilityState === 'visible' && ui.sheet && !ui.sheet.shot && document.getElementById('cam') && !Camera.live()) render(); });
  setInterval(() => wakeCheck(false), 60 * 1000);

  function league() {
    if (ui.lgMode === 'demo') return lg ? demoLeague() : leagueSetup();
    cloudBoot();
    const head = (sub) => `<div class="page-head"><div><h1>Campaign</h1><p class="muted">${sub}</p></div></div>`;
    if (!cloud.ready) return heroStill() + '<div class="card"><p class="mb0 muted">Loading your campaigns…</p></div>';
    if (!Cloud.available()) return head('Play with real friends') + `<div class="card"><p>Can't reach the campaign server right now. Check your connection and reload.</p><button data-action="lg-mode" data-m="demo">Try the demo instead</button></div>`;
    if (cloud.joinCode) return realInvite();
    if (!Cloud.profile()) return realSignup();
    if (cloud.current) return realLeague();
    return realHome();
  }

  const defaultLeagueName = () => state.settings.name ? `${state.settings.name}'s campaign` : 'The Fellas';
  // One form starts a league: your name (if new here), league name, habits from setup, season, vibe.
  function createCard(signedIn) {
    const known = !!(state.settings.profile && state.settings.profile.level);
    const lvl = (Content.LEVELS.find(l => l.id === (state.settings.profile || {}).level) || {}).tier || 'medium';
    const card = `<div class="card" id="league-create"><h2>Start your campaign</h2>
        <form data-form="cloud-create">
          ${signedIn ? '' : youField('your friends')}
          <label>Campaign name <input name="name" value="${esc(defaultLeagueName())}" maxlength="40" required></label>
          ${habitInputs()}
          ${state.settings.profile ? '' : '<p class="small muted mb0">Not sure what to pick? <a href="#league" data-action="open-setup">Answer 5 quick questions</a> and Vault suggests habits.</p>'}
          <label>Season length <select name="weeks"><option value="1">1 week</option><option value="2">2 weeks</option><option value="3" selected>3 weeks</option><option value="4">4 weeks</option></select></label>
          ${known ? `<details class="known"><summary>Consequences: <strong>${esc(League.PUNISHMENTS[lvl].label)}</strong> <span class="from">(from your setup)</span> <span class="change">Change</span></summary>${tierPicker(lvl)}</details>` : tierPicker(lvl)}
          <p class="small muted mb0">Your group picks the exact consequence before day one. Nothing dangerous, illegal or public, and nothing that costs over $${League.MONEY_CAP}.</p>
          <button class="primary big-cta" type="submit">Create campaign &amp; get invite link</button>
          ${signedIn ? '' : '<p class="small muted mb0">No email or password. Vault remembers you in this browser.</p>'}
        </form></div>`;
    return `<div class="create mt"><div>${card}${signedIn ? '' : codeCard()}</div><div class="ticket-col">${ticketHtml()}<p class="ticket-note">This is the card your friends see when you send the link.</p></div></div>`;
  }
  // The league ticket: a live preview of the invite, redrawn from the form as you type
  const ticketMark = `<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="10" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="16" cy="16" r="3" fill="currentColor"/><path d="M16 3.5v4M16 24.5v4M3.5 16h4M24.5 16h4" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>`;
  function ticketHtml(d) {
    d = d || { name: defaultLeagueName(), habits: [], weeks: 3, tier: 'medium', host: state.settings.name || '' };
    const hs = d.habits.length ? d.habits.map(h => `<li><span>${esc(h.title)}</span><span>${h.chips} credits</span></li>`).join('') : '<li class="empty-h"><span>Your habits show up here</span><span></span></li>';
    const tier = (League.PUNISHMENTS[d.tier] || League.PUNISHMENTS.medium).label;
    return `<div class="ticket" data-ticket><div class="ticket-top"><span>${d.host ? esc(d.host) + ' invites you to' : 'You’re invited to'}</span>${ticketMark}</div>
      <div class="ticket-name">${esc(d.name || 'Your campaign')}</div>
      <ul class="ticket-habits">${hs}</ul>
      <dl class="ticket-foot"><div><dt>Season</dt><dd>${d.weeks} week${d.weeks == 1 ? '' : 's'}</dd></div><div><dt>Last place</dt><dd>${tier} consequence</dd></div></dl></div>`;
  }
  function updateTicket(form) {
    const t = document.querySelector('[data-ticket]'); if (!t || !form) return;
    const f = form.elements;
    const habits = [1, 2, 3].map(i => ({ title: (f['t' + i].value || '').trim(), chips: Number(f['c' + i].value) || 0 })).filter(h => h.title);
    const tier = (form.querySelector('input[name="tier"]:checked') || {}).value || 'medium';
    const host = (f.you && f.you.value.trim()) || state.settings.name || '';
    t.outerHTML = ticketHtml({ name: f.name.value.trim(), habits, weeks: Number(f.weeks.value) || 3, tier, host });
  }
  const codeForm = () => `<form data-form="cloud-code" class="mt"><label class="sr-only" for="join-code">Invite code</label><div class="row" style="flex-wrap:nowrap"><input id="join-code" name="code" maxlength="6" placeholder="ABC123" autocapitalize="characters" required style="text-transform:uppercase;font-family:var(--mono);letter-spacing:.2em"><button type="submit">Open invite</button></div></form>`;
  const codeCard = () => `<div class="card mt"><h2>Got an invite code?</h2>${codeForm()}</div>`;
  // Name field: if setup already asked, show it as one line you can open to change
  const youField = (who) => {
    const n = state.settings.name || '';
    const input = `<label>Your name <span class="hint">what ${who} will see</span><input name="you" maxlength="30" required autocomplete="nickname" placeholder="e.g. Sam" value="${esc(n)}"></label>`;
    return n ? `<details class="known"><summary>Playing as <strong>${esc(n)}</strong> <span class="change">Change</span></summary>${input}</details>` : input;
  };

  // The real league screen, filled with one sample league, so visitors see the game itself
  function liveDemo() {
    const P = { sam: { name: 'Sam', color: '#7fa3c9' }, riley: { name: 'Riley', color: '#c9a37f' }, jordan: { name: 'Jordan', color: '#8fbf9f' }, maya: { name: 'Maya', color: '#c98f9a' } };
    const rows = [['riley', '6–1', 470], ['sam', '5–2', 450], ['jordan', '3–4', 410], ['maya', '1–6', 330]];
    const shot = (src, alt, challenge, stamp) => `<figure class="demo-shot"><img src="assets/demo/${src}?v=${HERO_V}" alt="${alt}" loading="lazy" width="900" height="675">
        <figcaption class="shot-challenge">${challenge}</figcaption><span class="shot-stamp">${stamp}</span></figure>`;
    const reacts = (id, list) => `<div class="reacts">${list.map(([r, n]) => `<span class="react">${r} ${n}</span>`).join('')}</div>`;
    return `<section class="show land" aria-labelledby="show-h">
      <div class="show-copy">
        <h2 id="show-h">Day 9 in The Fellas.</h2>
        <p>Four friends, six weeks, a new head-to-head every day with ten credits on it. Maya is in last place, and last place cooks Sunday dinner for everyone.</p>
        <ul class="show-notes">
          <li><strong>Riley proved the gym</strong> with a live photo, holding up the three fingers Vault asked for. Jordan didn’t, so Jordan’s ten credits went to Riley.</li>
          <li><strong>Jordan asked if Sam’s photo was rigged.</strong> Nobody else agreed, so it stands. Sam and Maya both cleared, so both their stakes doubled.</li>
          <li><strong>Maya missed her 11pm phone curfew</strong> on a bye day. Her stake went to the vault. Thirty-four days to climb back.</li>
        </ul>
      </div>
      <div class="app-frame" role="group" aria-label="Sample campaign screen">
        <div class="af-top"><strong>The Fellas</strong><span>Day 9 of 42 · 4 players</span></div>
        <div class="on-line"><span class="small muted">The Mark</span><strong>Last place cooks Sunday dinner for everyone</strong></div>
        <table class="ledger standings demo-table"><thead><tr><th>#</th><th>Player</th><th class="n">Credits</th><th class="n">W–L</th></tr></thead>
          <tbody>${rows.map(([id, wl, c], i) => `<tr class="${i === rows.length - 1 ? 'zone' : ''}"><td class="rk${i === 0 ? ' first' : i === rows.length - 1 ? ' last' : ''}">${i === 0 ? '1st' : i === rows.length - 1 ? 'Last' : i + 1}</td>
            <td><span class="who-cell">${ava(P[id])}${P[id].name}</span></td><td class="n">${c}</td><td class="n">${wl}</td></tr>`).join('')}</tbody></table>
        <div class="feed demo-feed">
          <div class="feed-day">Day 9</div>
          <div class="feed-item proof">${ava(P.riley)}<div class="fb"><div><strong>Riley</strong> proved <em>Gym 4× a week</em> <span class="streak-chip">6-day streak</span></div>
            ${shot('proof-lift.jpg', 'Riley’s proof photo: a barbell deadlift in the gym', 'Hold up three fingers', 'VX-4821 · 7:12 AM')}
            ${reacts('r1', [['🔥', 3], ['💪', 2]])}</div><span class="pts pos">+10</span></div>
          <div class="feed-item proof">${ava(P.sam)}<div class="fb"><div><strong>Sam</strong> proved <em>Read 20 pages</em></div>
            ${shot('proof-read.jpg', 'Sam’s proof photo: an open book next to a latte', 'Get a spoon in the shot', 'KQ-1907 · 8:40 AM')}
            <div class="small muted">Rigged? 1 · the campaign let it stand</div>
            ${reacts('s1', [['👀', 1], ['😂', 2]])}</div><span class="pts pos">+10</span></div>
          <div class="feed-item miss">${ava(P.maya)}<div class="fb muted"><div><strong>Maya</strong> missed <em>Phone down by 11pm</em></div></div><span class="pts neg">−10</span></div>
        </div>
      </div>
    </section>`;
  }

  // A season, start to finish, in four beats
  const seasonStrip = () => `<section class="land" aria-labelledby="season-h">
      <div class="land-head"><h2 id="season-h">How a season goes</h2><p>One link, one set of stakes, then a head-to-head a day until the credits are counted.</p></div>
      <ol class="season">
        <li data-day="Today"><h3>Open a campaign</h3><p>Name it, pick how long and how many habits, then text the invite. No accounts.</p></li>
        <li data-day="Day 1"><h3>Set the stakes</h3><p>A punishment for the bottom, a reward for the top, or both. Cooking dinner, never cash.</p></li>
        <li data-day="Every day"><h3>Win the day</h3><p>A new opponent daily. Prove every habit with a live photo and their credits are yours.</p></li>
        <li data-day="Last day"><h3>Settle up</h3><p>The credit count decides who pays and who collects. Then you run it back.</p></li>
      </ol></section>`;

  function realSignup() {
    const first = !state.settings.profile;
    return `${heroStill({ story: true })}${first ? liveDemo() + seasonStrip() : ''}<section class="land" aria-label="Start a campaign">${createCard(false)}</section>`;
  }

  // A friend opened an invite link: show the league first, ask only what joining needs.
  function realInvite() {
    const p = cloud.preview, signed = !!Cloud.profile();
    const notNow = `<button class="ghost sm" data-action="cl-cancel-join">Not now</button>`;
    const shell = (inner) => `<section class="invite">${INVITE_ART}<div class="invite-body">${inner}</div></section>`;
    if (cloud.previewErr) return shell(`<h1 class="inv-title">That invite didn't open</h1><p class="muted">${esc(cloud.previewErr)} Check the code with your friend and try again.</p>${codeForm()}<div class="row mt"><button class="ghost sm" data-action="cl-cancel-join">Start my own campaign</button></div>`);
    if (!p) return shell(`<h1 class="inv-title">Opening your invite…</h1><p class="muted">Code <span class="code">${esc(cloud.joinCode)}</span></p>`);
    if (p.started) return shell(`<h1 class="inv-title">${esc(p.name)}</h1><p class="muted">This season already started. Ask ${esc(p.host || 'them')} to invite you to the next one.</p><div class="row mt">${notNow}</div>`);
    return shell(`<h1 class="inv-title"><span class="inv-from">${p.host ? `${esc(p.host)} invited you to` : 'You’re invited to'}</span>${esc(p.name)}</h1>
        <p class="inv-meta">${p.members} player${p.members === 1 ? '' : 's'} so far · ${p.weeks}-week season · ${League.PUNISHMENTS[p.tier].label} consequences</p>
        <p class="inv-rules">Everyone gets 10 credits a day to split across their habits. Prove a habit with a live photo and its credits are safe. Miss it and they're gone. Fewest credits at the end does the consequence your group votes on.</p>
        <form data-form="cloud-invite" class="card mt">
          ${signed ? '' : youField(p.host ? esc(p.host) : 'your friends')}
          ${habitInputs()}
          <button class="primary big-cta" type="submit">Join ${esc(p.name)}</button>
          ${signed ? '' : '<p class="small muted mb0">No email or password. Vault remembers you in this browser.</p>'}
        </form>
        <div class="row mt" style="justify-content:center">${notNow}</div>`);
  }

  function realHome() {
    const ls = cloud.leagues || [];
    const status = (g) => !g.starts_on ? 'Lobby · waiting to start' : g.result ? 'Season over' : 'In season';
    return `${heroStill()}<div class="page-head" id="league-home"><div><h1>Your campaigns</h1><p class="muted">Signed in as <strong>${esc(Cloud.profile().name)}</strong></p></div></div>
      ${ls.length ? `<div class="stack">${ls.map(g => `<button class="quick-prove" data-action="cl-open" data-id="${g.id}">
          <span class="qp-main"><span class="qp-title">${esc(g.name)}</span><span class="small muted">${status(g)} · ${League.PUNISHMENTS[g.tier].label}</span></span>
          <span class="qp-go" aria-hidden="true">›</span></button>`).join('')}</div>` : ''}
      ${createCard(true)}${codeCard()}`;
  }

  function realLeague() {
    const d = cloud.data;
    const back = `<button class="ghost sm" data-action="cl-back">‹ Campaigns</button>`;
    if (!d) return `<div class="page-head"><div><h1>Campaign</h1><p class="muted">Loading…</p></div>${back}</div>`;
    const myId = me();
    const v = League.fromCloud(d, Cloud.today(d.league), myId);
    const isHost = d.league.created_by === myId;
    const nameOf = (id) => id === myId ? 'You' : esc((League.member(v, id) || {}).name || 'Player');
    const tierLabel = League.PUNISHMENTS[v.tier].label;
    const punish = punishmentsCard(v, nameOf);
    const headerHtml = `<div class="page-head"><div><h1>${esc(v.name)}</h1>
        <p class="muted">${!v.started ? 'Lobby' : v.finished ? 'Season over' : `Week ${Math.floor(v.day / 7) + 1} of ${v.weeks} · Day ${v.day % 7 + 1} of 7`} · ${tierLabel} consequences</p></div>${back}</div>`;

    if (!v.started) {
      const url = inviteUrl(d.league.code);
      return headerHtml + `<div class="felt intro">
          <div class="eyebrow" style="color:var(--gold-hi)">Invite your friends</div>
          <div class="invite-code">${esc(d.league.code)}</div>
          <p class="small muted">Send this link. They tap it, type their name, pick habits, done.</p>
          <div class="row" style="justify-content:center"><button class="primary" data-action="cl-share" data-url="${esc(url)}" data-name="${esc(v.name)}">Share invite link</button><button class="ghost" data-action="cl-copy" data-url="${esc(url)}">Copy link</button></div>
        </div>
        <div class="section-title"><h2>Players</h2><span class="count-badge">${v.members.length}</span></div>
        <div class="card">${v.members.map(m => `<div class="lobby-row">${ava(m)}<div><strong>${nameOf(m.id)}</strong>${m.id === d.league.created_by ? ' <span class="pill">host</span>' : ''}<div class="small muted">${m.habits.map(h => `${esc(h.title)} <span class="chips-tag">${h.chips || ''}</span>`).join(' · ')}</div></div></div>`).join('')}</div>
        ${consequenceVote(v)}
        ${(() => { const voted = v.votes.length >= v.members.length; return isHost ? `<button class="primary big-cta mt" data-action="cl-start" ${v.members.length < 2 || !voted ? 'disabled' : ''}>${v.members.length < 2 ? 'Waiting for at least one friend…' : !voted ? `Waiting on votes (${v.votes.length} of ${v.members.length})` : `Start the season (${v.members.length} players)`}</button>
          <p class="hint">Day 1 is today. Once it starts, nobody else can join and the consequence is locked.</p>`
        : `<div class="card soft mt"><p class="mb0">Waiting for the host to start the season.</p></div>`; })()}
        <div class="row mt"><button class="ghost sm danger" data-action="cl-leave">Leave campaign</button></div>`;
    }

    const wk = Math.min(v.weeks - 1, Math.floor(v.day / 7));
    const mu = League.matchup(v, wk, myId);
    const you = League.member(v, myId);
    const table = League.standings(v);
    let board;
    if (mu) {
      const opp = League.member(v, mu.opp), diff = mu.mine - mu.theirs;
      board = `<div class="felt matchup"><div class="eyebrow" style="color:var(--gold-hi)">Week ${wk + 1} matchup${v.finished ? ' · final' : ''}</div>
        <div class="vs"><div class="side">${ava(you, true)}<div class="who">You</div><div class="num" data-count="${mu.mine}" data-count-key="cmu-you">${mu.mine}</div></div>
          <div class="vs-mid">VS</div>
          <div class="side">${ava(opp, true)}<div class="who">${esc(opp.name)}</div><div class="num" data-count="${mu.theirs}" data-count-key="cmu-opp">${mu.theirs}</div></div></div>
        <div class="mu-status">Credits lost this week · ${diff > 0 ? `you're ahead by ${diff}` : diff < 0 ? `${esc(opp.name)} is ahead by ${-diff}` : 'dead even'}</div></div>`;
    } else {
      const avg = Math.round(v.members.reduce((n, m) => n + League.points(v, m.id, wk), 0) / v.members.length);
      const mine = League.points(v, myId, wk);
      board = `<div class="felt matchup"><div class="eyebrow" style="color:var(--gold-hi)">Week ${wk + 1} · bye week</div>
        <div class="vs"><div class="side">${ava(you, true)}<div class="who">You</div><div class="num">${mine}</div></div><div class="vs-mid">VS</div>
          <div class="side"><span class="ava big" style="--ava:#555">≈</span><div class="who">Campaign average</div><div class="num">${avg}</div></div></div>
        <div class="mu-status">Odd number of players: beat the average to get the W.</div></div>`;
    }
    const today = v.finished ? '' : `<div class="card mt">
        <div class="row spread"><h3 class="mb0">Your habits today</h3><span class="small muted">prove it to keep your credits</span></div>
        <div class="lg-habits">${you.habits.map(h => {
          const done = v.log.find(e => e.day === v.day && e.member === myId && e.habit === h.id && (e.kind === 'proof' || e.kind === 'fake'));
          const prev = v.log.filter(e => e.member === myId && e.habit === h.id && e.day < v.day);
          let streak = 0; for (let i = prev.length - 1; i >= 0 && prev[i].kind === 'proof'; i--) streak++;
          return `<div class="lg-habit"><span class="t">${esc(h.title)}${streak ? ` <span class="streak-chip" title="${streak}-day streak">${streak}-day streak</span>` : ''}</span>
            <span class="chips-tag">${h.chips || ''} credits</span>
            ${done ? `<span class="pill done">✓ safe</span>` : `<button class="primary sm" data-action="cl-prove" data-h="${esc(h.id)}" data-title="${esc(h.title)}" data-day="${v.day}">Prove it</button>`}</div>`;
        }).join('')}</div>
        <p class="hint mb0">Proof only counts today. Miss it and those credits are gone.</p></div>`;

    const onLine = v.consequence ? `<div class="on-line"><span class="eyebrow">On the line</span><strong>${esc(v.consequence)}</strong><span class="small muted">Fewest credits at the end does it.</span></div>` : '';
    return headerHtml + (v.finished ? realFinale(v, nameOf) : onLine) + board + today + `
      <div class="section-title"><h2>Standings</h2><span class="small muted">fewest credits does it</span></div>
      <div class="card ledger-card"><table class="ledger standings">
        <thead><tr><th>#</th><th>Player</th><th>W–L${table.some(r => r.t) ? '–T' : ''}</th><th class="n">Credits</th></tr></thead>
        <tbody>${table.map((r, i) => `<tr class="${r.id === myId ? 'me' : ''} ${i === table.length - 1 && table.length > 1 ? 'zone' : ''}">
          <td class="rk${i === 0 ? ' first' : i === table.length - 1 ? ' last' : ''}">${i === 0 ? '1st' : i === table.length - 1 ? 'Last' : i + 1}</td>
          <td><span class="who-cell">${ava(League.member(v, r.id))}${nameOf(r.id)}</span></td>
          <td>${r.w}–${r.l}${table.some(x => x.t) ? '–' + r.t : ''}</td><td class="n">${League.chipsLeft(v, r.id)}</td></tr>`).join('')}</tbody></table></div>
      <div class="section-title"><h2>Group feed</h2><span class="small muted">live</span></div>
      <div class="card feed">
        <form data-form="cloud-chat" class="chat-form"><div class="row" style="flex-wrap:nowrap"><input name="body" maxlength="280" placeholder="Talk your trash…" autocomplete="off" required><button type="submit">Send</button></div></form>
        ${realFeed(v, nameOf)}</div>`;
  }

  function consequenceVote(v) {
    const myId = me(), mine = (v.votes.find(x => x.user === myId) || {}).choice;
    const tally = League.consequenceTally(v.votes);
    const count = (c) => (tally.find(t => t.choice === c) || { n: 0 }).n;
    const options = League.PUNISHMENTS[v.tier].items.concat(tally.map(t => t.choice)).filter((c, i, a) => a.indexOf(c) === i);
    return `<div class="section-title"><h2>The consequence</h2><span class="count-badge">${v.votes.length} of ${v.members.length} voted</span></div>
      <div class="card"><p class="small muted">Whoever ends with the fewest credits does this. Everyone votes; the top pick gets locked in when the season starts.</p>
        <div class="cons-list">${options.map(c => `<button class="cons-opt ${mine === c ? 'on' : ''}" data-action="cl-vote-cons" data-c="${esc(c)}">
          <span>${esc(c)}</span><span class="cons-n">${count(c) ? count(c) : ''}</span></button>`).join('')}</div>
        <form data-form="cloud-cons" class="mt"><div class="row" style="flex-wrap:nowrap"><input name="text" maxlength="120" placeholder="Or propose your own…" required><button type="submit">Propose</button></div></form>
      </div>`;
  }

  function realFeed(v, nameOf) {
    const myId = me();
    const items = v.log.filter(e => e.kind !== 'miss' || e.day >= v.day - 2).slice(-60).reverse();
    if (!items.length) return '<p class="muted small mb0">Nothing yet. Be the first to prove it.</p>';
    let lastDay = null;
    return items.map(e => {
      const head = e.day !== lastDay ? `<div class="feed-day">Day ${e.day + 1}</div>` : '';
      lastDay = e.day;
      const reacts = e.id.startsWith('miss_') || e.id.startsWith('res_') ? '' : ['🔥', '😂', '👀', '💪'].map(r => `<button class="react ${e.mine && e.mine[r] ? 'on' : ''}" data-action="cl-react" data-id="${e.id}" data-r="${r}" data-on="${e.mine && e.mine[r] ? 0 : 1}" aria-label="React ${r}">${r}${e.reacts[r] ? ' ' + e.reacts[r] : ''}</button>`).join('');
      let body = '';
      const m = e.member && League.member(v, e.member);
      if (e.kind === 'proof' || e.kind === 'fake') {
        const url = e.photo && cloud.photos[e.photo];
        const canVote = !v.finished && e.member !== myId && !e.myVote && (!e.sus || !e.sus.verdict) && e.day >= v.day - 1;
        body = `${ava(m)}<div class="fb"><div><strong>${nameOf(e.member)}</strong> ${e.kind === 'fake' ? '<s>proved</s>' : 'proved'} <em>${esc((m.habits.find(h => h.id === e.habit) || {}).title || '')}</em>${e.streak > 1 ? ` <span class="streak-chip">${e.streak}-day streak</span>` : ''}</div>
          ${e.challenge ? `<div class="small muted">Challenge: ${esc(e.challenge)}</div>` : ''}
          ${url ? `<button class="proof-pic" data-action="cl-photo" data-src="${esc(url)}" aria-label="View proof photo"><img src="${esc(url)}" alt="Proof photo" loading="lazy"></button>` : e.photo ? '' : '<div class="small" style="color:var(--partial)">No photo (camera unavailable)</div>'}
          ${e.sus ? `<div class="small ${e.sus.verdict === 'fake' ? 'neg' : e.sus.verdict === 'legit' ? 'pos' : ''}">Sus vote ${e.sus.yes} fake – ${e.sus.no} legit · ${e.sus.verdict === 'fake' ? 'FAKE' : e.sus.verdict === 'legit' ? 'legit ✓' : e.sus.yes + e.sus.no >= v.members.length - 1 ? 'flagged (voiding needs 2 votes)' : 'voting…'}</div>` : ''}
          <div class="reacts">${reacts}${canVote ? `<button class="sus" data-action="cl-vote" data-id="${e.id}" data-fake="1">Sus</button><button class="react" data-action="cl-vote" data-id="${e.id}" data-fake="0">Legit</button>` : e.myVote ? `<span class="small muted">You voted ${e.myVote.fake ? 'sus' : 'legit'}</span>` : ''}</div></div>
          <span class="pts ${e.points >= 0 ? 'pos' : 'neg'}">${e.points < 0 ? e.points : 'safe'}</span>`;
      } else if (e.kind === 'miss') {
        body = `${ava(m)}<div class="fb muted"><div><strong>${nameOf(e.member)}</strong> missed <em>${esc((m.habits.find(h => h.id === e.habit) || {}).title || '')}</em></div></div><span class="pts neg">${e.points}</span>`;
      } else if (e.kind === 'result') {
        const w = e.pa === e.pb ? null : e.pa > e.pb ? e.a : e.b;
        body = `<span class="ava trophy" aria-hidden="true">⚑</span><div class="fb"><strong>Week ${e.week + 1} final:</strong> ${nameOf(e.a)} ${e.pa} · ${e.pb} ${nameOf(e.b)}${w ? ` · <span class="gold-text">${nameOf(w)} win${w === myId ? '' : 's'}</span>` : ' · tie'}</div>`;
      } else if (e.kind === 'chat') {
        body = `${ava(m || { name: '?', color: '#888' })}<div class="fb"><div><strong>${nameOf(e.member)}:</strong> ${esc(e.text)}</div><div class="reacts">${reacts}</div></div>`;
      }
      return `${head}<div class="feed-item ${e.kind}">${body}</div>`;
    }).join('');
  }

  function punishmentsCard(v, nameOf) {
    const myId = me();
    const pending = v.custom.filter(c => !c.approved);
    return `<details class="card mt punish-list" ${pending.some(c => c.myVote == null) ? 'open' : ''}><summary><strong>Punishment list</strong> · ${League.PUNISHMENTS[v.tier].label}${pending.length ? ` · ${pending.length} to vote on` : ''}</summary>
      <ul class="small">${League.cloudPool(v).map(p => `<li>${esc(p)}</li>`).join('')}</ul>
      ${pending.length ? `<h3 class="mt">Suggested</h3>${pending.map(c => `<div class="lobby-row"><div style="flex:1"><strong>${esc(c.text)}</strong>
          <div class="small muted">${League.PUNISHMENTS[c.tier].label} · by ${nameOf(c.by)} · ${c.yes} yes – ${c.no} no (needs ${Math.floor(v.members.length / 2) + 1})</div></div>
          ${c.myVote == null ? `<button class="sm" data-action="cl-pvote" data-id="${c.id}" data-yes="1">Yes</button><button class="sm ghost" data-action="cl-pvote" data-id="${c.id}" data-yes="0">No</button>` : `<span class="small muted">voted ${c.myVote ? 'yes' : 'no'}</span>`}</div>`).join('')}` : ''}
      ${v.finished ? '' : `<form data-form="cloud-suggest" class="mt">
        <label>Suggest your own <span class="hint">the group votes; nothing unsafe, public or over $${League.MONEY_CAP}</span>
          <div class="row" style="flex-wrap:nowrap"><input name="text" maxlength="120" placeholder="e.g. Wear a cape to class" required>
          <select name="tier" style="max-width:8.5rem">${League.TIER_ORDER.map(t => `<option value="${t}" ${t === v.tier ? 'selected' : ''}>${League.PUNISHMENTS[t].label}</option>`).join('')}</select></div></label>
        <div><button type="submit">Put it to a vote</button></div></form>`}
    </details>`;
  }

  function realFinale(v, nameOf) {
    const myId = me(), lose = League.losers(v), served = (v.result && v.result.served) || [];
    if (!lose.length) return `<div class="felt finale"><div class="eyebrow" style="color:var(--gold-hi)">Season over</div>
      <h2>Everyone survived.</h2><p class="muted mb0">Nobody finished last. Nobody does it. Run it back?</p></div>`;
    const names = lose.map(nameOf).join(' & ');
    const iLost = lose.includes(myId), done = lose.every(id => served.includes(id));
    return `<div class="felt finale"><div class="eyebrow" style="color:var(--gold-hi)">Season over · fewest credits</div>
      <div class="loser">${lose.map(id => ava(League.member(v, id), true)).join('')}<h2 class="mb0">${names}</h2></div>
      <div class="reel-wrap"><div class="reel-label">${lose.length > 1 || iLost ? (iLost && lose.length === 1 ? 'You have to' : 'They have to') : 'Has to'}</div>
        <div class="reel landed">${esc(v.consequence || 'the agreed consequence')}</div></div>
      ${done ? '<p class="mb0" style="color:var(--done)">✓ Done. Respect.</p>' : iLost && !served.includes(myId) ? '<button class="primary" data-action="cl-served">I did it</button><p class="small muted mb0">Post the proof in the feed first.</p>' : '<p class="small muted mb0">Waiting on proof…</p>'}
    </div>`;
  }

  // Live challenge for a league proof: stored per habit + day so closing the sheet can't reroll it.
  const chKey = (s) => `vault.lgch.${s.league}.${s.habit}.${s.day}`;
  function getCh(s) { try { return JSON.parse(localStorage.getItem(chKey(s))) || null; } catch (e) { return null; } }
  function setCh(s, ch) { try { localStorage.setItem(chKey(s), JSON.stringify(ch)); } catch (e) { /* private mode: lives in memory */ } s.ch = ch; }

  // v3.41: camera blocked or missing: say how to fix it, try again, or finish on a phone. Never a photo-less post.
  function camBlocked(s) {
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent), touch = matchMedia('(pointer: coarse)').matches;
    const how = !Camera.available() ? 'This browser can\'t use a camera.'
      : ios ? 'Open Settings › Safari › Camera, choose Allow, then come back.'
      : touch ? 'Tap the lock icon next to the address, then Permissions › Camera › Allow, then try again.'
      : 'Click the camera icon in the address bar, choose Allow, then try again.';
    const link = location.href.split('#')[0].replace(/[?&]noboot\b/, '') + (s.solo ? '#prove' : s.league ? `#/leagues/${s.league}/today` : '');
    return `<div class="card soft cam-blocked" role="alert"><strong>Camera blocked</strong>
      <p class="small">Proof has to be a live photo, so you need a working camera. ${how}</p>
      <div class="row"><button type="button" class="primary" data-action="cam-retry">Try again</button>
      ${touch ? '' : `<button type="button" data-action="cl-copylink" data-link="${esc(link)}">Copy link for your phone</button>`}</div>
      ${touch ? '' : '<p class="small muted mb0">No camera on this computer? Open the link on your phone and prove it there.</p>'}</div>`;
  }
  // v3.58 proof hours (rules: League.proofWindow). Times are the player's own, from where they picked the habit.
  const clock = (m) => m >= 1440 ? 'midnight' : m === 720 ? 'noon' : `${Math.floor(m / 60) % 12 || 12}${m % 60 ? ':' + pad2(m % 60) : ''} ${m < 720 ? 'AM' : 'PM'}`;
  const hoursText = (title) => { const w = League.proofWindow(title); if (!w) return ''; const a = clock(w.open), b = clock(w.close); return `${a.slice(-3) === b.slice(-3) ? a.slice(0, -3) : a} to ${b}`; };   // "4 to 7:30 AM"
  const proofHours = (h, tz) => League.proofState(h, League.minuteFor(h, now(), tz));
  function proveBtn(h, day, tz, cls) {
    const st = proofHours(h, tz), w = st === 'open' ? null : League.proofWindow(h.title);
    return `<button class="${cls}${w ? ' off-hours' : ''}" data-action="cl-prove" data-h="${esc(h.id)}" data-title="${esc(h.title)}" data-day="${day}">${st === 'early' ? `Opens ${clock(w.open)}` : st === 'late' ? `Closed ${clock(w.close)}` : 'Prove it'}</button>`;
  }
  // why a habit can't be proved right now, or '' when it can (checked on tap and again before posting)
  function hoursBlock(habitId) {
    const d = cloud.data, m = d && d.members && d.members.find(x => x.user_id === me()), h = m && (m.habits || []).find(x => x.id === habitId);
    const st = h ? proofHours(h, d.league.tz) : 'open';
    return st === 'open' ? '' : `${h.title}: prove it from ${hoursText(h.title)}.${st === 'late' ? ' Today’s hours are over.' : ''}`;
  }
  // a second or later draw says so on the photo and in the feed, so waiting for an easy one is visible
  const chLabel = (ch) => ch ? (ch.draws > 1 ? `Draw ${ch.draws}: ` : '') + ch.text : '';
  function leagueProveSheet(s) {
    const ch = s.ch || getCh(s);
    const t = Date.now();
    const chLive = !!(ch && t <= ch.expiresAt);
    const camOk = Camera.available() && !s.cameraError;
    const cat = Content.challengeCategory(s.title);
    let photo;
    if (!camOk && !s.shot) photo = camBlocked(s);
    else if (s.shot) photo = `<div class="challenge-card done"><span class="eyebrow">Challenge done</span><div class="ch-text">${esc(ch ? ch.text : '')}</div></div>
        <div class="cam-wrap"><img class="shot" src="${s.shot}" alt="your proof photo"></div>
        <div class="row cl-retake">${chLive ? `<button type="button" data-action="retake">Retake</button><span class="small muted">Retake open for <b class="num" data-chtimer="${ch.expiresAt}">${fmtClock(ch.expiresAt - t)}</b></span>` : '<span class="small muted">Photo taken in time. It counts.</span>'}</div>`;
    else if (!chLive) photo = `<div class="challenge-card sealed"><div class="seal" aria-hidden="true">?</div>
        <span class="eyebrow">${s.drop ? 'Same challenge for everyone' : `Live challenge · ${esc(cat.label)}`}</span>
        <p class="mb0">${s.drop ? (ch ? 'Time ran out. Open it again when you\'re ready.' : 'Everyone in the campaign gets the same challenge today. It\'s just for fun, no credits.') : ch ? 'Time ran out. Draw a new one when you\'re ready. The photo will show it was a redraw.' : 'A random action to do on camera. Your campaign sees the photo and can call sus.'}</p>
        <p class="small muted">You'll have <strong>2 minutes</strong> to take the photo.</p>
        <button type="button" class="primary big-cta" data-action="cl-reveal">${ch ? 'Draw a new challenge' : 'I\'m ready, reveal it'}</button></div>`;
    else photo = `<div class="challenge-card live">
          <div class="row spread"><span class="eyebrow">Your challenge</span><span class="ch-timer" data-chtimer="${ch.expiresAt}">${fmtClock(ch.expiresAt - t)}</span></div>
          <div class="ch-text">${esc(ch.text)}</div>
          <div class="ch-bar"><div data-chbar="${ch.issuedAt}|${ch.expiresAt}" style="width:${Math.max(0, (ch.expiresAt - t) / (ch.expiresAt - ch.issuedAt) * 100)}%"></div></div></div>
        <div class="cam-wrap"><video class="cam" id="cam" playsinline muted></video>
          <button type="button" class="cam-flip" data-action="flip-cam" aria-label="Switch between front and back camera"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/></svg></button></div>
        <button type="button" class="primary big-cta" data-action="cl-capture">Take photo</button>`;
    const ready = !!s.shot;   // v3.41: live photo only, never a post without one
    return `<div class="sheet-backdrop" data-action="close-sheet-backdrop"><div class="sheet" role="dialog" aria-modal="true" aria-label="Prove it">
      <button class="ghost close" data-action="close-sheet" aria-label="Close">✕</button>
      ${s.drop ? '<h2>Daily Drop</h2><p>One photo, same challenge for the whole campaign.</p>' : `<h2>Prove it</h2><p><strong>${esc(s.title)}</strong> · today only</p>`}
      <form data-form="cloud-proof">${photo}
        ${ready ? `<button class="primary big-cta" type="submit" ${cloud.busy ? 'disabled' : ''}>Post to the campaign</button>` : ''}
      </form></div></div>`;
  }

  // ---------- sheets (prove / redeem) ----------
  function sheet() {
    const s = ui.sheet;
    if (s.kind === 'prove-bet' || s.kind === 'prove-redemption') return proveSheet(s);
    if (s.kind === 'redeem') return redeemSheet(s);
    if (s.kind === 'prove-league') return leagueProveSheet(s);
    if (s.kind === 'profile') return profilePanel(s.id);
    return '';
  }

  function sheetTarget(s) { return s.kind === 'prove-bet' ? Core.betById(state, s.id) : Core.redemptionById(state, s.id); }
  function fmtClock(ms) { ms = Math.max(0, ms); const sec = Math.ceil(ms / 1000); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }

  function proveSheet(s) {
    const isBet = s.kind === 'prove-bet';
    const target = sheetTarget(s);
    if (!target || target.status !== 'active') { ui.sheet = null; return ''; }
    const tier = target.proofTier;
    const measured = target.measure && target.measure.kind !== 'binary';
    const camOk = Camera.available() && !s.cameraError;
    const t = now();
    const ch = target.challenge;
    const chLive = !!(ch && t <= ch.expiresAt);
    const cat = Content.challengeCategory(target.title);
    let photo = '';
    if (true) {   // v3.42: every solo goal is proved with a live photo
      void tier;
      if (!camOk && !s.shot) {
        photo = camBlocked({ solo: true });
      } else if (s.shot) {
        photo = `<div class="challenge-card done"><span class="eyebrow">Challenge done</span><div class="ch-text">${esc(ch ? ch.text : '')}</div></div>
          <div class="cam-wrap"><img class="shot" src="${s.shot}" alt="your proof photo"></div>
          <div class="row">${chLive ? `<button type="button" data-action="retake">Retake</button><span class="small muted">Retake open for <b class="num" data-chtimer="${ch.expiresAt}">${fmtClock(ch.expiresAt - t)}</b></span>` : '<span class="small muted">Photo taken in time. It counts.</span>'}</div>`;
      } else if (!chLive) {
        photo = `<div class="challenge-card sealed">
          <div class="seal" aria-hidden="true">?</div>
          <span class="eyebrow">Live challenge · ${esc(cat.label)}</span>
          <p class="mb0">${ch ? 'Time ran out. Draw a new one when you\'re ready.' : 'A random action to do on camera, so an old or staged photo won\'t work. It stays hidden until you\'re ready.'}</p>
          <p class="small muted">You'll have <strong>2 minutes</strong> to take the photo.</p>
          <button type="button" class="primary big-cta" data-action="reveal-challenge">${ch ? 'Draw a new challenge' : 'I\'m ready, reveal it'}</button>
        </div>`;
      } else {
        photo = `<div class="challenge-card live">
            <div class="row spread"><span class="eyebrow">Your challenge</span><span class="ch-timer" data-chtimer="${ch.expiresAt}">${fmtClock(ch.expiresAt - t)}</span></div>
            <div class="ch-text">${esc(ch.text)}</div>
            <div class="ch-bar"><div data-chbar="${ch.issuedAt}|${ch.expiresAt}" style="width:${Math.max(0, (ch.expiresAt - t) / (ch.expiresAt - ch.issuedAt) * 100)}%"></div></div>
          </div>
          <div class="cam-wrap"><video class="cam" id="cam" playsinline muted></video>
            <div class="cam-overlay">${target.proofCode}</div>
            <button type="button" class="cam-flip" data-action="flip-cam" aria-label="Switch between front and back camera"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/></svg></button>
          </div>
          <button type="button" class="primary big-cta" data-action="capture">Take photo</button>`;
      }
    }
    const ready = !!s.shot;
    return `<div class="sheet-backdrop" data-action="close-sheet-backdrop"><div class="sheet" role="dialog" aria-modal="true" aria-label="Prove it">
      <button class="ghost close" data-action="close-sheet" aria-label="Close">✕</button>
      <h2>Prove it</h2>
      <p><strong>${esc(target.title)}</strong> · ${esc(measureText(target.measure))} · ${countdown(target.deadline)}</p>
      <form data-form="proof" data-kind="${s.kind}" data-id="${target.id}">
        ${tier >= 1 ? photo : `<label class="row" style="font-weight:500"><input type="checkbox" name="attest" required style="width:auto"> I did this. On my honor.</label>`}
        ${ready ? `
          ${!isBet && measured ? `<label>How much did you do? <span class="hint">target ${target.measure.amount} ${esc(target.measure.unit)}; less than the target unlocks a share and uses a chance</span>
            <input name="done" type="number" min="0" step="any" value="${target.measure.amount}" required></label>` : ''}
          <label>Note <span class="hint">optional</span><input name="note" maxlength="200" placeholder="How did it go?"></label>
          <button class="primary big-cta" type="submit">${isBet ? 'Submit proof, keep my ' + fmtCredits(target.stake) + ' credits' : 'Submit proof'}</button>` : ''}
      </form></div></div>`;
  }

  function redeemSheet(s) {
    const e = Core.entryById(state, s.id);
    if (!e) { ui.sheet = null; return ''; }
    const bet = Core.betById(state, e.betId);
    const t = now();
    const origWindow = bet.deadline - bet.createdAt;
    const d = s.draft || (s.draft = {
      title: bet.title + ' (harder)',
      measureKind: bet.measure.kind === 'binary' ? 'quantity' : bet.measure.kind,
      measureAmount: Math.ceil(bet.measure.amount * RULES.HARDER_MULTIPLIER * 10) / 10,
      measureUnit: bet.measure.kind === 'binary' ? 'times' : bet.measure.unit,
      deadline: Math.min(e.decaysAt, t + Math.max(RULES.MIN_WINDOW_MS, Math.floor(origWindow * RULES.HARDER_WINDOW_FRACTION))),
      proofTier: bet.proofTier
    });
    const challenge = { measure: { kind: d.measureKind, amount: d.measureAmount, unit: d.measureUnit }, deadline: d.deadline, proofTier: d.proofTier };
    let dims = [];
    try { dims = Core.harderBy(bet, challenge, t); } catch (err) { dims = []; }
    const dimLabel = (k, on, text) => `<span class="pill ${on ? 'on' : 'off'}">${text}</span>`;
    const need = { quantity: `amount ≥ ${Core.round(bet.measure.amount * RULES.HARDER_MULTIPLIER)} ${esc(bet.measure.kind === 'binary' ? 'times' : bet.measure.unit)}`, deadline: `window ≤ ${fmtDur(origWindow * RULES.HARDER_WINDOW_FRACTION)}`, proof: 'stricter proof' };
    return `<div class="sheet-backdrop" data-action="close-sheet-backdrop"><div class="sheet" role="dialog" aria-modal="true">
      <button class="ghost close" data-action="close-sheet" aria-label="Close">✕</button>
      <h2>Earn it back</h2>
      <p>${fmtCredits(e.amount)} credits locked from <strong>${esc(bet.title)}</strong> (${esc(measureText(bet.measure))} in ${fmtDur(origWindow)}). ${e.chancesLeft} chance${e.chancesLeft === 1 ? '' : 's'} left.</p>
      <form data-form="redeem" data-id="${e.id}">
        <label>Challenge <input name="title" required maxlength="120" value="${esc(d.title)}"></label>
        <div class="form-row">
          <label>Measured as <select name="measureKind">
            <option value="quantity" ${d.measureKind === 'quantity' ? 'selected' : ''}>A quantity</option>
            <option value="duration" ${d.measureKind === 'duration' ? 'selected' : ''}>A duration</option>
          </select></label>
          <label>Amount &amp; unit <div class="row" style="flex-wrap:nowrap"><input name="measureAmount" type="number" min="0.1" step="any" value="${d.measureAmount}" style="max-width:40%"><input name="measureUnit" value="${esc(d.measureUnit)}"></div></label>
        </div>
        <div class="form-row">
          <label>Deadline <input type="datetime-local" name="deadline" value="${toLocalInput(d.deadline)}"></label>
          <label>Proof <select name="proofTier">
            <option value="0" ${d.proofTier === 0 ? 'selected' : ''}>Honor</option>
            <option value="1" ${d.proofTier === 1 ? 'selected' : ''}>Live photo</option>
          </select></label>
        </div>
        <div class="harder"><strong>Harder by:</strong>
          ${dimLabel('quantity', dims.includes('quantity') || dims.includes('duration'), need.quantity)}
          ${dimLabel('deadline', dims.includes('deadline'), need.deadline)}
          ${dimLabel('proof', dims.includes('proof'), need.proof)}
        </div>
        <p class="small muted mb0">Must finish before the entry decays (${esc(fmtWhen(e.decaysAt))}). Partial completion unlocks a proportional share.</p>
        <div><button class="primary big-cta" type="submit" ${dims.length ? '' : 'disabled'}>${dims.length ? 'Start this challenge' : 'Not harder yet'}</button></div>
      </form></div></div>`;
  }

  // ---------- after render ----------

  async function afterRender() {
    mountIntro();
    if (window.Halo) window.Halo.attach(app.querySelector('.halo-stage'));
    if (window.Stack) { window.Stack.attach(app.querySelector('.stk-stage')); if (ui.cf && ui.tab === 'create') { window.Stack.step(ui.cf.step); window.Stack.severity(cfSeverity(ui.cf)); stackTexts(); } }
    document.body.classList.toggle('hero-home', !!app.querySelector('.hstill'));
    setHeaderHeight();
    animateCounts();
    if (ui.tab === 'settings') attachLock(); else if (window.VaultLock) window.VaultLock.detach();
    if (GLASS_TABS.includes(ui.tab)) attachGlass(); else if (window.VaultGlass) window.VaultGlass.detach();
    if (app.querySelector('.bp-fig')) { if (window.Avatar && !Setup.body(needsSetup() ? ob.sex : ui.avPick)) window.Avatar.detach(); attachPick(); }
    else if (ui.tab === 'avatar') attachAvatar(); else if (window.Avatar) window.Avatar.detach();
    syncAvatarNav();
    if (ui.tab === 'room') { animateReel(); afterRoom(); attachRidges(); maybeTour(); }
    else if (tour) endTour();
    else if (window.Ridge) window.Ridge.detach();
    exampleTick();
    attachMap();
    if (ui.tab === 'leagues' && cloud.ready) loadSummaries();
    Stage.ambient({ league: 'room', leagues: 'chips', create: 'felt', join: 'felt', room: 'lounge' }[ui.tab] || 'room');
    if (!ui.noStagger) Stage.stagger(app); ui.noStagger = false;
    arrivePage();
    VaultCue.update([ui.tab, ui.roomId, ui.roomSub, ui.tab === 'create' && ui.cf ? ui.cf.step : ''].join('|'), needsSetup());
    const cf = app.querySelector('form[data-form="cloud-create"]'); if (cf) updateTicket(cf);
    const xp = app.querySelector('[data-xp]');
    if (xp) {
      const to = Number(xp.dataset.xp);
      xp.style.width = (ui.lastXp == null ? 0 : ui.lastXp) + '%';
      requestAnimationFrame(() => requestAnimationFrame(() => { xp.style.width = to + '%'; }));
      ui.lastXp = to;
    }
    // focus the first field of an open sheet
    const first = sheetRoot.querySelector('input:not([type=hidden]):not([type=checkbox]), select, textarea, button.primary');
    if (first && !sheetRoot.contains(document.activeElement)) setTimeout(() => first.focus(), 0);
    // proof thumbnails from IndexedDB
    app.querySelectorAll('img[data-media]').forEach(img => Storage.getMedia(img.dataset.media).then(url => { if (url) img.src = url; else img.remove(); }));
    // camera
    const video = document.getElementById('cam');
    if (video && !ui.sheet.shot) {
      try { await Camera.start(video); }
      catch (err) { ui.sheet.cameraError = err && err.message ? err.message : 'permission denied'; Camera.stop(); render(); }
    } else if (!video) Camera.stop();
  }

  // v3.62: on Solo, Avatar, Settings and Create the big animation comes in first, then the content. Once per arrival:
  // the page you're already on never replays it. (Home does the same in css, held until the loading screen is gone.)
  const ARRIVALS = {
    today: ['.sl .stg-stage, .sl .stg-frame', '.sl > .sl-away, .sl > .stg-top, .sl-read > *, .stg-side > *, .sl .stg-row > *'],
    settings: ['.st .stg-stage, .st .stg-frame', '.st > .stg-top, .st .stg-log, .st .stg-side > *, .st .stg-sec'],
    avatar: ['.av-stage', '.av-top, .av-left > *, .av-right > *, .av-path'],
    create: ['.stk-stage', '.stk-top, .stk-panel'],
  };
  function arrivePage() {
    const A = ARRIVALS[ui.tab], main = A ? [...app.querySelectorAll(A[0])] : [];
    if (!main.length) { ui.arrived = null; return; }                 // still loading, or a page without one
    if (ui.arrived === ui.tab) return;
    ui.arrived = ui.tab; Stage.arrive(main, [...app.querySelectorAll(A[1])]);
  }

  // live countdowns without re-rendering
  setInterval(() => {
    const t = now();
    document.querySelectorAll('[data-countdown]').forEach(el => {
      const left = Number(el.dataset.countdown) - t;
      el.textContent = left < 0 ? 'overdue' : fmtDur(left) + (el.dataset.label ? ' ' + el.dataset.label : '');
      el.classList.toggle('urgent', left < HOUR); el.classList.toggle('soon', left >= HOUR && left < 6 * HOUR);
    });
    let expired = false;
    document.querySelectorAll('[data-chtimer]').forEach(el => {
      const left = Number(el.dataset.chtimer) - t;
      el.textContent = fmtClock(left); el.classList.toggle('urgent', left < 30 * 1000);
      if (left <= 0) expired = true;
    });
    document.querySelectorAll('[data-chbar]').forEach(el => {
      const [a, b] = el.dataset.chbar.split('|').map(Number);
      el.style.width = Math.max(0, (b - t) / (b - a) * 100) + '%';
    });
    if (expired && ui.sheet && ui.sheet.shot && document.querySelector('.cl-retake [data-action=retake]')) render();
    if (expired && ui.sheet && !ui.sheet.shot) { toast('Time ran out. Draw a new challenge when you\'re ready.', 'lock'); render(); }
  }, 1000);
  setInterval(() => { if (!ui.sheet) tickAndMaybeRender(); }, 30 * 1000);

  // ---------- celebration ----------
  function celebrate() {
    if (reducedMotion()) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const c = document.createElement('canvas');
    c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:55';
    c.width = innerWidth * dpr; c.height = innerHeight * dpr; document.body.appendChild(c);
    const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
    const colors = ['#d7dbe1', '#d7dbe1', '#2a2d32', '#6b717a', '#b89b6a'];
    const W = innerWidth, H = innerHeight;
    const parts = Array.from({ length: 70 }, () => ({
      x: W / 2 + (Math.random() - .5) * 60, y: H * .42, vx: (Math.random() - .5) * 13, vy: -Math.random() * 13 - 5,
      r: 8 + Math.random() * 6, col: colors[Math.floor(Math.random() * colors.length)], spin: Math.random() * 6, vs: .08 + Math.random() * .18
    }));
    function chip(p) {
      const sx = Math.abs(Math.cos(p.spin)) * .85 + .15; // coin-flip squash
      ctx.save(); ctx.translate(p.x, p.y); ctx.scale(sx, 1);
      // v3.42: the hex credit mark, not a casino chip
      const hex = (r) => { ctx.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k - Math.PI / 2; ctx[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); };
      ctx.strokeStyle = p.col === '#2a2d32' ? '#6b717a' : p.col; ctx.lineWidth = 1.4; hex(p.r); ctx.stroke();
      ctx.globalAlpha *= .5; hex(p.r * .55); ctx.stroke(); ctx.globalAlpha /= .5;
      ctx.restore();
    }
    const t0 = performance.now();
    (function frame(t) {
      const dt = (t - t0) / 1000;
      ctx.clearRect(0, 0, W, H);
      ctx.globalAlpha = Math.max(0, Math.min(1, (2.3 - dt) / .5));
      for (const p of parts) { p.vy += .42; p.vx *= .995; p.x += p.vx; p.y += p.vy; p.spin += p.vs; chip(p); }
      if (dt < 2.3) requestAnimationFrame(frame); else c.remove();
    })(t0);
  }

  // ---------- sample data ----------
  function loadSample() {
    const t = now();
    const mk = (title, over, when) => Core.placeBet(state, Object.assign({ title, stake: 10, deadline: when + 24 * HOUR, proofTier: 1, destination: Content.DESTINATIONS[1], measure: { kind: 'binary' } }, over), when);
    // won bet, 3 days ago
    const w = mk('Read 20 pages', { stake: 10, measure: { kind: 'quantity', amount: 20, unit: 'pages' }, why: 'Finish the book before the test.' }, t - 3 * DAY);
    Core.submitBetProof(state, w.id, { kind: 'self', cameraUnavailable: true, note: 'Sample' }, t - 3 * DAY + 5 * HOUR);
    // redeemed entry: locked 5 days ago, redeemed 4 days ago
    const r0 = mk('Run 3 km', { stake: 15, measure: { kind: 'quantity', amount: 3, unit: 'km' } }, t - 6 * DAY);
    Core.tick(state, t - 5 * DAY + HOUR);
    const e0 = Core.entryForBet(state, r0.id);
    const red0 = Core.createRedemption(state, e0.id, { title: 'Run 5 km', measure: { kind: 'quantity', amount: 5, unit: 'km' }, deadline: t - 4 * DAY + 12 * HOUR, proofTier: 1 }, t - 5 * DAY + 2 * HOUR);
    Core.submitRedemptionProof(state, red0.id, { kind: 'self', cameraUnavailable: true, done: 5, note: 'Sample' }, t - 4 * DAY + 3 * HOUR);
    Core.setWhatGotInTheWay(state, e0.id, 'Rain, and no indoor backup plan.');
    // locked entry with 2 chances left: placed 2 days ago, missed, one failed attempt
    const l = mk('Study 45 minutes', { stake: 20, measure: { kind: 'duration', amount: 45, unit: 'minutes' }, why: 'Chem exam Friday.' }, t - 2 * DAY);
    Core.tick(state, t - DAY + HOUR);
    const e1 = Core.entryForBet(state, l.id);
    Core.createRedemption(state, e1.id, { title: 'Study 70 minutes', measure: { kind: 'duration', amount: 70, unit: 'minutes' }, deadline: t - 6 * HOUR, proofTier: 1 }, t - DAY + 2 * HOUR);
    Core.tick(state, t - 5 * HOUR);
    Core.setWhatGotInTheWay(state, e1.id, 'Started at 10pm. Too late.');
    // active bets
    mk('Run 5 km', { stake: 25, deadline: t + 20 * HOUR, measure: { kind: 'quantity', amount: 5, unit: 'km' }, why: 'Race in March.' }, t - 2 * HOUR);
    mk('No phone after 10pm', { stake: 5, proofTier: 0, deadline: t + 3 * DAY, destination: Content.DESTINATIONS[2] }, t - 30 * MIN);
    if (!state.settings.name) state.settings.name = '';
  }

  function download(filename, text) {
    const blob = new Blob([text], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function tryRun(fn, okMsg) {
    try { const r = fn(); if (okMsg) toast(okMsg); commit(); return r; }
    catch (err) { toast(err.message); return null; }
  }

  // =====================================================================
  // v3 leagues: routes, My Leagues, the create flow, the league page, the lounge
  // =====================================================================
  const I = (d) => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICON = {
    drop: I('<path d="M12 3v10"/><path d="M8 9l4 4 4-4"/><rect x="4" y="15" width="16" height="5" rx="1"/>'),
    flame: I('<path d="M12 21c3.6 0 6-2.5 6-5.8 0-3.6-2.7-5.6-3.6-9.2-1.7 1.4-2.6 3-2.7 4.9C10.6 9.8 9.9 8.6 9.6 7 7.6 9 6 11.6 6 15.2 6 18.5 8.4 21 12 21z"/><path d="M12 21c-1.6 0-2.7-1.2-2.7-2.8 0-1.8 1.4-2.9 2.7-4.6 1.3 1.7 2.7 2.8 2.7 4.6 0 1.6-1.1 2.8-2.7 2.8z"/>'),
    cali: I('<path d="M3 4h18"/><path d="M8 4v2.5M16 4v2.5"/><circle cx="12" cy="9.2" r="1.5"/><path d="M8 6.5l4 4.2 4-4.2"/><path d="M12 10.7v5.3l-2 5M12 16l2 5"/>'),
    custom: I('<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M12 8.5v7M8.5 12h7"/>'),
    move: I('<circle cx="14.5" cy="4.5" r="1.6"/><path d="M8 21l3-6 3 2.5V21"/><path d="M6.5 11.5 10 8.5l4 1 2.5 3"/><path d="M11 15l1.5-5.5"/>'),
    eat: I('<path d="M7 3v8a2 2 0 0 0 2 2v8"/><path d="M5 3v5a2 2 0 0 0 4 0V3"/><path d="M17 21V3c-2 1.5-3 4-3 7v3h3"/>'),
    sleep: I('<path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.5 6.5 0 0 0 10 10z"/>'),
    morning: I('<path d="M4 18h16"/><path d="M7 18a5 5 0 0 1 10 0"/><path d="M12 6v3M5.6 9.6l1.8 1.8M18.4 9.6l-1.8 1.8M3 14h2M19 14h2"/>'),
    mind: I('<path d="M12 18c-4 0-7-2-8-5 3 0 6 1 8 5z"/><path d="M12 18c4 0 7-2 8-5-3 0-6 1-8 5z"/><path d="M12 18c-2-2-2.5-6 0-10 2.5 4 2 8 0 10z"/>'),
    spirit: I('<path d="M12 3c2.4 2.8 2.4 5.6 0 8-2.4-2.4-2.4-5.2 0-8z"/><path d="M9 11h6v9H9z"/><path d="M6 20h12"/>'),
    school: I('<path d="M3 9l9-4.5L21 9l-9 4.5z"/><path d="M7 11v5c2.5 2 7.5 2 10 0v-5"/><path d="M21 9v6"/>'),
    read: I('<path d="M3 5.5c3-1 6-1 9 1v13c-3-2-6-2-9-1z"/><path d="M21 5.5c-3-1-6-1-9 1v13c3-2 6-2 9-1z"/>'),
    home: I('<path d="M4 11l8-6.5 8 6.5"/><path d="M6 10v10h12V10"/><path d="M10 20v-5h4v5"/>'),
    screen: I('<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/>'),
    money: I('<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6.5 9.5v5M17.5 9.5v5"/>'),
    create: I('<path d="M4 20l4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10z"/><path d="M14 7l3 3"/>'),
    career: I('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2"/><path d="M3 12h18"/>'),
    kind: I('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>'),
    quit: I('<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>'),
    mark: I('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5"/><path d="M12 3.5v2.5M3.5 12H6M18 12h2.5M12 18v2.5"/><path d="M13.6 3.7 11 9.2l2.6 2.2-2.4 3.6 1.2 5.3" stroke-width="1.9"/>'),
    reckoning: I('<path d="M6 3h6.5l-1.4 4.6 2 3.1-2 3.7 1.4 6.6H6a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 6 3z"/><path d="M15.4 3H18a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 18 21h-1.6l-1.4-6.6 2-3.7-2-3.1z"/>'),
    ruin: I('<rect x="3" y="3" width="18" height="18" rx="1.5"/><rect x="5.5" y="5.5" width="13" height="13" rx=".5" stroke-width="1"/><path d="M8.5 12.2a3.5 3.5 0 1 1 7 0c0 1.2-.6 2-1.2 2.4v1.6H9.7v-1.6c-.6-.4-1.2-1.2-1.2-2.4z"/><circle cx="10.6" cy="12" r=".8" fill="currentColor"/><circle cx="13.4" cy="12" r=".8" fill="currentColor"/>'),
    laurel: I('<path d="M12 20.5v-3"/><path d="M8.5 18.5C5.5 16.5 4 12.5 5 8.5"/><path d="M15.5 18.5c3-2 4.5-6 3.5-10"/><path d="M5 10c1.6.1 2.6 1.2 2.6 2.7M5.8 14.2c1.5 0 2.7 1 3 2.4M19 10c-1.6.1-2.6 1.2-2.6 2.7M18.2 14.2c-1.5 0-2.7 1-3 2.4M6.2 6.2c1.2.4 2 1.4 2 2.6M17.8 6.2c-1.2.4-2 1.4-2 2.6"/>'),
    gilded: I('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5.5"/><path d="M12 8.8l1 2.1 2.2.3-1.6 1.5.4 2.2-2-1.1-2 1.1.4-2.2-1.6-1.5 2.2-.3z"/>'),
    sovereign: I('<path d="M4 17 3 8l5 4 4-6.5L16 12l5-4-1 9z"/><path d="M4 20.5h16"/>'),
    neither: I('<circle cx="12" cy="12" r="8.5"/><path d="M8 12h8"/>'),
    back: I('<path d="M15 5l-7 7 7 7"/>'),
    camera: I('<path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
    reply: I('<path d="M10 7 4 12l6 5"/><path d="M4 12h10a6 6 0 0 1 6 6"/>'),
    replay: I('<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4h4"/>'),
    plus: I('<path d="M12 5v14M5 12h14"/>'),
    share: I('<path d="M12 4v11"/><path d="M8 8l4-4 4 4"/><path d="M5 13v6h14v-6"/>'),
    x: I('<path d="M6 6l12 12M18 6 6 18"/>'),
    check: I('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    chev: I('<path d="M9 5l7 7-7 7"/>'),
    minus: I('<path d="M5 12h14"/>')
  };
  const LEVEL = (l) => `<span class="lvl lvl-${l}">${Content.LEVEL_NAMES[l]}</span>`;
  // difficulty as four small bars (Light 1 .. Elite 4), and a player's daily load (sum of their habits' levels)
  const PIPS = (l) => `<span class="pips p${l}" role="img" aria-label="${Content.LEVEL_NAMES[l]}">${[1, 2, 3, 4].map(i => `<i class="${i <= l ? 'on' : ''}"></i>`).join('')}</span>`;
  const LOAD = (habits) => League.dailyLoad(habits);
  const LV_SUB = ['', 'Easy to keep up', 'Takes real effort', 'Pushes you daily', 'All in, no days off'];
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const durLabel = (n, unit) => `${n} ${n === 1 ? unit.slice(0, -1) : unit}`;
  const daysLabel = (d) => d % 30 === 0 && d >= 30 ? durLabel(d / 30, 'months') : d % 7 === 0 ? durLabel(d / 7, 'weeks') : durLabel(d, 'days');
  // Player mark: a mirrored 5×5 dot glyph drawn from the player's id, in their colour (same dotted language as the peaks).
  // Every player gets their own pattern, so it reads like a signature rather than an initial.
  const glyphCache = {};
  function glyph(seed) {
    if (glyphCache[seed]) return glyphCache[seed];
    let h = 2166136261; for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const r = () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return (h >>> 0) / 4294967296; };
    const cells = []; let on = 0;
    for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) { const lit = r() < 0.5; if (lit) { on++; cells.push([x, y]); if (x < 2) cells.push([4 - x, y]); } }
    if (on < 4) cells.push([2, 1], [1, 2], [3, 2], [2, 3]);
    const dots = cells.map(([x, y]) => `<rect x="${3 + x * 4}" y="${3 + y * 4}" width="2.6" height="2.6"/>`).join('');
    return (glyphCache[seed] = `<svg viewBox="0 0 26 26" aria-hidden="true">${dots}</svg>`);
  }
  const gava = (m, cls = '') => `<span class="gava gx ${cls}" style="--ava:${m && m.color || '#777'}" aria-hidden="true">${glyph(String((m && (m.id || m.user_id || m.name)) || '?'))}</span>`;

  // ---------- routes ----------
  function routeOf(hash) {
    const h = (hash || '').replace(/^#/, '');
    let m;
    if ((m = /^join=([A-Za-z0-9]{4,8})$/.exec(h)) || (m = /^\/join\/([A-Za-z0-9]{4,8})$/.exec(h))) return { tab: 'join', code: m[1].toUpperCase() };
    if (h === '/leagues/new') return { tab: 'create' };
    if ((m = /^\/leagues\/([0-9a-f-]{36})\/edit$/.exec(h))) return { tab: 'create', edit: m[1] };
    if ((m = /^\/leagues\/([0-9a-f-]{36}|example)\/today$/.exec(h))) return { tab: 'room', id: m[1], sub: 'today' };
    if ((m = /^\/leagues\/([0-9a-f-]{36})$/.exec(h))) return { tab: 'room', id: m[1] };
    if (h === '/leagues/mock' && MOCK) return { tab: 'room', id: 'mock' };
    if (h === '/leagues/mock/today' && MOCK) return { tab: 'room', id: 'mock', sub: 'today' };
    if (h === '/leagues/example') return { tab: 'room', id: 'example' };
    if ((m = /^\/leagues\/([a-z-]+)$/.exec(h)) && Demo.isGroup(m[1])) return { tab: 'room', id: m[1] };
    if (h === '/leagues') return { tab: 'leagues' };
    if (h === '' || h === '/' || h === 'league') return { tab: 'league' };
    return { tab: TABS.includes(h) ? h : 'league' };
  }
  function hashOf(r) {
    if (r.tab === 'league') return '#/';
    if (r.tab === 'leagues') return '#/leagues';
    if (r.tab === 'create') return r.edit ? `#/leagues/${r.edit}/edit` : '#/leagues/new';
    if (r.tab === 'room') return '#/leagues/' + r.id + (r.sub ? '/' + r.sub : '');
    if (r.tab === 'join') return '#/join/' + r.code;
    return '#' + r.tab;
  }
  function go(hash) { if (location.hash === hash) applyRoute(); else location.hash = hash; }
  function setTab(tab) { go(hashOf(routeOf('#' + tab))); }
  function applyRoute() {
    const r = routeOf(location.hash);
    const canon = hashOf(r);
    if (location.hash !== canon) history.replaceState(null, '', canon);
    const prevTab = ui.tab;
    ui.tab = r.tab; ui.roomId = r.id || null; ui.roomSub = r.sub || null;
    // first time anyone opens Leagues: walk them through the demo campaign
    if (r.tab === 'join') {
      if (cloud.joinCode !== r.code) { cloud.joinCode = r.code; cloud.preview = null; cloud.preview2 = null; cloud.previewErr = null; ui.jp = null; if (cloud.ready) loadPreview(); }
    } else if (prevTab === 'join') { cloud.joinCode = null; }
    if (r.tab === 'create' && r.edit) {   // v3.56: the host edits an open lobby in the same steps
      const d = cloud.current === r.edit ? cloud.data : null;
      if (d && canEdit(d)) { if (ui.cf && !ui.cf.edit) ui.cfDraft = ui.cf; ui.cf = cfFrom(d); }
      else if (!ui.cf || ui.cf.edit !== r.edit) { history.replaceState(null, '', '#/leagues/' + r.edit); applyRoute(); return; }   // opened cold: the lobby loads first
    } else if (r.tab === 'create' && (!ui.cf || ui.cf.edit)) { ui.cf = ui.cfDraft || cf0(); ui.cfDraft = null; }
    if (r.tab !== 'settings') ui.stgOpen = null;   // every visit to Settings starts with the sections closed
    if (r.tab !== 'leagues') { ui.cmCode = false; for (const id in cloud.summ) if (cloud.summ[id].failed) delete cloud.summ[id]; }   // done with the code; what didn't load gets another try next time
    if (r.tab !== 'room' && cloud.current) { Cloud.unsubscribe(); cloud.current = null; cloud.data = null; }
    document.body.dataset.tab = ui.tab;
    const lit = ui.tab === 'bets' || ui.tab === 'prove' ? 'today' : ['leagues', 'create', 'room', 'join'].includes(ui.tab) ? 'leagues' : ui.tab;
    document.querySelectorAll('.tabs a').forEach(a => a.classList.toggle('active', a.dataset.nav === lit));
    if (ui.tab === 'prove' && !ui.sheet) {
      Core.tick(state, now());
      const due = dueItems();
      if (due.length === 1) ui.sheet = { kind: due[0].kind, id: due[0].item.id };
    }
    const first = !ui.routed; ui.routed = true;
    const brand = !!ui.brandNext; ui.brandNext = false;
    if (first) render(); else Stage.transition(() => { render(); toTop(); }, { brand });   // toTop: tapping the tab you are on also goes up
  }

  // ---------- home ----------
  function home() {
    cloudBoot();
    return heroStill({ story: true });   // the figure + its scroll story; the demo chat, season strip and closing stay cut (v3.20)
  }

  // ---------- Avatar (v3.31) ----------
  // Your figure of light. One level per PERFECT DAY: a calendar day on which you proved every habit in every campaign
  // that was live that day (today counts the moment you finish). Levels only go up: perfect days are also kept in
  // localStorage, so leaving a campaign never takes them away. js/avatar.js draws it; AV_STEPS = the pieces it gains.
  const AV_STEPS = [
    { lv: 1, key: 'dial', name: 'Floor dial', say: 'A turning dial under your feet' },
    { lv: 2, key: 'halo', name: 'Halo', say: 'A ring of light behind your head' },
    { lv: 3, key: 'scan', name: 'Scan line', say: 'Light that runs up your body' },
    { lv: 4, key: 'core', name: 'Red core', say: 'A red core in your chest' },
    { lv: 5, key: 'orbit', name: 'Orbit', say: 'A ring with two satellites' },
    { lv: 7, key: 'sparks', name: 'Sparks', say: 'Sparks rising around you' },
    { lv: 10, key: 'cage', name: 'Cage', say: 'A geodesic cage of light' },
    { lv: 14, key: 'orbit2', name: 'Second orbit', say: 'A dashed orbit and a tick dial' },
    { lv: 21, key: 'gold', name: 'Gold', say: 'Your edges turn gold' },
    { lv: 30, key: 'lattice', name: 'Lattice', say: 'Gold lines across your body' },
    { lv: 45, key: 'aura', name: 'Aura', say: 'A sphere of light around you' },
    { lv: 60, key: 'crown', name: 'Crown', say: 'A crown of light' },
  ];
  window.AV_STEPS = AV_STEPS;
  const AV_RANKS = [[60, 'Ascended'], [45, 'Radiant'], [21, 'Gilded'], [10, 'Forged'], [5, 'Charged'], [1, 'Kindled'], [0, 'Outline']];
  const avRank = (lv) => AV_RANKS.find(([n]) => lv >= n)[1];
  const AV_KEY = 'vault.avatar.v1';
  function avStore() { try { return Object.assign({ sex: null, seen: null, days: [], revealed: false }, JSON.parse(localStorage.getItem(AV_KEY) || '{}')); } catch (e) { return { sex: null, seen: null, days: [], revealed: false }; } }
  function avSave(s) { try { localStorage.setItem(AV_KEY, JSON.stringify(s)); } catch (e) { /* private mode */ } }
  // the body you chose, or null. Also kept in memory, so private browsing (nothing saves) doesn't ask again and again.
  const avSex = () => Setup.body(avStore().sex) || Setup.body(ui.avSex);
  function setAvSex(sex) { ui.avSex = sex; const st = avStore(); st.sex = sex; avSave(st); }
  const av = { full: {}, loading: false, at: 0, info: null };
  // OWNER PREVIEW: only the owner can preview levels, level-ups and the demo player. Unlock once per device with
  // ?owner=<private key> (only its SHA-256 is in this file; the key itself is kept on that device). ?owner=off locks again.
  const OWNER_HASH = 'f6bc323030beb3c688dfeddfd37e1c189432d5d7954b09fedb7037bdd5653b10';
  let ownerOK = false;
  const sha256 = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');
  (async () => {
    await Promise.resolve();   // let the rest of this file load first: rendering earlier hit names not yet defined (avEligible, GLASS_TABS)
    try {
      const sp = new URLSearchParams(location.search), given = sp.get('owner');
      if (given != null) {
        if (given === 'off') { localStorage.removeItem('vault.owner'); toast('Owner preview off'); }
        else if (await sha256(given) === OWNER_HASH) { localStorage.setItem('vault.owner', given); toast('Owner preview on', 'win'); }
        sp.delete('owner'); const qs = sp.toString();
        history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
      }
      const kept = localStorage.getItem('vault.owner');
      ownerOK = !!(kept && await sha256(kept) === OWNER_HASH);
    } catch (e) { ownerOK = false; }
    if (ownerOK) { const q = new URLSearchParams(location.search); if (q.has('avdemo')) ui.avDemo = true; if (q.get('avlv') != null && !isNaN(+q.get('avlv'))) ui.avLv = Math.max(0, +q.get('avlv') | 0); }
    av.info = null; render();
  })();
  // demo: an experienced player in The Inner Circle (the sample campaign), owner only
  const avDemo = () => ownerOK && !!ui.avDemo;
  const avMock = () => ownerOK && !!MOCK;
  const avPreview = () => avDemo() || avMock() || (ownerOK && ui.avLv != null);   // preview: never saves anything
  const AV_DEMO_STATS = { level: 38, streak: 12, best: 19 };
  const ymdAdd = (ymd, n) => { const d = new Date(ymd + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  // the campaigns the avatar reads: your real ones (or the test campaign with ?mock)
  function avLeagues() {
    if (avDemo()) return [{ g: { id: EXAMPLE_ID }, d: exampleLeague(), me: 'u1' }];
    if (avMock()) return [{ g: { id: 'mock' }, d: mockLeague(false), me: 'u1' }];
    return (cloud.leagues || []).filter(g => av.full[g.id]).map(g => ({ g, d: av.full[g.id], me: (Cloud.me() || {}).id }));
  }
  const avEligible = () => !!(ownerOK || avDemo() || avMock() || (cloud.ready && Cloud.available() && Cloud.profile() && cloud.leagues && cloud.leagues.length));
  async function avLoad(force) {
    if (avDemo() || avMock() || av.loading || !avEligible()) { avCompute(); return; }
    if (!force && Date.now() - av.at < 60e3) return;
    av.loading = true;
    await Promise.all((cloud.leagues || []).map(async g => { try { av.full[g.id] = await Cloud.load(g.id); } catch (e) { /* skip that one */ } }));
    av.loading = false; av.at = Date.now();
    avCompute();
    if (ui.tab === 'avatar') render(); else syncAvatarNav();
  }
  function avCompute() {
    const st = avStore(), byDate = {}, today = [], matches = [];
    for (const { g, d, me: myId } of avLeagues()) {
      if (!d || !d.league || d.league.rules !== 2 || !d.league.starts_on || !myId) continue;
      const t = Cloud.today(d.league), v = League.tableFromCloud(d, t, myId), mine = v.members.find(m => m.id === myId);
      if (!mine || !mine.habits.length) continue;
      const last = Math.min(t, v.days - 1);
      for (let day = 0; day <= last; day++) {
        const date = ymdAdd(d.league.starts_on, day), ok = v.complete(myId, day);
        const val = ok ? 1 : day < t ? 0 : -1;               // -1: today, not finished yet
        byDate[date] = byDate[date] == null ? val : Math.min(byDate[date], val);
      }
      if (v.started && !v.finished) {
        const done = v.provedToday(myId, v.day), sched = v.schedule[v.day] || { pairs: [] };
        const pair = sched.pairs.find(p => p.includes(myId)), opp = pair ? (pair[0] === myId ? pair[1] : pair[0]) : null, oppM = opp && v.members.find(m => m.id === opp);
        mine.habits.forEach(h => today.push({ lg: g.id, lgName: v.name, h, done: done.includes(h.id), day: v.day }));
        matches.push({ lg: g.id, name: v.name, day: v.day, days: v.days, opp: oppM ? oppM.name : null, oppDone: opp ? v.provedToday(opp, v.day).length : 0, oppAll: oppM ? oppM.habits.length : 0,
          myDone: done.length, myAll: mine.habits.length, stake: v.stake[myId], oppStake: opp ? v.stake[opp] : 0, chips: v.chips[myId], rank: v.rows.findIndex(r => r.id === myId) + 1, n: v.members.length });
      }
    }
    const perfect = new Set(st.days.concat(Object.keys(byDate).filter(k => byDate[k] === 1)));
    if (!avMock() && !avDemo()) { st.days = [...perfect].sort(); avSave(st); }   // real perfect days only (a level preview doesn't touch them)
    let lvl = perfect.size;
    const q = ownerOK && ui.avLv != null ? ui.avLv : null; if (q != null) lvl = q;   // owner preview
    // streak: perfect days in a row, ending today (or yesterday while today is still open)
    const td = new Date(now()); const iso = (x) => new Date(x.getTime() - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    let cur = iso(td); if (!perfect.has(cur)) { td.setDate(td.getDate() - 1); cur = iso(td); }
    let streak = 0; while (perfect.has(cur)) { streak++; td.setDate(td.getDate() - 1); cur = iso(td); }
    const sorted = [...perfect].sort(); let best = 0, run = 0, prev = null;
    for (const s of sorted) { run = prev && ymdAdd(prev, 1) === s ? run + 1 : 1; best = Math.max(best, run); prev = s; }
    if (avDemo()) { lvl = q != null ? lvl : AV_DEMO_STATS.level; streak = AV_DEMO_STATS.streak; best = AV_DEMO_STATS.best; }
    av.info = { level: lvl, streak, best: Math.max(best, streak), today, matches, perfectToday: today.length > 0 && today.every(x => x.done) };
    return av.info;
  }
  // the nav item appears (with a dissolve, once) as soon as you have an account and a campaign
  function syncAvatarNav() {
    const a = document.querySelector('.tabs a[data-nav="avatar"]'); if (!a) return;
    const on = avEligible();
    if (!on) { a.hidden = true; return; }
    const st = avStore();
    if (a.hidden) {
      a.hidden = false;
      if (!st.revealed && !avMock() && !avDemo()) { a.classList.add('av-reveal'); st.revealed = true; avSave(st); setTimeout(() => a.classList.remove('av-reveal'), 3600); }
      if (!av.info) avLoad();
    }
    const info = av.info, seen = st.seen;
    a.classList.toggle('av-pip', !!(info && seen != null && info.level > seen && ui.tab !== 'avatar'));
  }
  function avatarView() {
    cloudBoot();
    if (!avEligible()) return cloud.ready ? `<section class="av av-empty"><div><h1 class="av-title">Avatar</h1><p>Join or start a campaign to wake your avatar. It levels up every perfect day: every habit proved.</p><a class="av-btn" href="#/leagues">My campaigns</a></div></section>`
      : `<section class="av av-empty"><p>Loading</p></section>`;
    // never show an avatar nobody chose: friends who joined by invite and people who skipped setup are asked here, once
    if (!avSex()) return `<section class="av av-empty av-gate"><div><h1 class="av-title">Pick your avatar</h1><p>It gains a level every day you prove all your habits. Only you see it, and you can switch later.</p>
      ${bodyPick(Setup.body(ui.avPick), 'av-pick')}<button type="button" class="av-btn bp-go" data-action="av-pick-go" ${Setup.body(ui.avPick) ? '' : 'disabled'}>Continue</button></div></section>`;
    if (!av.info) { avLoad(); avCompute(); }
    const info = av.info || { level: 0, streak: 0, best: 0, today: [], matches: [] }, st = avStore();
    const sex = avSex(), L = info.level;
    const next = AV_STEPS.find(s => s.lv > L), prevLv = (AV_STEPS.filter(s => s.lv <= L).pop() || { lv: 0 }).lv;
    const pct = next ? Math.round((L - prevLv) / (next.lv - prevLv) * 100) : 100;
    const left = info.today.filter(x => !x.done), total = info.today.length;
    const tasks = total ? info.today.map(x => `<li class="av-task${x.done ? ' ok' : ''}">
        <span class="av-tick" aria-hidden="true">${x.done ? ICON.check : ''}</span>
        <span class="av-tt"><strong>${esc(x.h.title)}</strong>${info.matches.length > 1 ? `<span>${esc(x.lgName)}</span>` : ''}</span>
        ${x.done ? '<span class="av-ok">Done</span>' : `<a class="av-go" href="#/leagues/${esc(x.lg)}/today">Prove it</a>`}</li>`).join('')
      : '<li class="av-task none">No live campaign today.</li>';
    const todayHead = !total ? 'Nothing due today' : !left.length ? 'Perfect day. Level earned.' : `${total - left.length} of ${total} done`;
    const matches = info.matches.map(m => `<a class="av-m" href="#/leagues/${esc(m.lg)}">
        <span class="av-mk">${esc(m.name)} · day ${m.day + 1}/${m.days}</span>
        <span class="av-mv"><b>You</b><i class="num">${m.myDone}/${m.myAll}</i><em>vs</em><i class="num">${m.opp ? `${m.oppDone}/${m.oppAll}` : '—'}</i><b>${m.opp ? esc(m.opp) : 'Bye day'}</b></span>
        <span class="av-mk">On the line <b class="num">${m.stake}</b> credits · #${m.rank} of ${m.n}</span></a>`).join('') || '<p class="av-note">Your matchups show here once a campaign starts.</p>';
    const path = AV_STEPS.map(s => `<li class="${s.lv <= L ? 'on' : ''}${next && s === next ? ' next' : ''}" title="${esc(s.say)}"><span class="num">${String(s.lv).padStart(2, '0')}</span><b>${s.name}</b>${s === next ? `<i>${esc(s.say)}</i>` : ''}</li>`).join('');
    return `<section class="av" data-sex="${sex}">
      <div class="av-stage" data-keep aria-hidden="true"><p class="av-wait">Waking your avatar…</p></div>
      <div class="av-top"><span>Avatar</span><span>${avDemo() ? 'Demo player · The Inner Circle' : esc((Cloud.profile() || {}).name || state.settings.name || 'You')}</span><span class="stg-hide-s">${new Date(now()).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</span></div>
      <div class="av-mid">
        <aside class="av-left">
          <h1 class="sr-only">Your avatar</h1>
          <p class="av-k">Level</p>
          <p class="av-lv num" data-av-lv>${String(L).padStart(2, '0')}</p>
          <p class="av-rank">${avRank(L)}</p>
          ${left.length ? `<a class="av-strip" href="#/leagues/${esc(left[0].lg)}/today"><span>${left.length} left today</span><b>Prove it ›</b></a>` : ''}
          <div class="av-next">
            <div class="av-bar" aria-hidden="true"><i style="width:${pct}%"></i></div>
            <p>${next ? `Next: <b>${next.name}</b> at level ${next.lv}. ${plural(next.lv - L, 'more perfect day')}.` : 'Every piece unlocked.'}</p>
            ${next ? `<p class="av-say">${esc(next.say)}.</p>` : ''}
            <p class="av-how">A perfect day = every habit proved in every live campaign. Only you see your avatar.</p>
          </div>
          <dl class="av-stats">
            <div><dt>Left today</dt><dd class="num">${total ? left.length : '—'}</dd></div>
            <div><dt>Streak</dt><dd class="num">${info.streak}</dd></div>
            <div><dt>Best</dt><dd class="num">${info.best}</dd></div>
          </dl>
          <div class="av-sex" role="radiogroup" aria-label="Avatar body">
            <button type="button" role="radio" aria-checked="${sex === 'male'}" data-action="av-sex" data-sex="male">Male</button>
            <button type="button" role="radio" aria-checked="${sex === 'female'}" data-action="av-sex" data-sex="female">Female</button>
          </div>
        </aside>
        <div class="av-frame"><div class="av-up" aria-live="polite"></div></div>
        <aside class="av-right">
          <section class="av-sec">
            <h2>Today</h2>
            <p class="av-note">${todayHead}${left.length ? '. Clear them all to level up.' : ''}</p>
            <ul class="av-tasks">${tasks}</ul>
          </section>
          <section class="av-sec">
            <h2>${info.matches.length > 1 ? 'Matchups' : 'Matchup'}</h2>
            ${matches}
          </section>
        </aside>
      </div>
      <ol class="av-path" aria-label="Unlocks">${path}</ol>
      ${avOwnerBar(L)}
    </section>`;
  }
  function attachAvatar() {
    { const rail = app.querySelector('.av-path'), nx = rail && rail.querySelector('.next'); if (nx && rail.scrollWidth > rail.clientWidth) rail.scrollLeft = nx.offsetLeft - rail.clientWidth / 2 + nx.offsetWidth / 2; }
    const st0 = app.querySelector('.av-stage'); if (!st0 || !window.Avatar || !av.info) return;
    const st = avStore(), L = av.info.level, sex = avSex(); if (!sex) return;
    if (avPreview()) st.seen = av.played ? L : Math.max(0, L - 1);
    const loaded = !!(avDemo() || avMock() || av.at);                     // don't count a level-up until the campaigns have loaded
    window.Avatar.attach(st0, { level: st.seen != null && st.seen < L && !av.played ? st.seen : L, sex });
    window.Avatar.set({ sex });
    if (!loaded) return;
    if (st.seen != null && L > st.seen && !av.played) {
      av.played = true;
      avLevelUp(st.seen, L);
    }
    if (st.seen !== L && !avPreview()) { st.seen = L; avSave(st); }
    syncAvatarNav();
  }
  function avLevelUp(from, L, fast) {
    window.Avatar.upgrade(from, L);
    const got = AV_STEPS.filter(s => s.lv > from && s.lv <= L);
    const up = app.querySelector('.av-up');
    if (up) setTimeout(() => {
      up.classList.remove('on'); void up.offsetWidth;
      up.innerHTML = `<p class="av-up-k">Level up</p><p class="av-up-n num">${String(L).padStart(2, '0')}</p>${got.length ? `<p class="av-up-g">New: ${got.map(s => s.name).join(' · ')}</p>` : '<p class="av-up-g">Brighter</p>'}`;
      up.classList.add('on'); Sfx.win();
      clearTimeout(av.upT); av.upT = setTimeout(() => up.classList.remove('on'), 4200);
    }, reducedMotion() ? 0 : fast ? 300 : 1900);
  }
  // the owner's preview bar (only after the private key unlocked this device)
  const ownerShut = () => { const v = localStorage.getItem('vault.owner.shut'); return v ? v === '1' : matchMedia('(max-width: 760px)').matches; };   // on a phone it starts folded: open, it covers the Male/Female buttons
  function avOwnerBar(L) {
    if (!ownerOK) return '';
    const jumps = [0, 1, 2, 3, 4, 5, 7, 10, 14, 21, 30, 45, 60];
    const shut = ownerShut();
    return `<div class="av-owner${shut ? ' is-shut' : ''}" role="group" aria-label="Owner preview">
      <button type="button" class="av-owner-t" data-action="av-owner-fold" aria-expanded="${!shut}"><span class="av-owner-k">Owner preview</span><span class="av-owner-c" aria-hidden="true">${shut ? '+' : '−'}</span></button>
      <div class="av-owner-b">
      <label class="av-owner-r"><span class="sr-only">Level</span><input id="av-range" type="range" min="0" max="60" value="${L}" data-av-range aria-label="Preview level"></label>
      <span class="av-owner-jumps">${jumps.map(n => `<button type="button" data-action="av-lv" data-lv="${n}"${n === L ? ' aria-pressed="true"' : ''}>${n}</button>`).join('')}</span>
      <button type="button" data-action="av-play">Play level-up</button>
      <button type="button" data-action="av-demo" aria-pressed="${!!ui.avDemo}">Inner Circle demo</button>
      <button type="button" data-action="av-real"${ui.avLv == null && !ui.avDemo ? ' aria-pressed="true"' : ''}>My real avatar</button>
      </div>
    </div>`;
  }
  document.addEventListener('input', (e) => {
    if (!ownerOK || !e.target.matches || !e.target.matches('[data-av-range]')) return;
    ui.avLv = +e.target.value; avCompute(); if (window.Avatar) window.Avatar.set({ level: ui.avLv }); render();
  });
  window.addEventListener('avatar-ready', () => { if (app.querySelector('.bp-fig')) attachPick(); else if (ui.tab === 'avatar') attachAvatar(); });

  // ---------- My Leagues ----------
  // A map of your campaigns (v3.63). Rules: js/atlas.js, ground: js/terrain.js, moving around and the card: js/map.js.
  // Everything on it comes from what Cloud.load already returns. Nothing is stored and nothing new is asked of the server.
  const Atlas = window.VaultAtlas;
  const nthOf = (x) => x + (x % 10 === 1 && x % 100 !== 11 ? 'st' : x % 10 === 2 && x % 100 !== 12 ? 'nd' : x % 10 === 3 && x % 100 !== 13 ? 'rd' : 'th');
  const LOOK_BACK = 30;   // days after the end when a finished campaign's land goes grey
  function mapItems(ls) {
    return ls.map(g => {
      const s = cloud.summ[g.id], m = s && s.mine, days = g.days || g.weeks * 7, day = Cloud.today(g), host = g.created_by === me();
      const state = day < 0 ? 'lobby' : day >= days ? 'done' : 'live', left = days - day - 1, place = s && s.rank ? `${nthOf(s.rank)} of ${s.n}` : '';
      const c = s && s.crew, buzz = Atlas.buzz(c);
      const it = { id: g.id, name: g.name, href: '#/leagues/' + g.id, heat: Atlas.heat(c), buzz, sparks: c && c.done ? Math.round(3 + 11 * buzz) : 0, joined_at: g.joined_at, starts_on: g.starts_on, state, over: state === 'done', k: m ? Atlas.score(m) : 0, slip: m ? m.slip : 0, faded: state === 'done' && day - days > LOOK_BACK, of: state === 'lobby' ? 0 : days, at1: state === 'lobby' ? 0 : Math.min(day + 1, days), stats: [] };
      const soon = !s ? 'Loading your days' : s.failed ? 'Your days didn’t load' : '';
      if (state === 'lobby') {
        it.line = g.starts_on ? 'Starts soon' : host ? 'You start it' : 'Waiting for host'; it.kick = 'Lobby'; it.stats = [['Length', plural(days, 'day')], ['Players', s && s.n ? String(s.n) : '–']];
        it.next = g.starts_on ? 'It starts on its own.' : host ? 'Start it when everyone is in.' : 'The host starts it.';
        if (!g.starts_on) it.leave = { host, n: s ? s.n : '' };
      } else if (state === 'done') {
        it.line = place ? `Finished ${place}` : 'Finished'; it.kick = `Finished · ${plural(days, 'day')}`; it.next = soon || 'See how it ended.';
        if (m) it.stats = [['Place', place || '–'], ['Best streak', plural(m.best, 'day')], ['Days kept', `${Math.round(m.past)} of ${days}`]];
      } else {
        it.line = `Day ${day + 1} of ${days}`; it.kick = `Day ${day + 1} of ${days}${left ? ` · ${left} to go` : ' · last day'}`;
        if (m) {
          const due = it.due = m.all - m.done;
          it.stats = [['Place', place || '–'], ['Streak', plural(m.streak, 'day')], ['Today', `${m.done} of ${m.all}`]];
          it.next = due > 0 ? `Prove ${due}${m.done ? ' more' : ''} ${due === 1 ? 'habit' : 'habits'} today.` : 'Today is done. Back tomorrow.';
          if (m.slip > 0.34) it.warn = `Slipping: ${Math.round(m.slip * 100)}% of your last ${plural(Math.min(3, m.played), 'day')} was missed.`;
        } else it.next = soon;
      }
      it.say = [it.next, it.warn].filter(Boolean).join(' ');
      return it;
    });
  }
  // The Inner Circle, the sample campaign, is land on everyone's map. Its size, heat and sparks come from its made-up players
  // by the same rules as yours. It's worked out again only when one of them posts.
  let hubWas = null;
  function innerCircle() {
    const d = exampleLeague(), key = d.entries.length + '|' + new Date().toDateString(); if (hubWas && hubWas.key === key) return hubWas.it;
    const day = Cloud.today(d.league), v = League.tableFromCloud(d, day, 'u1'), c = Atlas.crew(v), buzz = Atlas.buzz(c), g = v.group ? v.group.cur : 0, days = d.league.days;
    const it = { id: EXAMPLE_ID, name: d.league.name, href: '#/leagues/' + EXAMPLE_ID, sample: true, ties: otherGroups().filter(o => o.ties.includes(EXAMPLE_ID)).map(o => o.id), state: 'live', k: 0, crew: c, heat: Atlas.heat(c), buzz, sparks: Math.round(6 + 26 * buzz), line: `Sample · ${c.n} players`, kick: 'Sample · made-up players', of: days, at1: Math.min(day + 1, days),
      stats: [['Players', String(c.n)], ['Group streak', plural(g, 'day')], ['Today', `${c.done} of ${c.all}`]], nextLabel: 'Why it glows', next: `${Math.round(c.share * 100)}% of their habits kept so far.`, say: 'Sample campaign with made-up players.' };
    hubWas = { key, it }; return it;
  }
  // Other friend groups on the map: made up too (Demo.groups), and marked as samples. The server only ever shows a player their
  // own campaigns, so real ones would need it to know who agreed to be seen. Built once a day, like The Inner Circle.
  let groupsWas = null;
  function groupData() {
    const day = new Date().toDateString(); if (groupsWas && groupsWas.day === day) return groupsWas.l;
    const l = Demo.groups(); groupsWas = { day, l }; return l;
  }
  // which of a group's players you know, and from where. For now that's always The Inner Circle, where the sample "You" plays
  const youKnow = (v) => Atlas.mutual(v.members, [{ id: EXAMPLE_ID, members: exampleLeague().members.map(m => ({ id: m.user_id })) }]);
  let otherWas = null;
  function otherGroups() {
    const l = groupData(); if (otherWas && otherWas.l === l) return otherWas.items;
    const items = l.map(({ id, data }) => {
      const day = Cloud.today(data.league), v = League.tableFromCloud(data, day, null), c = Atlas.crew(v), buzz = Atlas.buzz(c), days = data.league.days, know = youKnow(v);
      return { id, name: data.league.name, href: '#/leagues/' + id, state: 'live', k: c.scores.reduce((x, y) => x + y, 0) / c.n, crew: c, heat: Atlas.heat(c), buzz, sparks: Math.round(2 + 9 * buzz), of: days, at1: Math.min(day + 1, days),
        line: know.length ? `Sample · you know ${know.length}` : `Sample · ${plural(c.n, 'player')}`, kick: `Sample group · day ${day + 1} of ${days}`, stats: [['Players', String(c.n)], ['Kept', `${Math.round(c.share * 100)}%`], ['Today', `${c.done} of ${c.all}`]],
        friends: know.map(m => ({ name: m.name, color: pcol(v, m.id), face: glyph(m.id) })), ties: [...new Set(know.flatMap(m => m.from))], say: `Another friend group, made-up players. ${know.length ? `You know ${know.map(m => m.name).join(' and ')}.` : 'No mutual friends.'}` };
    });
    otherWas = { l, items }; return items;
  }

  function leaguesView() {
    cloudBoot();
    const signed = cloud.ready && Cloud.available() && Cloud.profile(), ls = (signed && cloud.leagues) || [];
    const mode = !cloud.ready ? 'load' : !Cloud.available() || (!cloud.leagues && (signed || cloud.failed)) ? 'fail' : ls.length ? 'ok' : 'none', items = mode === 'ok' ? mapItems(ls) : [];
    const n = (k) => items.filter(i => i.state === k).length, count = [n('live') && `${n('live')} running`, n('lobby') && `${n('lobby')} in lobby`, n('done') && `${n('done')} finished`].filter(Boolean).join(' · ');
    const list = mode === 'ok' && ui.cmList, tab = (on, k, label) => `<button type="button" data-action="cm-view" data-to="${k}" aria-pressed="${!!on}">${label}</button>`;
    const start = `<a class="lgx-start" href="#/leagues/new">${ICON.plus}<span>Start a campaign</span></a>`;
    const note = { load: '<div class="cm-note" role="status"><p class="cm-load">Finding your campaigns</p></div>',
      fail: '<div class="cm-note" role="alert"><h2>Can’t reach your campaigns</h2><p>They’re safe on the server. Check your connection, then try again.</p><button type="button" class="lgx-start" data-action="cm-retry">Try again</button></div>',
      none: `<div class="cm-note"><h2>Add your own mountain</h2><p>These are samples with made-up players. Tap one to look inside. Yours turns gold as your group keeps its days.</p>${start}</div>` }[mode] || '';
    return `<section class="cm cm-is-${mode}">
      <header class="cm-top"><div><h1>My campaigns</h1><p class="cm-target">${mode === 'load' ? 'Loading' : mode === 'fail' ? 'Not connected' : count || 'No campaigns yet'}</p></div>
        ${mode === 'ok' ? `<div class="cm-view" role="group" aria-label="Show as">${tab(!list, 'map', 'Map')}${tab(list, 'list', 'List')}</div>` : ''}</header>
      ${list ? `<div class="cm-lists">${campaignList(items)}</div>` : `<div class="cm-box"><div class="cm-map" id="cm-map" data-keep role="group" aria-label="Map of your campaigns"></div>${mode === 'none' ? '' : note}</div>${mode === 'none' ? note : ''}`}
      ${mode === 'ok' && !list ? CM_KEY : ''}
      ${!list && items.length > Atlas.CAP ? `<p class="cm-more">The map shows ${Atlas.CAP} of your ${items.length} campaigns. The list has them all.</p>` : ''}
      ${ui.cmCode ? `<form class="cm-acts cm-code" data-form="cloud-code"><label for="join-code">Invite code or link</label>
          <div class="cm-code-row"><input id="join-code" name="code" maxlength="60" placeholder="______" enterkeyhint="go" aria-describedby="join-code-err" autocapitalize="characters" autocomplete="off" spellcheck="false" required><button type="submit" class="lgx-start">Join</button></div>
          <button type="button" class="cm-link" data-action="cm-code">Cancel</button><p class="lgx-code-err" id="join-code-err" role="alert"></p></form>`
        : `<div class="cm-acts">${mode === 'none' ? '' : start}<div class="cm-links"><button type="button" class="cm-link" data-action="cm-code">Have an invite code?</button></div></div>`}
      ${signed ? `<p class="cm-foot">Playing as ${esc(Cloud.profile().name)}</p>` : ''}
    </section>`;
  }
  const CM_KEY = `<ul class="cm-key" aria-label="How to read the map">
      <li><svg viewBox="0 0 24 22" aria-hidden="true"><path d="M1 20 9 6l4 6 3-4 7 12"/></svg>Higher: more days kept</li>
      <li><svg viewBox="0 0 24 22" aria-hidden="true"><path d="M2 17Q9 2 22 7" stroke-width="2.4" stroke-linecap="round" stroke-dasharray=".1 4.6"/></svg>Trail: order you joined</li>
      <li><svg viewBox="0 0 24 22" class="gold" aria-hidden="true"><path d="M1 20 9 8l4 5 3-3 7 10M9 1v3M3.6 3.4l1.8 2.4M14.4 3.4l-1.8 2.4"/></svg>Gold: everyone shows up</li>
      <li><svg viewBox="0 0 24 22" class="hot" aria-hidden="true"><path d="M3 4l6 5-2 4 7 3 1 4M9 9l8-3 4 3"/></svg>Red: slipping lately</li>
      <li><svg viewBox="0 0 24 22" class="blue" aria-hidden="true"><path d="M1 20 9 8l4 5 3-3 7 10"/><circle cx="9" cy="3.6" r="2.4"/></svg>Blue: other groups</li></ul>`;
  function campaignList(items) {
    return `<ol class="cm-list">${items.slice().sort(Atlas.byTime).reverse().concat({ ...innerCircle(), line: 'Sample campaign · made-up players', next: '' }).map(i => `<li class="s-${i.state}${i.sample ? ' sample' : ''}${i.slip > 0.34 ? ' slip' : ''}"><a href="${esc(i.href)}"><b>${esc(i.name)}</b><span>${esc([i.state === 'lobby' ? 'Lobby' : '', i.line, i.state === 'live' && i.stats[0] ? i.stats[0][1] : ''].filter(Boolean).join(' · '))}</span>${i.next ? `<span class="cm-l-next">${esc(i.say)}</span>` : ''}${i.of ? `<i class="cm-bar"><i style="width:${(100 * i.at1 / i.of).toFixed(1)}%"></i></i>` : ''}</a>${i.leave ? `<button type="button" class="cm-leave" data-action="lobby-leave" data-id="${esc(i.id)}" data-host="${i.leave.host ? 1 : ''}" data-n="${i.leave.n}" aria-label="Leave ${esc(i.name)}">Leave</button>` : ''}</li>`).join('')}</ol>
      <h2 class="cm-l-h">Other friend groups</h2><ol class="cm-list">${otherGroups().map(i => `<li class="other"><a href="${esc(i.href)}"><b>${esc(i.name)}</b><span>${esc(`Sample · ${plural(i.crew.n, 'player')} · ${i.stats[1][1]} kept`)}</span><span class="cm-l-next">${esc(i.friends.length ? `You know ${i.friends.map(f => f.name).join(' and ')}` : 'No mutual friends')}</span></a></li>`).join('')}</ol>`;
  }
  function attachMap() {
    const el = ui.tab === 'leagues' ? app.querySelector('#cm-map') : null; if (!el) { window.VaultMap.attach(null); return; }
    const ls = (cloud.ready && Cloud.available() && Cloud.profile() && cloud.leagues) || [];
    // the sample waits until we know what you have, so the map arrives once and in order
    const known = !!app.querySelector('.cm-is-ok, .cm-is-none');
    window.VaultMap.attach(el, { items: Atlas.shown(mapItems(ls)), hub: known ? innerCircle() : null, others: known ? otherGroups() : [] });
  }
  // the invite code box takes the place of the buttons. On a phone the keyboard waits for a tap on it
  function cmCode(on, byKey) {
    ui.cmCode = on; ui.noStagger = true; if (window.VaultMap) window.VaultMap.clear(); render();
    const f = on ? app.querySelector('#join-code') : app.querySelector('.cm-links .cm-link');
    if (f && (byKey || (on && matchMedia('(hover: hover) and (pointer: fine)').matches))) f.focus({ preventScroll: true });
    if (f && on) f.closest('form').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  // what My campaigns needs to know about one campaign, from what Cloud.load returned
  function summaryOf(d) {
    const myId = me(), day = Cloud.today(d.league), v = League.tableFromCloud(d, day, myId); let rank = null;
    if (d.league.starts_on) rank = (d.league.rules === 2 ? v.rows : League.standings(League.fromCloud(d, day, myId))).findIndex(r => r.id === myId) + 1;
    return { day, n: d.members.length, rank, mine: Atlas.standing(v, myId), crew: Atlas.crew(v) };
  }
  async function loadSummaries() {
    const need = (cloud.leagues || []).filter(g => (!cloud.summ[g.id] || cloud.summ[g.id].day !== Cloud.today(g)) && !cloud.summLoading[g.id]);
    if (!need.length) return;
    await Promise.all(need.map(async g => {
      cloud.summLoading[g.id] = true;
      try { cloud.summ[g.id] = summaryOf(await Cloud.load(g.id)); }
      catch (e) { console.warn(e); cloud.summ[g.id] = { day: Cloud.today(g), n: 0, rank: null, mine: null, failed: true }; }
      cloud.summLoading[g.id] = false;
    }));
    if (ui.tab === 'leagues') { ui.noStagger = true; render(); }
  }

  // ---------- create flow ----------
  const DUR = { days: [1, 90], weeks: [1, 26], months: [1, 12] };
  function cf0() { return { step: 0, name: '', unit: 'weeks', n: 4, count: 3, minLevel: 2, pick: { p: false, r: false, none: false }, punish: { tier: 'mark', text: '' }, reward: { tier: 'sovereign', text: '' }, habits: [], openCat: null, confirmNone: false }; }
  // ---------- edit before the start (v3.56) ----------
  const canEdit = (d) => d.league.rules === 2 && !d.league.starts_on && d.league.created_by === me();
  const habitsFit = (habits, count, min) => habits.length === count && League.meetsMin(habits, min);
  const cfStakesKey = (c) => JSON.stringify([c.pick.p && [c.punish.tier, c.punish.text.trim()], c.pick.r && [c.reward.tier, c.reward.text.trim()]]);
  // a saved habit back into the picker's shape (which catalog habit it is, or one they wrote)
  function pickedFrom(habits) {
    return habits.map((h, i) => {
      const cat = Content.CATALOG.find(x => x.id === h.cat);
      const hab = cat ? cat.habits.findIndex(x => x.levels.some(([l, t]) => l === h.level && t === h.title)) : -1;
      return hab >= 0 ? { cat: h.cat, hab, level: h.level, title: h.title } : { cat: 'custom', hab: -1 - i, level: h.level || 1, title: h.title };
    });
  }
  function cfFrom(d) {
    const g = d.league, days = g.days || g.weeks * 7, unit = days % 30 === 0 ? 'months' : days % 7 === 0 && days / 7 <= DUR.weeks[1] ? 'weeks' : 'days';
    const mine = d.members.find(m => m.user_id === me()), c = cf0();
    Object.assign(c, { edit: g.id, reached: 4, name: g.name, unit, n: days / League.durationDays(1, unit), count: g.habit_count, minLevel: g.min_level || 1,
      pick: { p: !!g.punish_tier, r: !!g.reward_tier, none: !g.punish_tier && !g.reward_tier }, sdone: { p: true, r: true }, terms: true,
      habits: pickedFrom(mine ? mine.habits : []),
      others: d.members.filter(m => m.user_id !== me()).map(m => ({ name: (m.profile && m.profile.name) || 'A player', habits: m.habits })) });
    if (g.punish_tier) c.punish = { tier: g.punish_tier, text: g.punish_text || '' };
    if (g.reward_tier) c.reward = { tier: g.reward_tier, text: g.reward_text || '' };
    c.stakes0 = cfStakesKey(c);
    return c;
  }
  // changed stakes need the group's agreement again
  function cfRestake() {
    const c = ui.cf; if (!c || !c.edit) return;
    c.terms = cfStakesKey(c) === c.stakes0;
    const box = app.querySelector('.cf-terms input'); if (box) box.checked = c.terms;
  }
  function cfGoto(step) { const c = ui.cf; if (c.step !== step) { c.step = step; render(); Stage.enter(app.querySelector('.cf-step')); } }
  const listNames = (a) => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  function cfSave() {
    const c = ui.cf; if (!c || !c.edit) return;
    c.name = c.name.trim(); c.habits = c.habits.slice(0, c.count);
    if (!c.name) { cfGoto(0); toast('Give it a name.'); return; }
    if (c.pick.p && c.punish.text.trim().length < 2) { c.sdone.p = false; cfGoto(3); toast('Say what the punishment is.', 'lock'); return; }
    if (c.pick.r && c.reward.text.trim().length < 2) { c.sdone.r = false; cfGoto(3); toast('Say what the reward is.', 'lock'); return; }
    if ((c.pick.p || c.pick.r) && !c.terms) { cfGoto(3); toast('You changed the stakes. Tick the box to agree first.', 'lock'); return; }
    if (c.habits.length < c.count) { cfGoto(4); toast(`Pick ${c.count - c.habits.length} more, then save.`); return; }
    const redo = c.others.filter(o => !habitsFit(o.habits, c.count, c.minLevel)).map(o => o.name);
    if (redo.length && !confirm(`${listNames(redo)} will have to pick habits again before you can start. Save anyway?`)) return;
    const id = c.edit;
    cloudDo(() => Cloud.updateLobby(id, { name: c.name, days: League.durationDays(c.n, c.unit), habitCount: c.count, punish: c.pick.p ? c.punish : null, reward: c.pick.r ? c.reward : null, habits: c.habits, minLevel: c.minLevel }), 'Changes saved.').then(async g => {
      if (!g) { render(); return; }
      try { const d = await Cloud.load(id); cloud.current = id; cloud.data = d; cloud.loadErr = null; Cloud.subscribe(id, refreshLeague); } catch (e) { /* the room loads it itself */ }
      ui.cf = null; cloud.summ = {}; cloud.summLoading = {};
      Cloud.myLeagues().then(l => { cloud.leagues = l; }).catch(() => {});
      go('#/leagues/' + id);
    });
    render();
  }
  // The create page is a cross-section: a wireframe stack (js/stack.js) with one plane per step. Labels sit
  // beside the planes (finished ones are buttons that jump back), and a leader line runs from the lit plane
  // to the form panel.
  // how harsh the chosen habits are: each slot counts its level (Light 0 … Elite 1), empty slots count 0
  function cfSeverity(c) { return c.count ? Math.min(1, c.habits.reduce((a, h) => a + (h.level - 1) / 3, 0) / c.count) : 0; }
  // how intense each layer's answer is (0 … 1): it sets that layer's peak height and how red it runs
  function cfLevels(c, live) {
    const days = c.n * (c.unit === 'months' ? 30 : c.unit === 'weeks' ? 7 : 1);
    const tierK = (tiers, id) => { const ks = Object.keys(tiers); return (ks.indexOf(id) + 1) / ks.length; };
    const stakes = Math.max(c.pick.p ? 0.35 + 0.65 * (c.punish.tier === 'mark' ? 0 : c.punish.tier === 'reckoning' ? 0.5 : 1) : 0,
      c.pick.r ? 0.15 + 0.35 * tierK(League.REWARD_TIERS, c.reward.tier) : 0);
    return [
      c.name ? 0.12 + Math.min(0.2, c.name.length / 60) : 0,
      live(1) ? Math.min(1, Math.log(days) / Math.log(365)) : 0,
      live(2) ? Math.min(1, Math.sqrt((c.count - 1) / 9)) : 0,
      live(3) ? stakes : 0,
      cfSeverity(c),
    ];
  }
  // what each layer's peaks are made from: that step's answer (typing in it reshapes them live)
  function stackTexts() {
    const c = ui.cf; if (!c || !window.Stack || ui.tab !== 'create') return;
    const reached = Math.max(c.step, c.reached || 0);
    const live = (i) => i <= reached;
    const stakes = [c.pick.p && `${c.punish.tier} ${c.punish.text}`, c.pick.r && `${c.reward.tier} ${c.reward.text}`, c.pick.none && 'pride'].filter(Boolean).join(' ');
    if (window.Stack.levels) window.Stack.levels(cfLevels(c, live));
    [c.name, live(1) ? durLabel(c.n, c.unit) : '', live(2) ? 'x'.repeat(c.count * 2) + c.count : '', live(3) ? stakes : '', c.habits.map(h => h.title).join(' ')]
      .forEach((t, i) => window.Stack.text(i, t || ''));
  }
  const CF_STEPS = [['Title', 'name'], ['Length', 'dur'], ['Commitment', 'count'], ['Stakes', 'stakes'], ['Habits', 'habits']];
  function createView() {
    const c = ui.cf || (ui.cf = cf0());
    const pad = (i) => String(i).padStart(2, '0');
    const stakes = c.pick.none && !c.pick.p && !c.pick.r ? 'For pride' : [c.pick.p && League.PUNISH_TIERS[c.punish.tier].label, c.pick.r && League.REWARD_TIERS[c.reward.tier].label].filter(Boolean).join(' · ');
    const reached = Math.max(c.step, c.reached || 0), filled = (i) => i < reached;
    const val = [filled(0) && esc(c.name), filled(1) && durLabel(c.n, c.unit), filled(2) && `${plural(c.count, 'habit')}<span class="q-l"> · ${Content.LEVEL_NAMES[c.minLevel]}+</span>`, filled(3) && stakes, c.habits.length ? `${c.habits.length} / ${c.count}` : ''];
    const labs = CF_STEPS.map(([k, key], i) => {
      const st = i === c.step ? 'on' : i <= reached ? 'done' : '';
      const inner = `<span class="stk-n">${pad(i + 1)}</span><span class="stk-k">${k}</span>${val[i] ? `<span class="stk-v">${val[i]}</span>` : ''}`;
      return `<li class="stk-lab ${st}" data-i="${i}" data-keep-style>${i !== c.step && i <= reached ? `<button type="button" data-action="cf-edit" data-to="${i}" data-sum="${key}" title="Go to ${k.toLowerCase()}">${inner}</button>` : `<span class="stk-lab-in" ${i === c.step ? 'aria-current="step"' : ''}>${inner}</span>`}</li>`;
    }).join('');
    return `<section class="cf stk" data-step="${c.step}" aria-label="${c.edit ? 'Edit campaign' : 'Start a campaign'}" style="--sev:${cfSeverity(c).toFixed(3)}">
      <div class="stk-bg" aria-hidden="true" data-keep><i class="stk-grid"></i><i class="stk-glow"></i><i class="stk-grain"></i></div>
      <div class="stk-stage" aria-hidden="true" data-keep></div>
      <svg class="stk-lead" aria-hidden="true" data-keep><path/><circle class="stk-halo" r="5"/><circle class="stk-dot" r="1.6"/><rect class="stk-end" width="3" height="3"/></svg>
      <div class="stk-top" aria-hidden="true"><i></i><span>${c.edit ? 'Edit campaign' : 'Campaign setup'}</span><i></i></div>
      <ol class="stk-labs" aria-label="Your campaign so far">${labs}</ol>
      <h1 class="sr-only">${c.edit ? 'Edit campaign' : 'Start a campaign'}</h1>
      <div class="stk-panel">
        <p class="stk-kick" aria-label="Step ${c.step + 1} of ${CF_STEPS.length}"><span>${pad(c.step + 1)}</span><span class="stk-of">/ ${pad(CF_STEPS.length)}</span>${c.edit ? `<a class="cf-cancel" href="#/leagues/${c.edit}">Cancel</a>` : ''}</p>
        <div class="cf-stage" data-step="${c.step}">${cfStep(c)}</div>
      </div>
      <div class="stk-legend" aria-hidden="true" style="--sev:${cfSeverity(c).toFixed(3)}"><span class="lg-k">Intensity</span><span>Light</span><i><b></b></i><span>Elite</span></div>
      ${c.confirmNone ? noneModal() : ''}${c.openCat ? catPanel(c, 'cf') : ''}${c.presetOpen ? presetSheet(c) : ''}
    </section>`;
  }
  // who each tier lands on, in plain words, so nobody agrees to a forfeit without knowing who does it (v3.38)
  const STAKE_WHO = { mark: 'Last place', reckoning: 'Bottom third', ruin: 'Anyone who misses a day', laurel: 'Top 3', gilded: 'Top 2', sovereign: 'The leader' };
  const STAKE_PLAIN = { mark: ['Last place only', 'Whoever ends with the fewest credits'], reckoning: ['Bottom third', 'The lowest third of the group, at least two people'], ruin: ['Anyone who slips', 'Everyone without a perfect record'],
    laurel: ['Top three', 'The three best records'], gilded: ['Top two', 'The two best records'], sovereign: ['Winner only', 'Whoever ends with the most credits'] };
  function stakesSummary(punishTier, punishText, rewardTier, rewardText) {
    const out = [];
    const tag = (kind, tiers, tier, text) => {
      const t = tiers[tier]; if (!t) return;   // an unknown tier from the server is skipped, never a crash
      out.push(`<span class="stake-tag ${kind}">${ICON[tier] || ''}<span><strong>${STAKE_PLAIN[tier] ? STAKE_PLAIN[tier][0] : STAKE_WHO[tier] || t.label}</strong>${text ? ` · ${esc(text)}` : ''}</span></span>`);
    };
    if (punishTier) tag('punish', League.PUNISH_TIERS, punishTier, punishText);
    if (rewardTier) tag('reward', League.REWARD_TIERS, rewardTier, rewardText);
    return out.length ? out.join('') : `<span class="stake-tag">${ICON.neither}<span>No stakes</span></span>`;
  }
  function summaryStack(c) {
    const ed = (to) => `data-action="cf-edit" data-to="${to}" title="Change"`;
    const out = [`<span class="kicker">${c.step ? 'Your campaign' : 'New campaign'}</span>`];
    if (c.step > 0) out.push(`<button class="cf-title display" data-sum="name" ${ed(0)}>${esc(c.name)}</button>`);
    if (c.step > 1) out.push(`<button class="cf-sum" data-sum="dur" ${ed(1)}><span class="k">Length</span>${durLabel(c.n, c.unit)}</button>`);
    if (c.step > 2) out.push(`<button class="cf-sum" data-sum="count" ${ed(2)}><span class="k">Habits</span>${plural(c.count, 'habit')} each · ${Content.LEVEL_NAMES[c.minLevel]} or harder</button>`);
    if (c.step > 3) out.push(`<button class="cf-sum cf-stakes" data-sum="stakes" ${ed(3)}><span class="k">Stakes</span>${stakesSummary(c.pick.p && c.punish.tier, c.pick.p && c.punish.text, c.pick.r && c.reward.tier, c.pick.r && c.reward.text)}</button>`);
    return out.join('');
  }
  const SAVE_BTN = (c) => c.edit ? '<button class="cf-back cf-save" type="submit" data-save="1">Save changes</button>' : '';
  const Q = (long, short) => `<span class="q-l">${long}</span><span class="q-s">${short}</span>`;   // phones ask the short version (css)
  function cfStep(c) {
    const dots = '';
    if (c.step === 0) return `<form data-form="cf-name" class="cf-step">${dots}
        <label class="cf-q display" for="cf-name">Title your campaign</label>
        <input id="cf-name" name="name" class="cf-input display" maxlength="40" required autocomplete="off" spellcheck="false" placeholder="The Fellas" value="${esc(c.name)}">
        <div class="cf-nav"><button class="primary gilt cf-go" type="submit">Next</button>${SAVE_BTN(c)}</div>${c.edit ? '' : `
        <div class="cf-or"><span>or skip the setup</span></div>
        <button type="button" class="cf-preset-open" data-action="cf-presets"><span class="t">Use a ready-made campaign</span><span class="s">7 focuses, Light to Elite. Everything filled in.</span></button>`}</form>`;
    if (c.step === 1) {
      const [lo, hi] = DUR[c.unit];
      return `<form data-form="cf-dur" class="cf-step">${dots}
        <h2 class="cf-q display">${Q('How long is the campaign?', 'How long?')}</h2>
        <div class="seg" role="radiogroup" aria-label="Unit">${['days', 'weeks', 'months'].map(u => `<button type="button" role="radio" aria-checked="${c.unit === u}" class="${c.unit === u ? 'on' : ''}" data-action="cf-unit" data-u="${u}">${u[0].toUpperCase() + u.slice(1)}</button>`).join('')}</div>
        <output class="cf-read display" id="cf-dur-read" for="cf-dur-n">${durLabel(c.n, c.unit)}</output>
        <input type="range" class="gold-range" id="cf-dur-n" name="n" min="${lo}" max="${hi}" step="1" value="${c.n}" style="--p:${(c.n - lo) / (hi - lo || 1) * 100}%" aria-label="Season length in ${c.unit}">
        <div class="range-ends"><span>${durLabel(lo, c.unit)}</span><span>${durLabel(hi, c.unit)}</span></div>
        <div class="cf-nav">${c.step ? `<button type="button" class="cf-back" data-action="cf-edit" data-to="${c.step - 1}">Back</button>` : ''}<button class="primary gilt cf-go" type="submit">Next</button>${SAVE_BTN(c)}</div></form>`;
    }
    if (c.step === 2) return `<form data-form="cf-count" class="cf-step">${dots}
        <h2 class="cf-q display">${Q('How many habits does everyone commit to?', 'Habits each, every day')}</h2>
        <div class="stepper"><button type="button" class="step-btn" data-action="cf-count" data-d="-1" aria-label="One fewer" ${c.count <= 1 ? 'disabled' : ''}>${ICON.minus}</button>
          <output class="cf-read display" id="cf-count-read" for="cf-count-n">${plural(c.count, 'habit')}</output>
          <button type="button" class="step-btn" data-action="cf-count" data-d="1" aria-label="One more" ${c.count >= 15 ? 'disabled' : ''}>${ICON.plus}</button></div>
        <input type="range" class="gold-range" id="cf-count-n" name="count" min="1" max="15" step="1" value="${c.count}" style="--p:${(c.count - 1) / 14 * 100}%" aria-label="Habits per player">
        <p class="cf-note">Every player proves all of them, every day, to win their matchup.</p>
        <h3 class="cf-q2 display">${Q('Minimum difficulty for every habit', 'Nobody goes easier than')}</h3>
        <div class="cf-min" role="radiogroup" aria-label="Minimum difficulty">${[1, 2, 3, 4].map(l => `<button type="button" role="radio" aria-checked="${c.minLevel === l}" class="${c.minLevel === l ? 'on' : ''}" data-action="cf-min" data-l="${l}">${PIPS(l)}<strong class="display">${Content.LEVEL_NAMES[l]}</strong><small>${LV_SUB[l]}</small></button>`).join('')}</div>
        <p class="cf-note">Nobody can pick a habit easier than this, so every matchup is fair. Each player puts at least <b class="num" id="cf-minload">${c.count * League.LEVEL_CREDITS[c.minLevel]}</b> credits on the line a day (<span id="cf-minwhy">${plural(c.count, 'habit')}</span> × ${Content.LEVEL_NAMES[c.minLevel]}).</p>
        <div class="cf-nav">${c.step ? `<button type="button" class="cf-back" data-action="cf-edit" data-to="${c.step - 1}">Back</button>` : ''}<button class="primary gilt cf-go" type="submit">Next</button>${SAVE_BTN(c)}</div></form>`;
    if (c.step === 3) {
      // plain words first; the tier names stay as small tags
      const PLAIN = STAKE_PLAIN;
      const IDEAS = { p: ['Cooks dinner for everyone', 'Buys the next round of coffee', 'Does 100 burpees on video', 'Wears a shirt the group picks'],
        r: ['Picks the next restaurant', 'Gets a free coffee from everyone', 'Skips their chores for a week', 'Chooses the next movie night'] };
      const tierRow = (kind, tiers, sel) => `<div class="tier-row" role="radiogroup">${Object.keys(tiers).map((id) => `<button type="button" role="radio" aria-checked="${sel === id}" class="tier-card ${sel === id ? 'on' : ''}" data-action="cf-tier" data-k="${kind}" data-t="${id}">
          <strong class="display">${PLAIN[id][0]}</strong><small>${PLAIN[id][1]}</small></button>`).join('')}</div>`;
      const opt = (k, label, icon, sub) => `<button type="button" class="stake-opt ${c.pick[k] ? 'on' : ''}" aria-pressed="${c.pick[k]}" data-action="cf-pick" data-k="${k}"><span class="tier-ico">${icon}</span><strong class="display">${label}</strong><small>${sub}</small><i class="stake-tick" aria-hidden="true"></i></button>`;
      const sd = c.sdone || (c.sdone = { p: false, r: false });
      // one option's details; once set they fold into a one-line summary (the text rides along hidden)
      const stakeDetail = (c, k) => {
        const p = k === 'p', o = p ? c.punish : c.reward, tiers = p ? League.PUNISH_TIERS : League.REWARD_TIERS, name = p ? 'ptext' : 'rtext';
        if (sd[k]) return `<button type="button" class="stake-sum" data-action="cf-stake-edit" data-k="${k}" title="Change">
            <span class="ss-k">${PLAIN[o.tier][0]}</span><span class="ss-v">${esc(o.text)}</span><span class="ss-e">Edit</span></button>
            <input type="hidden" name="${name}" value="${esc(o.text)}">`;
        return `<fieldset class="stake-detail"><legend class="sd-step"><span>1</span>${p ? 'Who pays up?' : 'Who wins it?'}</legend>${tierRow(k, tiers, o.tier)}<p class="sd-who">${PLAIN[o.tier][1]}</p>
            <label class="sd-step" for="cf-${name}"><span>2</span>${p ? 'What do they have to do?' : 'What do they get?'}</label>
            <input id="cf-${name}" class="sd-input" name="${name}" maxlength="120" autocomplete="off" placeholder="Type anything" value="${esc(o.text)}">
            <div class="sd-ideas" aria-label="Ideas">${IDEAS[k].map(t => `<button type="button" class="sd-idea" data-action="cf-idea" data-k="${k}" data-v="${esc(t)}">${esc(t)}</button>`).join('')}</div>
            <button type="button" class="stake-ok" data-action="cf-stake-done" data-k="${k}">Set</button></fieldset>`;
      };
      const any = c.pick.p || c.pick.r;
      return `<form data-form="cf-stakes" class="cf-step wide">${dots}
        <h2 class="cf-q display">What's at stake?</h2>
        <p class="cf-note">Decide what happens when the campaign ends. Pick one, both, or neither.</p>
        <div class="stake-rows">
          <div class="stake-row ${c.pick.p ? 'open' : ''} ${c.pick.p && sd.p ? 'set' : ''}">${opt('p', 'Punishment', ICON.ruin, 'The bottom of the board pays up')}
            ${c.pick.p ? stakeDetail(c, 'p') : ''}</div>
          <div class="stake-row ${c.pick.r ? 'open' : ''} ${c.pick.r && sd.r ? 'set' : ''}">${opt('r', 'Reward', ICON.sovereign, 'The top of the board collects')}
            ${c.pick.r ? stakeDetail(c, 'r') : ''}</div>
          <div class="stake-row">${opt('none', 'Neither', ICON.neither, 'Play for pride')}</div>
        </div>
        ${any ? `<label class="cf-terms"><input type="checkbox" name="terms" ${c.terms ? 'checked' : ''}><span>Everyone agrees to it, and it's legal and safe. <small>Ticking this means everyone in the group has agreed to the stakes.</small></span></label><p class="cf-err" data-terms-err hidden>Tick the box above to go on.</p>` : ''}
        <div class="cf-nav">${c.step ? `<button type="button" class="cf-back" data-action="cf-edit" data-to="${c.step - 1}">Back</button>` : ''}<button class="primary gilt cf-go" type="submit" ${!c.pick.p && !c.pick.r && !c.pick.none ? 'disabled' : ''}>Next</button>${c.pick.p || c.pick.r || c.pick.none ? SAVE_BTN(c) : ''}</div></form>`;
    }
    const signed = cloud.ready && Cloud.available() && Cloud.profile();
    const ok = c.habits.length === c.count;
    return `<form data-form="cf-create" class="cf-step wide">${dots}
      <h2 class="cf-q display">Choose your ${plural(c.count, 'habit')}</h2>
      ${habitPicker(c, 'cf')}
      ${signed ? '' : `<label class="line-field">What should the campaign call you?<input name="you" maxlength="30" required autocomplete="nickname" placeholder="Your first name" value="${esc(state.settings.name || '')}"></label>`}
      ${ok ? `<div class="cf-recap"><dl>
        <div><dt>Campaign</dt><dd>${esc(c.name)}</dd></div><div><dt>Length</dt><dd>${durLabel(c.n, c.unit)}</dd></div>
        <div><dt>Habits</dt><dd>${plural(c.count, 'habit')} each · ${Content.LEVEL_NAMES[c.minLevel]} or harder</dd></div>
        <div><dt>Stakes</dt><dd>${c.pick.p || c.pick.r ? stakesSummary(c.pick.p && c.punish.tier, c.pick.p && c.punish.text, c.pick.r && c.reward.tier, c.pick.r && c.reward.text) : 'For pride'}</dd></div></dl>
        <p>${c.edit ? 'Friends see the new version as soon as you save. Your invite link stays the same.' : `Next you get an invite link. Friends open it, pick their own ${plural(c.count, 'habit')} (${Content.LEVEL_NAMES[c.minLevel]} or harder) and join.`}</p></div>` : ''}
      <div class="cf-nav">${c.step ? `<button type="button" class="cf-back" data-action="cf-edit" data-to="${c.step - 1}">Back</button>` : ''}<button class="primary gilt cf-go" type="submit" ${ok && !cloud.busy ? '' : 'disabled'}>${ok ? c.edit ? 'Save changes' : 'Finalize' : `Pick ${c.count - c.habits.length} more`}</button></div>
      ${signed ? '' : '<p class="hint">No email or password. Vault remembers you in this browser.</p>'}</form>`;
  }

  // ---------- ready-made campaigns ----------
  // Seven focuses × four difficulties. Each habit exists at every level in the catalog, so one focus scales cleanly:
  // Light = 2 habits / 2 weeks, Steady = 3 / 4 weeks, Hard = 3 / 6 weeks, Elite = 4 / 2 months. Stakes scale too.
  const PRESET_FOCUS = [
    { id: 'body', name: 'Iron Month', icon: 'move', blurb: 'Move every day and get stronger.', habits: [['move', 'Steps'], ['move', 'Strength'], ['cali', 'Push-ups'], ['move', 'Running']] },
    { id: 'mind', name: 'Clear Head', icon: 'mind', blurb: 'Calmer mind, less scrolling, more reading.', habits: [['mind', 'Meditation'], ['read', 'Pages'], ['screen', 'Screen time'], ['morning', 'Wake-up time']] },
    { id: 'sleep', name: 'Early Risers', icon: 'sleep', blurb: 'Fix your sleep and own your mornings.', habits: [['sleep', 'Bedtime'], ['morning', 'Wake-up time'], ['screen', 'Screen time'], ['move', 'Walking']] },
    { id: 'study', name: "Dean's List", icon: 'school', blurb: 'Show up for school every single day.', habits: [['school', 'Study time'], ['school', 'Focus blocks'], ['school', 'Flashcards'], ['read', 'Pages']] },
    { id: 'offline', name: 'Offline', icon: 'screen', blurb: 'Less phone, more real life.', habits: [['screen', 'Screen time'], ['move', 'Time outside'], ['read', 'Pages'], ['move', 'Walking']] },
    { id: 'maker', name: 'Maker Mode', icon: 'create', blurb: 'Build a skill and make things.', habits: [['create', 'Practice a skill'], ['create', 'Creative writing'], ['create', 'Drawing'], ['create', 'Coding']] },
    { id: 'reset', name: 'Full Reset', icon: 'read', blurb: 'A bit of everything: body, mind, sleep.', habits: [['move', 'Steps'], ['read', 'Pages'], ['mind', 'Meditation'], ['sleep', 'Bedtime']] },
  ];
  const PRESET_LEVEL = {
    1: { count: 2, unit: 'weeks', n: 2, p: ['mark', 'Buys the next round of coffee'], r: ['sovereign', 'Picks the next restaurant'] },
    2: { count: 3, unit: 'weeks', n: 4, p: ['mark', 'Cooks dinner for everyone'], r: ['sovereign', 'Chooses the next movie night'] },
    3: { count: 3, unit: 'weeks', n: 6, p: ['reckoning', 'Does 100 burpees on video'], r: ['gilded', 'Gets a free coffee from everyone'] },
    4: { count: 4, unit: 'months', n: 2, p: ['ruin', 'Wears a shirt the group picks for a day'], r: ['laurel', 'Skips their chores for a week'] },
  };
  function presetOf(focus, level) {
    const L = PRESET_LEVEL[level];
    const habits = focus.habits.slice(0, L.count).map(([cat, name]) => {
      const c = Content.CATALOG.find(x => x.id === cat), hab = c ? c.habits.findIndex(h => h.name === name) : -1;
      const lv = hab >= 0 ? (c.habits[hab].levels.find(x => x[0] === level) || c.habits[hab].levels.find(x => x[0] >= level) || c.habits[hab].levels.slice(-1)[0]) : null;
      return lv ? { cat, hab, level: lv[0], title: lv[1] } : null;
    }).filter(Boolean);
    return { focus, level, L, habits };
  }
  function presetSheet(c) {
    const lv = c.presetLevel || 2;
    const cards = PRESET_FOCUS.map(f => {
      const pr = presetOf(f, lv);
      return `<li><button type="button" class="pre-card" data-action="cf-preset" data-f="${f.id}" data-l="${lv}">
        <span class="pre-top"><span class="pre-ico">${ICON[f.icon] || ''}</span><strong class="display">${esc(f.name)}</strong>${PIPS(lv)}</span>
        <span class="pre-blurb">${esc(f.blurb)}</span>
        <span class="pre-habits">${pr.habits.map(h => `<span>${esc(h.title)}</span>`).join('')}</span>
        <span class="pre-meta num">${durLabel(pr.L.n, pr.L.unit)} · ${plural(pr.habits.length, 'habit')} · ${League.dailyStake(pr.habits)} credits a day</span>
        <span class="pre-stake">${STAKE_WHO[pr.L.p[0]] || 'Last place'}: ${esc(pr.L.p[1].toLowerCase())}</span>
        <span class="pre-use">Use this</span></button></li>`;
    }).join('');
    return `<div class="sheet-backdrop" data-action="cf-presets-close"><div class="sheet pre-sheet" role="dialog" aria-modal="true" aria-labelledby="pre-h">
      <div class="pre-head"><h2 id="pre-h" class="display">Ready-made campaigns</h2>
        <button class="ghost close" data-action="cf-presets-close" aria-label="Close">${ICON.x}</button></div>
      <p class="pre-sub">Pick a difficulty, then a focus. Everything is filled in for you: length, habits, minimum level and stakes. You can still change any of it.</p>
      <div class="pre-lv" role="radiogroup" aria-label="Difficulty">${[1, 2, 3, 4].map(l => `<button type="button" role="radio" aria-checked="${lv === l}" class="${lv === l ? 'on' : ''}" data-action="cf-preset-lv" data-l="${l}">${PIPS(l)}<strong>${Content.LEVEL_NAMES[l]}</strong><small>${League.LEVEL_CREDITS[l]} credits a day · ${LV_SUB[l]}</small></button>`).join('')}</div>
      <ul class="pre-list">${cards}</ul></div></div>`;
  }

  function noneModal() {
    return `<div class="modal-back" data-action="cf-none-cancel"><div class="modal panel" role="alertdialog" aria-modal="true" aria-labelledby="none-h" aria-describedby="none-p">
      <div class="modal-ico">${ICON.neither}</div><h2 id="none-h" class="display">Are you sure?</h2>
      <p id="none-p" class="muted">Campaigns with a punishment or a reward on the line are far more likely to stick with it. Adding one makes you more likely to succeed.</p>
      <div class="modal-acts"><button class="primary gilt" data-action="cf-none-cancel" autofocus>Add stakes</button><button class="ghost" data-action="cf-none-ok">Continue without</button></div></div></div>`;
  }

  // ---------- habit picker (create flow + invite page) ----------
  function habitPicker(c, ctx, slot) {
    const by = {}; c.habits.forEach(h => { by[h.cat] = (by[h.cat] || 0) + 1; });
    const need = c.count, n = c.habits.length;
    return `<div class="hp">
      <div class="hp-count ${n === need ? 'full' : ''}" role="status" aria-live="polite"><strong class="num">${n} / ${need}</strong> habits selected
        <span class="hp-load">Worth <b class="num">${c.habits.reduce((a, h) => a + League.habitCredits(h), 0)}</b> credits a day${(c.minLevel || 1) > 1 ? ` · every habit ${Content.LEVEL_NAMES[c.minLevel]} or harder` : ''}</span></div>
      ${n ? `<ul class="hp-chosen">${c.habits.map((h, i) => `<li>${ICON[h.cat]}<span>${esc(h.title)}</span>${PIPS(h.level)}${LEVEL(h.level)}<button type="button" data-action="hp-remove" data-ctx="${ctx}" data-i="${i}" aria-label="Remove ${esc(h.title)}">${ICON.x}</button></li>`).join('')}</ul>` : ''}
      ${slot || ''}
      <div class="hp-grid">${Content.CATALOG.map(cat => `<button type="button" class="hp-tile ${by[cat.id] ? 'has' : ''}" data-action="hp-cat" data-ctx="${ctx}" data-c="${cat.id}" data-stagger>
          <span class="hp-ico">${ICON[cat.id]}</span><span class="hp-name">${esc(cat.label)}</span>${by[cat.id] ? `<span class="hp-badge num">${by[cat.id]}</span>` : ''}</button>`).join('')}
        <button type="button" class="hp-tile hp-custom ${by.custom ? 'has' : ''}" data-action="hp-cat" data-ctx="${ctx}" data-c="custom" data-stagger>
          <span class="hp-ico">${ICON.custom}</span><span class="hp-name">Your own</span>${by.custom ? `<span class="hp-badge num">${by.custom}</span>` : ''}</button></div></div>`;
  }
  // a typed habit: what it reads as, the most it can be set to, and where it stands now (rules: League.customMaxLevel)
  function ownLevel(txt, set) {
    const graded = Content.gradeHabit(txt), honor = Content.isHonor(txt), max = League.customMaxLevel(graded, honor);
    return { graded, honor, max, lvl: Math.min(set || graded, max) };
  }
  function customPanel(c, ctx) {
    const full = c.habits.length >= c.count;
    const txt = c.customText || '', { graded, honor, max, lvl } = ownLevel(txt, c.customLevel), min = c.minLevel || 1, low = lvl < min, has = !!txt.trim();
    const N = Content.LEVEL_NAMES;
    const note = !has ? 'Add a time, distance or count so it can be graded.'
      : honor ? `A photo can’t prove you didn’t do something, so this runs on trust and stops at ${N[max]}.${max < min ? ` This campaign needs ${N[min]} or harder.` : ''}`
      : max < min ? `That reads as ${N[graded]}. This campaign needs ${N[min]} or harder, so add more time, distance or reps.`
      : low ? `That reads as ${N[graded]}. This campaign needs ${N[min]} or harder. Make it tougher, or tap ${N[min]} if it’s harder than it sounds.`
      : max < 4 ? `Reads as ${N[graded]}. You can set it up to ${N[max]}. Bigger numbers raise the limit.` : `Reads as ${N[graded]}. Tap to change it.`;
    return `<div class="sheet-backdrop" data-action="hp-close" data-ctx="${ctx}"><div class="sheet hp-panel hp-own" role="dialog" aria-modal="true" aria-labelledby="hp-h">
      <div class="hp-panel-top"><span class="hp-ico">${ICON.custom}</span><h2 id="hp-h" class="display">Your own habit</h2>
        <span class="hp-count small"><strong class="num">${c.habits.length} / ${c.count}</strong></span>
        <button class="ghost close" data-action="hp-close" data-ctx="${ctx}" aria-label="Close">${ICON.x}</button></div>
      <label class="line-field">What will you do every day?<input id="hp-own-text" name="hp-own" maxlength="60" autocomplete="off" placeholder="e.g. Read 20 pages" value="${esc(txt)}"></label>
      <div class="hp-own-grade"><span class="k">Difficulty</span>
        <div class="seg hp-own-lv" role="radiogroup" aria-label="Difficulty">${[1, 2, 3, 4].map(l => `<button type="button" role="radio" aria-checked="${lvl === l}" class="${lvl === l ? 'on' : ''}" data-action="hp-own-level" data-ctx="${ctx}" data-l="${l}" ${l < min || (has && l > max) ? 'disabled' : ''}>${N[l]}<small class="lv-cr">${League.LEVEL_CREDITS[l]} credits</small></button>`).join('')}</div>
        ${has && hoursText(txt) ? `<p class="hp-own-note">Prove it ${hoursText(txt)}.</p>` : ''}<p class="hp-own-note">${note}</p></div>
      <button class="primary gilt big-cta" data-action="hp-own-add" data-ctx="${ctx}" ${full || (low && txt.trim()) ? 'disabled' : ''}>${full ? `All ${c.count} picked` : low && txt.trim() ? `Needs ${Content.LEVEL_NAMES[min]} or harder` : 'Add habit'}</button></div></div>`;
  }
  function catPanel(c, ctx) {
    if (c.openCat === 'custom') return customPanel(c, ctx);
    const cat = Content.CATALOG.find(x => x.id === c.openCat); if (!cat) return '';
    const full = c.habits.length >= c.count;
    return `<div class="sheet-backdrop" data-action="hp-close" data-ctx="${ctx}"><div class="sheet hp-panel" role="dialog" aria-modal="true" aria-labelledby="hp-h">
      <div class="hp-panel-top"><span class="hp-ico">${ICON[cat.id]}</span><h2 id="hp-h" class="display">${esc(cat.label)}</h2>
        <span class="hp-count small"><strong class="num">${c.habits.length} / ${c.count}</strong></span>
        <button class="ghost close" data-action="hp-close" data-ctx="${ctx}" aria-label="Close">${ICON.x}</button></div>
      <div class="hp-habits">${(c.minLevel || 1) > 1 ? `<p class="hp-minnote">This campaign needs ${Content.LEVEL_NAMES[c.minLevel]} or harder.</p>` : ''}${cat.habits.map((h, hi) => {
        const cur = c.habits.find(x => x.cat === cat.id && x.hab === hi);
        return `<div class="hp-habit" data-stagger><div class="hp-hname">${esc(h.name)}${h.honor ? ' <span class="honor" title="A photo can’t fully prove this one. It runs on trust.">honor system</span>' : ''}</div>
          <div class="hp-vars">${h.levels.map(([l, t]) => { const on = cur && cur.level === l, low = l < (c.minLevel || 1); return `<button type="button" class="hp-var ${on ? 'on' : ''} ${low ? 'low' : ''}" aria-pressed="${!!on}" data-action="hp-pick" data-ctx="${ctx}" data-c="${cat.id}" data-h="${hi}" data-l="${l}" ${low || (!on && full && !cur) ? 'disabled' : ''} ${low ? 'title="Below this campaign\'s minimum"' : ''}>${LEVEL(l)}<span>${esc(t)}${!low && hoursText(t) ? `<small class="hp-hours">Prove it ${hoursText(t)}</small>` : ''}</span>${low ? '<small class="hp-low">Below minimum</small>' : on ? ICON.check : ''}</button>`; }).join('')}</div></div>`;
      }).join('')}</div>
      <button class="primary gilt big-cta" data-action="hp-close" data-ctx="${ctx}">Done</button></div></div>`;
  }
  function pickerState(ctx) { return ctx === 'jp' ? ui.jp : ui.cf; }

  // invite header: the same silver flow-line field as My campaigns (the old chip/vault render is retired)
  const INVITE_ART = `<div class="invite-art" aria-hidden="true"><img src="assets/bg/flow-poster.jpg?v=4" alt=""><span class="invite-mark">${BRAND_MARK}</span></div>`;
  // ---------- invite (v3) ----------
  function joinView() {
    cloudBoot();
    const shell = (inner) => `<section class="invite">${INVITE_ART}<div class="invite-body">${inner}</div></section>`;
    if (!cloud.ready || (!cloud.preview2 && !cloud.previewErr)) return shell(`<h1 class="inv-title display">Opening your invite…</h1><p class="muted">Code <span class="code">${esc(cloud.joinCode || '')}</span></p>`);
    if (cloud.previewErr) return shell(`<h1 class="inv-title display">That invite didn't open</h1><p class="muted">${esc(cloud.previewErr)} Check the code with your friend and try again.</p>
      <form data-form="cloud-code" class="code-inline mt"><input name="code" maxlength="6" placeholder="Invite code" autocapitalize="characters" required><button type="submit">Open</button></form>`);
    const p = cloud.preview2;
    if (p.rules !== 2) return realInvite();
    if (p.started) return shell(`<h1 class="inv-title display">${esc(p.name)}</h1><p class="muted">This season already started. Ask ${esc(p.host || 'them')} to invite you to the next one.</p><a class="btn ghost mt" href="#/leagues">My campaigns</a>`);
    const j = ui.jp || (ui.jp = { count: p.habit_count, habits: ui.jpSeed && ui.jpSeed.code === cloud.joinCode ? ui.jpSeed.habits.filter(h => h.level >= (p.min_level || 1)).slice(0, p.habit_count) : [], openCat: null });
    const mine = (cloud.leagues || []).some(l => l.code === cloud.joinCode);   // already in: this page updates their picks
    j.count = p.habit_count; j.minLevel = p.min_level || 1;
    if (j.habits.some(h => h.level < j.minLevel)) j.habits = j.habits.filter(h => h.level >= j.minLevel);
    const signed = Cloud.profile();
    const ok = j.habits.length === j.count;
    return shell(`<p class="inv-lead">${mine ? 'Pick your habits again for' : p.host ? `${esc(p.host)} invites you to` : 'You’re invited to'}</p>
      <h1 class="inv-title display">${esc(p.name)}</h1>
      <dl class="inv-facts"><div><dt>Season</dt><dd>${daysLabel(p.days)}</dd></div><div><dt>Habits</dt><dd>${plural(p.habit_count, 'habit')} each</dd></div><div><dt>Minimum</dt><dd>${Content.LEVEL_NAMES[p.min_level || 1]} or harder</dd></div><div><dt>Players</dt><dd>${p.members} so far</dd></div></dl>
      <div class="inv-stakes">${stakesSummary(p.punish_tier, p.punish_text, p.reward_tier, p.reward_text)}</div>
      <p class="inv-rules">Daily 1-on-1. Prove every habit with a live photo to take their credits.</p>
      <details class="inv-more"><summary>How scoring works</summary><p class="inv-rules">Both clear it, you both gain. Both miss, the vault takes them. Everyone picks ${plural(p.habit_count, 'habit')}, each ${Content.LEVEL_NAMES[p.min_level || 1]} or harder, so every matchup is a fair fight.</p></details>
      <form data-form="jp-join" class="cf-step wide join-step">
        <h2 class="cf-q display">Choose your ${plural(j.count, 'habit')}</h2>
        ${signed ? '' : `<label class="line-field join-name">What should the campaign call you?<input name="you" maxlength="30" required autocomplete="nickname" autocapitalize="words" enterkeyhint="done" placeholder="Your first name" value="${esc(ui.jpName != null ? ui.jpName : state.settings.name || '')}"></label>`}
        ${habitPicker(j, 'jp', ok ? `<button class="primary gilt cf-go join-go" type="submit">${mine ? 'Save my habits' : `Join ${esc(p.name)}`}</button>` : '')}
        ${ok ? '' : `<button class="primary gilt cf-go" type="submit" disabled>Pick ${j.count - j.habits.length} more</button>`}
      </form>${j.openCat ? catPanel(j, 'jp') : ''}`);
  }

  // ---------- league page ----------
  function roomView() {
    cloudBoot();
    const back = `<a class="back-link" href="#/leagues">${ICON.back}<span>My campaigns</span></a>`;
    const loading = `${back}<div class="room-skeleton"><div class="skeleton h1"></div><div class="skeleton block"></div><div class="skeleton block"></div></div>`;
    if (ui.roomId === EXAMPLE_ID) { cloud.data = exampleLeague(); cloud.current = EXAMPLE_ID; return leagueScreen(cloud.data); }
    if (Demo.isGroup(ui.roomId)) { cloud.data = groupData().find(g => g.id === ui.roomId).data; cloud.current = ui.roomId; return guestView(cloud.data); }
    if (MOCK && ui.roomId === 'mock') { if (!cloud.data || cloud.data.league.id !== 'mock') cloud.data = MOCK[1] === '=worst' ? mockWorst() : mockLeague(MOCK[1] === '=lobby'); cloud.current = 'mock'; return leagueScreen(cloud.data); }
    if (!cloud.ready) return loading;
    if (!Cloud.available()) return back + `<div class="panel empty-state"><h2 class="display">The room is dark.</h2><p class="muted">Can't reach the campaign server.</p></div>`;
    if (!Cloud.profile()) return back + `<div class="panel empty-state"><h2 class="display">This campaign is private.</h2><p class="muted">Open the invite link your friend sent to join.</p></div>`;
    if (cloud.current !== ui.roomId) {
      if (cloud.opening !== ui.roomId) { cloud.opening = ui.roomId; Promise.resolve().then(() => openLeague(ui.roomId)).finally(() => { cloud.opening = null; }); }
      return loading;
    }
    const d = cloud.data;
    if (!d) return cloud.loadErr ? back + `<div class="panel empty-state"><h2 class="display">Not your campaign.</h2><p class="muted">${esc(cloud.loadErr)}</p></div>` : loading;
    if (d.league.rules !== 2) return realLeague();
    return leagueScreen(d);
  }

  function legacyRoom(d) {
    const back = `<a class="back-link" href="#/leagues">${ICON.back}<span>My campaigns</span></a>`;
    const myId = me();
    const v = League.tableFromCloud(d, Cloud.today(d.league), myId);
    const meM = v.members.find(m => m.id === myId);
    v.members.forEach(m => { m.color = pcol(v, m.id); });
    const nameOf = (id) => id === myId ? 'You' : esc((v.members.find(m => m.id === id) || {}).name || 'Player');
    const meta = !v.started ? `Lobby · ${plural(v.members.length, 'player')}` : v.finished ? `Campaign over · ${plural(v.members.length, 'player')}` : `Day ${v.day + 1} of ${v.days} · ${plural(v.members.length, 'player')}`;
    const head = `${back}<header class="room-head"><h1 class="display">${esc(v.name)}</h1><p class="room-meta">${meta}</p>
      <div class="room-stakes">${stakesSummary(v.punishTier, v.punishText, v.rewardTier, v.rewardText)}</div></header>`;
    if (!meM) return head + `<div class="panel empty-state"><p class="muted">You're not in this campaign.</p></div>`;
    if (!v.started) return head + lobbyView(v, d, nameOf);
    return head + (v.finished ? finaleView(v, nameOf) : matchupView(v, nameOf)) + standingsView(v, nameOf) + loungeView(v, nameOf);
  }


  // ---------- league screen (v3.9): a data poster ----------
  // Every player is a peak in a dotted mountain range (js/ridge.js); the better you're doing the taller your
  // peak. Leaderboard top right, your rank as the big number, campaign facts top left. Below: your matchup,
  // credits over time (a second, smaller range), today's matchups; then proofs per day and streaks.
  const pad2 = (n) => String(Math.max(0, n)).padStart(2, '0');
  // one colour per player (join order) for the poster; you are always red
  const PCOL = ['#f3ead2', '#7cc4ff', '#6fdcb4', '#f2b45c', '#c9d46a', '#ff8fa3', '#8fd3dc', '#e0a37c', '#b7c3ff', '#d6e8a4', '#ffc9a8', '#9fe0c8', '#f0d98a', '#a8c7e8', '#e6b8c8'];
  function pcol(v, id) { if (id === me()) return '#ff3b2f'; const others = v.members.filter(m => m.id !== me()); return PCOL[Math.max(0, others.findIndex(m => m.id === id)) % PCOL.length]; }
  // ---------- phones: each section folds under its own header (rules + defaults: js/folds.js) ----------
  // Desktop gets the section exactly as it is. What you opened or closed is saved per campaign, so a redraw, a live
  // update or a reload keeps it. ui.tourFold = a section the walkthrough opened just for its stop.
  const PHONE = matchMedia('(max-width: 760px)'), FOLD_KEY = 'vault.folds.v1';
  let folds = Folds.parse((() => { try { return localStorage.getItem(FOLD_KEY); } catch (e) { return ''; } })());
  const phase = (v) => v.started ? 'live' : 'lobby';
  const foldOpen = (v, key) => ui.tourFold === key || Folds.isOpen(folds, v.id, phase(v), key);
  function setFold(id, ph, key, open) {
    folds = Folds.set(folds, id, ph, key, open);
    try { localStorage.setItem(FOLD_KEY, JSON.stringify(folds)); } catch (e) { /* private mode: kept until you leave */ }
  }
  // badge: [text, tone] with tone 'hot' (needs you), 'ok' (done) or nothing. title and badge are already safe HTML.
  function fold(v, key, title, badge, html, sub) {
    if (!PHONE.matches) return html;
    const open = foldOpen(v, key), [b, tone] = [].concat(badge);
    return `<div class="fd${open ? ' open' : ''}" id="fold-${key}"><h2 class="fd-t"><button type="button" class="fd-h" data-action="fold" data-k="${key}" data-ph="${phase(v)}" aria-expanded="${open}" aria-controls="fold-w-${key}">
        <span class="fd-n">${title}${sub ? `<small>${sub}</small>` : ''}</span><span class="fd-b num${tone ? ' ' + tone : ''}">${b}</span><i class="fd-c" aria-hidden="true"></i></button></h2>
      <div class="fd-w" id="fold-w-${key}"${open ? '' : ' inert'}><div class="fd-i">${html}</div></div></div>`;
  }
  const fds = () => PHONE.matches ? ' fds' : '';
  // open a section and bring it to the top of the screen, under the header
  function foldGo(key, open, always) {
    const h = app.querySelector(`#fold-${key}`); if (!h || !open) return;
    const top = h.getBoundingClientRect().top, bar = (document.querySelector('.site-header') || h).getBoundingClientRect().bottom;
    if (always || top > innerHeight * .55) scrollTo({ top: Math.max(0, scrollY + top - bar - 8), behavior: Stage.reduced() ? 'auto' : 'smooth' });
  }
  PHONE.addEventListener('change', () => { if (ui.tab === 'room' || ui.tab === 'settings') { ui.morphTab = null; ui.noStagger = true; render(); } });   // turned the phone: the page is built differently

  function leagueScreen(d) {
    const myId = me();
    const v = League.tableFromCloud(d, Cloud.today(d.league), myId);
    const meM = v.members.find(m => m.id === myId);
    v.members.forEach(m => { m.color = pcol(v, m.id); });
    const nameOf = (id) => id === myId ? 'You' : esc((v.members.find(m => m.id === id) || {}).name || 'Player');
    if (!meM) return `<a class="back-link" href="#/leagues">${ICON.back}<span>My campaigns</span></a><div class="panel empty-state"><p class="muted">You're not in this campaign.</p></div>`;
    if (ui.roomSub === 'today' && v.started && !v.finished) return tasksView(v, nameOf);
    const out = [posterView(v, d, nameOf)];
    if (!v.started) out.push(lobbyNews(v, d), startSteps(v, d), lobbyBand(v, d, nameOf));
    else {
      out.push(v.finished ? `<div class="wrap-in">${finaleView(v, nameOf)}</div>` : todayBar(v, nameOf));
      out.push(matchBand(v, nameOf), statsBand(v, nameOf));
    }
    if (PHONE.matches) {
      const open = ui.loungeOpen = foldOpen(v, 'lounge'), feed = loungeFeed(v), n = feed.length, last = feed[n - 1];
      if (open) ui.loungeKept = v.id;                      // once opened it stays built, so closing it can slide shut
      out.push(`<div class="rd-lounge fds${open ? ' open' : ''}">${fold(v, 'lounge', 'The lounge', n ? plural(n, 'post') : 'Quiet', open || ui.loungeKept === v.id ? loungeView(v, nameOf) : '',
        last && !open ? `${nameOf(last.member)}: ${last.kind === 'proof' ? `proved ${esc(last.habit)}` : esc((last.text || 'sent a photo').slice(0, 60))}` : '')}</div>`);
    } else {
      if (v.id === EXAMPLE_ID && ui.exLounge == null) { ui.exLounge = true; ui.loungeOpen = true; }   // the sample shows its lounge; Close still closes it
      out.push(`<div class="rd-lounge${ui.loungeOpen ? ' open' : ''}">${ui.loungeOpen ? loungeView(v, nameOf) : loungeBar(v, nameOf)}</div>`);
    }
    if (v.id === EXAMPLE_ID) out.push(`<section class="ex-end"><h2 class="rd-h">Yours could look like this in two weeks</h2><p>These eight are made up. The rules, the scoring and the voting are real.</p><a class="rd-prove solid" href="#/leagues/new">Start a campaign</a></section>`);
    return `<div class="rdp">${out.join('')}</div>`;
  }


  // how a day scores, in plain words (same rules as League.settle / settleBye)
  function scoreKey() {
    return `<dl class="rd-key" aria-label="How a day scores">
      <div><dt><i class="w"></i><i class="l"></i></dt><dd>You clear, they miss</dd><dd>You take their credits</dd></div>
      <div><dt><i class="w"></i><i class="w"></i></dt><dd>You both clear</dd><dd>Each gains your own</dd></div>
      <div><dt><i class="l"></i><i class="l"></i></dt><dd>You both miss</dd><dd>Each loses your own</dd></div>
    </dl><p class="rd-note">${creditScale()}</p>`;
  }
  const creditScale = () => `Each habit is worth credits by level: ${[1, 2, 3, 4].map(l => `${Content.LEVEL_NAMES[l]} ${League.LEVEL_CREDITS[l]}`).join(' · ')}.`;
  // when today ends in the campaign's time zone (the server closes each day at the campaign's midnight, not the phone's)
  function dayEnd(tz) {
    const t = now();
    try {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(t)).map(x => [x.type, +x.value]));
      const off = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
      return Date.UTC(p.year, p.month - 1, p.day + 1) - off;
    } catch (e) { const m = new Date(t); m.setHours(24, 0, 0, 0); return m.getTime(); }
  }
  // " (9:00 PM your time)" when the campaign's midnight isn't the phone's midnight
  const yourTime = (ms) => { const d = new Date(ms); return d.getHours() || d.getMinutes() ? ` (${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} your time)` : ''; };
  // v3.40: the 5-second answer under the title: day, time left, your place, today's rival
  // v3.51 group streak: a shared flame that only grows when every player clears every habit
  function groupFlame(v, compact) {
    const g = v.group; if (!g || !v.started || g.n < 2) return '';
    const left = g.n - g.clearedToday, days = (n) => `${n}-day group streak`;
    const head = g.cur ? days(g.cur) : g.brokeYesterday ? 'Group streak broken' : 'No group streak yet';
    const sub = v.finished ? (g.best ? `Best run: ${plural(g.best, 'day')} with everyone clearing.` : '')
      : g.lit ? 'Everyone cleared today. The flame grows.'
      : `${g.clearedToday} of ${g.n} cleared today. ${left === 1 ? 'One more player' : `${left} more players`} to ${g.cur ? 'keep it alive' : 'light it'}.`;
    if (compact) return `<p class="rd-line gf-line${g.cur ? ' on' : ''}${g.lit ? ' lit' : ''}"><span class="rl-ic">${ICON.flame}</span><b>${head}</b><span>${v.finished ? sub : g.lit ? 'everyone cleared today' : `${g.clearedToday} of ${g.n} cleared today`}</span></p>`;
    return `<div class="gf${g.cur ? ' on' : ''}${g.lit ? ' lit' : ''}" role="status"><span class="gf-ic">${ICON.flame}</span><p><strong>${head}</strong>${sub ? `<span>${sub}</span>` : ''}</p></div>`;
  }
  // v3.52 Daily Drop: one shared surprise photo a day. Social only, never credits.
  let exampleDropAt = 0;
  function dropState(v) {
    if (!v || !v.started || v.finished) return null;
    const day = v.day, start = dayEnd(v.tz) - 864e5;
    const at = v.id === EXAMPLE_ID && exampleDropAt ? exampleDropAt : start + League.dropMinute(v.id, day) * 60000;
    const posts = (v.drops && v.drops[day]) || [], mine = posts.find(p => p.member === me());
    const t = now(), end = at + League.DROP_WINDOW_MS;
    return { day, at, end, landed: t >= at, live: t >= at && t < end, posts, mine, challenge: League.dropChallenge(v.id, day), late: (p) => Math.max(0, Math.round((p.t - end) / 60000)) };
  }
  const clockOf = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  function dropCard(v, nameOf, compact) {
    const s = dropState(v); if (!s) return '';
    if (compact) {
      ui.dropNext = !s.landed ? s.at : s.live ? s.end : 0;
      const n = `${s.posts.length} of ${v.members.length} posted`;
      const what = !s.landed ? 'lands at a surprise time today' : s.mine ? `you posted · ${n}` : s.live ? `live now · <b class="num" data-countdown="${s.end}" data-label="left">${fmtDur(s.end - now())} left</b>` : `landed at ${clockOf(s.at)} · ${n}`;
      const act = !s.landed ? '' : s.mine ? (s.posts.length ? `<a class="rl-go" href="#/leagues/${esc(v.id)}/today">See photos</a>` : '') : `<button type="button" class="rl-go${s.live ? ' hot' : ''}" data-action="drop-open" data-day="${s.day}">${s.live ? 'Do the drop' : 'Post late'}</button>`;
      return `<p class="rd-line dd-line${s.live && !s.mine ? ' live' : ''}"><span class="rl-ic">${ICON.drop}</span><b>Daily Drop</b><span>${what}</span>${act}</p>`;
    }
    ui.dropNext = !s.landed ? s.at : s.live ? s.end : 0;   // re-render when the drop lands or its 2 minutes end
    const count = `${s.posts.length} of ${v.members.length} posted`;
    const tag = (p) => { const l = s.late(p); return l ? `${l} min late` : 'On time'; };
    const strip = compact ? '' : s.posts.length ? `<ul class="dd-strip">${s.posts.slice().sort((a, b) => a.t - b.t).map(p => { const url = p.photo && cloud.photos[p.photo];
      return `<li>${url ? `<img src="${esc(url)}" alt="${nameOf(p.member)}'s drop photo" loading="lazy">` : '<span class="dd-ph"></span>'}<b>${nameOf(p.member)}</b><em class="${s.late(p) ? '' : 'ok'}">${tag(p)}</em></li>`; }).join('')}</ul>` : '';
    let body;
    if (!s.landed) body = `<p><strong>Daily Drop</strong><span>${compact ? 'Lands at a surprise time today, between 10am and 8pm.' : 'Hasn\'t landed yet. Sometime between 10am and 8pm everyone gets the same surprise photo challenge, with 2 minutes to post. Just for fun, no credits.'}</span></p>`;
    else if (s.mine) body = `<p><strong>Daily Drop · ${tag(s.mine)}</strong><span>Landed at ${clockOf(s.at)}. ${count}.</span></p>${compact && s.posts.length ? `<a class="dd-go late" href="#/leagues/${esc(v.id)}/today">See photos</a>` : ''}`;
    else if (s.live) body = `<p><strong>Daily Drop is live</strong><span><b class="num" data-countdown="${s.end}" data-label="left">${fmtDur(s.end - now())} left</b> · ${count}</span></p><button type="button" class="dd-go" data-action="drop-open" data-day="${s.day}">Do the drop</button>`;
    else body = `<p><strong>Daily Drop landed at ${clockOf(s.at)}</strong><span>${compact ? `Post it late. ${count}.` : `You missed the 2 minutes, but you can still post it late. ${count}.`}</span></p><button type="button" class="dd-go late" data-action="drop-open" data-day="${s.day}">Post it late</button>`;
    return `<section class="dd${s.live && !s.mine ? ' live' : ''}" aria-label="Daily Drop"><div class="dd-row"><span class="dd-ic" aria-hidden="true">${ICON.drop}</span>${body}</div>${strip}</section>`;
  }
  setInterval(() => { if (ui.dropNext && now() >= ui.dropNext && (ui.tab === 'room') && !ui.sheet) { ui.dropNext = 0; render(); } }, 5000);
  function statusStrip(v, myRank, nameOf) {
    if (!v.started || v.finished) return '';
    const myId = me(), sched = v.schedule[v.day] || { pairs: [] };
    const pair = sched.pairs.find(p => p.includes(myId)), opp = pair ? (pair[0] === myId ? pair[1] : pair[0]) : null;
    const end = dayEnd(v.tz), o = (x) => x + (x % 10 === 1 && x % 100 !== 11 ? 'st' : x % 10 === 2 && x % 100 !== 12 ? 'nd' : x % 10 === 3 && x % 100 !== 13 ? 'rd' : 'th');
    return `<p class="rd-strip num"><span>Day ${v.day + 1}/${v.days}</span><span><b data-countdown="${end}" data-label="">${fmtDur(end - now())}</b> left</span><span class="me">You ${o(myRank)}</span>${opp ? `<span>vs ${nameOf(opp)}</span>` : '<span>Bye day</span>'}</p><a class="rd-today-go" href="#/leagues/${v.id}/today">Prove today's habits ›</a>`;
  }
  // the one thing to do today, right under the poster
  function todayBar(v, nameOf) {
    const myId = me(), day = v.day, sched = v.schedule[day] || { pairs: [], bye: null };
    const pair = sched.pairs.find(p => p.includes(myId)), opp = pair ? (pair[0] === myId ? pair[1] : pair[0]) : null;
    const mine = v.provedToday(myId, day), habits = meM(v).habits, left = habits.filter(h => !mine.includes(h.id));
    const mid = new Date(dayEnd(v.tz));
    const next = left[0];
    const head = !left.length ? (opp ? `All done for today. Now it's on ${nameOf(opp)}.` : 'All done for today. Your credits are safe.')
      : opp ? `Prove ${left.length === habits.length ? 'your' : `${left.length} more`} ${plural(left.length, 'habit').replace(/^\d+ /, '')} to beat ${nameOf(opp)} today`
      : `Bye day. Prove ${left.length === habits.length ? 'your' : `${left.length} more`} ${plural(left.length, 'habit').replace(/^\d+ /, '')} to keep your credits`;
    return `<section class="rd-today" aria-label="Today">
      <div class="rt-dots" aria-hidden="true">${habits.map(h => `<i class="${mine.includes(h.id) ? 'on' : ''}"></i>`).join('')}</div>
      <div class="rt-txt"><strong>${head}</strong><span>On the line today <b class="num">${v.stake[myId]}</b> cr${opp ? `, ${nameOf(opp)} <b class="num">${v.stake[opp]}</b>` : ''}. Day ${v.day + 1} closes in <b class="num" data-countdown="${mid.getTime()}" data-label="">${fmtDur(mid.getTime() - now())}</b>${yourTime(mid.getTime())}. ${left.length ? 'Each habit needs a live photo.' : 'Results settle at midnight.'}</span></div>
      <a class="rd-start rt-go" href="#/leagues/${esc(v.id)}/today">Today's tasks${left.length ? ` <span class="num">${habits.length - left.length}/${habits.length}</span>` : ' ✓'}</a>
    </section>`;
  }
  // what clearing your list earns: your own stake if they clear too, theirs if they miss
  const gainTxt = (v, id, opp) => { if (!opp) return 0; const a = v.stake[id], b = v.stake[opp]; return a === b ? a : `${Math.min(a, b)}–${Math.max(a, b)}`; };
  // Today's tasks: a clean page with just what to do today
  function tasksView(v, nameOf) {
    const myId = me(), day = v.day, sched = v.schedule[day] || { pairs: [], bye: null };
    const pair = sched.pairs.find(p => p.includes(myId)), opp = pair ? (pair[0] === myId ? pair[1] : pair[0]) : null;
    const habits = meM(v).habits, mine = v.provedToday(myId, day), nDone = habits.filter(h => mine.includes(h.id)).length;
    const mid = new Date(dayEnd(v.tz));
    const oppM = opp && v.members.find(m => m.id === opp), oppDone = opp ? v.provedToday(opp, day).length : 0;
    const all = nDone === habits.length;
    const items = habits.map((h, i) => {
      const ok = mine.includes(h.id);
      return `<li class="tk-i${ok ? ' ok' : ''}"><span class="tk-n num">${pad2(i + 1)}</span>
        <span class="tk-ic">${h.cat && ICON[h.cat] ? ICON[h.cat] : ICON.check}</span>
        <span class="tk-t"><strong>${esc(h.title)}</strong><span>${PIPS(League.habitLevel(h))}${Content.LEVEL_NAMES[League.habitLevel(h)]} · <b class="num">${League.habitCredits(h)}</b> credits</span></span>
        ${ok ? `<span class="tk-done">${ICON.check}Done</span>` : `${proveBtn(h, day, v.tz, 'tk-go')}`}</li>`;
    }).join('');
    return `<div class="tk">
      <a class="rd-back" href="#/leagues/${esc(v.id)}">${ICON.back}<span>${esc(v.name)}</span></a>
      <header class="tk-head">
        <p class="tk-eyebrow num">Day ${day + 1} / ${v.days} · closes in <b data-countdown="${mid.getTime()}" data-label="">${fmtDur(mid.getTime() - now())}</b>${yourTime(mid.getTime())}</p>
        <h1 class="tk-title">Today's tasks</h1>
        <p class="tk-sub">${all ? 'All done. Your credits are safe for today.' : `${nDone} of ${habits.length} done. Prove each one with a live photo before the day closes${yourTime(mid.getTime())}.`}</p>
        <div class="tk-bar" aria-hidden="true">${habits.map(h => `<i class="${mine.includes(h.id) ? 'on' : ''}"></i>`).join('')}</div>
        ${groupFlame(v)}
      </header>
      <ol class="tk-list">${items}</ol>
      ${dropCard(v, nameOf)}
      <dl class="tk-stake">
        <div><dt>On the line</dt><dd class="num">${v.stake[myId]} credits</dd></div>
        <div><dt>${opp ? 'Rival' : 'Today'}</dt><dd>${opp ? `${nameOf(opp)} <span class="num">${oppDone}/${oppM.habits.length}</span>` : 'Bye day'}</dd></div>
        <div><dt>If you clear</dt><dd class="num">+${gainTxt(v, myId, opp)}</dd></div>
        <div><dt>If you miss one</dt><dd class="num neg">−${v.stake[myId]}</dd></div>
      </dl>
    </div>`;
  }
  // lobby: where you are in getting the campaign going
  function startSteps(v, d) {
    const isHost = d.league.created_by === me(), n = v.members.length;
    const steps = [
      ['Create the campaign', `Name, length and stakes are set.${canEdit(d) ? ` <a class="rd-step-edit" href="#/leagues/${esc(d.league.id)}/edit">Edit campaign</a>` : ''}`, true],
      ['Pick your habits', `You picked ${plural(meM(v).habits.length, 'habit')}, worth ${League.dailyStake(meM(v).habits)} credits a day. Everyone's are ${Content.LEVEL_NAMES[v.minLevel || 1]} or harder.`, habitsFit(meM(v).habits, v.habitCount, v.minLevel || 1)],
      ['Invite friends', n > 1 ? `${plural(n, 'player')} in so far. More can join until it starts.` : 'Send the invite link. You need at least one friend.', n > 1],
      [isHost ? 'Start the campaign' : 'Host starts it', isHost ? 'When everyone is in, press Start. Day 1 begins today.' : 'The host presses Start when everyone is in.', false],
      ['Prove it daily', 'Each day you face one rival. Prove every habit with a live photo.', false],
    ];
    const cur = steps.findIndex(x => !x[2]);
    // phones: the invite and Start live in a folded section, so the step you're on opens it
    if (PHONE.matches && (cur === 2 || (cur === 3 && isHost))) steps[cur][1] += ` <button type="button" class="rd-step-go" data-action="fold-go" data-k="invite">${cur === 2 ? 'Share the invite' : 'Go to Start'}</button>`;
    return fold(v, 'start', 'Getting started', `${steps.filter(x => x[2]).length} / ${steps.length}`, `<section class="rd-steps" aria-label="Getting started"><h2 class="rd-h">Getting started</h2><ol>${steps.map(([t, p, done], i) =>
      `<li class="${done ? 'done' : i === cur ? 'cur' : ''}"><span class="n num">${done ? ICON.check : pad2(i + 1)}</span><b>${t}</b><span class="p">${p}</span></li>`).join('')}</ol></section>`);
  }

  // ---------- first-visit walkthrough ----------
  // A few spotlighted stops over the real screen. Opens once per kind (lobby, live) and from "How it works".
  const TOURS = {
    live: [
      ['.rd-stage', 'One peak per player', 'Peaks grow each day a player clears every habit and shrink when they miss. Your peak is red. Tap any name for their stats.'],
      ['.rd-lb', 'The leaderboard', 'Your rank lives here. Open it for the full standings.'],
      ['.rd-today', 'Your job today', 'Open Today\'s tasks to see exactly what to do. Prove each habit with a live photo before midnight.'],
      ['.rd2-trend', 'Credits over time', 'Credits are the score. Clear your list and you gain; miss one habit and you lose. Most credits at the end wins.'],
      ['.rd2-you', 'Your matchup', () => `Your rival for today and your list. ${creditScale()} Harder habits put more on the line.`],
      ['.rd2-mu', 'Everyone today', 'Every pair in the campaign, filling up as habits get proved. You get a new rival every day.'],
      ['.rd-lounge', 'The lounge', 'Proof photos and chat land here. Open it to talk. If a proof looks fake, the group can vote it rigged and it stops counting.'],
    ],
    demo: [
      ['.rd-stage', 'One peak per player', 'A demo campaign: 8 players, halfway through 28 days. Each peak is a player; it grows on days they clear every habit and shrinks when they miss. Yours is red.'],
      ['.rd-today', 'Today\'s tasks', 'Your list for today. Prove each habit with a live photo before midnight.'],
      ['.rd2-you', 'Your matchup', () => `One rival a day. ${creditScale()} Clear yours while they miss and their credits are yours.`],
      ['.rd-help', 'Ready for your own?', 'How it works replays this any time. When you\'re ready, start a campaign and invite your friends.'],
    ],
    lobby: [
      ['.rd-steps', 'Getting started', 'Your checklist. Finish each step and the campaign is ready to go.'],
      ['.rd-code', 'Your invite code', 'Share the link or the code. Friends pick their habits and join in a minute.'],
      ['.rd-start', 'Start when ready', 'Once your friends are in, the host presses Start. Nobody can join after that.'],
      ['.rd2-mu', 'Day 1 matchups', 'Each day pairs everyone with one rival. Clear all your habits while they miss and you take their credits.'],
    ],
  };
  const tourRoot = (() => { const el = document.createElement('div'); el.id = 'tour-root'; document.body.appendChild(el); return el; })();
  let tour = null;
  function startTour(kind) {
    const steps = (TOURS[kind] || []).filter(st => app.querySelector(st[0]));
    if (!steps.length) return;
    tour = { kind, steps, i: 0 };
    try { localStorage.setItem('vault.tour.' + kind, '1'); } catch (e) { /* private mode */ }
    tourStep();
  }
  function endTour() {
    tour = null; tourRoot.innerHTML = ''; document.body.classList.remove('touring');
    if (ui.tourFold) { ui.tourFold = null; if (ui.tab === 'room') { ui.noStagger = true; render(); } }
  }
  function tourStep() {
    if (!tour) return;
    const [sel, title, body0] = tour.steps[tour.i], body = typeof body0 === 'function' ? body0() : body0;
    let el = app.querySelector(sel);
    if (!el) return endTour();
    document.body.classList.add('touring');
    // a stop inside a folded section opens it for that stop only
    const w = el.closest('.fd-w'), fk = w ? w.id.slice(7) : null;
    if ((ui.tourFold || null) !== fk) { ui.tourFold = fk; ui.noStagger = true; render(); el = app.querySelector(sel); if (!el || !tour) return endTour(); }
    fitPoster();   // the peaks must be in place before they are measured
    const last = tour.i === tour.steps.length - 1;
    tourRoot.innerHTML = `<div class="tour-spot" aria-hidden="true"></div>
      <div class="tour-card" role="dialog" aria-modal="false" aria-labelledby="tour-h">
        <span class="tour-n num">${pad2(tour.i + 1)} / ${pad2(tour.steps.length)}</span>
        <h2 id="tour-h">${title}</h2><p>${body}</p>
        <div class="tour-act"><button class="tour-skip" data-action="tour-end">${last ? 'Close' : 'Skip'}</button>
          <span>${tour.i ? '<button class="tour-btn ghost" data-action="tour-back">Back</button>' : ''}<button class="tour-btn" data-action="${last ? (tour.kind === 'demo' ? 'tour-own' : 'tour-end') : 'tour-next'}">${last ? (tour.kind === 'demo' ? 'Start my campaign' : 'Got it') : 'Next'}</button></span></div></div>`;
    // bring the stop and its card into view together, between the header and the bottom tabs
    const a = tourArea(), r = tourRect(el), card = tourRoot.querySelector('.tour-card');
    const need = r.height + (tourBeside(r, card) ? 0 : card.offsetHeight + 24);
    const y = a.top + Math.max(18, (a.nav - a.top - need) / 2);
    scrollTo({ top: Math.max(0, scrollY + r.top - y), behavior: Stage.reduced() ? 'auto' : 'smooth' });
    setTimeout(tourPlace, Stage.reduced() ? 0 : 420);
    tourPlace();
    const b = tourRoot.querySelector('.tour-btn:last-child'); if (b) b.focus({ preventScroll: true });
  }
  // what the visitor can really see: below the header, above the phone tab bar (nav); the card itself may cover the tabs (end)
  function tourArea() {
    const h = document.querySelector('.site-header'), t = document.querySelector('.tabs'), tr = t && t.getBoundingClientRect(), vh = innerHeight;
    const low = tr && tr.top > vh / 2;
    return { top: h ? Math.max(0, h.getBoundingClientRect().bottom) : 0, nav: low ? tr.top : vh, end: vh - 12 - (low ? Math.max(0, parseFloat(getComputedStyle(t).paddingBottom) - 5) : 0) };
  }
  // the peaks canvas runs on under the next section: stop the highlight where that section starts
  function tourRect(el) {
    const r = el.getBoundingClientRect(), next = el.matches('.rd-stage') && app.querySelector('.rd-today'), b = next ? Math.min(r.bottom, next.getBoundingClientRect().top - 12) : r.bottom;
    return b > r.top + 60 ? { left: r.left, right: r.right, top: r.top, bottom: b, width: r.width, height: b - r.top } : r;
  }
  function tourBeside(r, card) { return innerWidth > 760 && r.height > 260 && r.right + 24 + card.offsetWidth + 12 <= innerWidth; }
  function tourPlace() {
    if (!tour) return;
    const el = app.querySelector(tour.steps[tour.i][0]), spot = tourRoot.querySelector('.tour-spot'), card = tourRoot.querySelector('.tour-card');
    if (!el || !spot || !card) return;
    const r = tourRect(el), pad = 10, vw = innerWidth, a = tourArea(), cw = card.offsetWidth, ch = card.offsetHeight;
    const top = Math.max(a.top + 4, r.top - pad);
    let bottom = Math.min(a.nav - 4, r.bottom + pad), x = Math.min(vw - cw - 12, Math.max(12, r.left + r.width / 2 - cw / 2)), y;
    if (tourBeside(r, card)) { x = r.right + pad + 14; y = Math.min(a.end - ch, top); }
    else if (bottom + 14 + ch <= a.end) y = bottom + 14;
    else if (top - 14 - ch >= a.top + 8) y = top - 14 - ch;
    else { y = a.end - ch; bottom = Math.min(bottom, y - 12); }   // tall stop: dock the card and light only the part above it
    Object.assign(spot.style, { left: Math.max(6, r.left - pad) + 'px', top: top + 'px', width: Math.min(vw - 12, r.width + pad * 2) + 'px', height: Math.max(40, bottom - top) + 'px' });
    card.style.left = x + "px"; card.style.top = y + "px";
  }
  addEventListener('resize', tourPlace); addEventListener('scroll', () => { if (tour) requestAnimationFrame(tourPlace); }, { passive: true });
  addEventListener('keydown', (e) => { if (!tour) return; if (e.key === 'Escape') endTour(); else if (e.key === 'ArrowRight') { if (tour.i < tour.steps.length - 1) { tour.i++; tourStep(); } } else if (e.key === 'ArrowLeft' && tour.i) { tour.i--; tourStep(); } });
  function demoSeen() { try { return !!localStorage.getItem('vault.demo2'); } catch (e) { return true; } }
  function markDemo() { try { localStorage.setItem('vault.demo2', '1'); } catch (e) { /* private mode */ } }
  // starts by itself only while you're still at the top: it never pulls someone back up who is already scrolling or tapping
  function maybeTour() {
    if (ui.roomId === EXAMPLE_ID && !demoSeen() && !ui.roomSub && app.querySelector('.rd')) { markDemo(); ui.demoTour = true; }
    if (ui.roomId === EXAMPLE_ID && ui.demoTour && !ui.roomSub && app.querySelector('.rd')) {
      ui.demoTour = false; clearTimeout(ui.tourT); ui.tourT = setTimeout(() => { if (ui.tab === 'room' && !tour && scrollY < 120) startTour('demo'); }, 1800); return;
    }
    if (ui.roomId === EXAMPLE_ID) return;
    const kind = app.querySelector('.rd-today, .rd2-trend') && app.querySelector('.rd') ? (app.querySelector('.rd-steps') ? 'lobby' : 'live') : null;
    if (!kind || tour || ui.sheet) return;
    let seen = false; try { seen = !!localStorage.getItem('vault.tour.' + kind); } catch (e) { /* ignore */ }
    if (!seen) { clearTimeout(ui.tourT); ui.tourT = setTimeout(() => { if (ui.tab === 'room' && !tour && scrollY < 120) startTour(kind); }, 2600); }
  }


  // the lounge starts folded: a bar with the latest message; open it to read and post
  function loungeBar(v, nameOf) {
    const feed = loungeFeed(v), n = feed.length, last = feed[n - 1];
    const what = !last ? 'No messages yet. Proofs and chat show up here.'
      : `<b>${nameOf(last.member)}</b> ${last.kind === 'proof' ? `proved ${esc(last.habit)}` : esc((last.text || 'sent a photo').slice(0, 80))}`;
    return `<section class="rd-lbar" aria-label="The lounge">
      <div class="rl-l"><h2 class="rd-h">The lounge</h2><span class="rd-sub num">${n ? plural(n, 'post') : 'quiet'}</span></div>
      <p class="rl-last">${what}</p>
      <button class="rd-prove" data-action="lounge-open">Open lounge</button></section>`;
  }

  function lastDelta(v, id) {
    const h = v.history[id] || [], e = h[h.length - 1];
    return e && e.day === Math.min(v.day, v.days) - (v.finished ? 0 : 1) ? e.chips : (e && v.finished ? e.chips : null);
  }
  function rankOf(v, id) { const c = v.chips[id]; return v.rows.findIndex(x => x.chips === c) + 1; }

  // guest: { strip, know: [ids] } when you're looking at a group you're not in
  function posterView(v, d, nameOf, guest) {
    const myId = me(), n = v.members.length;
    const rows = v.started ? v.rows : v.members.map(m => ({ id: m.id, chips: v.startChips }));
    const vals = rows.map(r => r.chips), lo = Math.min(...vals), hi = Math.max(...vals);
    const allTied = !v.started || hi === lo;
    // peak heights = discipline, not credits: every day you clear your whole list the peak grows,
    // every day you miss it shrinks, and habits proved today add to it as they land
    const lastDay = v.started ? Math.min(v.day - 1, v.days - 1) : -1;
    const discipline = (id) => {
      let s = 0;
      for (let d = 0; d <= lastDay; d++) s = Math.max(0, s + (v.done[id] && v.done[id][d] ? 1 : -1));
      if (v.started && !v.finished) { const m = v.members.find(x => x.id === id), need = m ? m.habits.length : 0; if (need) s += v.provedToday(id, v.day).length / need; }
      return s;
    };
    const room = Math.max(1, lastDay + 1 + (v.started && !v.finished ? 1 : 0));
    void room;
    // v3.40: peak height IS the score, so the tallest peak is always 1st (it used to follow a separate discipline %)
    const span = Math.max(hi - lo, 200), floor = lo - span * 0.2, top = hi + span * 0.05;
    const hOf = (id) => !v.started ? 0.12 : allTied ? 0.5 : Math.max(0.04, Math.min(1, (v.chips[id] - floor) / (top - floor)));
    ui.rd = Object.assign(ui.rd || {}, {
      peaks: v.members.map(m => ({ id: m.id, color: pcol(v, m.id), h: hOf(m.id), you: m.id === myId, lead: !allTied && rankOf(v, m.id) === 1,
        name: m.id === myId ? 'You' : esc(m.name), sub: guest && guest.know.includes(m.id) ? 'You know them' : v.started ? fmtCredits(v.chips[m.id]) : 'ready' }))
    });
    const myRank = v.started ? rankOf(v, myId) : 0, dl = v.started ? lastDelta(v, myId) : null;
    const sign = (x) => x > 0 ? `+${x}` : `${x}`;
    const board = rows.map((r) => {
      const rk = v.started ? rankOf(v, r.id) : 0, rec = v.record[r.id], dd = v.started ? lastDelta(v, r.id) : null;
      const m = v.members.find(x => x.id === r.id);
      return `<li class="${r.id === myId ? 'me' : ''}${!allTied && rk === 1 ? ' top' : ''}"><button class="rdb-row" data-action="pf-open" data-id="${r.id}">
        <span class="rk num">${v.started ? pad2(rk) : '··'}</span><span class="nm"><s style="--c:${pcol(v, r.id)}"></s>${nameOf(r.id)}${r.id === v.host && !v.started ? ' <i>host</i>' : ''}</span>
        <span class="wl num">${v.started ? `${rec.w}–${rec.l}` : m.habits.length}</span>
        <span class="cr num" data-count="${r.chips}" data-count-key="rd-${r.id}">${fmtCredits(r.chips)}</span>
        <span class="dl num ${dd > 0 ? 'pos' : dd < 0 ? 'neg' : ''}">${dd == null || !v.started ? '·' : dd === 0 ? '±0' : sign(dd)}</span></button></li>`;
    }).join('');
    // the credit scale up the left edge (top = leader, bottom = last place)
    const ticks = [1, .8, .6, .4, .2, 0].map(f => allTied ? '' : fmtCredits(Math.round((floor + f * (top - floor)) / 50) * 50));
    const status = !v.started ? 'Lobby' : v.finished ? 'Final' : `${pad2(v.day + 1)} / ${pad2(v.days)}`;
    return `<section class="rd" aria-label="${esc(v.name)} leaderboard">
      <div class="rd-rules" aria-hidden="true"></div>
      <div class="rd-stage" data-keep data-ridge="board"></div>
      <div class="rd-tags" data-keep></div>
      <div class="rd-in">
        <header class="rd-meta">
          <div class="rd-toprow"><a class="rd-back" href="#/leagues">${ICON.back}<span>My campaigns</span></a>${guest ? '' : `<button class="rd-help" data-action="tour" data-kind="${v.id === EXAMPLE_ID ? 'demo' : v.started ? 'live' : 'lobby'}">How it works</button>`}</div>
          <h1 class="rd-title">${esc(v.name)}</h1>
          ${v.id === EXAMPLE_ID ? '<p class="ex-tag">Sample campaign. Made-up players.</p>' : guest ? '<p class="ex-tag">Another friend group. Sample, made-up players.</p>' : ''}
          ${guest ? guest.strip : statusStrip(v, myRank, nameOf)}
          ${groupFlame(v, true)}
          ${guest ? '' : dropCard(v, nameOf, true)}
          ${guest ? '' : `<dl class="rd-kv">
            <div><dt>Day</dt><dd class="num">${status}</dd></div>
            <div><dt>Players</dt><dd class="num">${pad2(n)}</dd></div>
            <div><dt>Min level</dt><dd>${Content.LEVEL_NAMES[v.minLevel || 1]}+</dd></div>
            <div title="Credits both players lost on a day nobody cleared"><dt>Lost to vault</dt><dd class="num">${fmtCredits(v.vault)}</dd></div>
            <div><dt>Code</dt><dd class="num">${esc(v.code || '')}</dd></div>
          </dl>`}
          <div class="rd-stakes">${stakesSummary(v.punishTier, v.punishText, v.rewardTier, v.rewardText)}</div>
        </header>
        <div class="rd-axis" aria-hidden="true"><b>Credits ↑</b></div>
        <section class="rd-lb ${ui.lbOpen ? 'open' : ''}" aria-label="Leaderboard">
          <button class="rd-lbt" data-action="lb-toggle" aria-expanded="${!!ui.lbOpen}" aria-controls="rd-board">
            <span class="k">Leaderboard</span>
            <span class="r num">${guest ? `1st ${nameOf(v.rows[0].id)}` : v.started ? `You ${pad2(myRank)}<i>/${pad2(n)}</i>` : `${pad2(n)} in`}</span>
            ${v.started && dl != null ? `<span class="d num ${dl > 0 ? 'pos' : dl < 0 ? 'neg' : ''}">${dl === 0 ? '±0' : sign(dl)}</span>` : ''}
            <span class="ch" aria-hidden="true"></span></button>
          <div class="rd-board" id="rd-board" ${ui.lbOpen ? '' : 'hidden'}>
            <div class="rdb-h"><span>Player</span><span>${v.started ? 'W–L' : 'Habits'}</span><span>Credits</span><span>Change</span></div>
            <ol>${board}</ol>
            <p class="rdb-note">${v.started ? 'The taller the peak, the better that player is doing.' : 'Peaks rise once the campaign starts.'}</p>
          </div>
        </section>
      </div>
    </section>`;
  }

  // ---------- someone else's group, from the outside ----------
  // What a visitor gets to see: who's in it, who they know there, what got proved and how the groups compare. Never the photos,
  // the chat or the invite code: those stay in the group.
  function guestView(d) {
    const day = Cloud.today(d.league), v = League.tableFromCloud(d, day, null), c = Atlas.crew(v); v.members.forEach(m => { m.color = pcol(v, m.id); });
    const nameOf = (id) => esc((v.members.find(m => m.id === id) || {}).name || 'Player'), know = youKnow(v), known = (id) => know.some(k => k.id === id), pct = (x) => Math.round(x * 100) + '%';
    const strip = `<p class="rd-strip num"><span>Day ${v.day + 1}/${v.days}</span><span>${plural(c.n, 'player')}</span><span>${pct(c.share)} kept</span></p>${know.length ? `<p class="gv-line"><span class="gv-faces">${know.map(k => gava(v.members.find(m => m.id === k.id))).join('')}</span>You know ${know.map(k => esc(k.name)).join(' and ')}</p>` : ''}`;
    // people you know: how they do here, next to how they do in the campaign you share
    const ed = exampleLeague(), ev = League.tableFromCloud(ed, Cloud.today(ed.league), 'u1'), run = (n) => n ? `${n}-day streak` : 'No streak right now';
    const friends = `<div class="gv-know"><div class="rd-hrow"><h2 class="rd-h">People you know</h2><span class="rd-sub num">${pad2(know.length)}</span></div>
      ${know.length ? `<ul>${know.map(k => `<li><button type="button" data-action="pf-open" data-id="${esc(k.id)}">${gava(v.members.find(m => m.id === k.id), 'lg')}<span><b>${esc(k.name)}</b><em>${nthOf(rankOf(v, k.id))} of ${c.n} here, ${nthOf(rankOf(ev, k.id))} of ${ev.members.length} in ${esc(ev.name)}</em><em>${run(v.streak[k.id].cur)}</em></span></button></li>`).join('')}</ul>`
        : '<p class="rd-lede">No mutual friends here. Nobody from your campaigns is in this group.</p>'}</div>`;
    const today = `<div class="gv-today"><div class="rd-hrow"><h2 class="rd-h">Today’s habits</h2><span class="rd-sub num">${c.done} of ${c.all} proved</span></div>
      <ul>${v.rows.map(r => { const m = v.members.find(x => x.id === r.id), ok = v.provedToday(m.id, v.day); return `<li><button type="button" class="gv-p" data-action="pf-open" data-id="${esc(m.id)}">${gava(m)}<b>${esc(m.name)}</b>${known(m.id) ? '<i>You know them</i>' : ''}</button><ul>${m.habits.map(h => `<li class="${ok.includes(h.id) ? 'ok' : ''}">${ok.includes(h.id) ? ICON.check : '<s></s>'}<span>${esc(h.title)}</span><span class="sr-only">${ok.includes(h.id) ? 'proved' : 'not yet'}</span></li>`).join('')}</ul></li>`; }).join('')}</ul></div>`;
    const since = (t) => { const m = Math.max(1, Math.round((now() - t) / 60000)), h = Math.round(m / 60); return m < 60 ? `${m} min ago` : h < 24 ? `${h} h ago` : 'Yesterday'; };
    const latest = `<div class="gv-latest"><div class="rd-hrow"><h2 class="rd-h">Latest</h2></div>
      <ol>${v.feed.filter(e => e.kind === 'proof').slice(-7).reverse().map(e => `<li>${gava(v.members.find(m => m.id === e.member))}<span><b>${nameOf(e.member)}</b> ${esc(e.habit)}</span><time>${since(e.t)}</time></li>`).join('')}</ol>
      <p class="rd-note">Photos and chat stay inside the group.</p></div>`;
    // every running group on the map, by the share of their habits they have kept: fair whatever the size or length
    const own = (cloud.leagues || []).map(g => ({ g, s: cloud.summ[g.id] })).filter(({ s }) => s && s.crew && s.mine && s.mine.state === 'live' && s.mine.played > 0).map(({ g, s }) => ({ id: g.id, name: g.name, share: s.crew.share, tag: 'Yours' }));
    const rank = own.concat({ id: EXAMPLE_ID, name: ev.name, share: Atlas.crew(ev).share, tag: 'Sample' }, otherGroups().map(o => ({ id: o.id, name: o.name, share: o.crew.share, tag: 'Sample' }))).sort((a, b) => b.share - a.share);
    const table = `<div class="gv-rank"><div class="rd-hrow"><h2 class="rd-h">Who keeps the most</h2><span class="rd-sub">Habits kept so far</span></div>
      <ol>${rank.map((g, i) => { const row = `<span class="num">${i + 1}</span><b>${esc(g.name)}</b><small>${g.id === v.id ? 'This group' : g.tag}</small><i style="--w:${(g.share * 100).toFixed(1)}%"></i><em class="num">${pct(g.share)}</em>`; return `<li class="${g.id === v.id ? 'here' : ''}${g.tag === 'Yours' ? ' yours' : ''}">${g.id === v.id ? `<span class="gv-r">${row}</span>` : `<a class="gv-r" href="#/leagues/${esc(g.id)}">${row}</a>`}</li>`; }).join('')}</ol></div>`;
    return `<div class="rdp gvp">${posterView(v, d, nameOf, { strip, know: know.map(k => k.id) })}<section class="gv">${friends}${today}${latest}${table}</section></div>`;
  }

  function trendData(v, nameOf) {
    const span = Math.min(v.days, Math.max(14, v.day + 7));
    const lanes = v.members.map(m => {
      let c = v.startChips; const series = [c];
      (v.history[m.id] || []).forEach(h => { c += h.chips; series.push(c); });
      return { id: m.id, series, you: m.id === me(), name: nameOf(m.id), color: pcol(v, m.id), sub: fmtCredits(c) };
    });
    return { lanes, span };
  }

  function matchBand(v, nameOf) {
    const myId = me(), day = v.day, sched = v.schedule[day] || { pairs: [], bye: null }, K = v.stake[myId];
    const mm = (id) => v.members.find(m => m.id === id);
    const done = (id) => v.provedToday(id, day).length, need = (id) => mm(id).habits.length;
    const t = trendData(v, nameOf); ui.rd = Object.assign(ui.rd || {}, { trend: t });
    const dayTicks = [1, Math.round(t.span / 2), t.span];
    // ---- credits over time: the score of the whole campaign, so it leads ----
    const myC = v.chips[myId], rk = rankOf(v, myId), dl = lastDelta(v, myId), n = v.members.length;
    const leader = v.rows[0], gap = leader && leader.id !== myId ? leader.chips - myC : 0;
    const ord = (x) => x + (x % 10 === 1 && x % 100 !== 11 ? 'st' : x % 10 === 2 && x % 100 !== 12 ? 'nd' : x % 10 === 3 && x % 100 !== 13 ? 'rd' : 'th');
    const why = `Credits are the score. Clear your list each day to gain them, miss and you lose them. Most credits on day ${v.days} wins${v.punishText ? `; last place ${esc(v.punishText.charAt(0).toLowerCase() + v.punishText.slice(1))}` : ''}.`;
    const trend = `<div class="rd2-trend"><div class="ct-head">
        <div><h2 class="ct-title">Credits over time</h2><p class="ct-why">${why}</p></div>
        <dl class="ct-me">
          <div><dt>Your credits</dt><dd class="num big">${fmtCredits(myC)}</dd></div>
          <div><dt>Place</dt><dd class="num">${ord(rk)}<em>/${n}</em></dd></div>
          <div><dt>Last day</dt><dd class="num ${dl > 0 ? 'pos' : dl < 0 ? 'neg' : ''}">${dl == null ? '·' : dl > 0 ? `+${dl}` : dl}</dd></div>
          <div><dt>${gap > 0 ? 'Behind 1st' : 'Lead'}</dt><dd class="num">${fmtCredits(gap > 0 ? gap : (v.rows[1] ? myC - v.rows[1].chips : 0))}</dd></div>
        </dl></div>
      <div class="rd-tbox"><div class="rd-tstage" data-keep data-ridge="trend"></div><div class="rd-lanes" data-keep></div></div>
      <div class="rd-days num" aria-hidden="true">${dayTicks.map(x => `<span>Day ${x}</span>`).join('')}</div>
      <p class="rd-note">Each strand is a player. Tap a name to see their stats.</p></div>`;
    const trendF = fold(v, 'credits', 'Credits over time', `${fmtCredits(myC)} · ${ord(rk)}`, trend);
    if (v.finished) return `<section class="rd2 solo${fds()}">${trendF}</section>`;
    // ---- your matchup: one rival, one line on what's at stake, your list ----
    const pair = sched.pairs.find(p => p.includes(myId));
    const opp = pair ? (pair[0] === myId ? pair[1] : pair[0]) : null;
    const mine = v.provedToday(myId, day), left = need(myId) - mine.length, cleared = left === 0;
    const theirs = opp ? done(opp) === need(opp) : false;
    const headline = !opp ? (cleared ? 'Bye day, and you cleared. Credits safe.' : `No rival today. Clear your list to keep your credits.`)
      : cleared ? (theirs ? `You both cleared. +${K} each.` : `Cleared. You're +${K} today${opp ? `, ${nameOf(opp)} still has ${need(opp) - done(opp)} to go` : ''}.`)
      : `Prove ${plural(left, 'more habit')} to take +${K} today.`;
    const habits = meM(v).habits.map(h => {
      const ok = mine.includes(h.id);
      return `<li class="${ok ? 'ok' : ''}"><span class="hx">${h.cat && ICON[h.cat] ? ICON[h.cat] : ICON.check}</span><span class="ht">${esc(h.title)}</span>${PIPS(League.habitLevel(h))}<em class="hcr num">${League.habitCredits(h)} credits</em>
        ${ok ? `<span class="hd">${ICON.check}Proved</span>` : `${proveBtn(h, day, v.tz, 'rd-prove')}`}</li>`;
    }).join('');
    const side = (id) => `<span class="rv-p">${gava(mm(id), 'lg')}<b>${nameOf(id)}</b><em class="num">${done(id)}/${need(id)}</em><small class="rv-ld"><span class="num">${v.stake[id]}</span> credits on the line</small></span>`;
    const oppProved = opp ? v.provedToday(opp, day) : [];
    const rival = !opp ? '' : `<p class="mu-rival"><span>${nameOf(opp)}</span>${mm(opp).habits.map(h => `<i class="${oppProved.includes(h.id) ? 'ok' : ''}">${esc(h.title)}</i>`).join('')}</p>`;
    const you = `<div class="rd2-you"><div class="rd-hrow"><h2 class="rd-h">Your matchup</h2><span class="rd-sub">Today</span></div>
      <div class="rd-vs">${side(myId)}<i>${opp ? 'vs' : 'bye'}</i>${opp ? side(opp) : ''}</div>
      <p class="mu-head">${headline}</p>
      <dl class="mu-stakes"><div class="w"><dt>Clear every habit</dt><dd class="num">+${gainTxt(v, myId, opp)}</dd></div><div class="l"><dt>Miss even one</dt><dd class="num">−${K}</dd></div></dl>
      <ul class="rd-habits">${habits}</ul>${rival}</div>`;
    // ---- everyone's matchups: who's ahead in each pair, as filling bars ----
    const bar = (id) => `<span class="mu-bar" aria-hidden="true">${mm(id).habits.map((h, k) => `<i class="${k < done(id) ? 'on' : ''}"></i>`).join('')}</span>`;
    const row = (a, b) => `<li class="${a === myId || b === myId ? 'me' : ''}">
        <span class="mu-a ${done(a) === need(a) ? 'ok' : ''}"><b>${nameOf(a)}</b>${bar(a)}</span><i class="mu-x">vs</i>
        <span class="mu-b ${done(b) === need(b) ? 'ok' : ''}">${bar(b)}<b>${nameOf(b)}</b></span></li>`;
    const list = `<div class="rd2-mu"><div class="rd-hrow"><h2 class="rd-h">Everyone today</h2><span class="rd-sub num">${pad2(sched.pairs.length)} pairs</span></div>
      <p class="rd-lede">New rival every day. Bars fill as habits get proved.</p>
      <ol class="rd-mus">${sched.pairs.map(([a, b]) => row(a, b)).join('')}${sched.bye ? `<li class="bye"><span class="mu-a"><b>${nameOf(sched.bye)}</b>${bar(sched.bye)}</span><i class="mu-x"></i><span class="mu-b"><b>Bye</b></span></li>` : ''}</ol>
      <p class="rd-note">Results lock at midnight.</p></div>`;
    if (!PHONE.matches) return `<section class="rd2">${trend}${you}${list}</section>`;
    const clear = v.members.filter(m => done(m.id) === need(m.id)).length;
    return `<section class="rd2 fds">${fold(v, 'you', 'Your matchup', cleared ? ['Cleared', 'ok'] : [`${mine.length} / ${need(myId)} proved`, 'hot'], you, opp ? `vs ${nameOf(opp)}` : 'Bye day')}
      ${trendF}${fold(v, 'everyone', 'Everyone today', `${clear} / ${n} cleared`, list)}</section>`;
  }

  function statsBand(v, nameOf) {
    // proofs per day (that weren't ruled rigged), as columns of dots
    const days = Math.min(v.days, v.day + 1), from = Math.max(0, days - 42), shown = Math.min(v.days, Math.max(14, days));
    const per = Array.from({ length: Math.max(days, shown) - from }, () => 0);
    v.feed.forEach(e => { if (e.kind === 'proof' && !e.rigged && !e.offHours && e.day >= from && e.day < days) per[e.day - from]++; });
    const cap = Math.max(1, v.members.reduce((a, m) => a + m.habits.length, 0)), rowsN = 14;
    const cols = per.map((c, i) => {
      const k = Math.round(Math.min(1, c / cap) * rowsN), today = i + from === v.day && !v.finished;
      return `<span class="col${today ? ' today' : ''}${i + from >= days ? ' later' : ''}" title="Day ${i + from + 1}: ${c}">${Array.from({ length: rowsN }, (_, j) => `<i class="${j < k ? 'on' : ''}"></i>`).join('')}</span>`;
    }).join('');
    const total = per.reduce((a, b) => a + b, 0);
    const proofs = `<div class="rd3-a"><div class="rd-hrow rd-hrow-l"><h2 class="rd-h">Proofs per day</h2><span class="rd-sub num">${fmtCredits(total)} total</span></div>
      <p class="rd-lede">Habits the whole group proved each day. Today is red.</p>
      <div class="rd-dots" role="img" aria-label="Proofs per day, ${total} in all" style="--n:${per.length}">${cols}</div>
      <div class="rd-days num" aria-hidden="true"><span>Day ${from + 1}</span><span>Day ${from + per.length}</span></div></div>`;
    const seg = Math.min(30, Math.max(7, v.day + (v.finished ? 0 : 1)));
    const streaks = v.members.slice().sort((a, b) => v.streak[b.id].cur - v.streak[a.id].cur || v.streak[b.id].best - v.streak[a.id].best).map(m => {
      const s = v.streak[m.id], on = Math.min(seg, s.cur), pk = Math.min(seg, s.best);
      return `<li class="${m.id === me() ? 'me' : ''}"><span class="nm">${nameOf(m.id)}</span>
        <span class="bar" aria-hidden="true" style="--seg:${seg}">${Array.from({ length: seg }, (_, i) => `<i class="${i < on ? 'on' : i < pk ? 'pk' : ''}"></i>`).join('')}</span>
        <span class="num">${s.cur}<em>/${s.best}</em></span></li>`;
    }).join('');
    const str = `<div class="rd3-b"><div class="rd-hrow"><h2 class="rd-h">Streaks</h2><span class="rd-sub">Now / best, days</span></div>
      <p class="rd-lede">Days in a row with every habit proved.</p><ol class="rd-streaks">${streaks}</ol></div>`;
    const myS = (v.streak[me()] || { cur: 0 }).cur;
    return `<section class="rd3${fds()}">${fold(v, 'proofs', 'Proofs per day', `${fmtCredits(total)} total`, proofs)}${fold(v, 'streaks', 'Streaks', `You ${plural(myS, 'day')}`, str)}</section>`;
  }

  // what a friend needs to know when the host edited the campaign after they joined
  function lobbyNews(v, d) {
    const mine = d.members.find(m => m.user_id === me()), iRedo = !habitsFit(meM(v).habits, v.habitCount, v.minLevel || 1);
    return d.league.created_by === me() ? '' : iRedo ? `<div class="rd-news" role="status"><b>Pick your habits again</b><p>The host changed the campaign. It now needs ${plural(v.habitCount, 'habit')}, each ${Content.LEVEL_NAMES[v.minLevel || 1]} or harder.</p><button class="rd-prove solid" data-action="lobby-repick" data-code="${esc(d.league.code)}">Pick my habits</button></div>`
      : d.league.edited_at && mine && Date.parse(d.league.edited_at) > Date.parse(mine.joined_at) ? `<div class="rd-news" role="status"><b>The host changed this campaign</b><p>That was after you joined. It now runs ${daysLabel(v.days)}, with ${plural(v.habitCount, 'habit')} each. The stakes are at the top of this page.</p></div>` : '';
  }
  function lobbyBand(v, d, nameOf) {
    const url = inviteUrl(d.league.code), isHost = d.league.created_by === me(), fits = (m) => habitsFit(m.habits, v.habitCount, v.minLevel || 1), redo = v.members.filter(m => !fits(m)), first = v.schedule[0] || { pairs: [], bye: null };
    const wait = v.members.length < 2 ? 'Waiting for one more player' : redo.length === 1 ? `Waiting for ${nameOf(redo[0].id)} to pick again` : redo.length ? `Waiting for ${redo.length} players to pick again` : '';
    const invite = `<div class="rd2-you"><div class="rd-hrow"><h2 class="rd-h">Invite your friends</h2></div>
      <div class="rd-code num">${esc(d.league.code)}</div>
      <p class="rd-status">Send the link. They pick their ${plural(v.habitCount, 'habit')}, each ${Content.LEVEL_NAMES[v.minLevel || 1]} or harder, and join.</p>
      <div class="rd-btns"><button class="rd-prove solid" data-action="cl-share" data-url="${esc(url)}" data-name="${esc(v.name)}">${ICON.share}<span>Share invite</span></button><button class="rd-prove" data-action="cl-copy" data-url="${esc(url)}">Copy link</button></div>
      ${isHost ? `<button class="rd-start" data-action="cl-start" ${wait ? 'disabled' : ''}>${wait || 'Start the campaign'}</button>
        <p class="rd-note">Day 1 starts today. Nobody can join after that.</p>
        ${canEdit(d) ? `<a class="rd-edit" href="#/leagues/${esc(d.league.id)}/edit"><b>Edit campaign</b><span>Change the name, length, habits or stakes until you start.</span></a>` : ''}` : '<p class="rd-note">Waiting for the host to start.</p>'}
      <button class="rd-leave-lobby" data-action="lobby-leave" data-id="${esc(d.league.id)}" data-host="${isHost ? 1 : ''}" data-n="${v.members.length}">Leave lobby</button></div>`;
    const seats = `<div class="rd2-trend"><div class="rd-hrow"><h2 class="rd-h">In the campaign</h2><span class="rd-sub num">${pad2(v.members.length)}</span></div>
      <ol class="rd-seats">${v.members.map(m => `<li class="${m.id === me() ? 'me' : ''}">${gava(m)}<span class="nm">${nameOf(m.id)}${m.id === v.host ? ' <i>host</i>' : ''}</span><span class="hb">${fits(m) ? m.habits.map(h => esc(h.title)).join(' · ') : 'Re-picking'}</span><span class="sl num">Load ${LOAD(m.habits)}</span></li>`).join('')}</ol>
</div>`;
    const mus = `<div class="rd2-mu"><div class="rd-hrow"><h2 class="rd-h">Day 1 matchups</h2></div>
      ${first.pairs.length ? `<ol class="rd-mus">${first.pairs.map(([a, b]) => `<li><span class="mu-a">${nameOf(a)}</span><i class="mu-x"></i><span class="mu-b">${nameOf(b)}</span></li>`).join('')}${first.bye ? `<li class="bye"><span class="mu-a">${nameOf(first.bye)}</span><i class="mu-x"></i><span class="mu-b">Bye</span></li>` : ''}</ol>`
        : '<p class="rd-note">Matchups appear once a second player joins.</p>'}
      <p class="rd-note">A new rival every day.</p><h3 class="rd-keyh">How a day scores</h3>${scoreKey()}</div>`;
    const n = v.members.length;
    return `<section class="rd2${fds()}">${fold(v, 'invite', isHost ? 'Invite and start' : 'Invite your friends', isHost && !wait ? ['Ready to start', 'hot'] : n > 1 ? `${n} in` : 'Just you', invite)}${fold(v, 'seats', 'In the campaign', plural(n, 'player'), seats)}${fold(v, 'day1', 'Day 1 matchups', first.pairs.length ? plural(first.pairs.length, 'pair') : 'Waiting', mus)}</section>`;
  }

  // dev stress test (?mock=worst): the longest names and habits the forms allow, emoji, 20 players
  function mockWorst() {
    const d = mockLeague(false);
    const names = ['You', 'Aleksandra Wiśniewska-Kowalc', 'Jo', '🔥 Big Mike 🔥', 'Bartholomew Fitzgerald III', 'Nguyễn Thị Minh Khai', 'محمد', 'X', 'Maximilian-Alexander', 'Sofía', 'Kai', 'Theodore Montgomery', 'Ana', '李小龙', 'Dev', 'Jordan', 'Priya', 'Marcus', 'Theo', 'Zoë'];
    const T = ['No social media apps before noon on weekdays except for school', 'Run', 'Read 20 pages 📚', 'Supercalifragilisticexpialidocious', 'In bed by 11'];
    const base = d.members[1];
    d.members = names.map((n, i) => ({ user_id: 'u' + (i + 1), joined_at: '2026-12-01', profile: { name: n },
      habits: [0, 1, 2].map(j => ({ id: `w${i}${j}`, title: T[(i + j) % T.length].slice(0, 60), cat: base.habits[j].cat, level: 3 })) }));
    const r = League.seeded('worst'); d.entries = [];
    for (let day = 0; day <= 6; day++) d.members.forEach((m, i) => m.habits.forEach(h => { if (day === 6 && i === 0 && h.id !== 'w00') return; if (r() < (i % 3 ? .9 : .5)) d.entries.push({ id: `e${day}${h.id}`, kind: 'proof', user_id: m.user_id, habit_id: h.id, day, created_at: new Date(Date.parse(d.league.starts_on) + day * 864e5 + 5e7).toISOString() }); }));
    d.league.name = 'The Wiśniewska-Kowalczyk Accountability Co';
    d.league.punish_text = 'Buys a full round of coffee for every single person in the group chat';
    return d;
  }
  function mockLeague(lobby) {
    const names = ['You', 'Marcus', 'Dev', 'Jordan', 'Theo', 'Kai'];
    const H = [['Gym 45 min', 'move', 3], ['Read 20 pages', 'read', 2], ['In bed by 11', 'sleep', 2], ['No phone after 10', 'phone', 3], ['10k steps', 'move', 2], ['Cold shower', 'mind', 4]];
    const start = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
    const members = names.map((n, i) => ({ user_id: 'u' + (i + 1), joined_at: '2026-12-0' + (i + 1), profile: { name: n },
      habits: [0, 1, 2].map(j => { const h = H[(i + j) % H.length]; return { id: `h${i}${j}`, title: h[0], cat: h[1], level: h[2] }; }) }));
    const r = League.seeded('mock'), entries = [], skill = [0.82, 0.95, 0.6, 0.74, 0.4, 0.88];
    if (!lobby) for (let d = 0; d <= 6; d++) members.forEach((m, i) => m.habits.forEach(h => {
      if (d === 6 && i === 0 && h.id !== 'h00') return;                           // today: you have two left
      if (r() < skill[i]) entries.push({ id: `e${d}${i}${h.id}`, kind: 'proof', user_id: m.user_id, habit_id: h.id, day: d, created_at: new Date(Date.parse(start) + d * 864e5 + 5e7).toISOString() });
    }));
    return { league: { id: 'mock', code: 'K7Q2XM', name: 'The Fellas', days: 28, habit_count: 3, starts_on: lobby ? null : start, tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      punish_tier: 'reckoning', punish_text: 'Cooks Sunday dinner for everyone', reward_tier: null, created_by: 'u1', rules: 2, min_level: 2 }, members, entries, votes: [], reactions: [] };
  }


  // ---------- example league (always in My leagues, read-only) ----------
  // The players, their two weeks and the chat live in js/demo.js. It is rebuilt each day and kept in memory only.
  const EXAMPLE_ID = Demo.ID;
  let exampleCache = null;
  function exampleLeague() {
    const day = new Date().toDateString();
    if (exampleCache && exampleCache.day === day) return exampleCache.d;
    const b = Demo.build();
    Demo.PHOTOS.forEach(n => { cloud.photos[Demo.photo(n)] = 'assets/' + Demo.photo(n); });
    exampleDropAt = b.dropAt; clearTimeout(exLive.t);
    exLive = { queue: Demo.BEATS.slice(), t: 0 };
    exampleCache = { day, d: b.data, sus: b.sus };
    return b.data;
  }
  // While you're on the sample's page its players keep posting: one thing every few seconds, then it settles down.
  // It waits while you're in a sheet, on the tour or in another tab.
  let exLive = { queue: [], t: 0 };
  const onExample = () => ui.tab === 'room' && ui.roomId === EXAMPLE_ID && !ui.roomSub;
  function exampleTick() {
    if (!onExample() || !exampleCache) { clearTimeout(exLive.t); exLive.t = 0; ui.exTyping = null; return; }
    if (exLive.t || !exLive.queue.length) return;
    const beat = exLive.queue[0], typing = beat.say && !ui.exTyping;
    const paint = () => { ui.noStagger = true; render(); };
    exLive.t = setTimeout(() => {
      exLive.t = 0; if (!onExample()) { ui.exTyping = null; return; }
      if (ui.sheet || tour || document.hidden) { exLive.t = setTimeout(() => { exLive.t = 0; exampleTick(); }, 1500); return; }
      if (typing) { ui.exTyping = Demo.uid(beat.say); paint(); return; }                  // "Jordan is typing" first, then the message
      ui.exTyping = null; exLive.queue.shift();
      Demo.play(exampleCache.d, beat, Date.now(), exampleCache.sus); paint();
    }, typing ? beat.wait : beat.say ? 1700 : beat.wait);
  }
  function exampleTap(a, btn) {
    const d = exampleCache && exampleCache.d; if (!d) return;
    const id = btn.dataset.id;
    if (a === 'cl-react') Demo.react(d, id, btn.dataset.r, btn.dataset.on === '1');
    else {
      const out = Demo.vote(d, id, btn.dataset.fake === '1');
      toast(out ? 'Ruled rigged. It no longer counts for Theo.' : 'Flagged as rigged. The campaign decides.');
      if (out && id === exampleCache.sus) { clearTimeout(exLive.t); ui.exTyping = null; exLive = { queue: Demo.AFTER_VOTE.concat(exLive.queue.filter(b => !b.open)), t: 0 }; }
    }
    ui.noStagger = true; render();
  }


  function lobbyView(v, d, nameOf) {
    const url = inviteUrl(d.league.code), isHost = d.league.created_by === me();
    return `<section class="room-sec"><div class="panel invite-panel felt-panel">
        <span class="kicker">Invite to your campaign</span>
        <div class="invite-code">${esc(d.league.code)}</div>
        <p class="muted small">Send the link. They pick their ${plural(v.habitCount, 'habit')} and join.</p>
        <div class="row center"><button class="primary gilt" data-action="cl-share" data-url="${esc(url)}" data-name="${esc(v.name)}">${ICON.share}<span>Share invite</span></button><button class="ghost" data-action="cl-copy" data-url="${esc(url)}">Copy link</button></div></div></section>
      <section class="room-sec"><div class="sec-head"><h2 class="display">In the campaign</h2><span class="muted small">${plural(v.members.length, 'player')}</span></div>
        <div class="panel seat-list">${v.members.map(m => `<div class="seat" data-stagger>${gava(m)}<div><strong>${nameOf(m.id)}</strong>${m.id === v.host ? ' <span class="tag">host</span>' : ''}
          <div class="small muted">${m.habits.map(h => esc(h.title)).join(' · ')}</div></div></div>`).join('')}</div>
        ${isHost ? `<button class="primary gilt big-cta mt" data-action="cl-start" ${v.members.length < 2 ? 'disabled' : ''}>${v.members.length < 2 ? 'Waiting for at least one friend…' : `Start the campaign (${plural(v.members.length, 'player')})`}</button>
          <p class="hint">Day 1 starts today. Once the season starts, nobody else can join.</p>` : `<p class="panel soft mt">Waiting for the host to deal the first hand.</p>`}
        <div class="row mt"><button class="ghost sm danger" data-action="cl-leave">Leave campaign</button></div></section>`;
  }

  function matchupView(v, nameOf) {
    const myId = me(), day = v.day, sched = v.schedule[day] || { pairs: [], bye: null };
    const pair = sched.pairs.find(p => p.includes(myId));
    const opp = pair ? (pair[0] === myId ? pair[1] : pair[0]) : null;
    const mm = (id) => v.members.find(m => m.id === id);
    const prog = (id) => `${v.provedToday(id, day).length}/${mm(id).habits.length}`;
    const key = `vault.reel.${v.id}.${day}`;
    let played = true; try { played = !!localStorage.getItem(key); if (!played) localStorage.setItem(key, '1'); } catch (e) { /* ignore */ }
    // a re-render mid-spin (live updates) picks the spin up where it was instead of cutting it
    ui.reelAt = ui.reelAt || {};
    if (!played) ui.reelAt[key] = Date.now();
    const spunMs = ui.reelAt[key] ? Date.now() - ui.reelAt[key] : Infinity;
    if (played && spunMs < 2400) played = false;
    const strip = (target, salt) => {
      const pool = v.members.filter(m => m.id !== myId || salt === 'me');
      const r = League.seeded(v.id + day + salt), seq = [];
      for (let i = 0; i < 14; i++) seq.push(pool[Math.floor(r() * pool.length)]);
      seq.push(mm(target));
      return `<div class="reel-col"><div class="reel-strip" style="--n:${seq.length - 1}">${seq.map(m => `<div class="reel-cell">${gava(m, 'lg')}</div>`).join('')}</div></div>`;
    };
    const mine = v.provedToday(myId, day), done = mine.length === meM(v).habits.length;
    const theirs = opp ? v.provedToday(opp, day).length === mm(opp).habits.length : false;
    const status = !opp ? (done ? 'Bye day, cleared. Your credits are safe.' : 'Bye day. Clear your habits to keep your credits.')
      : done && theirs ? 'Both cleared. You both gain.' : done ? `You've cleared. If ${nameOf(opp)} misses, their ${League.STAKE} credits are yours.`
      : theirs ? `${nameOf(opp)} has cleared. Finish yours or lose ${League.STAKE} credits to them.` : `${League.STAKE} credits each on the line. Clear every habit to win the day.`;
    const reel = opp ? `<div class="mu-reel ${played ? 'static' : 'spin'}" data-reel${played ? '' : ` data-skip="${Math.min(spunMs, 2400)}" style="--skip:-${Math.min(spunMs, 2400)}ms"`}>
        <div class="mu-side">${strip(myId, 'me')}<strong>You</strong><span class="mu-prog num">${prog(myId)} proved</span></div>
        <div class="mu-vs display">vs</div>
        <div class="mu-side">${strip(opp, 'opp')}<strong>${nameOf(opp)}</strong><span class="mu-prog num">${prog(opp)} proved</span></div></div>`
      : `<div class="mu-reel static bye"><div class="mu-side">${gava(mm(myId), 'lg')}<strong>You</strong><span class="mu-prog num">${prog(myId)} proved</span></div><div class="mu-vs display">bye</div></div>`;
    const habits = meM(v).habits.map(h => {
      const ok = mine.includes(h.id);
      return `<li class="th ${ok ? 'ok' : ''}">${h.cat && ICON[h.cat] ? ICON[h.cat] : ICON.check}<span class="th-t">${esc(h.title)}</span>
        ${ok ? `<span class="th-done">${ICON.check}<span>Proved</span></span>` : `${proveBtn(h, day, v.tz, 'primary gilt sm')}`}</li>`;
    }).join('');
    return `<section class="room-sec" aria-labelledby="mu-h"><div class="sec-head"><h2 id="mu-h" class="display">Today's matchup</h2>
        ${opp ? `<button class="ghost sm" data-action="mu-replay">${ICON.replay}<span>Replay</span></button>` : ''}</div>
      <div class="panel felt-panel matchup3">${reel}<p class="mu-status">${status}</p></div>
      <div class="panel today-list"><div class="row spread"><h3>Your habits today</h3><span class="small muted num">${mine.length} of ${meM(v).habits.length}</span></div><ul>${habits}</ul>
        <p class="hint mb0">Proof only counts today. Every habit has to clear to win the hand.</p></div></section>`;
  }
  const meM = (v) => v.members.find(m => m.id === me());

  function standingsView(v, nameOf) {
    const rows = v.rows, n = rows.length, allTied = n > 1 && rows[0].chips === rows[n - 1].chips;
    return `<section class="room-sec" aria-labelledby="st-h"><div class="sec-head"><h2 id="st-h" class="display">Standings</h2><span class="muted small">${League.STAKE} credits a hand</span></div>
      <div class="panel standings3"><table><thead><tr><th scope="col">#</th><th scope="col">Player</th><th scope="col" class="n">Credits</th><th scope="col" class="n">W–L</th></tr></thead><tbody>
      ${rows.map((r, i) => {
        const m = v.members.find(x => x.id === r.id), rec = v.record[r.id];
        const rank = rows.findIndex(x => x.chips === r.chips) + 1;
        const lead = !allTied && rank === 1, short = !allTied && r.chips === rows[n - 1].chips && n > 1;
        return `<tr class="${r.id === me() ? 'me' : ''}" data-stagger><td class="rk num">${rank}</td>
          <td><button class="player" data-action="pf-open" data-id="${r.id}">${gava(m, lead ? 'leader' : '')}<span class="pname">${nameOf(r.id)}</span>
            ${lead ? `<span class="badge lead">${ICON.sovereign}Chip Leader</span>` : short ? '<span class="badge short">Short Stack</span>' : ''}</button></td>
          <td class="n num chips" data-count="${r.chips}" data-count-key="st-${r.id}">${fmtCredits(r.chips)}</td><td class="n num">${rec.w}–${rec.l}</td></tr>`;
      }).join('')}</tbody></table></div></section>`;
  }

  function profilePanel(id) {
    const d = cloud.data; if (!d) return '';
    const v = League.tableFromCloud(d, Cloud.today(d.league), me());
    const m = v.members.find(x => x.id === id); if (!m) return '';
    const nameOf = (x) => x === me() ? 'You' : esc((v.members.find(y => y.id === x) || {}).name || 'Player');
    const hist = v.history[id].slice().reverse();
    let run = 0, best = 0, sum = 0, bestSum = 0; v.history[id].forEach(h => { if (h.result === 'w') { run++; sum += h.chips; } else { run = 0; sum = 0; } if (run > best) { best = run; bestSum = sum; } });
    const resTxt = (h) => h.result === 'bye' ? (h.chips < 0 ? 'Bye · missed' : 'Bye · cleared') : h.result === 'w' ? 'Won' : h.result === 'l' ? 'Lost' : h.chips > 0 ? 'Both cleared' : 'Both missed';
    const s = v.streak[id], rec = v.record[id], col = pcol(v, id);
    const credits = v.chips[id], diff = credits - v.startChips, rank = v.started ? rankOf(v, id) : 0;
    const played = Object.keys(v.done[id] || {}).length, cleared = Object.values(v.done[id] || {}).filter(Boolean).length;
    const rate = played ? Math.round(cleared / played * 100) : null;
    // their credits through the days, as a dotted line in their colour
    let c = v.startChips; const ser = [c]; v.history[id].forEach(h => { c += h.chips; ser.push(c); });
    const W = 300, H = 70, lo = Math.min(...ser) - 10, hi = Math.max(...ser) + 10, n = Math.max(2, ser.length);
    const pts = (ser.length > 1 ? ser : [ser[0], ser[0]]).map((x, i) => `${(i / (n - 1) * W).toFixed(1)},${(H - 6 - (x - lo) / (hi - lo) * (H - 12)).toFixed(1)}`).join(' ');
    const cell = (k, val, sub) => `<div><dt>${k}</dt><dd class="num">${val}</dd>${sub ? `<span>${sub}</span>` : ''}</div>`;
    return `<div class="sheet-backdrop pfx-back" data-action="close-sheet-backdrop"><div class="sheet pfx" role="dialog" aria-modal="true" aria-labelledby="pf-h" style="--c:${col}">
      <button class="pfx-close" data-action="close-sheet" aria-label="Close">${ICON.x}</button>
      <header class="pfx-top">${gava(Object.assign({}, m, { color: pcol(v, id) }), 'pfx-av')}<h2 id="pf-h">${id === me() ? 'You' : esc(m.name)}</h2>
        <span class="pfx-rank num">${v.started ? `Rank ${pad2(rank)} / ${pad2(v.members.length)}` : 'In the lobby'}</span></header>
      <div class="pfx-hero"><div class="pfx-big"><strong class="num">${fmtCredits(credits)}</strong><span>credits</span>
          <em class="num ${diff > 0 ? 'pos' : diff < 0 ? 'neg' : ''}">${diff > 0 ? '+' : ''}${diff} since day 1</em></div>
        <svg class="pfx-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="${(H - 6 - (v.startChips - lo) / (hi - lo) * (H - 12)).toFixed(1)}" x2="${W}" y2="${(H - 6 - (v.startChips - lo) / (hi - lo) * (H - 12)).toFixed(1)}" class="st"/><polyline points="${pts}" class="ln"/><polyline points="${pts}" class="dt"/></svg></div>
      <dl class="pfx-grid">
        ${cell('Record', `${rec.w}–${rec.l}`, rec.d ? `${rec.d} even` : 'won – lost')}
        ${cell('Streak', s.cur, `best ${s.best}`)}
        ${cell('Days cleared', rate == null ? '—' : `${rate}%`, played ? `${cleared} of ${played}` : 'no days yet')}
        ${cell('Best run', best || '—', best ? `+${fmtCredits(bestSum)} credits` : 'no wins yet')}
      </dl>
      <h3 class="pfx-h">Every day <span class="pfx-ld"><b class="num">${League.dailyStake(m.habits)}</b> credits a day</span></h3>
      <ul class="pfx-habits">${m.habits.map(h => `<li>${h.cat && ICON[h.cat] ? ICON[h.cat] : ICON.check}<span>${esc(h.title)}</span>${PIPS(League.habitLevel(h))}<em>${Content.LEVEL_NAMES[League.habitLevel(h)]}</em></li>`).join('')}</ul>
      <h3 class="pfx-h">Matchups</h3>
      ${hist.length ? `<ol class="pfx-hist">${hist.map(h => `<li><span class="num">Day ${pad2(h.day + 1)}</span><span>${h.opp ? `vs ${nameOf(h.opp)}` : 'Bye'}</span><span class="res ${h.chips > 0 ? 'pos' : h.chips < 0 ? 'neg' : ''}">${resTxt(h)}</span><span class="num ${h.chips > 0 ? 'pos' : h.chips < 0 ? 'neg' : ''}">${h.chips > 0 ? '+' : ''}${h.chips}</span></li>`).join('')}</ol>` : '<p class="pfx-empty">No matchups settled yet. Results land after each day ends.</p>'}
    </div></div>`;
  }

  function finaleView(v, nameOf) {
    const list = (ids) => ids.map(id => `<span class="fin-p">${gava(v.members.find(m => m.id === id), 'lg')}<strong>${nameOf(id)}</strong></span>`).join('');
    const p = v.punished, r = v.rewarded;
    return `<section class="room-sec"><div class="panel felt-panel finale3"><span class="kicker">Season over · the vault holds ${fmtCredits(v.vault)} credits</span>
      ${v.rewardTier ? `<div class="fin-block reward">${ICON[v.rewardTier]}<h2 class="display">${r.length ? 'Collecting' : 'No one collects'}</h2><div class="fin-ps">${list(r)}</div>${r.length ? `<p class="fin-what">${esc(v.rewardText)}</p>` : '<p class="muted">Everyone finished level.</p>'}</div>` : ''}
      ${v.punishTier ? `<div class="fin-block punish">${ICON[v.punishTier]}<h2 class="display">${p.length ? 'Paying up' : 'Everyone walks'}</h2><div class="fin-ps">${list(p)}</div>${p.length ? `<p class="fin-what">${esc(v.punishText)}</p>` : '<p class="muted">Nobody finished last.</p>'}</div>` : ''}
      ${!v.rewardTier && !v.punishTier ? `<h2 class="display">${nameOf(v.rows[0].id)} took the campaign.</h2>` : ''}</div></section>`;
  }

  // ---------- the lounge (group feed) ----------
  // the sample has no photo for most of its proofs, so its lounge shows the ones with a photo or a reaction
  const loungeFeed = (v) => v.id !== EXAMPLE_ID ? v.feed : v.feed.filter(e => e.kind !== 'proof' || e.photo || e.rig || Object.keys(e.reacts).length);
  function loungeView(v, nameOf) {
    const myId = me(), mm = (id) => v.members.find(m => m.id === id) || { name: '?', color: '#777' };
    const reacts = (e) => ['🔥', '😂', '👀', '💪'].map(r => `<button class="react ${e.mine && e.mine[r] ? 'on' : ''}" data-action="cl-react" data-id="${e.id}" data-r="${r}" data-on="${e.mine && e.mine[r] ? 0 : 1}" aria-label="React ${r}">${r}${e.reacts[r] ? ` <span class="num">${e.reacts[r]}</span>` : ''}</button>`).join('');
    let lastDay = null;
    const items = loungeFeed(v).slice(-80).map(e => {
      const dayN = e.kind === 'proof' ? e.day : Math.max(0, Math.floor((e.t - Date.parse((cloud.data.league.starts_on || '1970-01-01') + 'T00:00:00')) / 864e5));
      const sep = dayN !== lastDay ? `<div class="day-sep"><span>Day ${dayN + 1}</span></div>` : ''; lastDay = dayN;
      const url = e.photo && cloud.photos[e.photo];
      const time = new Date(e.t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      const quote = e.reply ? `<button class="msg-quote" data-action="lounge-jump" data-id="${e.reply.id}">${ICON.reply}<span><strong>${nameOf(e.reply.member)}</strong> ${esc(e.reply.text).slice(0, 90)}</span></button>` : '';
      const snippet = e.kind === 'proof' ? `proved ${e.habit}` : (e.text || 'photo');
      let body;
      if (e.kind === 'proof') {
        const canVote = e.member !== myId && !e.myVote && !(e.rig && e.rig.verdict) && !v.finished;
        const n = e.rig ? e.rig.yes : 0;
        body = `<p class="msg-proof ${e.rigged || e.offHours ? 'rigged' : ''}">${e.rigged || e.offHours ? '<s>' : ''}Proved <em>${esc(e.habit)}</em>${e.rigged || e.offHours ? '</s>' : ''}</p>${e.challenge ? `<p class="msg-ch">Challenge: ${esc(e.challenge)}</p>` : ''}
          ${url ? `<button class="msg-photo" data-action="cl-photo" data-src="${esc(url)}" aria-label="Open proof photo"><img src="${esc(url)}" alt="Proof photo" loading="lazy"></button>` : ''}
          ${e.rigged ? '<p class="rig-verdict">Ruled rigged by the campaign. It doesn’t count.</p>' : e.offHours ? `<p class="rig-verdict">Posted outside its hours (${hoursText(e.habit)}). It doesn’t count.</p>` : ''}
          <div class="msg-acts">${reacts(e)}<button class="msg-act" data-action="lounge-reply" data-id="${e.id}" data-name="${esc(mm(e.member).name)}" data-text="${esc(snippet)}">${ICON.reply}<span>Reply</span></button>
            ${e.member !== myId ? `<button class="rig ${e.myVote ? 'on' : ''}" data-action="cl-vote" data-id="${e.id}" data-fake="1" ${canVote ? '' : 'disabled'} aria-label="Vote this proof rigged, ${n} votes">Rigged? <span class="num">${n}</span></button>` : n ? `<span class="rig-count">Rigged? <span class="num">${n}</span></span>` : ''}</div>`;
      } else {
        body = `${quote}${e.text ? `<p class="msg-text">${esc(e.text)}</p>` : ''}${url ? `<button class="msg-photo" data-action="cl-photo" data-src="${esc(url)}" aria-label="Open photo"><img src="${esc(url)}" alt="Photo from ${esc(mm(e.member).name)}" loading="lazy"></button>` : ''}
          <div class="msg-acts">${reacts(e)}<button class="msg-act" data-action="lounge-reply" data-id="${e.id}" data-name="${esc(mm(e.member).name)}" data-text="${esc(snippet)}">${ICON.reply}<span>Reply</span></button></div>`;
      }
      return `${sep}<article class="msg ${e.member === myId ? 'me' : ''} ${e.kind}" id="m-${e.id}">${gava(mm(e.member))}<div class="msg-body">
        <header><strong>${nameOf(e.member)}</strong><time>${time}</time></header>${body}</div></article>`;
    }).join('');
    const r = ui.reply;
    return `<section class="room-sec" aria-labelledby="fd-h"><div class="sec-head"><h2 id="fd-h" class="display">The lounge</h2><span class="sec-r"><span class="live"><i></i>live</span>${v.rules === 2 || v.v === 3 ? '<button class="rd-leave" data-action="lounge-close">Close</button>' : ''}</span></div>
      <div class="panel lounge"><div class="lounge-scroll" id="lounge" tabindex="0" aria-label="Group feed">${items || '<p class="lounge-empty muted">Quiet campaign. Prove a habit or say something.</p>'}${v.id === EXAMPLE_ID && ui.exTyping ? `<p class="msg-typing">${gava(mm(ui.exTyping))}<span>${nameOf(ui.exTyping)} is typing</span><i></i><i></i><i></i></p>` : ''}</div>
        <form data-form="lounge" class="lounge-compose">
          ${r ? `<div class="compose-reply">${ICON.reply}<span>Replying to <strong>${esc(r.name)}</strong>: ${esc(r.text).slice(0, 70)}</span><button type="button" data-action="lounge-unreply" aria-label="Cancel reply">${ICON.x}</button></div>` : ''}
          ${ui.chatPhoto ? `<div class="compose-photo"><img src="${ui.chatPhoto}" alt="Photo to send"><button type="button" data-action="lounge-unphoto" aria-label="Remove photo">${ICON.x}</button></div>` : ''}
          <div class="compose-row"><button type="button" class="ghost icon-btn" data-action="lounge-photo" aria-label="Add a photo">${ICON.camera}</button>
            <input type="file" id="lounge-file" accept="image/*" hidden>
            <label class="sr-only" for="lounge-body">Message</label><input id="lounge-body" name="body" maxlength="280" placeholder="Say something…" autocomplete="off" value="${esc(ui.chatDraft || '')}">
            <button type="submit" class="primary gilt sm">Send</button></div></form></div>${v.rules === 2 || v.v === 3 ? '<button class="rd-lclose" data-action="lounge-close">Close lounge</button>' : ''}</section>`;
  }
  function shrinkImage(file) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const max = 1280, k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', .82));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read that photo.')); };
      img.src = url;
    });
  }
  // New proof from someone else → an in-app alert (no push on this app yet).
  function notifyNew(d) {
    const seen = cloud.seen[d.league.id];
    const proofs = d.entries.filter(e => e.kind === 'proof');
    if (seen) {
      for (const e of proofs) {
        if (seen.has(e.id) || e.user_id === me()) continue;
        const m = d.members.find(x => x.user_id === e.user_id), h = m && m.habits.find(x => x.id === e.habit_id);
        toast(`${(m && m.profile && m.profile.name) || 'Someone'} posted proof${h ? ': ' + h.title : ''}`, 'win'); Sfx.chip();
      }
    }
    cloud.seen[d.league.id] = new Set(proofs.map(e => e.id));
  }

  // the Start button grows into the next page: its outline expands to fill the screen, the page swaps
  // underneath, then the cover lifts while the stack builds itself
  function growInto(btn, hash) {
    if (!btn) { go(hash); return; }
    const r = btn.getBoundingClientRect();
    Stage.transition(() => new Promise(res => {
      // the route change below would start its own transition: skip it, this one is already covering the screen
      document.documentElement.classList.add('no-vt');
      const done = () => { document.documentElement.classList.remove('no-vt'); res(); };
      if (location.hash === hash) { go(hash); done(); } else { addEventListener('hashchange', () => setTimeout(done, 0), { once: true }); go(hash); }
    }), { brand: true, after: () => { if (window.Stack) window.Stack.replay(); } });
  }

  // finalize a create step: the answer dissolves here and resolves into the summary stack
  function cfAdvance(fromEl, sel, next, mutate) {
    const c = ui.cf;
    Stage.glide(fromEl, sel, () => { if (mutate) mutate(c); c.step = next; c.reached = Math.max(c.reached || 0, next); ui.noStagger = true; render(); });
    Stage.enter(app.querySelector('.cf-step'), 180);
    Sfx.chip();
    const f = app.querySelector('.cf-step input:not([type=range])'); if (f && next === 0) f.focus();
  }

  // the range starts under the league header, so names, stakes and peaks never sit on top of each other
  function fitPoster() {
    const rd = app.querySelector('.rd'), meta = rd && rd.querySelector('.rd-meta');
    if (!rd || !meta) return;
    if (innerWidth <= 760) { rd.style.removeProperty('--rd-top'); return; }
    const top = Math.round(meta.getBoundingClientRect().bottom - rd.getBoundingClientRect().top + 44);
    if (rd.style.getPropertyValue('--rd-top') !== top + 'px') { rd.style.setProperty('--rd-top', top + 'px'); if (tour) tourPlace(); }
  }
  addEventListener('resize', fitPoster, { passive: true });
  function soloWin(i) {
    const off = state.settings.clockOffset || 0;
    if (ui.tab === 'prove') {
      const d = dueItems()[i] || dueItems()[0]; if (!d) return null;
      const it = d.item; return { start: it.createdAt || it.startedAt || (it.deadline - DAY), end: it.deadline, offset: off };
    }
    const active = state.bets.filter(b => b.status === 'active').sort((a, b) => a.deadline - b.deadline);
    const b = active[i] || active[0];
    return b ? { start: b.createdAt, end: b.deadline, offset: off } : null;
  }
  function attachGlass() {
    const st = app.querySelector('.sl .stg-stage'); if (!st || !window.VaultGlass) return;
    window.VaultGlass.attach(st, { frame: app.querySelector('.sl .stg-frame') });
    window.VaultGlass.set(soloWin(ui.slFocus || 0));
  }
  window.addEventListener('glass-ready', () => { if (GLASS_TABS.includes(ui.tab)) attachGlass(); });
  // hovering a bet / due item shows its time in the hourglass; leaving goes back to the soonest
  ['pointerover', 'focusin'].forEach(ev => document.addEventListener(ev, (e) => {
    if (!['today', 'prove'].includes(ui.tab) || !window.VaultGlass || !e.target.closest) return;
    const c = e.target.closest('.sl-bet[data-sl], .pv-row');
    const i = c ? Number(c.dataset.sl || c.dataset.gl) : 0;
    window.VaultGlass.set(soloWin(i));
    app.querySelectorAll('.sl-bet[data-sl], .pv-row').forEach(x => x.classList.toggle('on', Number(x.dataset.sl || x.dataset.gl) === i));
  }));
  function attachLock() {
    const st = app.querySelector('.stg-stage'); if (!st || !window.VaultLock) return;
    const links = [...app.querySelectorAll('.stg-sec')].map(el => ({ part: el.dataset.part, el: el.querySelector('.stg-k') }));
    window.VaultLock.attach(st, { frame: app.querySelector('.stg-frame'), below: app.querySelector('.stg-row'), links: innerWidth < 760 ? [] : links });
  }
  window.addEventListener('lock-ready', () => { if (ui.tab === 'settings') attachLock(); });
  // hovering or focusing a settings section lights its part of the lock; the danger zone pulls the bolts back
  ['pointerover', 'focusin'].forEach(ev => document.addEventListener(ev, (e) => {
    if (ui.tab !== 'settings' || !window.VaultLock) return;
    const s = e.target.closest && e.target.closest('.stg-sec');
    window.VaultLock.focus(s ? s.dataset.part : null);
    window.VaultLock.danger(!!(s && s.dataset.sec === 'danger'));
  }));
  function attachRidges() {
    if (!window.Ridge || !ui.rd) return;
    fitPoster();
    const b = app.querySelector('[data-ridge="board"]');
    if (b) window.Ridge.attach(b, { peaks: ui.rd.peaks, tags: app.querySelector('.rd-tags') });
    const t = app.querySelector('[data-ridge="trend"]');
    if (t && ui.rd.trend) window.Ridge.attach(t, Object.assign({ tags: app.querySelector('.rd-lanes') }, ui.rd.trend));
  }
  window.addEventListener('ridge-ready', () => { if (ui.tab === 'room') attachRidges(); });
  window.addEventListener('ridge-pick', (e) => { if (ui.tab !== 'room') return; ui.sheet = { kind: 'profile', id: e.detail.id }; ui.noStagger = true; render(); });
  function afterRoom() {
    const reel = app.querySelector('[data-reel].spin');
    if (reel && !Stage.reduced()) {
      const left = Math.max(0, 2300 - Number(reel.dataset.skip || 0));
      clearTimeout(ui.reelLock); ui.reelLock = setTimeout(() => { const r = app.querySelector('[data-reel].spin'); if (r) r.classList.add('locked'); }, left);
    } else if (reel) reel.classList.replace('spin', 'static');
    const lounge = document.getElementById('lounge');
    // jump, don't glide: a glide fires scroll events on its way down, which used to read as 'they scrolled up' and stop it
    if (lounge && ui.loungeStick !== false) lounge.scrollTo({ top: lounge.scrollHeight, behavior: 'instant' });
    if (lounge) lounge.onscroll = () => { ui.loungeStick = lounge.scrollHeight - lounge.scrollTop - lounge.clientHeight < 40; };
  }

  // ---------- events ----------
  document.addEventListener('click', (e) => {
    const nav = e.target.closest('[data-nav]');
    if (nav) { ui.sheet = null; Camera.stop(); if (nav.getAttribute('href') === location.hash) { e.preventDefault(); applyRoute(); } return; }
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const a = btn.dataset.action;
    if (a === 'close-sheet-backdrop' && e.target !== btn) return; // click inside the sheet
    if (ui.tab === 'room' && ui.roomId === EXAMPLE_ID && /^(cl-(share|copy|leave|start)|lounge-(reply|photo))$/.test(a)) {
      toast('The Inner Circle is a demo. Start your own campaign to play for real.'); return;
    }
    if (onExample() && (a === 'cl-react' || a === 'cl-vote')) { exampleTap(a, btn); return; }   // these work here, in memory only

    switch (a) {
      case 'nav': ui.sheet = null; setTab(btn.dataset.tab); break;
      case 'close-sheet': case 'close-sheet-backdrop': ui.sheet = null; Camera.stop(); render(); break;

      case 'open-prove-bet': ui.sheet = { kind: 'prove-bet', id: btn.dataset.id }; render(); break;
      case 'open-prove-redemption': ui.sheet = { kind: 'prove-redemption', id: btn.dataset.id }; render(); break;
      case 'open-redeem': ui.sheet = { kind: 'redeem', id: btn.dataset.id }; render(); break;

      case 'reveal-challenge': {
        const target = sheetTarget(ui.sheet); if (!target) break;
        const s3 = ui.sheet;
        if (!Camera.available()) { s3.cameraError = 'no camera'; render(); break; }
        if (!s3.camChecked) {   // v3.42: same as campaigns: check the camera before the 2 minutes start
          navigator.mediaDevices.getUserMedia({ video: true }).then(st => { st.getTracks().forEach(x => x.stop()); s3.camChecked = true; const b = btn.isConnected ? btn : document.querySelector('[data-action="reveal-challenge"]'); if (ui.sheet === s3 && b) b.click(); })
            .catch(err => { s3.cameraError = (err && err.message) || 'permission denied'; if (ui.sheet === s3) render(); });
          break;
        }
        const pick = Content.pickChallenge(target.title, target.challenge && target.challenge.text);
        if (tryRun(() => Core.drawChallenge(state, ui.sheet.kind === 'prove-bet' ? 'bet' : 'redemption', target.id, pick.text, now()))) Sfx.chip();
        break;
      }
      case 'capture': {
        const v = document.getElementById('cam'); if (!v) break;
        const target = sheetTarget(ui.sheet);
        const ch = target.challenge;
        if (!ch || now() > ch.expiresAt) { toast('Time ran out. Draw a new challenge.', 'lock'); render(); break; }
        try {
          ui.sheet.shot = Camera.capture(v, target.proofCode, ch.text); ui.sheet.shotAt = now();
        } catch (err) { toast(err.message, 'lock'); if (!Camera.live()) render(); break; }
        Camera.stop(); Sfx.chip(); render(); break;
      }
      case 'retake': ui.sheet.shot = null; ui.sheet.shotAt = null; render(); break;
      case 'cam-retry': if (ui.sheet) { ui.sheet.cameraError = null; ui.sheet.camChecked = false; render(); } break;
      case 'cl-copylink': navigator.clipboard.writeText(btn.dataset.link).then(() => toast('Link copied. Open it on your phone.', 'win'), () => toast(btn.dataset.link)); break;
      case 'flip-cam': Camera.flip(); render(); break;

      case 'cancel-bet': tryRun(() => Core.cancelBet(state, btn.dataset.id, now()), 'Cancelled. Credits returned.'); break;
      case 'extend-bet': tryRun(() => Core.extendBet(state, btn.dataset.id, now()), 'Deadline pushed back 24 hours. Grace token spent.'); break;
      case 'dismiss-away': ui.away = []; render(); break;
      case 'template': {
        const tpl = Content.TEMPLATES[Number(btn.dataset.i)];
        ui.deadlinePick = tpl.deadline; render();
        const f = app.querySelector('form[data-form="bet"]'); if (!f) break;
        f.elements.title.value = tpl.title; f.elements.stake.value = tpl.stake; f.elements.proofTier.value = String(tpl.proofTier);
        f.elements.measureKind.value = tpl.measure.kind; f.elements.measureAmount.value = tpl.measure.amount || ''; f.elements.measureUnit.value = tpl.measure.unit || '';
        f.dispatchEvent(new Event('input', { bubbles: true }));
        break;
      }

      case 'deadline-pick': ui.deadlinePick = btn.dataset.k; if (btn.dataset.k === 'custom') ui.customDeadline = now() + 24 * HOUR; render(); if (btn.dataset.k === 'custom') setTimeout(() => { const el = app.querySelector('[name="deadline"]'); if (el) el.focus(); }, 0); break;
      // Setup questions: silent, and nothing moves except when you go to the next question.
      // Picking an option just marks it in place (no redraw, no re-animation).
      case 'ob-goal': {
        const g = btn.dataset.v, i = ob.goals.indexOf(g);
        if (i >= 0) ob.goals.splice(i, 1); else if (ob.goals.length < 3) ob.goals.push(g); else { toast('Pick up to 3.'); break; }
        btn.classList.toggle('on', ob.goals.includes(g));
        const next = app.querySelector('[data-action="ob-next"]'); if (next) next.disabled = !ob.goals.length;
        break;
      }
      case 'ob-mode': case 'ob-level': {
        if (ob.busy) break; ob.busy = true;
        if (a === 'ob-mode') ob.mode = btn.dataset.v; else ob.level = btn.dataset.v;
        app.querySelectorAll(`[data-action="${a}"]`).forEach(b => b.classList.toggle('on', b === btn));
        setTimeout(() => { ob.busy = false; ob.step = a === 'ob-mode' ? 3 : 4; render(); }, 180);
        break;
      }
      case 'ob-next': ob.step++; render(); break;
      case 'ob-back': ob.step = Math.max(0, ob.step - 1); render(); break;
      case 'ob-skip': finishSetup(true); break;
      case 'ob-finish': finishSetup(false); break;
      case 'open-setup': ui.setupOpen = true; Object.assign(ob, { step: 0, goals: [], mode: null, level: null, sex: avSex() }); render(); window.scrollTo({ top: 0 }); break;
      case 'redo-setup': ui.prevProfile = state.settings.profile; ui.setupOpen = true; state.settings.onboarded = false; delete state.settings.profile; delete state.settings.setupSkipped; try { sessionStorage.removeItem('vault.intro'); } catch (e) { /* ignore */ } Object.assign(ob, { step: 0, goals: [], mode: null, level: null, sex: avSex() }); Storage.save(state); render(); window.scrollTo({ top: 0 }); break;
      case 'refill': tryRun(() => Core.grant(state, 100 - state.wallet.credits, now(), 'Refill'), 'Refilled to 100 credits.'); break;
      case 'goal-idea': {
        const form = btn.closest('form'); if (!form) break;
        const slot = [1, 2, 3].find(i => !form.elements['t' + i].value.trim());
        if (!slot) { toast('Three habits max. Clear one first.'); break; }
        form.elements['t' + slot].value = btn.dataset.g; rebalance(form); if (form.dataset.form === 'cloud-create') updateTicket(form); Sfx.chip(); break;
      }
      case 'cl-vote-cons': cloudDo(() => Cloud.voteConsequence(cloud.current, btn.dataset.c), 'Vote locked in.').then(refreshLeague); break;
      case 'av-lv': if (ownerOK) { ui.avLv = +btn.dataset.lv; avCompute(); if (window.Avatar) window.Avatar.set({ level: ui.avLv }); render(); } break;
      case 'av-play': if (ownerOK && av.info && window.Avatar) { av.played = true; avLevelUp(Math.max(0, av.info.level - 1), av.info.level, true); } break;
      case 'av-demo': if (ownerOK) { ui.avDemo = !ui.avDemo; av.played = true; avCompute(); render(); } break;
      case 'av-owner-fold': { const sh = ownerShut(); localStorage.setItem('vault.owner.shut', sh ? '0' : '1'); render(); } break;
      case 'av-real': if (ownerOK) { ui.avLv = null; ui.avDemo = false; av.played = true; av.info = null; avLoad(true); render(); } break;
      case 'av-sex': setAvSex(btn.dataset.sex); if (window.Avatar) window.Avatar.set({ sex: btn.dataset.sex }); render(); break;
      case 'av-pick': ui.avPick = btn.dataset.v; bodyPicked(ui.avPick); break;
      case 'av-pick-go': if (Setup.body(ui.avPick)) { setAvSex(ui.avPick); ui.avPick = null; ui.morphTab = null; render(); scrollTo({ top: 0 }); } break;
      case 'ob-body': ob.sex = btn.dataset.v; bodyPicked(ob.sex); break;
      case 'hero-start': growInto(btn, '#/leagues/new'); break;
      case 'tour-own': endTour(); go('#/leagues/new'); break;
      case 'cf-edit': { const c = ui.cf, to = Number(btn.dataset.to); if (c && to !== c.step && to <= Math.max(c.step, c.reached || 0)) { c.reached = Math.max(c.step, c.reached || 0); c.habits = c.habits.slice(0, c.count); c.step = to; c.confirmNone = false; render(); Stage.enter(app.querySelector('.cf-step')); } break; }
      case 'cf-unit': { const c = ui.cf; c.unit = btn.dataset.u; const [lo, hi] = DUR[c.unit]; c.n = Math.min(hi, Math.max(lo, c.n)); ui.noStagger = true; render(); break; }
      case 'cf-count': { const c = ui.cf; c.count = Math.min(15, Math.max(1, c.count + Number(btn.dataset.d))); ui.noStagger = true; render(); Sfx.chip(); break; }
      case 'cf-pick': {
        const c = ui.cf, k = btn.dataset.k;
        if (k === 'none') c.pick = { p: false, r: false, none: !c.pick.none };
        else { c.pick[k] = !c.pick[k]; c.pick.none = false; if (c.sdone) c.sdone[k] = false; }
        cfRestake();
        ui.noStagger = true; render();
        // keep the option you just opened in view (never jump back up to Punishment)
        { const row = app.querySelector(`[data-action="cf-pick"][data-k="${k}"]`); if (row) row.closest('.stake-row').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
        break;
      }
      case 'cf-stake-done': {
        const c = ui.cf, k = btn.dataset.k, p = k === 'p';
        const inp = app.querySelector(`input[name="${p ? 'ptext' : 'rtext'}"]`), text = String(inp ? inp.value : '').trim();
        if (text.length < 2) { toast(p ? 'Say what the punishment is.' : 'Say what the reward is.', 'lock'); if (inp) inp.focus(); break; }
        if (p) c.punish.text = text; else c.reward.text = text;
        (c.sdone || (c.sdone = {}))[k] = true; ui.noStagger = true; render(); Sfx.chip(); break;
      }
      case 'cf-stake-edit': { const c = ui.cf; (c.sdone || (c.sdone = {}))[btn.dataset.k] = false; ui.noStagger = true; render(); break; }
      case 'cf-tier': { const c = ui.cf; (btn.dataset.k === 'p' ? c.punish : c.reward).tier = btn.dataset.t; cfRestake(); ui.noStagger = true; render(); break; }
      case 'cf-none-cancel': { if (btn.classList.contains('modal-back') && e.target !== btn) break; ui.cf.confirmNone = false; ui.cf.pick.none = false; ui.noStagger = true; render(); break; }
      case 'cf-none-ok': { const c = ui.cf; c.confirmNone = false; ui.noStagger = true; render(); if (c.saveNext) { c.saveNext = false; cfSave(); break; } cfAdvance(null, '[data-sum="stakes"]', 4); break; }
      case 'cf-idea': { const c = ui.cf, o = btn.dataset.k === 'p' ? c.punish : c.reward; o.text = btn.dataset.v; cfRestake(); ui.noStagger = true; render(); stackTexts(); break; }
      case 'hp-cat': { const st = pickerState(btn.dataset.ctx); st.openCat = btn.dataset.c; ui.noStagger = true; render(); Stage.stagger(app.querySelector('.hp-panel')); break; }
      case 'hp-close': { if (btn.classList.contains('sheet-backdrop') && e.target !== btn) break; const st = pickerState(btn.dataset.ctx); st.openCat = null; ui.noStagger = true; render(); break; }
      case 'hp-pick': {
        const st = pickerState(btn.dataset.ctx), cat = btn.dataset.c, hab = Number(btn.dataset.h), lvl = Number(btn.dataset.l);
        const def = Content.CATALOG.find(x => x.id === cat).habits[hab], title = def.levels.find(x => x[0] === lvl)[1];
        const i = st.habits.findIndex(x => x.cat === cat && x.hab === hab);
        if (lvl < (st.minLevel || 1)) { toast(`This campaign needs ${Content.LEVEL_NAMES[st.minLevel]} or harder.`); break; }
        if (i >= 0 && st.habits[i].level === lvl) st.habits.splice(i, 1);
        else if (i >= 0) Object.assign(st.habits[i], { level: lvl, title });
        else if (st.habits.length < st.count) { st.habits.push({ cat, hab, level: lvl, title }); if (st.habits.length === st.count) st.openCat = null; }
        else { toast(`That's all ${st.count}. Remove one to swap.`); break; }
        const sc = app.querySelector('.hp-panel'), top = sc ? sc.scrollTop : 0;
        ui.noStagger = true; render(); Sfx.chip();
        const sc2 = app.querySelector('.hp-panel'); if (sc2) sc2.scrollTop = top;
        if (!st.openCat && ui.tab === 'create' && PHONE.matches) scrollTo({ top: 0, behavior: Stage.reduced() ? 'auto' : 'smooth' });   // up to the stack: watch the layer rise
        else if (!st.openCat) { const ch = app.querySelector('.hp-chosen'); if (ch) ch.scrollIntoView({ block: 'center', behavior: Stage.reduced() ? 'auto' : 'smooth' }); }
        break;
      }
      case 'fold': { const k = btn.dataset.k, open = btn.getAttribute('aria-expanded') !== 'true'; setFold(ui.roomId, btn.dataset.ph, k, open); if (k === 'lounge' && open) ui.loungeStick = true; ui.noStagger = true; render(); foldGo(k, open); break; }
      case 'fold-go': setFold(ui.roomId, 'lobby', btn.dataset.k, true); ui.noStagger = true; render(); foldGo(btn.dataset.k, true, true); break;
      case 'lounge-open': ui.loungeOpen = true; ui.loungeStick = true; render(); { const l = app.querySelector('.rd-lounge'); if (l) l.scrollIntoView({ behavior: 'smooth', block: 'start' }); } break;
      case 'lounge-close': ui.loungeOpen = false; if (PHONE.matches) { ['lobby', 'live'].forEach(ph => setFold(ui.roomId, ph, 'lounge', false)); ui.noStagger = true; } render(); { const l = app.querySelector('.rd-lounge'); if (l && l.getBoundingClientRect().top < 0) l.scrollIntoView({ block: 'center' }); } break;
      case 'lb-toggle': ui.lbOpen = !ui.lbOpen; ui.noStagger = true; render(); break;
      case 'tour': startTour(btn.dataset.kind); break;
      case 'tour-next': if (tour && tour.i < tour.steps.length - 1) { tour.i++; tourStep(); } break;
      case 'tour-back': if (tour && tour.i) { tour.i--; tourStep(); } break;
      case 'tour-end': endTour(); break;
      case 'hero-code': { ui.heroCode = true; render(); const i = app.querySelector('.halo-code input'); if (i) i.focus(); break; }
      case 'cf-presets': { ui.cf.presetOpen = true; ui.cf.presetLevel = ui.cf.presetLevel || 2; render(); break; }
      case 'cf-presets-close': { if (btn.classList.contains('sheet-backdrop') && e.target !== btn) break; ui.cf.presetOpen = false; render(); break; }
      case 'cf-preset-lv': { ui.cf.presetLevel = Number(btn.dataset.l); ui.noStagger = true; render(); break; }
      case 'cf-preset': {
        const c = ui.cf, f = PRESET_FOCUS.find(x => x.id === btn.dataset.f), lv = Number(btn.dataset.l);
        if (!f) break;
        const pr = presetOf(f, lv), nameEl = document.getElementById('cf-name'), typed = nameEl ? nameEl.value.trim() : '';
        Object.assign(c, { name: typed || c.name || f.name, unit: pr.L.unit, n: pr.L.n, count: pr.habits.length, minLevel: lv, habits: pr.habits,
          pick: { p: true, r: true, none: false }, punish: { tier: pr.L.p[0], text: pr.L.p[1] }, reward: { tier: pr.L.r[0], text: pr.L.r[1] },
          sdone: { p: true, r: true }, terms: false, presetOpen: false, preset: f.id, step: 3, reached: 3 });
        render(); Sfx.chip(); toast(`${f.name} loaded. Check the stakes, tick the box, then finalize.`);
        if (window.Stack) { window.Stack.step(3); window.Stack.severity(cfSeverity(c)); stackTexts(); }
        break;
      }
      case 'cf-min': { const c = ui.cf; c.minLevel = Number(btn.dataset.l); c.habits = c.habits.filter(h => h.level >= c.minLevel); ui.noStagger = true; render(); Sfx.chip(); break; }
      case 'hp-own-level': { const st = pickerState(btn.dataset.ctx); st.customLevel = Number(btn.dataset.l); ui.noStagger = true; render(); break; }
      case 'hp-own-add': {
        const st = pickerState(btn.dataset.ctx), inp = document.getElementById('hp-own-text');
        const title = String(inp ? inp.value : st.customText || '').trim();
        if (title.length < 2) { toast('Say what the habit is.'); if (inp) inp.focus(); break; }
        if (st.habits.length >= st.count) { toast(`That's all ${st.count}. Remove one to swap.`); break; }
        const lv = ownLevel(title, st.customLevel).lvl;
        if (lv < (st.minLevel || 1)) { toast(`This campaign needs ${Content.LEVEL_NAMES[st.minLevel]} or harder.`); break; }
        st.habits.push({ cat: 'custom', hab: -1 - st.habits.length, level: lv, title: title.slice(0, 60) });
        st.customText = ''; st.customLevel = 0; st.openCat = null; ui.noStagger = true; render(); Sfx.chip();
        if (ui.tab === 'create' && PHONE.matches) scrollTo({ top: 0, behavior: Stage.reduced() ? 'auto' : 'smooth' });
        else { const ch = app.querySelector('.hp-chosen'); if (ch) ch.scrollIntoView({ block: 'center', behavior: Stage.reduced() ? 'auto' : 'smooth' }); } break;
      }
      case 'hp-remove': { const st = pickerState(btn.dataset.ctx); st.habits.splice(Number(btn.dataset.i), 1); ui.noStagger = true; render(); break; }
      case 'mu-replay': {
        const r = app.querySelector('[data-reel]'); if (!r || Stage.reduced()) break;
        r.classList.remove('static', 'locked', 'spin'); void r.offsetWidth; r.classList.add('spin');
        setTimeout(() => r.classList.add('locked'), 2300); break;
      }
      case 'pf-open': ui.sheet = { kind: 'profile', id: btn.dataset.id }; ui.noStagger = true; render(); break;
      case 'lounge-reply': ui.reply = { id: btn.dataset.id, name: btn.dataset.name, text: btn.dataset.text }; ui.noStagger = true; render(); { const i = document.getElementById('lounge-body'); if (i) i.focus(); } break;
      case 'lounge-unreply': ui.reply = null; ui.noStagger = true; render(); break;
      case 'lounge-photo': { const i = document.getElementById('lounge-file'); if (i) i.click(); break; }
      case 'lounge-unphoto': ui.chatPhoto = null; ui.noStagger = true; render(); break;
      case 'lounge-jump': {
        const el = document.getElementById('m-' + btn.dataset.id); if (!el) { toast('That message is further back.'); break; }
        el.scrollIntoView({ behavior: Stage.reduced() ? 'auto' : 'smooth', block: 'center' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); break;
      }
      case 'hero-solo': ui.prefillBet = myIdeas()[0]; setTab('bets'); break;
      case 'solo-idea': ui.prefillBet = btn.dataset.g; ui.away = []; setTab('bets'); break;
      case 'lg-mode': ui.lgMode = btn.dataset.m || null; if (ui.lgMode !== 'demo') cloudBoot(); render(); window.scrollTo({ top: 0 }); break;
      case 'cl-cancel-join': go('#/leagues'); break;
      case 'cl-open': go('#/leagues/' + btn.dataset.id); break;
      case 'cl-back': closeLeague(); break;
      case 'cl-share': {
        const url = btn.dataset.url, text = `Join my Vault campaign "${btn.dataset.name}". Bet on yourself, last place does the punishment.`;
        if (navigator.share) navigator.share({ title: 'Vault campaign', text, url }).catch(() => {});
        else navigator.clipboard.writeText(text + ' ' + url).then(() => toast('Invite copied. Paste it in your group chat.', 'win'), () => toast(url));
        break;
      }
      case 'cl-copy': navigator.clipboard.writeText(btn.dataset.url).then(() => toast('Link copied', 'win'), () => toast(btn.dataset.url)); break;
      case 'cl-start': cloudDo(() => Cloud.startLeague(cloud.current), 'Season on! Day 1 starts now.').then(r => { if (r) { Sfx.stake(); refreshLeague(); } }); break;
      case 'lobby-repick': { const m = cloud.data && cloud.data.members.find(x => x.user_id === me()); ui.jp = null; ui.jpSeed = { code: btn.dataset.code, habits: pickedFrom(m ? m.habits : []) }; go('#/join/' + btn.dataset.code); break; }
      case 'cm-view': ui.cmList = btn.dataset.to === 'list'; ui.noStagger = true; render(); break;
      case 'cm-code': cmCode(!ui.cmCode, !e.detail); break;
      case 'cm-retry': if (!Cloud.available()) { location.reload(); break; } cloud.ready = false; ui.noStagger = true; render(); break;
      case 'lobby-leave': {
        const id = btn.dataset.id, host = !!btn.dataset.host, n = Number(btn.dataset.n) || 0;
        const msg = n === 1 ? 'Leave this lobby? You are the only one in it, so it will be removed.'
          : host ? 'Leave this lobby? You are the host, so the next player who joined becomes host.' : 'Leave this lobby?';
        if (!confirm(msg)) break;
        cloudDo(() => Cloud.leaveLobby(id), 'You left the lobby.').then(r => {
          if (!r) return;
          cloud.summ = {}; cloud.summLoading = {};
          if (cloud.current === id) closeLeague(); else Cloud.myLeagues().then(l => { cloud.leagues = l; render(); }).catch(() => {});
        });
        break;
      }
      case 'cl-leave':
        if (confirm('Leave this campaign?')) cloudDo(() => Cloud.leaveLeague(cloud.current), 'You left the campaign.').then(() => closeLeague());
        break;
      case 'drop-open': {   // v3.52 Daily Drop
        const demo = ui.roomId === EXAMPLE_ID;
        ui.sheet = { kind: 'prove-league', drop: true, league: demo ? EXAMPLE_ID : cloud.current, demo, habit: '__drop', title: 'Daily Drop', day: Number(btn.dataset.day) };
        ui.sheet.ch = getCh(ui.sheet); render(); break;
      }
      case 'cl-prove': {
        const demo = ui.roomId === EXAMPLE_ID, wait = demo ? '' : hoursBlock(btn.dataset.h);
        if (wait) { toast(wait, 'lock'); render(); break; }
        ui.sheet = { kind: 'prove-league', league: demo ? EXAMPLE_ID : cloud.current, demo, habit: btn.dataset.h, title: btn.dataset.title, day: Number(btn.dataset.day) };
        ui.sheet.ch = getCh(ui.sheet); render(); break;
      }
      case 'cl-reveal': {
        const s2 = ui.sheet;
        if (!Camera.available()) { s2.cameraError = 'no camera'; render(); break; }
        if (!s2.camChecked) {   // v3.41: ask for the camera first, so a blocked camera never burns the 2 minutes
          navigator.mediaDevices.getUserMedia({ video: true }).then(st => { st.getTracks().forEach(t => t.stop()); s2.camChecked = true; const b = btn.isConnected ? btn : document.querySelector('[data-action="cl-reveal"]'); if (ui.sheet === s2 && b) b.click(); })
            .catch(err => { s2.cameraError = (err && err.message) || 'permission denied'; if (ui.sheet === s2) render(); });
          break;
        }
        { const wait = s2.drop || s2.demo ? '' : hoursBlock(s2.habit); if (wait) { ui.sheet = null; Camera.stop(); toast(wait, 'lock'); render(); break; } }
        const pick = s2.drop ? { text: League.dropChallenge(s2.league, s2.day) } : Content.pickChallenge(s2.title, s2.ch && s2.ch.text);
        const t0 = Date.now(); setCh(s2, { text: pick.text, issuedAt: t0, expiresAt: t0 + RULES.CHALLENGE_WINDOW_MS, draws: s2.drop ? 1 : ((s2.ch && (s2.ch.draws || 1)) || 0) + 1 });
        Sfx.chip(); render(); break;
      }
      case 'cl-capture': {
        const v2 = document.getElementById('cam'); if (!v2) break;
        const s2 = ui.sheet;
        if (!s2.ch || Date.now() > s2.ch.expiresAt) { toast('Time ran out. Draw a new challenge.', 'lock'); render(); break; }
        try {
          s2.shot = Camera.capture(v2, (cloud.data && cloud.data.league.code) || '', chLabel(s2.ch)); s2.shotAt = Date.now();
        } catch (err) { toast(err.message, 'lock'); if (!Camera.live()) render(); break; }
        Camera.stop(); Sfx.chip(); render(); break;
      }
      case 'cl-vote': cloudDo(() => Cloud.vote(btn.dataset.id, btn.dataset.fake === '1'), btn.dataset.fake === '1' ? 'Flagged as rigged. The campaign decides.' : 'Voted legit.').then(refreshLeague); break;
      case 'cl-react': cloudDo(() => Cloud.react(btn.dataset.id, btn.dataset.r, btn.dataset.on === '1')).then(refreshLeague); break;
      case 'cl-pvote': cloudDo(() => Cloud.votePunishment(btn.dataset.id, btn.dataset.yes === '1'), 'Vote counted.').then(refreshLeague); break;
      case 'cl-photo': { const w = window.open(btn.dataset.src, '_blank', 'noopener'); if (!w) toast('Allow pop-ups to view the photo.'); break; }
      case 'cl-spin': {
        const d = cloud.data; const v2 = League.fromCloud(d, Cloud.today(d.league), me());
        const table = League.standings(v2); const loser = table[table.length - 1].id;
        const pool = League.cloudPool(v2); const punishment = pool[Math.floor(Math.random() * pool.length)];
        cloudDo(() => Cloud.setResult(d.league.id, { loser, punishment, tier: v2.tier })).then(r => { if (r) { ui.lgSpin = true; refreshLeague(); } });
        break;
      }
      case 'cl-veto': {
        const d = cloud.data; const v2 = League.fromCloud(d, Cloud.today(d.league), me()); const r0 = d.league.result;
        const t = League.TIER_ORDER[Math.max(0, League.TIER_ORDER.indexOf(r0.tier) - 1)];
        const opts = League.cloudPool(v2, t).filter(p => p !== r0.punishment);
        cloudDo(() => Cloud.veto(d.league.id, opts[Math.floor(Math.random() * opts.length)], t)).then(r => { if (r) { ui.lgSpin = true; refreshLeague(); } });
        break;
      }
      case 'cl-served': cloudDo(() => Cloud.served(cloud.current), 'Done. Respect.').then(r => { if (r) { Sfx.win(); refreshLeague(); } }); break;
      case 'lg-prove': { const e2 = (() => { try { return League.prove(lg, btn.dataset.id); } catch (err) { toast(err.message); return null; } })(); if (e2) { saveLeague(); Sfx.chip(); toast(`+${e2.points} · ${habitTitle('you', e2.habit)}`, 'win'); render(); } break; }
      case 'lg-end-day': { const ev = League.endDay(lg, Math.random, 0); saveLeague(); leagueEvents(ev); render(); break; }
      case 'lg-sim': {
        const all = [];
        do { all.push(...League.endDay(lg, Math.random, .75)); } while (!lg.finished && (btn.dataset.n === 'season' || lg.day % 7 !== 0));
        saveLeague(); leagueEvents(all.filter(e => e.type !== 'sus' || e.entry.day === lg.day - 1)); render(); break;
      }
      case 'lg-sus': {
        try { const r = League.sus(lg, btn.dataset.id, 'you', Math.random); saveLeague(); toast(`Sus vote ${r.yes}–${r.no}: ${r.verdict === 'fake' ? 'ruled FAKE, −20 for them' : 'looks legit'}`, r.verdict === 'fake' ? 'win' : ''); Sfx.chip(); render(); }
        catch (err) { toast(err.message); }
        break;
      }
      case 'lg-react': { League.react(lg, btn.dataset.id, btn.dataset.r); saveLeague(); render(); break; }
      case 'lg-reveal': { League.finish(lg, Math.random); ui.lgSpin = true; saveLeague(); render(); break; }
      case 'lg-veto': { try { League.veto(lg, Math.random); ui.lgSpin = true; saveLeague(); render(); } catch (err) { toast(err.message); } break; }
      case 'lg-served': {
        League.markServed(lg); saveLeague();
        toast(lg.result.loser === 'you' ? 'Proof posted to the group. Debt paid.' : `${League.member(lg, lg.result.loser).name} posted proof. The group voted it legit ✓`, 'win');
        Sfx.win(); render(); break;
      }
      case 'lg-new': case 'lg-reset':
        if (a === 'lg-new' || confirm('End this demo campaign? Its scores and feed will be deleted.')) { lg = null; saveLeague(); render(); }
        break;
      case 'add-chip': {
        const f = btn.closest('form'); if (!f) break;
        const tier = Number(f.elements.proofTier.value), max = RULES.MAX_STAKE_BY_TIER[tier];
        const cur = Number(f.elements.stake.value) || 0, want = cur + Number(btn.dataset.v);
        f.elements.stake.value = Math.min(max, want);
        if (want > max) toast(`Max ${max} credits on ${TIERS[tier].name.toLowerCase()} proof.`);
        btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop');
        break;
      }
      case 'clear-chips': { const f = btn.closest('form'); if (f) { f.elements.stake.value = ''; } break; }
      case 'bet-filter': ui.betFilter = btn.dataset.f; render(); break;

      case 'time': {
        const ms = Number(btn.dataset.ms);
        state.settings.clockOffset = ms === 0 ? 0 : (state.settings.clockOffset || 0) + ms;
        Storage.save(state);
        const ev = Core.tick(state, now());
        toast(ms === 0 ? 'Clock reset.' : `Jumped forward ${fmtDur(ms)}. ${ev.length ? ev.length + ' thing' + (ev.length === 1 ? '' : 's') + ' happened.' : 'Nothing changed yet.'}`);
        handleEvents(ev);
        commit(); break;
      }
      case 'install': if (installPrompt) { installPrompt.prompt(); installPrompt.userChoice.finally(() => { installPrompt = null; render(); }); } break;
      case 'copy-prove-url': {
        const url = appUrl() + '#prove';
        const done = () => { toast('Link copied. Paste it into a Shortcut.', 'win'); stgLog('LINK_COPIED'); if (window.VaultLock) window.VaultLock.pulse('spindle'); if (ui.tab === 'settings') { ui.noStagger = true; render(); } };
        if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, () => { document.getElementById('prove-url').select(); toast('Select the link and copy it.'); });
        else { document.getElementById('prove-url').select(); toast('Select the link and copy it.'); }
        break;
      }
      case 'export': Storage.exportJSONWithMedia(state).then(json => { download(`vault-${new Date(now()).toISOString().slice(0, 10)}.json`, json); stgLog('BACKUP_DOWNLOADED'); if (window.VaultLock) window.VaultLock.pulse('housing'); if (ui.tab === 'settings') { ui.noStagger = true; render(); } }); break;
      case 'alert-test': cloudDo(async () => { const n = await Cloud.pushTest(); toast(n ? 'Test sent. Check your notifications.' : 'No phone is signed up. Turn alerts off and on again.'); }, null, 'Could not send a test.'); break;
      case 'stg-fold': {
        const k = btn.dataset.k; ui.stgOpen = ui.stgOpen === k ? null : k; ui.noStagger = true; render();
        // the page stays where it is, unless what you just opened would be entirely behind the tab bar
        if (ui.stgOpen) setTimeout(() => { const w = document.getElementById('sa-w-' + k), t = document.querySelector('.tabs'); if (!w || ui.stgOpen !== k) return; const r = w.getBoundingClientRect(), low = t ? t.getBoundingClientRect().top : innerHeight; if (low - r.top < Math.min(56, r.height)) scrollBy({ top: Math.min(r.bottom - low + 12, r.top - 130), behavior: Stage.reduced() ? 'auto' : 'smooth' }); }, Stage.reduced() ? 0 : 340);
        break;
      }
      case 'stg-phone': ui.phoneOpen = !ui.phoneOpen; ui.noStagger = true; render(); if (ui.phoneOpen) setTimeout(() => { const p = document.getElementById('phone'); if (p) { p.open = true; p.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, 60); break;
      case 'import': document.getElementById('import-file').click(); break;
      case 'sample': tryRun(loadSample, 'Sample data added'); setTab('today'); break;
      case 'reset':
        if (confirm('Delete ALL Vault data in this browser, including proof photos? This cannot be undone.')) {
          Storage.clear(); Storage.clearMedia(); state = Core.blank(); ui.sheet = null; commit(); toast('All data deleted');
        }
        break;
    }
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.id === 'lounge-file' && el.files && el.files[0]) {
      shrinkImage(el.files[0]).then(url => { ui.chatPhoto = url; ui.noStagger = true; render(); }, err => toast(err.message, 'lock'));
      el.value = ''; return;
    }
    if (el.id === 'import-file' && el.files && el.files[0]) {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const { state: incoming, media } = Storage.importJSON(reader.result);
          if (confirm(`Restore ${incoming.bets.length} solo goals? This replaces what's on this device.`)) {
            state = incoming; commit(); Storage.restoreMedia(media).then(n => { toast(`Imported${n ? ' with ' + n + ' photo' + (n === 1 ? '' : 's') : ''}`); stgLog('BACKUP_RESTORED'); if (window.VaultLock) window.VaultLock.pulse('housing'); render(); });
          }
        } catch (err) { console.warn(err); alert("That backup can't be read. Nothing was changed."); }
      };
      reader.readAsText(el.files[0]); el.value = ''; return;
    }
    if (el.form && el.form.dataset.form === 'cloud-create') updateTicket(el.form);
    if (el.form && /^[tc][123]$/.test(el.name || '')) { if (el.name[0] === 't') rebalance(el.form); else updateChipTotal(el.form); if (el.form.dataset.form === 'cloud-create') updateTicket(el.form); return; }
    if (el.dataset.action === 'alert-toggle') { alertSet(el.checked); return; }
    if (el.dataset.action === 'sound-toggle') {
      state.settings.sound = el.checked; Storage.save(state);
      if (el.checked) Sfx.chip();
      stgLog(el.checked ? 'SOUND_ON' : 'SOUND_OFF'); if (window.VaultLock) window.VaultLock.pulse('tumblers');
      if (ui.tab === 'settings') { ui.noStagger = true; render(); }
      return;
    }
    if (el.dataset.action === 'tier-change') {
      const hint = document.getElementById('stake-hint'); const max = RULES.MAX_STAKE_BY_TIER[Number(el.value)];
      if (hint) hint.textContent = `up to ${max} credits`;
      const stake = el.form.elements.stake; if (Number(stake.value) > max) stake.value = max;
      return;
    }
    if (el.name === 'deadline' && el.form && el.form.dataset.form === 'bet') { ui.customDeadline = new Date(el.value).getTime(); return; }
    // redemption builder: live "harder by"
    const rf = el.closest('form[data-form="redeem"]');
    if (rf && ui.sheet && ui.sheet.kind === 'redeem') {
      const f = Object.fromEntries(new FormData(rf).entries());
      ui.sheet.draft = { title: f.title, measureKind: f.measureKind, measureAmount: Number(f.measureAmount), measureUnit: f.measureUnit, deadline: new Date(f.deadline).getTime(), proofTier: Number(f.proofTier) };
      render();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ui.tab === 'leagues' && !ui.sheet && window.VaultMap.clear()) return;
    if (e.key === 'Escape' && ui.tab === 'leagues' && ui.cmCode && !ui.sheet) { cmCode(false, true); return; }
    if (e.key === 'Escape' && ui.sheet) { ui.sheet = null; Camera.stop(); render(); return; }
    if (e.key === 'Escape' && ui.cf && ui.cf.confirmNone) { ui.cf.confirmNone = false; ui.cf.pick.none = false; render(); return; }
    if (e.key === 'Escape') { const st = ui.tab === 'join' ? ui.jp : ui.tab === 'create' ? ui.cf : null; if (st && st.openCat) { st.openCat = null; render(); } }
  });

  // save "what got in the way" as they type (debounced)
  let wgTimer;
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.name === 'you' && el.closest('[data-form="jp-join"]')) ui.jpName = el.value;   // keeps the typed name through re-renders while picking
    if (el.dataset.action === 'wgitw') {
      clearTimeout(wgTimer);
      wgTimer = setTimeout(() => { Core.setWhatGotInTheWay(state, el.dataset.id, el.value); Storage.save(state); }, 400);
    }
    if (el.name === 'title' && el.closest('form[data-form="redeem"]') && ui.sheet) ui.sheet.draft.title = el.value;
    if (el.id === 'cf-name' && ui.cf) ui.cf.name = el.value;
    if (ui.cf && el.closest('form[data-form="cf-stakes"]')) { if (el.name === 'ptext') ui.cf.punish.text = el.value; if (el.name === 'rtext') ui.cf.reward.text = el.value; if (el.name !== 'terms') cfRestake(); }
    if (ui.tab === 'create' && el.closest('.stk')) queueMicrotask(stackTexts);
    if (el.id === 'cf-dur-n' && ui.cf) {
      const c = ui.cf, [lo, hi] = DUR[c.unit]; c.n = Number(el.value);
      el.style.setProperty('--p', (c.n - lo) / (hi - lo || 1) * 100 + '%');
      const o = document.getElementById('cf-dur-read'); if (o) o.textContent = durLabel(c.n, c.unit);
    }
    if (el.id === 'cf-count-n' && ui.cf) {
      const c = ui.cf; c.count = Number(el.value);
      el.style.setProperty('--p', (c.count - 1) / 14 * 100 + '%');
      const o = document.getElementById('cf-count-read'); if (o) o.textContent = plural(c.count, 'habit');
      const ml = document.getElementById('cf-minload'), mw = document.getElementById('cf-minwhy'); if (ml) ml.textContent = c.count * League.LEVEL_CREDITS[c.minLevel || 1]; if (mw) mw.textContent = plural(c.count, 'habit');
      app.querySelectorAll('[data-action="cf-count"]').forEach(b => { b.disabled = b.dataset.d === '-1' ? c.count <= 1 : c.count >= 15; });
    }
    if (el.name === 'ptext' && ui.cf) ui.cf.punish.text = el.value;
    if (el.name === 'rtext' && ui.cf) ui.cf.reward.text = el.value;
    if (el.name === 'terms' && ui.cf) ui.cf.terms = el.checked;
    if (el.id === 'hp-own-text') { const st = ui.tab === 'create' ? ui.cf : ui.jp; if (st) { st.customText = el.value; ui.noStagger = true; render(); } }
    if (el.id === 'lounge-body') ui.chatDraft = el.value;
    if (el.form && el.form.dataset.form === 'cloud-create') updateTicket(el.form);
  });

  document.addEventListener('submit', (e) => {
    const form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form).entries());
    const t = now();
    if (ui.tab === 'room' && ui.roomId === EXAMPLE_ID && form.dataset.form === 'lounge') { toast('The Inner Circle is a demo. Start your own campaign to chat.'); return; }

    const saveNow = !!(ui.cf && ui.cf.edit && e.submitter && e.submitter.dataset.save);
    if (saveNow && form.dataset.form !== 'cf-stakes') { cfSave(); return; }   // every step's answer is already in ui.cf
    switch (form.dataset.form) {
      case 'cf-name': {
        const name = String(f.name || '').trim();
        if (!name) { toast('Give it a name.'); break; }
        cfAdvance(form.querySelector('#cf-name'), '[data-sum="name"]', 1, c => { c.name = name; });
        break;
      }
      case 'cf-dur': cfAdvance(form.querySelector('#cf-dur-read'), '[data-sum="dur"]', 2, c => { c.n = Number(f.n) || c.n; }); break;
      case 'cf-count': cfAdvance(form.querySelector('#cf-count-read'), '[data-sum="count"]', 3, c => { c.count = Number(f.count) || c.count; c.habits = c.habits.slice(0, c.count); }); break;
      case 'cf-stakes': {
        const c = ui.cf;
        if (!c.pick.p && !c.pick.r) { if (c.edit && cfStakesKey(c) === c.stakes0) { if (saveNow) cfSave(); else cfAdvance(null, '[data-sum="stakes"]', 4); break; } c.saveNext = saveNow; c.confirmNone = true; ui.noStagger = true; render(); break; }
        if (c.pick.p) { c.punish.text = String(f.ptext || '').trim(); if (c.punish.text.length < 2) { { const i = form.querySelector('[name="ptext"]'); if (i) { i.setAttribute('aria-invalid', 'true'); i.placeholder = 'Say what the forfeit is'; i.focus(); i.scrollIntoView({ block: 'center' }); } toast('Say what the punishment is.', 'lock'); } break; } }
        if (c.pick.r) { c.reward.text = String(f.rtext || '').trim(); if (c.reward.text.length < 2) { { const i = form.querySelector('[name="rtext"]'); if (i) { i.setAttribute('aria-invalid', 'true'); i.placeholder = 'Say what the reward is'; i.focus(); i.scrollIntoView({ block: 'center' }); } toast('Say what the reward is.', 'lock'); } break; } }
        if (!c.terms) { const er = form.querySelector('[data-terms-err]'); if (er) er.hidden = false; else toast('Tick the box to agree first.', 'lock'); const t = form.querySelector('input[name="terms"]'); if (t) t.focus(); break; }
        if (saveNow) { cfSave(); break; }
        cfAdvance(null, '[data-sum="stakes"]', 4);
        break;
      }
      case 'cf-create': {
        const c = ui.cf;
        if (c.edit) { cfSave(); break; }
        if (c.habits.length !== c.count) { toast(`Pick exactly ${c.count}.`); break; }
        cloudDo(async () => {
          if (!Cloud.profile()) await ensureSignedIn(f.you);
          return Cloud.createLeagueV2({ name: c.name, days: League.durationDays(c.n, c.unit), habitCount: c.count, punish: c.pick.p ? c.punish : null, reward: c.pick.r ? c.reward : null, habits: c.habits, minLevel: c.minLevel || 1 });
        }, 'Your campaign is open. Now invite your friends.').then(async g => {
          if (!g) { render(); return; }
          // load the new league first, so the page lands complete instead of loading in front of you
          try { const d = await Cloud.load(g.id); cloud.current = g.id; cloud.data = d; cloud.loadErr = null; Cloud.subscribe(g.id, refreshLeague); } catch (e) { /* the room loads it itself */ }
          ui.cf = null; cloud.summ = {}; cloud.summLoading = {};
          Cloud.myLeagues().then(l => { cloud.leagues = l; }).catch(() => {});
          Sfx.stake();
          ui.brandNext = true; go('#/leagues/' + g.id);
        });
        render();
        break;
      }
      case 'jp-join': {
        const j = ui.jp;
        if (!j || j.habits.length !== j.count) { toast(`Pick exactly ${j ? j.count : ''}.`); break; }
        { const jb = app.querySelector('.join-go'); if (jb) { jb.disabled = true; jb.textContent = 'Saving…'; } }   // v3.45 busy state; a failed join re-renders it
        cloudDo(async () => {
          if (!Cloud.profile()) await ensureSignedIn(f.you);
          return Cloud.joinLeagueV2(cloud.joinCode, j.habits);
        }, (cloud.leagues || []).some(l => l.code === cloud.joinCode) ? 'Habits saved.' : "You're in.").then(id => {
          if (!id) return;
          ui.jp = null; ui.jpSeed = null; cloud.summ = {}; cloud.summLoading = {};
          Cloud.myLeagues().then(l => { cloud.leagues = l; }).catch(() => {});
          Sfx.stake(); go('#/leagues/' + id);
        });
        break;
      }
      case 'lounge': {
        const body = String(f.body || '').trim();
        if (!body && !ui.chatPhoto) break;
        const opts = { replyTo: ui.reply && ui.reply.id, photo: ui.chatPhoto };
        cloudDo(async () => { await Cloud.postChat(cloud.current, body, opts); return true; }).then(ok => {
          if (!ok) return;
          ui.chatDraft = ''; ui.reply = null; ui.chatPhoto = null; ui.loungeStick = true;
          const i = document.getElementById('lounge-body'); if (i) i.value = '';
          refreshLeague();
        });
        break;
      }
      case 'bet': {
        const deadline = ui.deadlinePick === 'custom' ? new Date(f.deadline).getTime() : quickDeadline(ui.deadlinePick);
        const measure = f.measureKind === 'binary' || !f.measureAmount ? { kind: 'binary' } : { kind: f.measureKind, amount: Number(f.measureAmount), unit: f.measureUnit || undefined };
        const bet = tryRun(() => Core.placeBet(state, { title: f.title, why: f.why, stake: Number(f.stake), deadline, proofTier: Number(f.proofTier), destination: f.destination || Content.DESTINATIONS[0], measure }, t));
        if (bet) { clearPrefill(); toast(`${fmtCredits(bet.stake)} credits on "${bet.title}". Prove it by ${fmtWhen(bet.deadline)}.`); ui.betFilter = 'active'; setTab('today'); }
        break;
      }
      case 'proof': {
        const kind = form.dataset.kind, id = form.dataset.id;
        const target = kind === 'prove-bet' ? Core.betById(state, id) : Core.redemptionById(state, id);
        const needsPhoto = target.proofTier >= 1;
        const shot = ui.sheet && ui.sheet.shot;
        const cameraUnavailable = needsPhoto && !shot;
        const finish = (mediaKey) => {
          const proof = { kind: shot ? 'photo' : 'self', mediaKey, note: f.note, cameraUnavailable, shotAt: ui.sheet && ui.sheet.shotAt, done: f.done != null ? Number(f.done) : 1 };
          const res = tryRun(() => kind === 'prove-bet' ? Core.submitBetProof(state, id, proof, t) : Core.submitRedemptionProof(state, id, proof, t));
          if (!res) return;
          ui.sheet = null; Camera.stop();
          if (kind === 'prove-bet') { payout({ kicker: 'Proved it', amount: target.stake, sub: `Back in your wallet · ${target.title}` }); celebrate(); Sfx.win(); }
          else if (res.fraction >= 1) { payout({ kicker: 'Earned it back', amount: res.unlocked, sub: 'Out of the Vault and into your wallet.' }); celebrate(); Sfx.win(); }
          else if (res.fraction > 0) { toast(`Partial: ${fmtCredits(res.unlocked)} credits unlocked. One chance used.`, 'win'); Sfx.chip(); }
          else toast('Logged as a miss. One chance used. What got in the way?', 'lock');
          commit();
        };
        if (shot) { const key = Core.uid('media'); Storage.putMedia(key, shot).then(() => finish(key)).catch(() => finish(null)); }
        else finish(null);
        break;
      }
      case 'redeem': {
        const challenge = { title: f.title, measure: { kind: f.measureKind, amount: Number(f.measureAmount), unit: f.measureUnit }, deadline: new Date(f.deadline).getTime(), proofTier: Number(f.proofTier) };
        const r = tryRun(() => Core.createRedemption(state, form.dataset.id, challenge, t));
        if (r) { ui.sheet = null; Sfx.stake(); toast(`Challenge on. Harder by ${r.harderBy.join(', ')}. ${fmtWhen(r.deadline)}.`); commit(); }
        break;
      }
      case 'ob-name': ob.name = (f.name || '').trim().slice(0, 30); if (ob.name) { ob.step = 1; render(); } break;
      case 'cloud-signup':
        cloudDo(() => Cloud.signUp(f.name)).then(async p => {
          if (!p) return;
          if (!state.settings.name) { state.settings.name = p.name; Storage.save(state); }
          cloud.leagues = await Cloud.myLeagues().catch(() => []);
          toast(`Welcome, ${p.name}.`, 'win'); if (cloud.joinCode) loadPreview(); render();
        });
        break;
      case 'cloud-create':
        cloudDo(async () => {
          const habits = readHabits(f);
          if (!Cloud.profile()) await ensureSignedIn(f.you);
          return Cloud.createLeague({ name: f.name, tier: f.tier, weeks: Number(f.weeks), habits });
        }, 'Campaign created. Now invite your friends.').then(g => { if (g) { Sfx.stake(); openLeague(g.id); } });
        break;
      case 'cloud-invite':
        cloudDo(async () => {
          const habits = readHabits(f);
          if (!Cloud.profile()) await ensureSignedIn(f.you);
          return Cloud.joinLeague(cloud.joinCode, habits);
        }, "You're in.").then(id => {
          if (!id) return;
          cloud.joinCode = null; cloud.preview = null; cloud.leagues = null; cloud.summ = {}; Cloud.myLeagues().then(l => { cloud.leagues = l; }).catch(() => {}); Sfx.stake(); go('#/leagues/' + id);
        });
        break;
      case 'cloud-code': {
        // a pasted invite link works too: pull the code out of .../join/ABC123
        const raw = String(f.code || '').trim(), m = /join[\/=]([A-Za-z0-9]{4,8})/.exec(raw);
        const code = (m ? m[1] : raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
        const errEl = form.querySelector('.lgx-code-err'), input = form.querySelector('input[name="code"]');
        if (!errEl) { go('#/join/' + code); break; }   // the hero box keeps the old behaviour
        const fail = (msg) => { errEl.textContent = msg; form.classList.add('bad'); if (input) { input.value = code; input.focus(); } };
        form.classList.remove('bad'); errEl.textContent = '';
        if (code.length !== 6) { fail('Invite codes are 6 letters and numbers.'); break; }
        const btn = form.querySelector('button[type="submit"]'); if (btn) btn.disabled = true;
        Cloud.previewV2(code).then(p => { if (p) go('#/join/' + code); else fail('No campaign with that code.'); })
          .catch(() => fail("Couldn't check that code. Check your connection and try again."))
          .finally(() => { if (btn) btn.disabled = false; });
        break;
      }
      case 'cloud-chat': {
        const input = form.elements.body;
        cloudDo(() => Cloud.postChat(cloud.current, f.body)).then(() => { input.value = ''; refreshLeague(); });
        break;
      }
      case 'cloud-cons': {
        const bad = League.screenPunishment(f.text);
        if (bad) { toast('Rejected: ' + bad, 'lock'); break; }
        cloudDo(() => Cloud.voteConsequence(cloud.current, f.text.trim()), 'Proposed, and your vote is on it.').then(refreshLeague);
        break;
      }
      case 'cloud-suggest': {
        const bad = League.screenPunishment(f.text);
        if (bad) { toast('Rejected: ' + bad, 'lock'); break; }
        cloudDo(() => Cloud.suggest(cloud.current, f.text.trim(), f.tier), 'Suggested. The group votes now.').then(refreshLeague);
        break;
      }
      case 'cloud-proof': {
        const s2 = ui.sheet;
        if (s2.drop) {   // v3.52 Daily Drop
          if (s2.demo) { ui.sheet = null; Camera.stop(); posted({ kicker: 'Demo drop', line: 'Posted', sub: 'In a real campaign your friends would see it now' }); Sfx.win(); render(); break; }
          cloudDo(() => Cloud.postDrop(s2.league, s2.day, s2.ch && s2.ch.text, s2.shot), null, 'Couldn\'t post. Your photo is still here, tap Post to try again.').then(id => {
            if (!id) { render(); return; }
            ui.sheet = null; Camera.stop();
            const v3 = cloud.data && League.tableFromCloud(cloud.data, Cloud.today(cloud.data.league), me()), st = dropState(v3), late = st && now() > st.end ? Math.round((now() - st.end) / 60000) : 0;
            posted({ kicker: 'Drop posted', line: late ? `${late} min late` : 'On time', sub: 'Your campaign can see it now' }); Sfx.win(); refreshLeague();
          });
          break;
        }
        if (s2.demo) {   // v3.41: the demo runs the whole flow, nothing is sent
          ui.sheet = null; Camera.stop(); posted({ kicker: 'Demo proof', line: 'Looks good', sub: `${s2.title} · in a real campaign your friends would see it now` }); Sfx.win(); render(); break;
        }
        if (cloud.data && cloud.data.league && Cloud.today(cloud.data.league) !== s2.day) {
          ui.sheet = null; Camera.stop(); toast('A new day started. Here is today\'s list.', 'lock'); refreshLeague(); render(); break;
        }
        cloudDo(() => Cloud.postProof(s2.league, s2.habit, s2.day, chLabel(s2.ch), s2.shot), null, 'Couldn\'t post. Your photo is still here, tap Post to try again.').then(id => {
          if (!id) { render(); return; }
          ui.sheet = null; Camera.stop();
          const d = cloud.data, v3 = d && League.tableFromCloud(d, Cloud.today(d.league), me()), mm = v3 && v3.members.find(x => x.id === me());
          const doneN = v3 && mm ? new Set([...v3.provedToday(me(), s2.day), s2.habit]).size : 0, need = mm ? mm.habits.length : 0;
          posted({ kicker: 'Proof posted', line: need ? `${doneN} of ${need} done` : 'Done', sub: need && doneN >= need ? 'Day cleared. Your avatar levels up on perfect days.' : `${s2.title} · your friends can see it now`, next: !(need && doneN >= need) });
          Sfx.win(); celebrate(); refreshLeague(); avLoad(true);
        });
        render();
        break;
      }
      case 'league-create': {
        try {
          lg = League.create({ name: f.name, habits: [f.h1, f.h2], weeks: Number(f.weeks), tier: f.tier, you: state.settings.name || 'You' });
          saveLeague(); Sfx.stake(); toast('Season on. Prove your habits, then end the day.', 'win'); render(); window.scrollTo({ top: 0 });
        } catch (err) { toast(err.message); }
        break;
      }
      case 'lg-custom': {
        try { const r = League.addCustom(lg, f.text, f.tier, Math.random); saveLeague(); toast(r.reason, r.approved ? 'win' : 'lock'); if (r.approved) render(); }
        catch (err) { toast(err.message); }
        break;
      }
      case 'settings': state.settings.name = (f.name || '').trim(); stgLog('PROFILE_SAVED'); if (window.VaultLock) window.VaultLock.pulse('dial'); ui.noStagger = true; commit(); toast('Saved'); break;
    }
  });

  // ---------- boot ----------
  (function boot() {
    const t = now();
    const lastSeen = state.settings.lastSeenAt || 0;
    const awayEv = Core.tick(state, t) || [];
    ui.away = awayEv.filter(ev => ev.type === 'lost' || ev.type === 'locked').map(ev => ev.bet);   // v3.42: misses while the app was closed
    state.settings.lastSeenAt = t;
    state.settings.simple = true; // misses just cost credits (no vault / comebacks)
    Storage.save(state);
    applyRoute();
    window.addEventListener('scroll', () => document.body.classList.toggle('scrolled', window.scrollY > 40), { passive: true });
    playIntro(); // first visit and returning visits both open on the film
    // a new version never reloads the page while someone is taking a proof photo, writing or saving: it waits until they're done
    function safeReload() { if (ui.sheet || cloud.busy || (document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) setTimeout(safeReload, 2000); else location.reload(); }
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
        reg.update();
        // an open tab or the home-screen app never reloads on its own, so look for a new version
        // whenever it comes back to the front and every 10 minutes; a new one reloads the page (below)
        const check = () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); };
        document.addEventListener('visibilitychange', check);
        setInterval(check, 10 * 60 * 1000);
      }).catch(() => {});
      // when a new version takes over, reload once so the page shows it straight away
      let swReloaded = false;
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !swReloaded) { swReloaded = true; safeReload(); } });
    }
    // belt and braces: ask the server which version is live; if this page is older, wipe the saved copy and reload once
    (function freshCheck() {
      const mine = ((document.querySelector('script[src*="js/app.js"]') || {}).src || '').match(/v=([\d.]+)/);
      if (!mine || location.hostname === 'localhost') return;
      const run = () => fetch('./index.html?fresh=' + Date.now(), { cache: 'no-store' }).then(r => r.text()).then(html => {
        const live = (html.match(/js\/app\.js\?v=([\d.]+)/) || [])[1];
        if (!live || live === mine[1]) return;
        let tried = ''; try { tried = sessionStorage.getItem('vault.fresh') || ''; } catch (e) { /* ignore */ }
        if (tried === live) return;
        try { sessionStorage.setItem('vault.fresh', live); } catch (e) { /* ignore */ }
        Promise.all([
          'caches' in window ? caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))) : null,
          navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.update().catch(() => {})))) : null
        ]).finally(() => safeReload());
      }).catch(() => {});
      run();
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') run(); });
    })();
  })();
})();
