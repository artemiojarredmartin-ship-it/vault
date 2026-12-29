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
