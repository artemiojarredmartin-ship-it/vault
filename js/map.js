/* Vault: the campaign map on My campaigns. Moving around it, the names, the trail, the arrows at its edges, the card.
 * Where things sit and how big they are: js/atlas.js. The ground itself: js/terrain.js. Sparks, trail light, dust: js/air.js.
 *
 * VaultMap.attach(el, { items, hub, others, rough })   after every render; el keeps its own contents (data-keep). null detaches
 *   items:   your campaigns, { id, name, href, state: live|lobby|done, k: score 0..1, slip, faded, line, ... } (mapItems in app.js)
 *   hub:     the Inner Circle, the sample campaign, same shape plus crew (Atlas.crew). Always there, never on your trail
 *   others:  other people's groups, same shape plus friends: [{ name, color, face }] you share, ties: [ids of where you
 *            know them from]. Blue land, between yours. Never on your trail
 *
 * The page always scrolls: one finger up or down is the page's, sideways is the map's, two fingers zoom and move freely. */
(function (root, make) { root.VaultMap = make(root); })(self, function (root) {
  'use strict';
  const A = root.VaultAtlas, doc = root.document, clamp = A.clamp;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches, PHONE = matchMedia('(max-width: 760px)');
  const OUT = 'cubic-bezier(.22,1,.36,1)';   // --ease in style.css
  const ZMAX = 2.4, ZMIN = 0.36, NAMES = 2.5, PAD = { x: 14, t: 20, b: 62 }, ROOM = { t: 46, b: 76 }, LOW = 16;   // px per unit under which names are one line; px from the edge a summit needs for its name, and to look at home; and from the bottom when its name is over it
  let M = null, spots = {};

  const make = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const svg = (d, w) => { const s = doc.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); const p = doc.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); if (w) p.setAttribute('fill', 'currentColor'); s.append(p); return s; };
  const button = (cls, label, icon) => { const b = make('button', cls); b.type = 'button'; b.setAttribute('aria-label', label); if (icon) b.append(svg(icon)); return b; };
  const FLAG = 'M6 21V3M6 4h11l-3 4 3 4H6';

  // ---------- the camera ----------
  const all = () => M.items.concat(M.hub, M.others);
  const find = (id) => all().find(i => i.id === id);
  const box = (l, pad) => { const b = A.bounds(l.map(i => ({ x: i.x, y: i.y, r: i.r1 + pad }))); return { ...b, x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, w: b.x1 - b.x0, h: b.y1 - b.y0 }; };
  // the view that has all of these in it, names too, and nearly all of The Inner Circle
  function show(l, most) {
    const b = A.bounds(l.map(i => ({ x: i.x, y: i.y - A.LIFT * i.h1, r: 0 }))), px = M.view.h / A.H * (1 + A.LEAN), tops = l.map(i => i.parts ? [i.y - i.r1 * 0.66, 0] : [i.y - A.LIFT * i.h1, ROOM.t]);
    const z = Math.min((M.view.w - 76) / Math.max(1, b.x1 - b.x0), ...tops.map(([y, t]) => (M.view.h - t - ROOM.b) / Math.max(1, b.y1 - y))) / px, u = px * Math.min(z, most);
    return { x: (b.x0 + b.x1) / 2, y: (Math.min(...tops.map(([y, t]) => y - t / u)) + b.y1 + ROOM.b / u) / 2, z };
  }
  const span = () => { const l = all(); return l.length ? box(l, 14) : { x: 0, y: 50, x0: -60, x1: 60, y0: 0, y1: A.H, w: 120, h: A.H }; };
  function held(c, slack) {
    const b = span(), z = clamp(c.z, minZoom(), ZMAX), u = A.unit({ z }, M.view), hw = M.view.w / 2 / u, hh = M.view.h / 2 / u, s = slack || 0;
    const fit = (v, lo, hi, half) => { const mid = (lo + hi) / 2, a = Math.min(mid, lo + half), z1 = Math.max(mid, hi - half); return clamp(v, a - s, z1 + s); };
    return { x: fit(c.x, b.x0, b.x1, hw), y: fit(c.y, b.y0, b.y1 + (ROOM.b - ROOM.t) / u, hh), z };
  }
  const minZoom = () => { const l = all(); return l.length ? clamp(show(l, 1).z, ZMIN, 1) : 1; };
  // where you start: the newest one that's running, and as many of its neighbors as fit with their names in full
  function home() {
    const own = M.items, it = own.filter(i => i.state === 'live').pop() || own[own.length - 1] || M.hub[0]; if (!it) return { x: 0, y: 50, z: 1 };
    const far = (i) => Math.hypot(i.x - it.x, i.y - it.y), rest = (own.length ? own.concat(M.hub) : M.others).filter(i => i !== it).sort((a, b) => far(a) - far(b)), least = clamp((NAMES + 0.02) * A.H / M.view.h, 0.4, 1), set = [it];
    for (const i of rest) if (show(set.concat(i), 1.1).z >= least) set.push(i);
    const c = show(set, 1.1); return { ...c, z: clamp(c.z, least, 1.1) };
  }
  // where the arrow button goes: the one you picked, or else your first campaign
  const mine = () => (M.sel && find(M.sel)) || M.items[0] || M.hub[0];
  // pulled past the edge it gives, less and less, and goes back when you let go
  function stretch(c) { const h = held(c, M.slack), give = (d) => d * 0.45 / (1 + Math.abs(d) / 26); return { x: h.x + give(c.x - h.x), y: h.y + give(c.y - h.y), z: h.z }; }
  function fly(to, slack, then) {
    const c = held(to, slack); M.vel = null; M.slack = slack || 0;
    if (reduced()) { M.cam = c; M.fly = null; wake(); return; }
    const far = Math.hypot((c.x - M.cam.x) * A.unit(M.cam, M.view), (c.y - M.cam.y) * A.unit(M.cam, M.view));
    M.fly = { a: { ...M.cam }, b: c, t: 0, ms: clamp(420 + far * 0.55, 420, 1100), dip: clamp((far - 350) / 2600, 0, 0.3), then }; wake();
  }
  // the middle of what the card leaves free, and the view that puts a campaign there
  function middle() { const c = M.under, { w, h } = M.view, phone = PHONE.matches; return { x: (c && !phone ? clamp(c.x0, 260, w) : w) / 2, y: (40 + (c && phone ? clamp(c.y0, 170, h) : h - 26)) / 2 }; }
  function frame(it) {
    const z = it.parts ? clamp(M.cam.z, 0.74, 1.05) : clamp(M.cam.z, 0.95, 1.5), u = A.unit({ z }, M.view), k = 1 + A.LEAN * it.h1, s = middle();
    return { x: it.x - (s.x - M.view.w / 2) / u / k, y: it.y - ((s.y - M.view.h / 2) / u + A.LIFT * it.h1) / k, z };
  }
  const goTo = (it, then) => { const c = frame(it), h = held(c); fly(c, Math.max(34, Math.abs(c.x - h.x), Math.abs(c.y - h.y)), then); };   // past the edge of the map if it has to
  function zoomAt(f, sx, sy) {
    const g = A.ground(sx, sy, M.cam, M.view), z = clamp(M.cam.z * f, minZoom(), ZMAX), u = A.unit({ z }, M.view);
    return { x: g.x - (sx - M.view.w / 2) / u, y: g.y - (sy - M.view.h / 2) / u, z };
  }

  // ---------- what moves by itself ----------
  // A running campaign sends a wave of light down its slopes. The more of the group has proved today, the brighter and the
  // more often. Finished and waiting ones lie still. One light walks your trail, oldest to newest, and wakes what it reaches.
  const lively = () => M.t.gl && !reduced();
  function pulse(w, power) { w.wave = 0; w.str = power; w.power = power; }
  function wakeLand(i, power) { pulse(i.parts ? i.parts[0] : i, power); if (i.parts) i.parts.slice(1).forEach((p, n) => { p.power = 0; p.beat = 0.25 + n * 0.09; }); }   // the middle first, then round the ring of players
  function ring(x, y, k) { if (lively()) { M.rings.push({ x, y, r: 0, k, k0: k, t: 0 }); if (M.rings.length > 3) M.rings.shift(); wake(); } }
  function live(dt) {
    for (const i of all()) {
      if (i.wait > 0) continue; const on = i.state === 'live', b = i.buzz || 0;
      (i.parts || [i]).forEach((w, n) => {
        if (w.power > 0) { w.wave += dt / (i.parts && n !== 1 ? 1.4 : 2.1); w.power = w.str * clamp((1.12 - w.wave) / 0.45, 0, 1); }
        else if (on) { w.beat = (w.beat == null ? 0.6 + 2 * A.hash(i.id, 90 + n) : w.beat) - dt; if (w.beat <= 0) { pulse(w, i.slip1 > 0.34 ? 0.22 : 0.35 + 0.6 * b); w.beat = i.parts ? (n ? 2.2 + 3 * A.hash(i.id, 70 + n) : 1.1) : 6.5 - 4.5 * b; } }
      });
    }
    M.rings = M.rings.filter(r => { r.t += dt / 1.05; r.r = 2 + 46 * (1 - (1 - r.t) * (1 - r.t)); r.k = r.k0 * Math.pow(Math.max(0, 1 - r.t), 1.3); return r.t < 1; });
    const h = M.hand;
    if (h.on || h.k > 0.004) { const g = A.ground(h.sx, h.sy, M.cam, M.view), q = h.k < 0.02 ? 1 : 1 - Math.exp(-dt * 16); h.x += (g.x - h.x) * q; h.y += (g.y - h.y) * q; h.k += ((h.on ? 1 : 0) - h.k) * (1 - Math.exp(-dt * (h.on ? 9 : 4))); } else h.k = 0;
    M.tail = M.tail.filter(t => (t.k -= dt / 0.75) > 0); const end = M.tail[M.tail.length - 1], step = 20 / A.unit(M.cam, M.view);
    if (h.on && h.k > 0.2 && (!end || Math.hypot(h.x - end.x, h.y - end.y) > step)) { M.tail.push({ x: h.x, y: h.y, k: 1 }); if (M.tail.length > 10) M.tail.shift(); }
    // the light on the trail: at most the last six legs, so it's never away for long
    M.walk = null; const n = M.segs.length; if (!n || M.items.some(i => !i.born)) return;
    const len = Math.min(n, 6), from = n - len, s = (M.time % (len * 1.7 + 3)) / 1.7, at = Math.floor(s);
    if (at !== M.leg) { M.leg = at; const i = at > 0 && at <= len && M.items[from + at]; if (i && i.state === 'live') pulse(i, 0.8); }
    M.walk = []; for (let k = 0; k < 9; k++) {
      const v = s - k * 0.04; if (v < 0 || v > len) continue;
      const j = Math.min(len - 1, Math.floor(v)), t = v - j, e = t * t * (3 - 2 * t), [a, m, b] = M.segs[from + j], w = 1 - e;
      M.walk.push({ x: w * w * a.x + 2 * w * e * m.x + e * e * b.x, y: w * w * a.y + 2 * w * e * m.y + e * e * b.y, a: 1 });
    }
  }

  // ---------- drawing ----------
  function wake() { if (M) { M.dirty = true; if (!M.raf && M.seen && !doc.hidden) M.raf = requestAnimationFrame(tick); } }
  function tick(now) {
    if (!M) return; M.raf = 0;
    if (!M.el.isConnected) { detach(); return; }
    const dt = Math.min(0.05, (now - (M.last || now)) / 1000); M.last = now;
    let busy = false;
    if (M.fly) {
      const f = M.fly; f.t = Math.min(1, f.t + dt * 1000 / f.ms); const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - Math.pow(-2 * f.t + 2, 3) / 2;
      M.cam = { x: f.a.x + (f.b.x - f.a.x) * e, y: f.a.y + (f.b.y - f.a.y) * e, z: (f.a.z + (f.b.z - f.a.z) * e) * (1 - f.dip * Math.sin(Math.PI * e)) };
      if (f.t >= 1) { M.cam = f.b; M.fly = null; if (f.then) f.then(); } busy = true;
    } else if (M.vel) {
      const v = M.vel, q = Math.exp(-dt * 4.2); M.cam = held({ x: M.cam.x + v.x * dt, y: M.cam.y + v.y * dt, z: M.cam.z }, M.slack); v.x *= q; v.y *= q;
      if (Math.hypot(v.x, v.y) < 1.5) M.vel = null; busy = true;
    }
    for (const i of all()) {   // land grows into its size, one after the other when you arrive
      if (i.wait > 0) { i.wait -= dt; busy = true; continue; }
      const ease = reduced() ? 1 : 1 - Math.exp(-dt * 3.4); let moved = false;
      for (const [a, b] of [['r', 'r1'], ['h', 'h1'], ['slip', 'slip1'], ['chosen', 'chosen1'], ['near', 'near1']]) { const d = i[b] - i[a]; if (Math.abs(d) > 0.002) { i[a] += d * (a === 'chosen' || a === 'near' ? Math.min(1, ease * 3) : ease); moved = true; } else i[a] = i[b]; }
      if (moved) busy = true; if (i.h > i.h1 * 0.97) i.born = true;
    }
    if (M.t.gl) {
      if (!reduced()) { M.time += dt; live(dt); }
      const quick = busy || M.dirty || M.rings.length || M.tail.length || (M.hand.k > 0 && now - M.used < 900);                              // answering a hand: every frame. By itself: 30 a second, 12 once nobody has touched it for a while
      if (quick || now - M.drawn > (now - M.used > 60000 ? 80 : 30)) { M.drawn = now; paint(busy || M.dirty); }
      if (busy || !reduced()) { M.dirty = busy; M.raf = requestAnimationFrame(tick); } else M.dirty = false;
    } else {
      if (M.air) { M.air.dispose(); M.air = null; }
      place();                                                                                    // no WebGL: names follow at once, the ground is redrawn when things come to rest
      clearTimeout(M.rest); M.rest = setTimeout(() => { if (M) paint(); }, busy ? 90 : 0);
      M.dirty = false; if (busy) M.raf = requestAnimationFrame(tick);
    }
  }
  function paint(moved) {
    const { cam, view } = M, u = A.unit(cam, view), wide = view.w / 2 / u + 12, tall = view.h / 2 / u + 16;
    const near = all().filter(i => Math.abs(i.x - cam.x) < wide + i.r * 1.3 && Math.abs(i.y - cam.y) < tall + i.r * 1.3).sort((a, b) => !!a.foreign - !!b.foreign);   // yours first, in case there's ever more land than the ground can take
    const land = [], dpr = Math.min(2, root.devicePixelRatio || 1), one = (i, w, o) => ({ x: i.x, y: i.y, r: i.r, h: i.h, seed: i.seed, slip: i.slip, faded: i.faded, foreign: i.foreign, chosen: i.chosen, heat: i.heat, near: i.near, ...(M.t.gl ? { wave: w.wave, power: w.power } : {}), ...o });
    for (const i of near) if (i.parts) { const s = i.r / i.r1; for (const p of i.parts) land.push(one(i, p, { x: i.x + p.x * s, y: i.y + p.y * s, r: p.r * s, h: i.h * p.h, seed: p.seed, ...(p === i.parts[1] ? {} : { chosen: 0, near: 0 }) })); } else land.push(one(i, i));
    M.t.draw({ cam, view, dpr, time: 14 + M.time, rough: M.rough, land, rings: M.rings, cursor: M.hand, tail: M.tail, sun: Math.PI / 4 + (lively() ? 0.45 * Math.sin(M.time * 0.12) : 0), cloud: 0.8 });
    M.shown = { x: cam.x, y: cam.y, z: cam.z }; if (moved !== false) place();
    if (M.air && lively()) M.air.draw({ cam, view, dpr, time: M.time, land: near.filter(i => i.sparks && !(i.wait > 0)), walk: M.walk });
  }

  // names, trail and arrows sit on top as real text, moved to where the ground is. kept: the sides that had to have an arrow the last time round, and how wide
  function place(kept, round) {
    let wider = false; const { cam, view } = M, off = { left: [], right: [], up: [], down: [] }, taken = [];
    const list = all().map(i => ({ i, q: A.project(i, i.h, cam, view) }));
    const small = A.unit(cam, view) < NAMES;   // too close together for two lines each
    if (small !== M.small) { M.small = small; M.el.classList.toggle('cm-small', small); }
    const c = M.t.gl ? null : M.el.querySelector('.cm-canvas'); if (c && M.shown) { const u = A.unit(cam, view); c.style.transform = `translate(${((M.shown.x - cam.x) * u).toFixed(1)}px, ${((M.shown.y - cam.y) * u).toFixed(1)}px) scale(${(cam.z / M.shown.z).toFixed(4)})`; }
    if (M.under) taken.push(M.under);   // no name half under the open card
    list.sort((a, b) => b.i.chosen1 - a.i.chosen1 || (b.i.k || 0) - (a.i.k || 0));
    // names keep off the buttons: the ones top right, and the arrows this view needs. One that would land there counts as off that way
    const gone = kept || new Map(list.map(({ q }) => A.offside(q, view, { ...PAD, b: LOW })).filter(Boolean).map(s => [s, M.edge[s].w])), room = (side) => gone.get(side) || 0, keep = [{ side: 'up', x0: view.w - 146, x1: view.w, y0: 0, y1: 58 }], low = view.h - 56, arrow = (side, x0, y0) => { if (gone.has(side) && !(M.sel && (side === 'right' || side === 'down'))) keep.push({ side, x0, x1: x0 + room(side), y0, y1: y0 + 46 }); };
    arrow('up', 9, 9); arrow('left', 9, low); arrow('right', view.w - 9 - room('right'), low); arrow('down', (view.w - room('down')) / 2, low);
    for (const { i, q } of list) {
      const h = small ? i.box.h0 : i.box.h, w = small ? i.box.w0 : i.box.w, x = clamp(q.x, w / 2 + 6, view.w - w / 2 - 6), gap = i.state === 'done' ? 26 : 14;
      // a name goes under its summit, or over it when there's no room under. One that's over stays there till there's a bit more room than it needs
      const spot = (up) => {
        const box = { x0: x - w / 2, x1: x + w / 2, y0: up ? q.y - gap - h : q.y - 6, y1: up ? q.y + 6 : q.y + 14 + h }, on = (t) => box.x0 < t.x1 + 4 && box.x1 > t.x0 - 4 && box.y0 < t.y1 + 2 && box.y1 > t.y0 - 2;
        const side = A.offside(q, view, up ? { x: PAD.x, t: gap + h + 6, b: LOW } : { ...PAD, b: PAD.b + (i.up ? 14 : 0) }) || (!i.chosen1 && (keep.find(on) || {}).side) || null; return { up, box, side, hit: !side && !i.chosen1 && taken.some(on) };
      };
      let s = spot(false); if (s.side || s.hit) { const o = spot(true); if (!o.side && !o.hit) s = o; } const { side, hit, up } = s;
      if (side) off[side].push({ i, q }); else if (!hit) taken.push(s.box);
      i.at = { side, hit, up, x: q.x, y: q.y };
      const cls = 'cm-pin s-' + i.state + (i.foreign ? ' other' : i.sample ? ' sample' : '') + (i.due ? ' due' : '') + (i.born || i.h > i.h1 * 0.4 ? '' : ' new') + (side ? ' off' : '') + (hit ? ' min' : '') + (up ? ' up' : '') + (i.chosen1 ? ' on' : '') + (i.slip1 > 0.34 ? ' slip' : '') + (i.faded ? ' old' : '');
      if (cls !== i.cls) { i.cls = cls; i.pin.className = cls; }
      i.pin.style.transform = `translate(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px)`; i.tag.style.transform = `translateX(calc(-50% + ${(x - q.x).toFixed(1)}px))`;
    }
    const pts = M.items.map(i => A.project(i, i.h, cam, view)); let d = ''; M.segs = [];
    M.items.forEach((i, n) => {
      if (!n) return;
      const mid = A.project(i.bend, 0, cam, view);
      let m = mid, b = pts[n]; const p = pts[n - 1], t = i.born ? 1 : clamp(i.h / i.h1 * 1.15, 0, 1), mix = (q, r) => ({ x: q.x + (r.x - q.x) * t, y: q.y + (r.y - q.y) * t });
      M.segs.push([p, mid, b]);
      if (t < 1) { m = mix(p, mid); b = mix(m, mix(mid, pts[n])); }   // the trail reaches a mountain as it comes up
      d += `M${p.x.toFixed(1)} ${p.y.toFixed(1)}Q${m.x.toFixed(1)} ${m.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
    });
    M.trail.setAttribute('d', d); ties(); needle();
    // on a phone there isn't room for names in two of the arrows along the bottom: then they only count
    const need = Object.keys(off).filter(s => off[s].length), tight = view.w < 560 && need.filter(s => s === 'left' || (s !== 'up' && !M.sel)).length > 1;
    for (const side in off) {
      const far = ({ i, q }) => Math.hypot(q.x - view.w / 2, q.y - view.h / 2) + (i.foreign ? 1e5 : 0), b = M.edge[side], l = off[side].sort((p, q) => far(p) - far(q)), near = l[0];   // yours are named first
      const count = l.length > 1 || (tight && side !== 'up'), sig = near ? near.i.id + '|' + l.length + count : ''; if (b.sig === sig) continue; b.sig = sig; b.hidden = !near; if (!near) continue;
      b.dataset.to = near.i.id; b.lastChild.textContent = count ? String(l.length) : near.i.name;
      b.setAttribute('aria-label', l.length > 1 ? `${l.length} more campaigns this way. Go to ${near.i.name}` : `Go to ${near.i.name}`); const w = b.offsetWidth || b.w; if (w !== b.w) { b.w = w; wider = true; }
    }
    if ((round || 0) < 2 && (wider || need.some(s => !gone.has(s)))) place(new Map([...new Set([...gone.keys(), ...need])].map(s => [s, Math.max(room(s), M.edge[s].w)])), (round || 0) + 1);   // an arrow took more room than we left for it, or we hadn't left any
    if (!round) for (const { i } of list) if (i.at.up !== !!i.up) { i.up = i.at.up; if (!i.at.side && !i.at.hit) i.tag.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: OUT }); }   // a name that changes sides fades in there
  }

  // lines through the air from the group you point at or pick to where you know its people from
  function ties() {
    const of = (i) => i && i.ties && i.ties.length ? i : null, a = of(M.near) || of(find(M.sel)), to = a ? a.ties.map(find).filter(Boolean) : [], sig = to.length ? a.id : '';
    if (sig !== M.tied) {
      M.tied = sig; M.ties.replaceChildren(...to.map((t, n) => { const p = doc.createElementNS(M.ties.namespaceURI, 'path'); p.setAttribute('pathLength', 1);
        if (!reduced()) p.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 620, delay: n * 60, easing: OUT, fill: 'backwards' }); return p; }));
    }
    to.forEach((t, n) => { const p = A.project(a, a.h, M.cam, M.view), q = A.project(t, t.h, M.cam, M.view); M.ties.children[n].setAttribute('d', `M${p.x.toFixed(1)} ${p.y.toFixed(1)}Q${((p.x + q.x) / 2).toFixed(1)} ${((p.y + q.y) / 2 - 0.26 * Math.hypot(p.x - q.x, p.y - q.y)).toFixed(1)} ${q.x.toFixed(1)} ${q.y.toFixed(1)}`); });
  }
  // the arrow button points at the campaign it takes you to, and fills in when you're there
  function needle() {
    const it = mine(), b = M.back; b.hidden = !it; if (!it) return;
    const q = A.project(it, it.h, M.cam, M.view), s = middle(), dx = q.x - s.x, dy = q.y - s.y, here = Math.hypot(dx, dy) < Math.min(90, M.view.w * 0.16);
    b.firstChild.style.rotate = here ? '0deg' : `${(Math.atan2(dx, -dy) * 180 / Math.PI).toFixed(1)}deg`; b.classList.toggle('here', here);
    if (b.dataset.to !== it.id) { b.dataset.to = it.id; b.title = 'Back to ' + it.name; b.setAttribute('aria-label', b.title); }
  }

  // ---------- the card ----------
  function choose(id, how) {
    const it = id && find(id); all().forEach(i => { i.chosen1 = i === it ? 1 : 0; i.pin.setAttribute('aria-pressed', i === it); i.pin.classList.toggle('on', i === it); i.cls = i.pin.className; });   // now, with the card, not at the next frame
    const was = M.sel; M.sel = it ? it.id : null; M.el.classList.toggle('has-card', !!it);
    if (!it) { const w = was && find(was); shut(how === 'tap'); M.under = null; if (how === 'key' && w) w.pin.focus({ preventScroll: true }); if (M.slack) fly(M.cam); wake(); return; }
    if (M.bye) { M.bye.cancel(); M.bye = null; }
    fill(it); const fresh = M.card.hidden; M.card.hidden = false; M.card.inert = false;
    cover();
    if (how === 'tap' && !reduced()) {
      if (fresh) M.card.animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: OUT });
      [...M.card.children].filter(e => !e.matches('.cm-x')).forEach((e, n) => e.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 40 + n * 35, easing: OUT, fill: 'backwards' }));
      const f = M.card.querySelector('.cm-bar i'); if (f) f.animate([{ transform: 'scaleX(0)' }, { transform: 'none' }], { duration: 600, delay: 120, easing: OUT, fill: 'backwards' });
      if (lively()) { ring(it.x, it.y, 0.9); wakeLand(it, 1); if (M.air && it.state !== 'lobby') M.air.burst(it, 10 + Math.round(16 * (it.buzz || 0))); }
    }
    if (how) goTo(it);
    if (how === 'key') { const f = M.card.querySelector('.cm-go'); if (f) f.focus({ preventScroll: true }); }
    wake();
  }
  // the part of the map the open card is on
  function cover() { const r = M.card.getBoundingClientRect(), o = M.el.getBoundingClientRect(); M.under = { x0: r.left - o.left, x1: r.right - o.left, y0: r.top - o.top, y1: r.bottom - o.top }; }
  // closed by hand it goes back down the way it came; from the keyboard it's just gone
  function shut(slow) {
    if (M.card.hidden || M.bye) return; M.card.inert = true;
    if (!slow || reduced()) { M.card.hidden = true; return; }
    const m = M, a = M.bye = M.card.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(10px)' }], { duration: 170, easing: OUT, fill: 'forwards' });
    a.onfinish = () => { m.card.hidden = true; a.cancel(); m.bye = null; };
  }
  function fill(it) {
    const c = M.card; c.textContent = ''; c.setAttribute('aria-label', it.name);
    const x = button('cm-x', 'Close', 'M6 6l12 12M18 6 6 18'); x.addEventListener('click', (e) => choose(null, e.detail ? 'tap' : 'key'));
    c.append(make('p', 'cm-kick', it.kick), x, make('h2', '', it.name));
    if (it.of) { const bar = make('div', 'cm-bar'); bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-valuemin', 0); bar.setAttribute('aria-valuemax', it.of); bar.setAttribute('aria-valuenow', it.at1); bar.setAttribute('aria-label', 'Days'); const f = make('i'); f.style.width = (100 * it.at1 / it.of).toFixed(1) + '%'; bar.append(f); c.append(bar); }
    const dl = make('dl'); it.stats.forEach(([k, v]) => { const d = make('div'); d.append(make('dt', '', k), make('dd', '', v)); dl.append(d); }); c.append(dl);
    if (it.foreign) {   // who you know in there
      const k = make('div', 'cm-know'), n = it.friends.map(f => f.name), who = n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0];
      it.friends.forEach(f => { const m = make('span', 'gava gx'); m.style.setProperty('--ava', f.color); m.innerHTML = f.face; k.append(m); });   // face: our own drawing, no one's text
      k.append(make('p', '', n.length ? `You know ${who}` : 'No mutual friends in this one')); c.append(k);
    }
    if (it.next) { const p = make('p', 'cm-next'); p.append(make('b', '', it.nextLabel || 'Next'), ' ' + it.next); c.append(p); }
    if (it.warn) c.append(make('p', 'cm-warn', it.warn));
    const row = make('div', 'cm-row'), go = make('a', 'cm-go', it.foreign ? 'See what they’re up to' : it.sample ? 'Look inside' : 'Open campaign'); go.href = it.href; row.append(go);
    if (it.leave) { const b = make('button', 'cm-leave', 'Leave'); b.type = 'button'; Object.assign(b.dataset, { action: 'lobby-leave', id: it.id, host: it.leave.host ? '1' : '', n: it.leave.n || '' }); b.setAttribute('aria-label', 'Leave ' + it.name); row.append(b); }
    c.append(row);
  }

  // ---------- hands ----------
  const visit = (it) => fly({ x: it.x, y: it.y - A.LIFT * it.h1 * 0.5, z: clamp(M.cam.z, 0.85, 1.4) }, 0, () => { ring(it.x, it.y, 0.7); wakeLand(it, 0.9); });
  function hitAt(sx, sy) {
    let best = null, at = 1; const u = A.unit(M.cam, M.view);
    for (const i of all()) { const q = A.project(i, i.h * 0.4, M.cam, M.view), d = Math.hypot(sx - q.x, sy - q.y) / Math.max(24, i.r * u * (1 + A.LEAN * 0.4)); if (d < at) { at = d; best = i; } }
    return best;
  }
  function listen(el) {
    const sig = { signal: M.off.signal }, own = (t) => t.closest && t.closest('.cm-card, .cm-ctl, .cm-edge'), at = (e) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    let drag = null, pinch = null, swallow = false;
    const stop = () => { M.fly = null; M.vel = null; };
    const touch = (q, on) => { M.used = performance.now(); if (!lively()) return; Object.assign(M.hand, { sx: q.x, sy: q.y, on }); wake(); };
    const near = (it) => { if (M.near === it) return; M.near = it; all().forEach(i => { i.near1 = i === it ? 1 : 0; }); if (it && lively() && !(it.parts ? it.parts[0] : it).power) wakeLand(it, 0.55); wake(); };
    el.addEventListener('pointerdown', (e) => {
      swallow = false; if (own(e.target) || e.button || !e.isPrimary) return;
      const q = at(e); drag = { id: e.pointerId, x: q.x, y: q.y, on: false, t: e.timeStamp, vx: 0, vy: 0 }; touch(q, true); near(hitAt(q.x, q.y));
    }, sig);
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse' && !drag) { const q = at(e), o = own(e.target); touch(q, !o); near(o ? null : hitAt(q.x, q.y)); return; }
      if (!drag || e.pointerId !== drag.id || pinch) return;
      const q = at(e), dx = q.x - drag.x, dy = q.y - drag.y;
      if (!drag.on) { if (Math.hypot(dx, dy) < 6 || (e.pointerType !== 'mouse' && Math.abs(dy) > Math.abs(dx))) return; drag.on = true; stop(); near(null); drag.cam = { ...M.cam }; try { el.setPointerCapture(e.pointerId); } catch (x) { /* already gone */ } el.classList.add('drag'); }
      const u = A.unit(M.cam, M.view), ms = Math.max(8, e.timeStamp - drag.t);
      drag.cam.x -= dx / u; drag.cam.y -= dy / u; M.cam = stretch(drag.cam); touch(q, true);
      drag.vx = drag.vx * 0.6 - dx / u / ms * 400; drag.vy = drag.vy * 0.6 - dy / u / ms * 400; Object.assign(drag, { x: q.x, y: q.y, t: e.timeStamp }); wake();
    }, sig);
    const up = (e) => {
      if (!drag || e.pointerId !== drag.id) return; const d = drag; drag = null; el.classList.remove('drag'); if (e.pointerType !== 'mouse') { M.hand.on = false; near(null); } wake(); if (!d.on) return;
      swallow = true; setTimeout(() => { swallow = false; }, 60);
      const h = held(M.cam, M.slack); if (Math.hypot(h.x - M.cam.x, h.y - M.cam.y) > 0.3) { fly(M.cam, M.slack); return; }
      if (e.type === 'pointerup' && !reduced() && e.timeStamp - d.t < 60 && Math.hypot(d.vx, d.vy) > 12) { M.vel = { x: clamp(d.vx, -260, 260), y: clamp(d.vy, -260, 260) }; wake(); }
    };
    el.addEventListener('pointerleave', () => { if (!drag) { M.hand.on = false; near(null); wake(); } }, sig);
    el.addEventListener('pointerup', up, sig); el.addEventListener('pointercancel', up, sig);
    el.addEventListener('click', (e) => {
      if (swallow) { e.preventDefault(); e.stopPropagation(); swallow = false; return; }
      const edge = e.target.closest('.cm-edge'); if (edge) { const it = find(edge.dataset.to); if (it) { choose(null); visit(it); } return; }
      if (own(e.target)) return;
      const pin = e.target.closest('.cm-pin'), q = at(e), it = pin ? find(pin.dataset.id) : hitAt(q.x, q.y);
      if (it) choose(it.id, e.detail || !pin ? 'tap' : 'key'); else { const g = A.ground(q.x, q.y, M.cam, M.view); ring(g.x, g.y, 0.8); if (M.sel) choose(null, 'tap'); }
    }, { ...sig, capture: true });
    el.addEventListener('dblclick', (e) => { if (own(e.target) || e.target.closest('.cm-pin')) return; const q = at(e); if (!hitAt(q.x, q.y)) fly(zoomAt(1.5, q.x, q.y), M.slack); }, sig);
    // two fingers: zoom and move, both ways. touch-action keeps one finger up and down for the page
    const two = (e) => { const r = el.getBoundingClientRect(), [a, b] = e.touches; return { x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1 }; };
    el.addEventListener('touchstart', (e) => { if (e.touches.length === 2 && !own(e.target)) { stop(); drag = null; M.hand.on = false; near(null); pinch = two(e); if (e.cancelable) e.preventDefault(); } }, { ...sig, passive: false });
    el.addEventListener('touchmove', (e) => {
      if (!pinch || e.touches.length !== 2) return; if (e.cancelable) e.preventDefault();
      const n = two(e), c = zoomAt(n.d / pinch.d, pinch.x, pinch.y), u = A.unit(c, M.view); M.cam = held({ x: c.x - (n.x - pinch.x) / u, y: c.y - (n.y - pinch.y) / u, z: c.z }, M.slack); pinch = n; wake();
    }, { ...sig, passive: false });
    const lift = (e) => { if (pinch && e.touches.length < 2) { pinch = null; swallow = true; setTimeout(() => { swallow = false; }, 60); } };
    el.addEventListener('touchend', lift, sig); el.addEventListener('touchcancel', lift, sig);
    el.addEventListener('gesturestart', (e) => e.preventDefault(), sig);
    // a trackpad: pinch zooms, sideways moves, up and down is the page's
    el.addEventListener('wheel', (e) => {
      if (own(e.target) && !e.ctrlKey) return; const q = at(e);
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); stop(); M.cam = held(zoomAt(Math.exp(-e.deltaY * 0.01), q.x, q.y), M.slack); wake(); }
      else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); stop(); M.cam = held({ ...M.cam, x: M.cam.x + e.deltaX / A.unit(M.cam, M.view) }, M.slack); wake(); }
    }, { ...sig, passive: false });
    M.pins.addEventListener('focusin', (e) => { const it = find(e.target.dataset.id); if (it && !drag && e.target.matches(':focus-visible') && it.at && (it.at.side || it.at.hit)) goTo(it); }, sig);
    el.addEventListener('keydown', (e) => {
      const pin = e.target.closest('.cm-pin'), n = pin && { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (e.key === 'Escape' && M.sel) { e.stopPropagation(); choose(null, 'key'); return; }
      if (!n) return; e.preventDefault(); const l = all(), i = l.indexOf(find(pin.dataset.id)) + n; if (l[i]) l[i].pin.focus({ preventScroll: true });
    }, sig);
    doc.addEventListener('visibilitychange', () => { if (M) { M.last = 0; wake(); } }, sig);
    root.addEventListener('resize', () => resize(), sig);
  }
  function resize() {
    if (!M) return; const w = M.el.clientWidth, h = M.el.clientHeight; if (!w || !h || (w === M.view.w && h === M.view.h)) return;
    const atHome = !M.sel && !M.moved; M.view = { w, h }; M.svg.setAttribute('viewBox', `0 0 ${w} ${h}`); measure(); if (M.sel) cover();
    M.cam = atHome ? held(home()) : held(M.cam, M.slack); wake();
  }
  function measure() { M.el.classList.remove('cm-small'); for (const i of all()) i.box = { w: i.tag.offsetWidth, h: i.tag.offsetHeight }; M.el.classList.add('cm-small'); for (const i of all()) { i.box.w0 = i.tag.offsetWidth; i.box.h0 = i.tag.offsetHeight; } M.el.classList.toggle('cm-small', !!M.small); }

  // ---------- setting up ----------
  function build(el) {
    el.textContent = '';
    const t = root.VaultTerrain.create(el); if (!t) return null;
    const air = t.gl && !reduced() ? root.VaultAir.create(el) : null;
    const NS = 'http://www.w3.org/2000/svg', s = doc.createElementNS(NS, 'svg'), p = doc.createElementNS(NS, 'path'); s.setAttribute('class', 'cm-trail'); s.setAttribute('aria-hidden', 'true'); const ties = doc.createElementNS(NS, 'g'); ties.setAttribute('class', 'cm-ties'); s.append(p, ties);
    const pins = make('div', 'cm-pins'), edge = {}, ctl = make('div', 'cm-ctl'), card = make('section', 'cm-card'); card.hidden = true;
    for (const [side, d] of [['left', 'M15 5l-7 7 7 7'], ['right', 'M9 5l7 7-7 7'], ['up', 'M5 15l7-7 7 7'], ['down', 'M5 9l7 7 7-7']]) { const b = edge[side] = button('cm-edge ' + side, '', d); b.hidden = true; b.w = 60; b.append(make('span')); }
    const plus = button('', 'Zoom in', 'M12 5v14M5 12h14'), minus = button('', 'Zoom out', 'M5 12h14'), back = button('cm-back', 'Back to your campaign', 'M12 3.5 18.5 20 12 16.2 5.5 20z');
    ctl.append(minus, plus, back); el.append(s, pins, ...Object.values(edge), ctl, card);
    M = { el, t, air, hub: [], rings: [], tail: [], segs: [], walk: null, leg: 0, near: null, hand: { sx: 0, sy: 0, x: 0, y: 0, k: 0, on: false }, used: performance.now(), svg: s, trail: p, ties, tied: '', back, pins, edge, card, off: new AbortController(), items: [], others: [], view: { w: el.clientWidth || 1, h: el.clientHeight || 1 }, cam: { x: 0, y: 50, z: 1 }, time: 0, drawn: 0, raf: 0, seen: true, rough: 0.34, slack: 0, sel: null };
    const mz = (f) => { M.moved = true; fly(zoomAt(f, M.view.w / 2, M.view.h / 2), M.slack); };
    plus.addEventListener('click', () => mz(1.45)); minus.addEventListener('click', () => mz(1 / 1.45)); back.addEventListener('click', () => { const it = mine(); if (!it) return; M.moved = true; if (M.sel) goTo(it, () => { ring(it.x, it.y, 0.7); wakeLand(it, 0.9); }); else visit(it); });
    s.setAttribute('viewBox', `0 0 ${M.view.w} ${M.view.h}`); listen(el);
    // nothing is drawn while the map is off the screen; scrolling past it puts the card away
    M.io = new IntersectionObserver((e) => { if (!M) return; M.seen = e[e.length - 1].isIntersecting; if (M.seen) { M.last = 0; wake(); return; } if (M.sel) choose(null); cancelAnimationFrame(M.raf); M.raf = 0; }); M.io.observe(el);
    if (doc.fonts) doc.fonts.ready.then(() => { if (M && M.el === el) { measure(); wake(); } });
    return M;
  }
  function pinFor(i) {
    const b = make('button'); b.type = 'button'; b.dataset.id = i.id; b.setAttribute('aria-pressed', 'false');
    const mark = make('i', 'cm-mark'); if (i.state === 'done') mark.append(svg(FLAG));
    const tag = make('span', 'cm-tag'); tag.append(make('b', '', i.name), make('small', '', i.line));
    b.append(mark, tag); b.setAttribute('aria-label', [i.name, i.line, i.say].filter(Boolean).join('. '));
    i.pin = b; i.tag = tag; i.cls = ''; return b;
  }
  function attach(el, o) {
    if (!el) { detach(); return; }
    const sig = JSON.stringify([o.items, o.hub, o.others, o.rough]);
    if (!M || M.el !== el) { detach(); if (!build(el)) return; } else if (M.sig === sig) { resize(); return; }
    M.sig = sig; M.rough = o.rough == null ? 0.34 : o.rough; M.view = { w: el.clientWidth || 1, h: el.clientHeight || 1 };
    const old = new Map(all().map(i => [i.id, i])), first = !old.size;
    const grow = (n) => { const w = old.get(n.id); return Object.assign(n, w ? { r: w.r, h: w.h, slip: w.slip, chosen: w.chosen, chosen1: w.chosen1 } : { r: n.r1 * 0.7, h: reduced() ? n.h1 : 0.01, slip: 0, chosen: 0, chosen1: 0 }, { near: 0, near1: 0, wave: 0, power: 0, heat: n.heat || 0, born: !!w && w.born }); };
    M.hub = o.hub ? [o.hub].map(n => { const l = A.hub(n.id, n.crew); return grow({ ...n, x: l.x, y: l.y, seed: l.seed, parts: l.parts, r1: l.r, h1: l.h, slip1: 0, faded: 0, sample: true }); }) : [];
    const there = new Map(A.spread(o.others || []).map(p => [p.id, p]));
    M.others = (o.others || []).map(n => { const p = there.get(n.id); return grow({ ...n, x: p.x, y: p.y, seed: p.seed, foreign: true, r1: Math.min(A.THEIRS, A.radius(n.k)), h1: A.height(n.k), slip1: 0, faded: 0 }); });
    const key = JSON.stringify([o.items.map(i => [i.id, i.joined_at, i.starts_on]), [...there.keys()], !!o.hub]);   // where things sit only changes when a campaign comes or goes
    if (spots.key !== key) spots = { key, at: new Map(A.layout(o.items, M.hub.map(i => ({ id: i.id, x: i.x, y: i.y, r: i.r1 })).concat([...there.values()])).map(p => [p.id, p])) };
    M.items = o.items.map(i => grow({ ...i, ...spots.at.get(i.id), r1: A.radius(i.k), h1: A.height(i.k), slip1: i.slip || 0, faded: i.faded ? 1 : 0 })).sort(A.byTime);
    const f = doc.activeElement, had = f && M.pins.contains(f) ? f.dataset.id : null;
    M.pins.replaceChildren(...all().map(pinFor)); measure();
    if (had) { const i = find(had); if (i) i.pin.focus({ preventScroll: true }); }
    if (first) { M.cam = held(home()); if (lively()) all().filter(i => !A.offside(A.project(i, 0, M.cam, M.view), M.view, { x: -40, t: -40, b: -40 })).sort((a, b) => a.x - b.x).forEach((i, n) => { i.wait = 0.05 + n * 0.09; }); } else M.cam = held(M.cam, M.slack);
    if (M.sel) { if (find(M.sel)) { const a = doc.activeElement, k = M.card.contains(a) && a.className; choose(M.sel); if (k) { const n = M.card.querySelector('.' + k.split(' ')[0]); if (n) n.focus({ preventScroll: true }); } } else choose(null); }
    wake();
  }
  function detach() { if (!M) return; cancelAnimationFrame(M.raf); clearTimeout(M.rest); M.off.abort(); M.io.disconnect(); if (M.air) M.air.dispose(); M.t.dispose(); M.el.textContent = ''; M = null; }
  return { attach, detach, clear: () => { if (M && M.sel) { choose(null, 'key'); return true; } return false; }, _M: () => M };
});
