/* Vault: the campaign map's rules. How a campaign becomes land, and where that land sits. Pure, no DOM: tests/atlas.test.js.
 * Drawing is js/terrain.js, moving around is js/map.js.
 *
 * World units: 100 is what fits top to bottom at zoom 1. The map runs further than that in every direction. */
(function (root, make) {
  const api = make();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.VaultAtlas = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const H = 100, R0 = 12, R1 = 27, P0 = 0.22, P1 = 1, GAP = 4, LINES = 11, CAP = 24, FULL = 120;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // a steady 0..1 number from text; salt gives several per campaign
  function hash(id, salt) {
    let h = 2166136261 ^ (salt || 0); const s = String(id);
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // ---------- what really happened: read from a loaded campaign (League.tableFromCloud) ----------
  // kept: days' worth of habits proved, today included (2 of 3 habits = 0.67). played: finished days.
  function standing(v, me) {
    const m = v.members.find(x => x.id === me), all = m ? m.habits.length : 0;
    const share = (d) => all ? v.provedToday(me, d).length / all : 0;
    const played = v.started ? (v.finished ? v.days : v.day) : 0, open = v.started && !v.finished;
    let past = 0; for (let d = 0; d < played; d++) past += share(d);
    const done = open ? v.provedToday(me, v.day).length : 0, cur = v.streak[me] ? v.streak[me].cur : 0;
    const tail = Math.min(3, played); let miss = 0; for (let d = played - tail; d < played; d++) miss += 1 - share(d);
    return {
      state: !v.started ? 'lobby' : v.finished ? 'done' : 'live', days: v.days, day: v.day, played, all, done,
      past, kept: past + (all ? done / all : 0),
      streak: cur + (open && all && done === all ? 1 : 0), best: v.streak[me] ? v.streak[me].best : 0,
      slip: open && tail ? miss / tail : 0   // share of the last 3 finished days that was missed
    };
  }

  // ---------- commitment score, 0..1 ----------
  //   steady = habits proved / habits due, finished days only (1 before the first day ends)
  //   raw    = kept x (0.6 + 0.4 x steady)  +  streak / 2  +  5 x (played / days) x steady
  //   score  = log2(1 + raw) / log2(1 + 120), held to 0..1
  // The log keeps a six-month campaign from dwarfing a four-week one.
  function score(s) {
    if (!s || !(s.played > 0 || s.kept > 0)) return 0;
    const steady = s.played ? clamp((s.past == null ? s.kept : s.past) / s.played, 0, 1) : 1;
    const raw = s.kept * (0.6 + 0.4 * steady) + (s.streak || 0) / 2 + 5 * clamp(s.played / Math.max(1, s.days), 0, 1) * steady;
    return clamp(Math.log2(1 + raw) / Math.log2(1 + FULL), 0, 1);
  }
  const radius = (k) => R0 + (R1 - R0) * k;
  const height = (k) => P0 + (P1 - P0) * k;
  const contours = (k) => height(k) * LINES;                  // lines from the shore to the peak
  const density = (k) => contours(k) / radius(k);             // lines per unit of distance

  // ---------- everyone in it, not just you ----------
  // heat 0..1: days' worth of habits the whole group has kept (120 = full), times the share of what was due that they kept.
  // buzz 0..1: share of the group's habits already proved today. Heat colors the land, buzz moves it.
  const CREW = 120;
  function crew(v) {
    const l = v.members.map(m => standing(v, m.id)), sum = (k) => l.reduce((a, s) => a + s[k], 0), over = l.length && l[0].state === 'done', open = l.length && l[0].state === 'live';
    const past = sum('past'), due = sum('played'), kept = sum('kept'), done = sum('done'), all = sum('all');
    return { n: l.length, kept, done: open ? done : 0, all: open ? all : 0, over: !!over, share: due ? clamp(past / due, 0, 1) : kept > 0 ? 1 : 0, scores: l.map(score) };
  }
  const heat = (c) => c ? clamp(Math.pow(c.kept / CREW, 0.8) * c.share, 0, 1) * (c.over ? 0.4 : 1) : 0;   // it cools once the campaign is over
  const buzz = (c) => c && c.all ? clamp(c.done / c.all, 0, 1) : 0;

  // The Inner Circle, the sample campaign, has a fixed place near the middle. One summit in
  // the middle on wide low ground, and one around it for each player, as high as that player's own score.
  const HUB = 38, HUB_AT = { x: -(HUB + R1 + GAP), y: 50 };
  function hub(id, c) {
    const n = Math.max(1, c.scores.length), turn = hash(id, 1) * Math.PI * 2;
    return { ...HUB_AT, r: HUB, h: 0.85 + 0.45 * heat(c), seed: Math.round(hash(id, 3) * 1000) / 10,
      parts: [{ x: 0, y: 0, r: 16, h: 0.76, seed: 11.3 }, { x: 0, y: 0, r: 37, h: 0.24, seed: 4.7 }].concat(c.scores.map((k, i) => {
        const a = turn + (i + 0.3 * (hash(id, 20 + i) - 0.5)) / n * Math.PI * 2, d = 20.5 + 1.5 * hash(id, 40 + i);
        return { x: Math.cos(a) * d, y: Math.sin(a) * d, r: 12.5, h: 0.24 + 0.46 * k, seed: Math.round(hash(id, 60 + i) * 1000) / 10 };
      })) };   // h of a part is a share of the whole; the first two add up to it
  }

  // ---------- where each one sits ----------
  // Anywhere on the map, and always in the same place. Every campaign throws darts at the ground around the middle, always
  // the same darts because they come from its id, and keeps the best of the first few that land clear of everyone else.
  // It books room for its full size, so growing never moves anything, and a new campaign never moves an old one.
  const MID = { x: 0, y: 50 }, WIDE = 2.3, FILL = 0.5;   // the middle of the map; the ground they land on: this much wider than tall, and this full
  const when = (g) => String(g.joined_at || g.starts_on || '9999');
  const byTime = (a, b) => when(a).localeCompare(when(b)) || String(a.id).localeCompare(String(b.id));
  const apart = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) - p.r - q.r;   // from shore to shore
  const tidy = (x) => Math.round(x * 100) / 100;
  // n: which throw. After many misses the ground gets wider, so there's always room in the end
  function dart(id, n, tall) { const a = hash(id, 200 + 2 * n) * Math.PI * 2, d = Math.sqrt(hash(id, 201 + 2 * n)) * tall * (1 + n / 90); return { x: tidy(MID.x + Math.cos(a) * d * WIDE), y: tidy(MID.y + Math.sin(a) * d) }; }
  function settle(id, r, tall, taken, room, cost, tries) {
    let best = null, low = Infinity;
    for (let n = 0, ok = 0; ok < tries; n++) { const p = { ...dart(id, n, tall), r }; if (taken.some(t => apart(p, t) < room)) continue; ok++; const c = cost(p); if (c < low) { low = c; best = p; } }
    return { id, ...best, seed: Math.round(hash(id, 3) * 1000) / 10 };
  }
  // the way from one campaign to the next: a bend that keeps off everyone else's land, or crosses as little of it as it can
  function trail(a, b, lands, id) {
    const s = hash(id, 7) > 0.5 ? 1 : -1, dx = b.x - a.x, dy = b.y - a.y, half = Math.hypot(dx, dy) * 0.51; let best = null;
    const near = lands.filter(l => l.id !== a.id && l.id !== b.id && Math.hypot(l.x - (a.x + b.x) / 2, l.y - (a.y + b.y) / 2) < half + l.r + 2);   // no bend below ever gets further out than that
    for (const k of [0.2, -0.2, 0.38, -0.38, 0.6, -0.6]) {
      const m = { x: tidy((a.x + b.x) / 2 - s * k * dy), y: tidy((a.y + b.y) / 2 + s * k * dx) }; let over = 0;
      for (const l of near) { let deep = 0;
        for (let t = 0.1; t < 0.95; t += 0.1) deep = Math.max(deep, 1 - Math.hypot((1 - t) * (1 - t) * a.x + 2 * t * (1 - t) * m.x + t * t * b.x - l.x, (1 - t) * (1 - t) * a.y + 2 * t * (1 - t) * m.y + t * t * b.y - l.y) / (l.r + 2)); over += deep; }
      if (!best || over < best.over - 0.02) best = { ...m, over };
    }
    return best;
  }
  // yours, oldest first. others: The Inner Circle and the other groups, which were there before you
  function layout(list, others) {
    const taken = (others || []).slice(), out = [], hub = { ...HUB_AT, r: HUB }; let area = taken.reduce((s, t) => s + (t.r + 2) ** 2, 0), way = null;
    for (const g of list.slice().sort(byTime)) {
      area += (R1 + 2) ** 2; const prev = out[out.length - 1];
      const p = settle(g.id, R1, Math.sqrt(area / FILL / WIDE), taken, GAP, (q) => {
        if (!prev) return Math.abs(apart(q, hub) - 12);                                    // the first one goes next to The Inner Circle, on any side
        const turn = way == null ? 0 : Math.cos(Math.atan2(q.y - prev.y, q.x - prev.x) - way);
        return 3 * trail(prev, q, taken, g.id).over + Math.max(0, Math.hypot(q.x - prev.x, q.y - prev.y) - 110) / 45 + 2 * Math.max(0, turn - 0.5);   // over someone's land, far away, straight on: all worse
      }, 16);
      if (prev) way = Math.atan2(p.y - prev.y, p.x - prev.x);
      taken.push(p); out.push(p);
    }
    return out.map((p, i) => ({ id: p.id, x: p.x, y: p.y, seed: p.seed, bend: i ? trail(out[i - 1], p, taken, p.id) : null }));
  }
  // other people's groups: each one lands as far from the rest as it can, and leaves the clearing where your first one goes
  const THEIRS = 25;
  function spread(list) {
    const taken = [{ ...HUB_AT, r: HUB }, { ...MID, r: R1 + 6 }], out = [];
    for (const g of list) { const p = settle(g.id, THEIRS, 74, taken, 12, (q) => -Math.min(...taken.map(t => apart(q, t))), 10); taken.push(p); out.push(p); }
    return out;
  }
  // people in someone else's group who are in one of yours too. mine: [{ id, members: [{ id }] }]
  const mutual = (members, mine) => members.map(p => ({ ...p, from: mine.filter(g => g.members.some(m => m.id === p.id)).map(g => g.id) })).filter(p => p.from.length);

  // the map draws this many; running and waiting ones first, then the newest. The list always has them all
  function shown(list, cap) {
    cap = cap || CAP; if (list.length <= cap) return list.slice();
    const rank = (g) => g.over ? 1 : 0;
    return list.slice().sort((a, b) => rank(a) - rank(b) || byTime(b, a)).slice(0, cap);
  }
  // the box round some land, shore included
  const bounds = (l) => ({ x0: Math.min(...l.map(p => p.x - p.r)), x1: Math.max(...l.map(p => p.x + p.r)), y0: Math.min(...l.map(p => p.y - p.r)), y1: Math.max(...l.map(p => p.y + p.r)) });

  // ---------- the camera ----------
  // Land leans away from the middle of the screen the higher it is, and stands up a little: that is all the 3D there is.
  const LEAN = 0.09, LIFT = 6.5;
  const unit = (cam, view) => view.h / H * cam.z;                                       // px per world unit
  function project(p, h, cam, view) { const u = unit(cam, view), k = 1 + LEAN * h; return { x: view.w / 2 + (p.x - cam.x) * k * u, y: view.h / 2 + ((p.y - cam.y) * k - LIFT * h) * u }; }
  function ground(sx, sy, cam, view) { const u = unit(cam, view); return { x: cam.x + (sx - view.w / 2) / u, y: cam.y + (sy - view.h / 2) / u }; }
  // which way is something that's off the screen? null when it's on it. pad: how close to the edge still counts as on
  function offside(q, view, pad) {
    const l = pad.x - q.x, r = q.x - (view.w - pad.x), t = pad.t - q.y, b = q.y - (view.h - pad.b), m = Math.max(l, r, t, b);
    return m <= 0 ? null : m === l ? 'left' : m === r ? 'right' : m === t ? 'up' : 'down';
  }

  return { H, R0, R1, P0, P1, LINES, CAP, LEAN, LIFT, hash, standing, score, crew, heat, buzz, hub, HUB, radius, height, contours, density, layout, spread, trail, mutual, THEIRS, shown, bounds, byTime, unit, project, ground, offside, clamp };
});
