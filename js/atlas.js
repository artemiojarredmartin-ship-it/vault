/* Vault: the campaign map's rules. How a campaign becomes land, and where that land sits. Pure, no DOM: tests/atlas.test.js.
 * Drawing is js/terrain.js, moving around is js/map.js.
 *
 * World units: the map is 100 tall and as long as it needs to be. x runs with time, oldest campaign first. */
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

  // ---------- where each one sits ----------
  // Up and down comes from the id. Along the map it goes by when you joined, just far enough on that two campaigns at
  // full size could never touch. So growing never moves anything, and a new campaign never moves an old one.
  const when = (g) => String(g.joined_at || g.starts_on || '9999');
  const byTime = (a, b) => when(a).localeCompare(when(b)) || String(a.id).localeCompare(String(b.id));
  function layout(list) {
    const out = [];
    for (const g of list.slice().sort(byTime)) {
      const y = 31 + 38 * hash(g.id, 1), prev = out[out.length - 1];
      let x = prev ? prev.x + 26 + 8 * hash(g.id, 2) : 0;
      for (const p of out.slice(-4)) { const need = 2 * R1 + GAP, dy = Math.abs(y - p.y); if (dy < need) x = Math.max(x, p.x + Math.sqrt(need * need - dy * dy)); }
      out.push({ id: g.id, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, seed: Math.round(hash(g.id, 3) * 1000) / 10 });
    }
    return out;
  }
  // the map draws this many; running and waiting ones first, then the newest. The list always has them all
  function shown(list, cap) {
    cap = cap || CAP; if (list.length <= cap) return list.slice();
    const rank = (g) => g.over ? 1 : 0;
    return list.slice().sort((a, b) => rank(a) - rank(b) || byTime(b, a)).slice(0, cap);
  }
  // other people's campaigns stand outside the trail: off both ends, then above and below it
  function outskirts(list, b) {
    return list.slice(0, 6).map((g, i) => {
      const j = (n) => hash(g.id, n) - 0.5, end = i < 2, side = i % 2 ? 1 : -1, w = Math.max(60, b.x1 - b.x0), k = Math.floor((i - 2) / 2);
      return { id: g.id, r: 33 + 5 * hash(g.id, 4), h: 0.8 + 0.15 * hash(g.id, 5), seed: Math.round(hash(g.id, 3) * 1000) / 10,
        x: end ? (side < 0 ? b.x0 : b.x1) + side * (68 + 4 * j(1)) : b.x0 + w * (0.25 + 0.5 * k) + 14 * j(1), y: end ? 50 + 14 * j(2) : side < 0 ? -40 + 4 * j(2) : H + 40 + 4 * j(2) };
    });
  }
  function bounds(pts) { return pts.length ? { x0: Math.min(...pts.map(p => p.x)), x1: Math.max(...pts.map(p => p.x)) } : { x0: 0, x1: 0 }; }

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

  return { H, R0, R1, P0, P1, LINES, CAP, LEAN, LIFT, hash, standing, score, radius, height, contours, density, layout, shown, outskirts, bounds, byTime, unit, project, ground, offside, clamp };
});
