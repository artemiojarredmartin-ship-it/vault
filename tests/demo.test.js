'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const League = require('../js/league.js');
const Demo = require('../js/demo.js');

const clock = (h, m) => { const d = new Date(); d.setHours(h, m || 0, 0, 0); return d.getTime(); };
const view = (d) => League.tableFromCloud(d, Demo.TODAY, 'u1');
const TIMES = [[0, 3], [5, 50], [9, 0], [13, 30], [19, 30], [23, 50]];

test('the sample reads the same at any hour of the day', () => {
  for (const [h, m] of TIMES) {
    const now = clock(h, m), b = Demo.build(now), v = view(b.data), names = v.rows.map(r => v.members.find(x => x.id === r.id).name), when = `${h}:${m}`;
    assert.equal(v.day, 13, when); assert.ok(!v.finished, when);
    assert.equal(names[0], 'Marcus', when); assert.equal(names[7], 'Theo', when);
    const chips = v.rows.map(r => r.chips);
    assert.ok(chips[0] - chips[1] >= 200, 'a clear leader'); assert.ok(chips[6] - chips[7] >= 400, 'a clear last place');
    assert.ok(new Set(chips).size >= 7, 'credits differ: ' + chips.join());
    assert.equal(v.group.cur, 3, 'three-day group streak, ' + when);
    assert.ok(b.data.entries.every(e => Date.parse(e.created_at) <= now), 'nothing from the future at ' + when);
    assert.equal(v.feed.filter(e => e.offHours).length, 0, 'every proof is inside its hours');
  }
});

test('the arcs: a perfect record, a comeback and a proof that got caught', () => {
  const v = view(Demo.build(clock(19, 30)).data), s = (n) => v.streak[Demo.uid(n)];
  assert.deepEqual(s('Marcus'), { cur: 13, best: 13 });
  assert.equal(s('Kai').cur, 7); assert.equal(Object.values(v.done[Demo.uid('Kai')]).slice(0, 6).filter(Boolean).length, 0);
  assert.ok(new Set(v.members.map(m => v.streak[m.id].cur)).size >= 5, 'streaks differ');
  assert.equal(v.feed.filter(e => e.rigged).length, 1);
  assert.ok(new Set(v.members.flatMap(m => m.habits.map(h => h.level))).size >= 3, 'levels differ');
});

test('your vote settles today’s disputed proof, and only in the copy you are looking at', () => {
  const b = Demo.build(clock(19, 30)), before = view(b.data), sus = () => view(b.data).feed.find(e => e.id === b.sus);
  assert.equal(sus().rigged, false); assert.equal(sus().rig.yes, 3);
  assert.equal(Demo.vote(b.data, b.sus, true), true);
  assert.equal(sus().rigged, true); assert.equal(sus().myVote.fake, true);
  assert.equal(before.feed.find(e => e.id === b.sus).rigged, false);
  assert.equal(view(Demo.build(clock(19, 30)).data).feed.find(e => e.id === b.sus).rigged, false, 'a fresh visit starts over');
  Demo.react(b.data, b.sus, '🔥', true); assert.equal(sus().mine['🔥'], true);
  Demo.react(b.data, b.sus, '🔥', false); assert.ok(!sus().mine['🔥']);
});

test('the live posts play once each and skip what no longer makes sense', () => {
  const b = Demo.build(clock(19, 30)), n = b.data.entries.length;
  Demo.BEATS.forEach(x => assert.equal(Demo.play(b.data, x, clock(19, 31), b.sus), true));
  assert.ok(b.data.entries.length > n);
  assert.equal(Demo.play(b.data, Demo.BEATS[0], 0, b.sus), false); assert.equal(Demo.play(b.data, Demo.BEATS[2], 0, b.sus), false);
  Demo.vote(b.data, b.sus, true);
  assert.equal(Demo.play(b.data, Demo.BEATS[1], 0, b.sus), false, 'nobody asks for a vote that is already settled');
  assert.ok(view(b.data).members.every(m => /^u[1-8]$/.test(m.id)));
});

test('every photo exists and is one of the demo’s own', () => {
  const used = new Set(Demo.build(clock(19, 30)).data.entries.map(e => e.photo_path).filter(Boolean));
  assert.ok(used.size >= 6);
  for (const p of used) { assert.match(p, /^demo\//); assert.ok(fs.existsSync(path.join(__dirname, '../assets', p)), p); }
});

// ---------- the other friend groups on the map ----------
const win = {}; require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../js/content.js'), 'utf8'), { window: win });
const LEVEL = Object.fromEntries(win.Content.CATALOG.flatMap(c => c.habits.flatMap(h => h.levels.map(([level, title]) => [title, { level, cat: c.id }]))));

test('other groups: the same standings all day, nothing from the future, and every group is different', () => {
  let last = null;
  for (const [h, m] of TIMES) {
    const now = clock(h, m), when = `${h}:${m}`, seen = Demo.groups(now).map(({ id, data }) => {
      const g = Demo.GROUPS.find(x => x.id === id), v = League.tableFromCloud(data, g.today, null);
      assert.equal(v.day, g.today, id + ' ' + when); assert.ok(!v.finished && v.started, id);
      assert.ok(data.entries.every(e => Date.parse(e.created_at) <= now), id + ': from the future at ' + when);
      assert.equal(v.feed.filter(e => e.offHours).length, 0, id + ': every proof is inside its hours');
      return id + ' ' + v.rows.map(r => r.id + ':' + r.chips).join(' ');
    });
    if (last) assert.deepEqual(seen, last, when); last = seen;
  }
  assert.equal(new Set(Demo.groups().map(g => g.data.league.name)).size, Demo.GROUPS.length);
  assert.ok(Demo.isGroup('rival-dawn')); assert.ok(!Demo.isGroup('example')); assert.ok(!Demo.isGroup('constructor'));
});

test('other groups: people you know are really in The Inner Circle, and one group has nobody you know', () => {
  const inner = new Map(Demo.build().data.members.map(m => [m.user_id, m.profile.name])), known = Demo.groups().map(g => g.data.members.filter(m => inner.has(m.user_id)));
  for (const l of known) for (const m of l) { assert.equal(m.profile.name, inner.get(m.user_id)); assert.notEqual(m.user_id, 'u1', 'you are not in someone else’s group'); }
  assert.ok(known.filter(l => l.length).length >= 3); assert.ok(known.some(l => !l.length));
  for (const g of Demo.groups()) assert.equal(new Set(g.data.members.map(m => m.user_id)).size, g.data.members.length, g.id);
});

test('other groups: every habit is from the catalog, at its own level, and a known stake', () => {
  for (const g of Demo.GROUPS) {
    for (const [who, , , hs] of g.cast) { assert.equal(hs.length, 3, who); for (const [title, cat, level] of hs) { assert.ok(LEVEL[title], `${g.name}, ${who}: ${title}`); assert.deepEqual({ level, cat }, { ...LEVEL[title] }, `${g.name}, ${who}: ${title}`); assert.ok(level >= g.level, title); } }
    assert.ok(League.PUNISH_TIERS[g.stakes[0]], g.name); if (g.stakes[2]) assert.ok(League.REWARD_TIERS[g.stakes[2]], g.name);
  }
});
