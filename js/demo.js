/* Vault — The Inner Circle, the sample campaign (#/leagues/example).
 * Pure data, no DOM and nothing saved: eight made-up players on day 14 of 28, built fresh from the clock each visit.
 * It lives only in memory. It never touches the server, localStorage or a real campaign.
 * Every number on the page (credits, places, streaks) is worked out by League from these proofs, the same as a real one.
 * Works in the browser (window.Demo) and in node (module.exports). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./league.js'));
  else root.Demo = factory(root.League);
})(typeof self !== 'undefined' ? self : this, function (League) {
  'use strict';
  const ID = 'example', DAYS = 28, TODAY = 13;
  const CHALLENGE = 'Show exactly what is in front of you right now';
  const PHOTOS = ['lift', 'read', 'plate', 'shoes', 'coffee', 'pages', 'sky'];
  const photo = (n) => `demo/proof-${n}.jpg`;

  // name, the first 13 days (1 = cleared everything), today's proofs so far, habits [title, category, level]
  const CAST = [
    ['You', '1101011111111', [0], [['Gym 45 min', 'move', 2], ['Read 20 pages', 'read', 2], ['In bed by 11', 'sleep', 2]]],
    ['Marcus', '1111111111111', [0, 1, 2], [['Up by 6am', 'morning', 3], ['Gym 60 min on a plan', 'move', 3], ['Meditate 10 min', 'mind', 2]]],         // never missed
    ['Priya', '1111101111111', [0, 1, 2], [['Study 2 hours', 'school', 3], ['Run 3 km', 'move', 2], ['Social media under 30 min', 'screen', 2]]],
    ['Dev', '1010111011111', [0], [['12k steps', 'move', 3], ['Cook 2 meals', 'eat', 2], ['Journal one page', 'mind', 2]]],
    ['Jordan', '1110111110111', [0, 2], [['100 push-ups', 'cali', 3], ['Read 40 pages', 'read', 3], ['Drink 3L water', 'eat', 2]]],
    ['Sofia', '0111011101111', [0], [['30 min yoga', 'move', 3], ['Language 15 min', 'school', 2], ['Screens off 30 min before bed', 'sleep', 2]]],
    ['Theo', '1001000100111', [1, 0], [['Run 5 km', 'move', 3], ['Up by 7am', 'morning', 2], ['Under 3h screen time', 'screen', 2]]],                  // last, and caught once already
    ['Kai', '0000001111111', [0, 1, 2], [['5 min cold shower', 'move', 4], ['Instrument 30 min', 'create', 3], ['Meditate 10 min', 'mind', 2]]],     // last after week one, seven straight since
  ];
  const uid = (name) => 'u' + (CAST.findIndex(c => c[0] === name) + 1);

  function build(nowMs) {
    const now = nowMs || Date.now(), n0 = new Date(now), pad = (x) => String(x).padStart(2, '0');
    // everything is in the visitor's own time zone, so "today" is really today, late in the evening too
    const at = (d, h) => new Date(n0.getFullYear(), n0.getMonth(), n0.getDate() - TODAY + d, 0, Math.round(h * 60)).getTime();
    const midnight = at(TODAY, 0), day1 = new Date(at(0, 12));
    const starts = `${day1.getFullYear()}-${pad(day1.getMonth() + 1)}-${pad(day1.getDate())}`;
    // today's posts are "minutes ago", squeezed so an early-morning visitor never sees one from tomorrow or yesterday
    const ago = (min) => now - min * 60000 * Math.min(1, (now - midnight) / (640 * 60000));
    const iso = (ms) => new Date(ms).toISOString();
    const r = League.seeded('inner-circle'), entries = [], votes = [], reactions = [];
    const members = CAST.map(([name, , , hs], i) => ({ user_id: 'u' + (i + 1), joined_at: iso(at(-2, 9 + i)), profile: { name },
      habits: hs.map(([title, cat, level], j) => ({ id: `x${i}${j}`, title, cat, level })) }));

    // some habits only count inside their own hours (Up by 6am, In bed by 11), so their proofs land there
    const hourOf = (h, i, j) => { const w = League.proofWindow(h.title); return w ? (w.open + (w.close - w.open) * (.55 + r() * .25)) / 60 : 7.2 + (i * 1.3 + j * 4.1) % 13 + r(); };
    for (let d = 0; d < TODAY; d++) members.forEach((m, i) => {
      const clean = CAST[i][1][d] === '1', slip = Math.floor(r() * 3), worse = r() < .4 ? (slip + 1) % 3 : -1;
      m.habits.forEach((h, j) => { if (clean || (j !== slip && j !== worse)) entries.push({ id: `p${d}_${i}_${j}`, kind: 'proof', user_id: m.user_id, habit_id: h.id, day: d, created_at: iso(at(d, hourOf(h, i, j))) }); });
    });
    const MIN = { u1: [205], u2: [0, 330, 300], u3: [240, 410, 95], u4: [120], u5: [170, 0, 60], u6: [150], u7: [48, 0, 0], u8: [390, 75, 280] };
    members.forEach((m, i) => CAST[i][2].forEach(j => {
      const w = League.proofWindow(m.habits[j].title), t = w ? midnight + (w.open + (w.close - w.open) * .8) * 60000 : ago(MIN[m.user_id][j]);
      if (t <= now) entries.push({ id: `p${TODAY}_${i}_${j}`, kind: 'proof', user_id: m.user_id, habit_id: m.habits[j].id, day: TODAY, created_at: iso(t) });
    }));

    // proof photos, each on the proof it could really be
    const proof = (name, j, d) => entries.find(e => e.id === `p${d}_${CAST.findIndex(c => c[0] === name)}_${j}`);
    const snap = (name, j, d, pic, h) => { let e = proof(name, j, d); if (!e) { e = { id: `p${d}_${CAST.findIndex(c => c[0] === name)}_${j}`, kind: 'proof', user_id: uid(name), habit_id: `x${CAST.findIndex(c => c[0] === name)}${j}`, day: d }; entries.push(e); } e.photo_path = photo(pic); if (h != null) e.created_at = iso(at(d, h)); return e; };
    const react = (e, emoji, names) => { if (e) names.forEach(n => reactions.push({ entry_id: e.id, user_id: uid(n), emoji })); };
    const vote = (e, names, fake) => { if (e) names.forEach(n => votes.push({ entry_id: e.id, voter_id: uid(n), fake })); };

    const run1 = snap('Theo', 0, 9, 'shoes', 19.2); vote(run1, ['You', 'Marcus', 'Priya', 'Jordan', 'Sofia'], true); react(run1, '😂', ['Dev', 'Kai', 'Sofia']); react(run1, '👀', ['Marcus', 'Jordan']);
    react(snap('Jordan', 1, 10, 'read', 20.1), '🔥', ['Priya', 'You']);
    react(snap('Priya', 0, 11, 'pages', 9.1), '🔥', ['Marcus', 'Jordan', 'You', 'Kai']);
    const meal = snap('Dev', 1, 11, 'coffee', 13.2); react(meal, '😂', ['Sofia', 'Marcus', 'Kai', 'You', 'Priya']); vote(meal, ['Sofia'], true);
    react(snap('Marcus', 1, 12, 'lift', 7.4), '🔥', ['You', 'Priya', 'Sofia', 'Kai', 'Dev']);
    const dawn = snap('Marcus', 0, 12, 'sky'); react(dawn, '👀', ['Priya', 'Sofia']);
    react(snap('Marcus', 1, TODAY, 'plate'), '💪', ['Priya', 'Kai', 'Jordan', 'Sofia']);
    react(proof('You', 0, TODAY), '🔥', ['Marcus']);
    react(proof('Kai', 0, 12), '🔥', ['Marcus', 'Priya', 'You', 'Jordan', 'Dev', 'Sofia']);
    // the open question of the day: the same sky Marcus posted yesterday. Three say rigged, one says fine, four settles it
    const run2 = snap('Theo', 0, TODAY, 'sky'); vote(run2, ['Marcus', 'Priya', 'Sofia'], true); vote(run2, ['Dev'], false); react(run2, '👀', ['Marcus', 'Sofia', 'Jordan', 'Kai']); react(run2, '😂', ['Priya', 'Jordan']);

    const say = (t, name, body, re, rx) => { const e = { id: 'c' + entries.length, kind: 'chat', user_id: uid(name), body, created_at: iso(t) }; if (re) e.reply_to = re.id; entries.push(e); (rx || []).forEach(([em, who]) => react(e, em, who)); return e; };
    const D = at;
    say(D(9, 19.4), 'Marcus', 'Theo that is a barbell. You said you ran.', run1, [['😂', ['Priya', 'Dev', 'Kai', 'You']]]);
    say(D(9, 19.6), 'Theo', 'There was a run before it');
    say(D(9, 19.8), 'Sofia', 'Rigged. Next question', null, [['💪', ['Jordan', 'Marcus']]]);
    say(D(9, 20.3), 'Theo', 'Fair. I’ll take the L');
    say(D(10, 21.4), 'Kai', 'Five days clean. I was dead last after week one, remember that', null, [['🔥', ['Marcus', 'You', 'Priya', 'Sofia']]]);
    say(D(10, 21.6), 'Jordan', 'We remember. Keep going');
    say(D(11, 13.4), 'Sofia', 'Dev coffee is not a meal', meal, [['😂', ['Marcus', 'Kai', 'You', 'Priya', 'Jordan']]]);
    say(D(11, 13.5), 'Dev', 'It’s a starter. Eggs were already gone');
    say(D(11, 22.2), 'Priya', 'Two days in a row with all eight of us. Do not be the one who breaks it', null, [['🔥', ['Marcus', 'Kai', 'Sofia', 'Jordan']]]);
    say(D(12, 7.6), 'Marcus', 'PR this morning. Thirteen for thirteen', null, [['🔥', ['Priya', 'You', 'Kai']], ['👀', ['Jordan']]]);
    say(D(12, 20.8), 'Jordan', 'Priya I’m coming for second');
    say(D(12, 20.9), 'Priya', 'You can have third', null, [['😂', ['Marcus', 'Sofia', 'You', 'Dev', 'Kai']]]);
    say(D(12, 22.6), 'You', 'Three-day streak. Whole group. Let’s go', null, [['🔥', ['Marcus', 'Priya', 'Dev', 'Jordan', 'Sofia', 'Kai', 'Theo']]]);
    say(ago(270), 'Kai', 'Cold shower done. Couldn’t feel my hands for the guitar part', null, [['😂', ['Marcus', 'Priya']]]);
    say(ago(200), 'Marcus', 'Good start. Your rival today is Kai, and Kai doesn’t miss anymore', proof('You', 0, TODAY));
    say(ago(44), 'Marcus', 'Theo. That is MY sky. From yesterday', run2, [['😂', ['Priya', 'Sofia', 'Jordan', 'Kai', 'Dev']]]);
    say(ago(41), 'Theo', 'We live under the same sky');
    say(ago(38), 'Sofia', 'Three votes in. One more and it’s gone', null, [['👀', ['Jordan', 'Kai']]]);

    // today's Daily Drop landed 25 minutes ago: three made the two minutes, one was late
    const dropAt = Math.floor((now - Math.min(25 * 60000, (now - midnight) / 2)) / 60000) * 60000;
    [['Marcus', 'plate', 31e3], ['Priya', 'pages', 58e3], ['Kai', 'shoes', 95e3], ['Dev', 'coffee', 9 * 60e3]].forEach(([n, pic, dt], k) => { if (dropAt + dt <= now) entries.push({ id: `drop${k}`, kind: 'drop', user_id: uid(n), day: TODAY, photo_path: photo(pic), challenge: CHALLENGE, created_at: iso(dropAt + dt) }); });

    let tz; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { /* League falls back to the phone's clock */ }
    return { dropAt, sus: run2.id, data: { league: { id: ID, code: 'INNER', name: 'The Inner Circle', days: DAYS, habit_count: 3, min_level: 2, starts_on: starts, tz,
      punish_tier: 'reckoning', punish_text: 'Cooks Sunday dinner for everyone', reward_tier: 'sovereign', reward_text: 'Picks the next restaurant', created_by: 'u2', rules: 2 }, members, entries, votes, reactions } };
  }

  // What happens while you're looking: a few posts, a few seconds apart, once per visit.
  const BEATS = [
    { wait: 5000, react: ['Priya', '🔥', 'p13_0_0'] },
    { wait: 4500, say: 'Jordan', text: 'It’s on you. Tap Rigged and it’s off the board', re: 'sus', open: true },
    { wait: 6500, prove: ['Sofia', 1, 'pages'] },
    { wait: 5500, say: 'Kai', text: 'If this kills the streak Theo cooks twice', rx: ['😂', ['Marcus', 'Sofia', 'Jordan']] },
    { wait: 7500, say: 'Dev', text: 'Stepping out for the last 2k. Save me a seat above Theo' },
  ];
  const AFTER_VOTE = [
    { wait: 1400, say: 'Theo', text: 'OK OK. Shoes are on. Real run, real photo, 40 minutes', rx: ['😂', ['Marcus', 'Priya', 'Jordan', 'Sofia']] },
    { wait: 3200, say: 'Marcus', text: 'That’s why we vote' },
  ];
  // one beat onto the data. Returns false when there was nothing to do.
  function play(d, beat, nowMs, susId) {
    const t = new Date(nowMs || Date.now()).toISOString(), add = (e) => { d.entries.push(e); return e; };
    if (beat.react) { const [who, emoji, id] = beat.react; if (!d.entries.some(e => e.id === id) || d.reactions.some(x => x.entry_id === id && x.user_id === uid(who))) return false; d.reactions.push({ entry_id: id, user_id: uid(who), emoji }); return true; }
    if (beat.prove) { const [who, j, pic] = beat.prove, i = CAST.findIndex(c => c[0] === who), id = `p${TODAY}_${i}_${j}`; if (d.entries.some(e => e.id === id)) return false; add({ id, kind: 'proof', user_id: uid(who), habit_id: `x${i}${j}`, day: TODAY, photo_path: photo(pic), created_at: t }); return true; }
    if (beat.open && !open(d, susId)) return false;
    const e = add({ id: 'l' + d.entries.length, kind: 'chat', user_id: uid(beat.say), body: beat.text, created_at: t }); if (beat.re) e.reply_to = susId;
    if (beat.rx) beat.rx[1].forEach(n => d.reactions.push({ entry_id: e.id, user_id: uid(n), emoji: beat.rx[0] }));
    return true;
  }
  const open = (d, id) => !League.susVerdict(d.votes.filter(v => v.entry_id === id), CAST.length - 1).verdict;
  // your own tap, in memory only
  function react(d, id, emoji, on) { const i = d.reactions.findIndex(x => x.entry_id === id && x.user_id === 'u1' && x.emoji === emoji); if (on && i < 0) d.reactions.push({ entry_id: id, user_id: 'u1', emoji }); else if (!on && i >= 0) d.reactions.splice(i, 1); }
  function vote(d, id, fake) { if (!d.votes.some(v => v.entry_id === id && v.voter_id === 'u1')) d.votes.push({ entry_id: id, voter_id: 'u1', fake: !!fake }); return !open(d, id); }

  return { ID, DAYS, TODAY, CHALLENGE, PHOTOS, CAST, BEATS, AFTER_VOTE, photo, uid, build, play, react, vote };
});
