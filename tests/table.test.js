// v3 table rules: matchups, chip settlement, stakes tiers.
const test = require('node:test');
const assert = require('node:assert');
const L = require('../js/league.js');

const ids = (n) => Array.from({ length: n }, (_, i) => 'p' + i);

test('2 players: the matchup is fixed every day', () => {
  const s = L.dailySchedule(['b', 'a'], 10, 'x');
  for (const d of s) { assert.deepStrictEqual(d.pairs, [['a', 'b']]); assert.strictEqual(d.bye, null); }
});

test('schedule is deterministic and pairs everyone exactly once a day', () => {
  for (const n of [3, 4, 5, 6, 7, 12]) {
    const a = L.dailySchedule(ids(n), 30, 'league-1'), b = L.dailySchedule(ids(n).reverse(), 30, 'league-1');
    assert.deepStrictEqual(a, b, 'same schedule regardless of input order');
    for (const d of a) {
      const seen = d.pairs.flat().concat(d.bye ? [d.bye] : []);
      assert.strictEqual(seen.length, n); assert.strictEqual(new Set(seen).size, n);
      assert.strictEqual(!!d.bye, n % 2 === 1);
    }
  }
});

test('matchups change day to day with 4+ players', () => {
  const s = L.dailySchedule(ids(6), 10, 'league-2');
  const keys = new Set(s.map(d => JSON.stringify(d.pairs.map(p => p.slice().sort()).sort())));
  assert.ok(keys.size > 1);
});

test('odd counts rotate the bye fairly', () => {
  for (const n of [3, 5, 7]) {
    const s = L.dailySchedule(ids(n), n * 4, 'league-3'), count = {};
    s.forEach(d => { count[d.bye] = (count[d.bye] || 0) + 1; });
    const vals = ids(n).map(id => count[id] || 0);
    assert.ok(Math.max(...vals) - Math.min(...vals) <= 1, 'byes differ by at most 1: ' + vals);
  }
});

test('chip settlement', () => {
  assert.deepStrictEqual(L.settle(true, false), { a: 10, b: -10, vault: 0 }, "loser's stake goes to the winner");
  assert.deepStrictEqual(L.settle(false, true), { a: -10, b: 10, vault: 0 });
  assert.deepStrictEqual(L.settle(true, true), { a: 10, b: 10, vault: 0 }, 'both complete: both stakes double');
  assert.deepStrictEqual(L.settle(false, false), { a: -10, b: -10, vault: 20 }, 'both fail: both stakes to the vault');
  assert.deepStrictEqual(L.settleBye(true), { a: 0, vault: 0 });
  assert.deepStrictEqual(L.settleBye(false), { a: -10, vault: 10 });
});

const rows = (chips) => chips.map((c, i) => ({ id: 'p' + i, chips: c }));

test('punishment: The Mark hits only the fewest chips (ties included)', () => {
  assert.deepStrictEqual(L.punished(rows([50, 40, 30]), 'mark'), ['p2']);
  assert.deepStrictEqual(L.punished(rows([50, 30, 30]), 'mark').sort(), ['p1', 'p2']);
  assert.deepStrictEqual(L.punished(rows([30, 30, 30]), 'mark'), [], 'everyone tied: nobody');
});

test('punishment: The Reckoning hits the bottom third, at least 2', () => {
  assert.deepStrictEqual(L.punished(rows([60, 50, 40, 30]), 'reckoning').sort(), ['p2', 'p3'], '4 players → 2');
  assert.deepStrictEqual(L.punished(rows([90, 80, 70, 60, 50, 40, 30, 20, 10]), 'reckoning').sort(), ['p6', 'p7', 'p8'], '9 players → 3');
  assert.deepStrictEqual(L.punished(rows([20, 10]), 'reckoning'), ['p1'], '2 players: never both');
  assert.deepStrictEqual(L.punished(rows([60, 50, 40, 40, 30]), 'reckoning').sort(), ['p2', 'p3', 'p4'], 'tie at the cut is included');
});

test('punishment: The Ruin hits everyone without a perfect record', () => {
  assert.deepStrictEqual(L.punished(rows([60, 50, 40]), 'ruin', ['p0']).sort(), ['p1', 'p2']);
  assert.deepStrictEqual(L.punished(rows([60, 60, 60]), 'ruin', ['p0', 'p1', 'p2']), []);
});

test('rewards: Laurel top 3, Gilded top 2, Sovereign top 1, never everyone', () => {
  const r = rows([90, 80, 70, 60, 50]);
  assert.deepStrictEqual(L.rewarded(r, 'laurel'), ['p0', 'p1', 'p2']);
  assert.deepStrictEqual(L.rewarded(r, 'gilded'), ['p0', 'p1']);
  assert.deepStrictEqual(L.rewarded(r, 'sovereign'), ['p0']);
  assert.deepStrictEqual(L.rewarded(rows([90, 80, 70]), 'laurel'), ['p0', 'p1'], '3 players: capped at 2');
  assert.deepStrictEqual(L.rewarded(rows([90, 90, 70]), 'sovereign').sort(), ['p0', 'p1'], 'tied leaders share it');
  assert.deepStrictEqual(L.rewarded(rows([50, 50]), 'sovereign'), []);
});

test('duration in days', () => {
  assert.strictEqual(L.durationDays(10, 'days'), 10);
  assert.strictEqual(L.durationDays(6, 'weeks'), 42);
  assert.strictEqual(L.durationDays(2, 'months'), 60);
});

test('tableFromCloud: full season scoring', () => {
  const mk = (id, n) => ({ user_id: id, joined_at: id, profile: { name: id }, habits: Array.from({ length: n }, (_, i) => ({ id: id + 'h' + i, title: 'H' + i })) });
  const proof = (u, h, d) => ({ id: u + h + d, kind: 'proof', user_id: u, habit_id: h, day: d, created_at: '2026-01-0' + (d + 1) + 'T10:00:00Z' });
  const data = {
    league: { id: 'L', code: 'ABC', name: 'T', days: 3, habit_count: 2, starts_on: '2026-01-01', created_by: 'a', punish_tier: 'mark', punish_text: 'cook', reward_tier: 'sovereign', reward_text: 'gets fed' },
    members: [mk('a', 2), mk('b', 2)],
    entries: [
      proof('a', 'ah0', 0), proof('a', 'ah1', 0), proof('b', 'bh0', 0), proof('b', 'bh1', 0), // day 0: both complete (+100 each: two Light habits = 2 × 50)
      proof('a', 'ah0', 1), proof('a', 'ah1', 1), proof('b', 'bh0', 1),                       // day 1: a wins (+100 / −100)
      // day 2: nobody (−100 each, 200 to vault)
    ], votes: [], reactions: []
  };
  const v = L.tableFromCloud(data, 3, 'a');
  assert.strictEqual(v.startChips, 10000);
  assert.strictEqual(v.chips.a, 10100); assert.strictEqual(v.chips.b, 9900);
  assert.strictEqual(v.vault, 200);
  assert.deepStrictEqual(v.record.a, { w: 1, l: 0, d: 2 });
  assert.deepStrictEqual(v.punished, ['b']); assert.deepStrictEqual(v.rewarded, ['a']);
  assert.strictEqual(v.streak.a.best, 2);
  assert.strictEqual(v.perfect.length, 0);
});

test('a rigged proof means the day is not complete', () => {
  const data = {
    league: { id: 'L', days: 2, starts_on: '2026-01-01', created_by: 'a' },
    members: [{ user_id: 'a', joined_at: '1', habits: [{ id: 'x', title: 'X' }] }, { user_id: 'b', joined_at: '2', habits: [{ id: 'y', title: 'Y' }] }, { user_id: 'c', joined_at: '3', habits: [{ id: 'z', title: 'Z' }] }],
    entries: [{ id: 'e1', kind: 'proof', user_id: 'a', habit_id: 'x', day: 0, created_at: '2026-01-01T10:00:00Z' }],
    votes: [{ entry_id: 'e1', voter_id: 'b', fake: true }, { entry_id: 'e1', voter_id: 'c', fake: true }], reactions: []
  };
  const v = L.tableFromCloud(data, 1, 'a');
  assert.strictEqual(v.done.a[0], false);
  assert.strictEqual(v.feed[0].rigged, true);
});

test('daily load sums habit levels; minimum checks every habit', () => {
  const hs = [{ level: 2 }, { level: 4 }, { level: null }];
  assert.equal(L.dailyLoad(hs), 7);
  assert.equal(L.meetsMin(hs, 1), true);
  assert.equal(L.meetsMin(hs, 2), false);
  assert.equal(L.meetsMin([{ level: 3 }, { level: 3 }], 3), true);
});

test('record: both clearing with different stakes is an even day, not a loss', () => {
  const mk = (id, n, level) => ({ user_id: id, joined_at: id, profile: { name: id }, habits: Array.from({ length: n }, (_, i) => ({ id: id + 'h' + i, title: 'H' + i, level })) });
  const proof = (u, h, d) => ({ id: u + h + d, kind: 'proof', user_id: u, habit_id: h, day: d, created_at: '2026-01-0' + (d + 1) + 'T10:00:00Z' });
  const data = { league: { id: 'L', code: 'ABC', name: 'T', days: 3, habit_count: 1, starts_on: '2026-01-01', created_by: 'a' },
    members: [mk('a', 1, 1), mk('b', 1, 3)], entries: [proof('a', 'ah0', 0), proof('b', 'bh0', 0)], votes: [], reactions: [] };
  const v = L.tableFromCloud(data, 1, 'a');
  assert.ok(v.done.a[0] && v.done.b[0], 'both cleared day 0');
  assert.notStrictEqual(v.chips.a - v.startChips, v.chips.b - v.startChips, 'stakes differ');
  assert.deepStrictEqual(v.record.a, { w: 0, l: 0, d: 1 });
  assert.deepStrictEqual(v.record.b, { w: 0, l: 0, d: 1 });
});

test('group streak: counts days everyone cleared, today only once lit, breaks on a miss', () => {
  const mk = (id) => ({ user_id: id, joined_at: id, profile: { name: id }, habits: [{ id: id + 'h', title: 'H' }] });
  const proof = (u, d) => ({ id: u + d, kind: 'proof', user_id: u, habit_id: u + 'h', day: d, created_at: '2026-01-0' + (d + 1) + 'T10:00:00Z' });
  const base = { league: { id: 'L', code: 'ABC', name: 'T', days: 10, habit_count: 1, starts_on: '2026-01-01', created_by: 'a' }, members: [mk('a'), mk('b')], votes: [], reactions: [] };
  // day 0 both, day 1 only a (break), days 2-3 both, today (4) only a so far
  const e1 = [proof('a', 0), proof('b', 0), proof('a', 1), proof('a', 2), proof('b', 2), proof('a', 3), proof('b', 3), proof('a', 4)];
  let g = L.tableFromCloud(Object.assign({}, base, { entries: e1 }), 4, 'a').group;
  assert.strictEqual(g.cur, 2); assert.strictEqual(g.best, 2); assert.strictEqual(g.lit, false); assert.strictEqual(g.clearedToday, 1);
  // b clears today too: the flame lights and today counts
  g = L.tableFromCloud(Object.assign({}, base, { entries: e1.concat([proof('b', 4)]) }), 4, 'a').group;
  assert.strictEqual(g.cur, 3); assert.strictEqual(g.lit, true);
  // nobody cleared yesterday: streak is 0 and we know it just broke
  g = L.tableFromCloud(Object.assign({}, base, { entries: [proof('a', 0), proof('b', 0)] }), 2, 'a').group;
  assert.strictEqual(g.cur, 0); assert.strictEqual(g.best, 1); assert.strictEqual(g.brokeYesterday, true);
  // lobby: no streak
  g = L.tableFromCloud(Object.assign({}, base, { league: Object.assign({}, base.league, { starts_on: null }), entries: [] }), 0, 'a').group;
  assert.strictEqual(g.cur, 0);
});

test('daily drop: fixed time and challenge per campaign day, drops collected per day', () => {
  for (let d = 0; d < 40; d++) { const m = L.dropMinute('league-x', d); assert.ok(m >= 600 && m < 1200, 'between 10:00 and 19:59'); assert.strictEqual(m, L.dropMinute('league-x', d)); }
  assert.ok(new Set(Array.from({ length: 20 }, (_, d) => L.dropMinute('league-x', d))).size > 10, 'the time moves day to day');
  assert.ok(L.DROP_CHALLENGES.includes(L.dropChallenge('league-x', 3)));
  const mk = (id) => ({ user_id: id, joined_at: id, profile: { name: id }, habits: [{ id: id + 'h', title: 'H' }] });
  const data = { league: { id: 'L', code: 'ABC', name: 'T', days: 10, habit_count: 1, starts_on: '2026-01-01', created_by: 'a' }, members: [mk('a'), mk('b')], votes: [], reactions: [],
    entries: [{ id: 'd1', kind: 'drop', user_id: 'a', day: 2, photo_path: 'L/a/d1.jpg', challenge: 'x', created_at: '2026-01-03T15:00:00Z' },
      { id: 'd2', kind: 'drop', user_id: 'zz', day: 2, photo_path: 'p', created_at: '2026-01-03T15:00:00Z' }] };
  const v = L.tableFromCloud(data, 3, 'a');
  assert.strictEqual(v.drops[2].length, 1, 'only members count'); assert.strictEqual(v.drops[2][0].member, 'a');
  assert.strictEqual(v.chips.a, v.chips.b, 'a drop never moves credits');
});

const H = (h, m = 0) => h * 60 + m;
test('proof hours: read from the habit, null when any time works', () => {
  const w = (t) => { const x = L.proofWindow(t); return x && [x.open, x.close]; };
  assert.deepStrictEqual(w('Up by 7am'), [H(4), H(7, 30)]);
  assert.deepStrictEqual(w('wake up at 6:30'), [H(3, 30), H(7)]);
  assert.deepStrictEqual(w('In bed by 11'), [H(21), H(23, 30)]);
  assert.deepStrictEqual(w('In bed by 10:30'), [H(20, 30), H(23)]);
  assert.deepStrictEqual(w('In bed by 12'), [H(22), H(24)], 'midnight closes the day');
  assert.deepStrictEqual(w('No phone after 11pm'), [H(22), H(23, 30)]);
  assert.deepStrictEqual(w('Kitchen closed after 9pm'), [H(21), H(24)]);
  assert.deepStrictEqual(w('No caffeine after 2pm'), [H(18), H(24)]);
  assert.deepStrictEqual(w('No social media before noon'), [H(12), H(24)]);
  for (const t of ['No junk food today', 'No-spend day', 'Caffeine-free day', 'Alcohol-free day', 'Under 2h screen time', 'Social media under 30 min', 'No phone in bed', 'Sabbath: no work today']) assert.deepStrictEqual(w(t), [H(18), H(24)], t);
  for (const t of ['Gym 45 min', 'Read 20 pages', '8k steps', 'Every class today', 'Set prayer times all day', 'No phone for the first 30 min', '15 min, no phone', 'In bed by 1am', 'Sink empty by bed', 'Make my bed', 'Up on the first alarm', '3L water, no sugary drinks', 'No excuses gym', '', null]) assert.strictEqual(w(t), null, String(t));
});

test('proof hours: early, open, late', () => {
  const s = (t, m) => L.proofState({ title: t, p: 2 }, m);
  assert.strictEqual(s('Up by 7am', H(3, 59)), 'early'); assert.strictEqual(s('Up by 7am', H(4)), 'open');
  assert.strictEqual(s('Up by 7am', H(7, 30)), 'open'); assert.strictEqual(s('Up by 7am', H(7, 31)), 'late');
  assert.strictEqual(s('Gym 45 min', H(3)), 'open');
  assert.strictEqual(L.proofState({ title: 'Up by 7am' }, H(23)), 'open', 'habits saved before proof hours existed are never locked');
});

test('minute of the day follows the given time zone', () => {
  const t = Date.parse('2026-01-01T12:00:00Z');
  assert.strictEqual(L.minuteOfDay(t, 'America/New_York'), H(7)); assert.strictEqual(L.minuteOfDay(t, 'America/Los_Angeles'), H(4)); assert.strictEqual(L.minuteOfDay(t, 'Asia/Kolkata'), H(17, 30));
  assert.strictEqual(L.minuteOfDay(Date.parse('2026-01-01T05:00:00Z'), 'America/New_York'), 0, 'midnight is 0, not 1440');
});

test('tableFromCloud: a proof outside its hours does not count, only for habits picked under proof hours', () => {
  const run = (extra, at) => L.tableFromCloud({
    league: { id: 'L', days: 2, starts_on: '2026-01-01', created_by: 'a', tz: 'America/New_York' },
    members: [{ user_id: 'a', joined_at: '1', habits: [Object.assign({ id: 'x', title: 'Up by 7am' }, extra)] }, { user_id: 'b', joined_at: '2', habits: [{ id: 'y', title: 'Y' }] }],
    entries: [{ id: 'e', kind: 'proof', user_id: 'a', habit_id: 'x', day: 0, created_at: at }], votes: [], reactions: [] }, 1, 'a');
  const good = '2026-01-01T11:50:00Z', bad = '2026-01-02T03:00:00Z'; // 6:50 AM and 10:00 PM in New York
  assert.strictEqual(run({ p: 2 }, good).done.a[0], true);
  let v = run({ p: 2 }, bad); assert.strictEqual(v.done.a[0], false); assert.strictEqual(v.feed[0].offHours, true); assert.deepStrictEqual(v.provedToday('a', 0), []);
  v = run({}, bad); assert.strictEqual(v.done.a[0], true, 'old habits score exactly as before'); assert.strictEqual(v.feed[0].offHours, false);
  assert.strictEqual(run({ p: 2, tz: 'America/Los_Angeles' }, '2026-01-01T14:50:00Z').done.a[0], true, "a player's own time zone wins");
  assert.strictEqual(run({ p: 2, tz: 'America/Los_Angeles' }, good).done.a[0], false);
  assert.strictEqual(run({ p: 2, tz: 'Not/AZone' }, good).done.a[0], true, 'a broken time zone never costs credits');
  assert.strictEqual(run({ p: 2 }, '2026-01-01T12:38:00Z').done.a[0], true, 'a few minutes to upload after the hours close');
});
