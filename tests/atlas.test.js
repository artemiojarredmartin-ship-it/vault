const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const A = require('../js/atlas.js'), League = require('../js/league.js'), Demo = require('../js/demo.js');

const id = (i) => `${String(i * 7919).padStart(8, '0')}-0000-4000-8000-${String(i).padStart(12, '0')}`;
const many = (n) => Array.from({ length: n }, (_, i) => ({ id: id(i + 1), joined_at: new Date(Date.UTC(2026, 0, 1 + i * 9)).toISOString() }));
const s = (o) => Object.assign({ days: 28, played: 0, kept: 0, past: o.kept, streak: 0 }, o);

test('score: nothing done is 0, and it never leaves 0..1', () => {
  assert.equal(A.score(null), 0); assert.equal(A.score(s({ kept: 0 })), 0);
  assert.equal(A.score(s({ days: 366, played: 366, kept: 366, streak: 366 })), 1);
});
test('score: proving more, a longer streak, or going further never makes it smaller', () => {
  for (const played of [1, 5, 14, 28]) { let last = -1; for (let kept = 0; kept <= played; kept += 0.25) { const k = A.score(s({ played, kept })); assert.ok(k >= last, `${played} ${kept}`); last = k; } }
  let last = -1; for (let streak = 0; streak <= 14; streak++) { const k = A.score(s({ played: 14, kept: 14, streak })); assert.ok(k > last); last = k; }
  last = -1; for (let d = 1; d <= 28; d++) { const k = A.score(s({ played: d, kept: d, streak: d })); assert.ok(k > last); last = k; }
});
test('score: a day you miss costs you', () => {
  assert.ok(A.score(s({ played: 11, kept: 10, streak: 0 })) < A.score(s({ played: 10, kept: 10, streak: 10 })));
});
test('score: six months does not dwarf four weeks', () => {
  const long = A.score(s({ days: 180, played: 180, kept: 180, streak: 180 })), short = A.score(s({ played: 28, kept: 28, streak: 28 }));
  assert.ok(long > short); assert.ok(A.radius(long) / A.radius(short) < 1.25, String(A.radius(long) / A.radius(short)));
});
test('land: footprint, peak and contour density all rise with the score', () => {
  for (let k = 0; k < 1; k += 0.01) for (const f of [A.radius, A.height, A.contours, A.density]) assert.ok(f(k + 0.01) > f(k), f.name + k);
});

test('layout: the same every time, whatever order the campaigns arrive in', () => {
  const a = many(12); assert.deepEqual(A.layout(a), A.layout(a.slice().reverse()));
});
test('layout: progress never moves a campaign, and a new one never moves an old one', () => {
  const a = many(8), before = A.layout(a);
  assert.deepEqual(A.layout(a.map(g => ({ ...g, k: 1, starts_on: '2026-05-05' }))), before);
  assert.deepEqual(A.layout(many(9)).slice(0, 8), before);
});
// what's on the map before you are: The Inner Circle and the other groups
const HUB = A.hub(Demo.ID, { scores: [0.5], kept: 0, share: 0 }), there = [{ id: Demo.ID, x: HUB.x, y: HUB.y, r: HUB.r }].concat(A.spread(Demo.GROUPS));
test('layout: at full size nobody\'s land touches, with 0 to 60 of yours', () => {
  for (const n of [0, 1, 2, 5, 24, 60]) { const p = A.layout(many(n), there), l = there.concat(p.map(q => ({ ...q, r: A.R1 }))); assert.equal(p.length, n);
    for (let i = 0; i < l.length; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(l[i].x - l[j].x, l[i].y - l[j].y) > l[i].r + l[j].r + 3.9, `${n}: ${l[i].id} ${l[j].id}`); }
});
test('layout: scattered. The next one can be on any side of the last, and near enough to walk to', () => {
  const side = [0, 0, 0, 0]; let n = 0, far = 0;
  for (let p = 0; p < 60; p++) { const l = A.layout(many(8).map(g => ({ ...g, id: p + '-' + g.id })), there);
    for (let i = 1; i < 8; i++) { const dx = l[i].x - l[i - 1].x, dy = l[i].y - l[i - 1].y; side[Math.floor((Math.atan2(dy, dx) / Math.PI + 1) * 2) % 4]++; far = Math.max(far, Math.hypot(dx, dy)); n++; } }
  for (const k of side) assert.ok(k / n > 0.15 && k / n < 0.35, side.join());
  assert.ok(far < 320, String(far));
});
test('layout: your first one is next to The Inner Circle, and the trail bends round other people\'s land', () => {
  let legs = 0, over = 0;
  for (let p = 0; p < 60; p++) { const l = A.layout(many(6).map(g => ({ ...g, id: p + '-' + g.id })), there);
    assert.ok(Math.hypot(l[0].x - HUB.x, l[0].y - HUB.y) < HUB.r + A.R1 + 45, p + ': ' + l[0].x + ',' + l[0].y); assert.equal(l[0].bend, null);
    for (const q of l.slice(1)) { legs++; if (q.bend.over > 0.05) over++; } }
  assert.ok(over / legs < 0.12, `${over} of ${legs}`);
});
test('other groups: spread out, clear of The Inner Circle and of the place for your first one', () => {
  const g = there.slice(1); assert.equal(g.length, Demo.GROUPS.length); assert.deepEqual(A.spread(Demo.GROUPS), A.spread(Demo.GROUPS));
  for (let i = 0; i < g.length; i++) { assert.ok(Math.hypot(g[i].x, g[i].y - 50) > g[i].r + A.R1); for (let j = 0; j < i; j++) assert.ok(Math.hypot(g[i].x - g[j].x, g[i].y - g[j].y) > 2 * A.THEIRS + 12, g[i].id + ' ' + g[j].id); }
  assert.ok(g.some(p => p.x < HUB.x) && g.some(p => p.x > 40) && g.some(p => p.y < 0) && g.some(p => p.y > 100), 'on every side');
});
test('mutual friends: the people you share, and where from', () => {
  const mine = [{ id: 'a', members: [{ id: 'kai' }, { id: 'me' }] }, { id: 'b', members: [{ id: 'kai' }, { id: 'theo' }] }];
  assert.deepEqual(A.mutual([{ id: 'nina' }, { id: 'kai', name: 'Kai' }, { id: 'theo' }], mine), [{ id: 'kai', name: 'Kai', from: ['a', 'b'] }, { id: 'theo', from: ['b'] }]);
  assert.deepEqual(A.mutual([{ id: 'nina' }], mine), []); assert.deepEqual(A.mutual([{ id: 'kai' }], []), []);
});
test('many: the map keeps the running ones and the newest', () => {
  const a = many(40).map((g, i) => ({ ...g, over: i > 2 })), k = A.shown(a); assert.equal(k.length, A.CAP);
  for (const g of a.slice(0, 3)) assert.ok(k.includes(g)); assert.ok(k.includes(a[39])); assert.ok(!k.includes(a[3]));
});

test('camera: what you tap is what is drawn there', () => {
  const cam = { x: 40, y: 52, z: 1.4 }, view = { w: 390, h: 430 }, q = A.project({ x: 55, y: 60 }, 0, cam, view), g = A.ground(q.x, q.y, cam, view);
  assert.ok(Math.abs(g.x - 55) < 1e-9 && Math.abs(g.y - 60) < 1e-9);
  const hi = A.project({ x: 55, y: 60 }, 1, cam, view); assert.ok(hi.y < q.y && hi.x > q.x);   // peaks stand up and lean out
});
test('camera: knows which side something went off', () => {
  const v = { w: 390, h: 430 }, pad = { x: 30, t: 20, b: 60 };
  assert.equal(A.offside({ x: 200, y: 200 }, v, pad), null); assert.equal(A.offside({ x: -80, y: 200 }, v, pad), 'left'); assert.equal(A.offside({ x: 700, y: 10 }, v, pad), 'right');
  assert.equal(A.offside({ x: 200, y: -90 }, v, pad), 'up'); assert.equal(A.offside({ x: 200, y: 900 }, v, pad), 'down');
});

test('standing: read from a real campaign, day by day', () => {
  const habits = [{ id: 'a', title: 'Gym' }, { id: 'b', title: 'Read' }], start = '2026-03-01';
  const proof = (u, h, d) => ({ id: u + h + d, kind: 'proof', user_id: u, habit_id: h, day: d, created_at: new Date(Date.parse(start) + d * 864e5 + 5e7).toISOString() });
  const data = { league: { id: id(1), name: 'x', days: 10, starts_on: start, rules: 2, habit_count: 2 }, votes: [], reactions: [],
    members: ['me', 'you'].map((u, i) => ({ user_id: u, joined_at: '2026-02-0' + (i + 1), habits })),
    entries: [proof('me', 'a', 0), proof('me', 'b', 0), proof('me', 'a', 1), proof('me', 'a', 2), proof('me', 'b', 2), proof('me', 'a', 3), proof('you', 'a', 0)] };
  const t = A.standing(League.tableFromCloud(data, 3, 'me'), 'me');
  assert.deepEqual({ ...t, slip: +t.slip.toFixed(3) }, { state: 'live', days: 10, day: 3, played: 3, all: 2, done: 1, past: 2.5, kept: 3, streak: 1, best: 1, slip: 0.167 });
  assert.ok(A.score(t) > A.score(A.standing(League.tableFromCloud(data, 3, 'you'), 'you')));
  const lobby = A.standing(League.tableFromCloud({ ...data, league: { ...data.league, starts_on: null } }, -1, 'me'), 'me'); assert.equal(lobby.state, 'lobby'); assert.equal(A.score(lobby), 0);
  const end = A.standing(League.tableFromCloud(data, 12, 'me'), 'me'); assert.equal(end.state, 'done'); assert.equal(end.played, 10); assert.equal(end.slip, 0);
});

// n players, d finished days, each keeping this share of 2 habits; today: how many of them have proved both
const group = (n, d, share, today, days = 28) => {
  const habits = [{ id: 'a', title: 'Gym' }, { id: 'b', title: 'Read' }], start = '2026-03-01', u = (i) => 'p' + i;
  const entries = []; const put = (i, h, day) => entries.push({ id: [i, h, day].join('-'), kind: 'proof', user_id: u(i), habit_id: h, day, created_at: new Date(Date.parse(start) + day * 864e5 + 5e7).toISOString() });
  for (let i = 0; i < n; i++) { for (let k = 0; k < d; k++) for (const h of ['a', 'b']) if ((k * 7 + i * 3 + (h === 'b' ? 5 : 0)) % 10 < share * 10) put(i, h, k); if (i < today) { put(i, 'a', d); put(i, 'b', d); } }
  return A.crew(League.tableFromCloud({ league: { id: id(1), name: 'x', days, starts_on: start, rules: 2, habit_count: 2 }, votes: [], reactions: [], entries, members: Array.from({ length: n }, (_, i) => ({ user_id: u(i), joined_at: '2026-02-01', habits })) }, d, 'p0'));
};
test('heat: more people, more days and fewer misses make land hotter', () => {
  const h = (...a) => A.heat(group(...a));
  assert.equal(A.heat(null), 0); assert.equal(h(6, 0, 1, 0), 0);
  assert.ok(h(8, 13, 1, 0) > h(4, 13, 1, 0)); assert.ok(h(6, 13, 1, 0) > h(6, 5, 1, 0)); assert.ok(h(6, 13, 1, 0) > h(6, 13, 0.5, 0) * 1.5); assert.ok(h(20, 27, 1, 0) <= 1);
  assert.ok(h(6, 10, 1, 0, 10) < h(6, 10, 1, 0) / 2);   // over: it cools
});
test('buzz: the share of the group\'s habits proved today', () => {
  assert.equal(A.buzz(group(4, 3, 1, 0)), 0); assert.equal(A.buzz(group(4, 3, 1, 1)), 0.25); assert.equal(A.buzz(group(4, 3, 1, 4)), 1); assert.equal(A.buzz(group(4, 10, 1, 0, 10)), 0);
});
test('the Inner Circle: a summit per player, always in the same place', () => {
  const D = Demo, d = D.build().data, c = A.crew(League.tableFromCloud(d, D.TODAY, 'u1')), h = A.hub(D.ID, c);
  assert.equal(h.parts.length, 2 + d.members.length); assert.deepEqual(A.hub(D.ID, c), h);
  assert.ok(A.heat(c) > 0.6, String(A.heat(c))); assert.ok(A.buzz(c) > 0.4);
  assert.ok(Math.abs(h.parts[0].h + h.parts[1].h - 1) < 1e-9);
  for (const p of h.parts) { assert.ok(Math.hypot(p.x, p.y) + p.r <= A.HUB, 'inside its own ground'); assert.ok(p.r >= 12); }
  assert.deepEqual([h.x, h.y, h.r], [HUB.x, HUB.y, HUB.r]);   // whoever is in it and however they do
  const low = A.hub(D.ID, { ...c, scores: c.scores.map(() => 0.1) }); assert.ok(h.parts[2].h > low.parts[2].h);
});

test('the map draws with the same dot as the figure on the home page', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), halo = read('halo.js');
  const size = /^\s*size: ([\d.]+),/m.exec(halo)[1], soft = /smoothstep\(([\d.]+), ([\d.]+), d\)/.exec(halo.slice(halo.indexOf('const dotFrag')));
  const map = read('terrain.js');
  assert.ok(map.includes(`DOT = ${size}`), 'dot size ' + size); assert.ok(map.includes(`smoothstep(${soft[1]}, ${soft[2]}, `), 'dot edge');
});
test('pointing and tapping light the ground, they never change its shape', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'terrain.js'), 'utf8'), LAND = src.slice(src.indexOf('float base(vec2 p)'), src.indexOf('gl_FragColor'));
  const touch = /u_cursor|u_ring|u_tail|ripple|lamp/;
  assert.ok(!touch.test(LAND.slice(0, LAND.indexOf('void main()'))), 'how high the ground is');
  for (const line of LAND.slice(LAND.indexOf('void main()')).split('\n')) if (/(^|[^\w.])(s|p|cam|h0|up|grad|h|flat0)\s*[-+*]?=[^=]/.test(line.replace(/vec2 q[^;]*;/g, ''))) assert.ok(!touch.test(line), line.trim());
});
