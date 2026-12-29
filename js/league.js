/* Vault — League (demo). Fantasy-style habit league with friends.
 * Pure functions over a plain league object, like core.js. No DOM, no Date.now():
 * the season moves day by day via endDay(), and every random choice takes `rand`
 * (() => [0,1)) so tests are deterministic. Kept separate from the credits state:
 * leagues never touch the wallet or the money invariant.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.League = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SCORING = { PROOF: 10, STREAK_STEP: 2, STREAK_CAP: 10, MISS: -5, FAKE: -20 };
  const MAX_HABITS = 3;

  const PUNISHMENTS = {
    mild: { label: 'Mild', items: [
      'Buy the winner a drink or snack',
      'Change your profile picture to one the group picks, for a week',
      'Wear an outfit the group picks for a day',
      'Post "I lost the campaign" in the group chat, no excuses allowed',
      'Let the winner name your next three bets'
    ] },
    medium: { label: 'Medium', items: [
      'Do the winner\'s chore of choice for a week',
      'Cold shower on video, sent to the group only',
      'Sing a song of the group\'s choice in the group chat',
      'Winner picks your next three challenges, and they must be harder',
      'Speak only in movie quotes at the next hangout'
    ] },
    spicy: { label: 'Spicy', items: [
      '5 a.m. run with proof',
      'Plain rice and water for a day',
      'Group picks a (washable) hair color for a weekend',
      'Record a dramatic apology speech for the group, minimum 60 seconds',
      'Cook dinner for the whole campaign'
    ] }
  };
  const TIER_ORDER = ['mild', 'medium', 'spicy'];
  // Custom punishments must stay safe, private and cheap.
  const BANNED = /\b(naked|nude|sex\w*|drunk|alcohol|shots?|drugs?|weed|vape|steal\w*|illegal|hurt|injur\w*|fight\w*|public(ly)?|stor(y|ies)|insta(gram)?|tiktok|snap(chat)?|twitter|facebook|youtube|reddit|social media|online|internet|livestream|stream|tattoo|piercing)\b/i;
  const MONEY = /\$\s?(\d+)/;
  const MONEY_CAP = 10;

  const BOTS = [
    { id: 'maya', name: 'Maya', color: '#c2413b', reliability: .88, shady: .02, habits: ['Gym 45 min', 'Up by 7am'],
      lines: { win: 'Too easy 💅', lose: 'Rematch. Next week. Be ready.', sus: 'That lighting is suspicious…' } },
    { id: 'dre', name: 'Dre', color: '#2f5fc9', reliability: .72, shady: .18, habits: ['10k steps', 'No energy drinks'],
      lines: { win: 'Built different 😤', lose: 'I was busy ok', sus: 'Bro that photo is from last week' } },
    { id: 'sam', name: 'Sam', color: '#17855a', reliability: .55, shady: .05, habits: ['Read 20 pages', 'In bed by 11'],
      lines: { win: 'Wait I actually won??', lose: 'I\'m on a "rebuild" season', sus: 'Hmm 👀' } },
    { id: 'priya', name: 'Priya', color: '#8a4fd1', reliability: .8, shady: .08, habits: ['Study 1 hour', 'Drink 2L water'],
      lines: { win: 'Discipline > motivation', lose: 'Noted. Adjusting strategy.', sus: 'Zoom in on the timestamp' } },
    { id: 'leo', name: 'Leo', color: '#c47a14', reliability: .62, shady: .28, habits: ['Run 3 km', 'Practice guitar'],
      lines: { win: 'Never doubted myself', lose: 'The app is rigged', sus: 'Nah that\'s fake' } }
  ];

  let seq = 0;
  const id = (p) => p + '_' + (++seq).toString(36) + Math.floor(Math.random() * 1e6).toString(36);
  function assert(c, msg) { if (!c) throw new Error(msg); }
  const pick = (arr, rand) => arr[Math.floor(rand() * arr.length)];

  // Circle-method round robin. Returns `rounds` weeks of pairings.
  function roundRobin(ids, rounds) {
    const list = ids.slice();
    if (list.length % 2) list.push(null); // bye
    const n = list.length, weeks = [];
    for (let r = 0; r < rounds; r++) {
      const pairs = [];
      for (let i = 0; i < n / 2; i++) {
        const a = list[i], b = list[n - 1 - i];
        if (a && b) pairs.push([a, b]);
      }
      weeks.push(pairs);
      list.splice(1, 0, list.pop()); // rotate all but the first
    }
    return weeks;
  }

  function create(opts) {
    const weeks = Math.max(1, Math.min(5, opts.weeks || 3));
    const tier = TIER_ORDER.includes(opts.tier) ? opts.tier : 'mild';
    const habits = (opts.habits || []).map(h => String(h || '').trim()).filter(Boolean).slice(0, MAX_HABITS);
    assert(habits.length, 'Pick at least one habit.');
    const you = { id: 'you', name: (opts.you || 'You').trim() || 'You', color: '#c99a3a', bot: false,
      habits: habits.map(title => ({ id: id('h'), title })) };
    const bots = BOTS.map(b => ({ id: b.id, name: b.name, color: b.color, bot: true, reliability: b.reliability, shady: b.shady,
      lines: b.lines, habits: b.habits.map(title => ({ id: id('h'), title })) }));
    const members = [you].concat(bots);
    return {
      v: 1,
      name: (opts.name || 'The League').trim() || 'The League',
      weeks, days: weeks * 7, day: 0, tier,
      members,
      schedule: roundRobin(members.map(m => m.id), weeks),
      custom: (opts.custom || []).slice(),
      log: [],
      finished: false,
      result: null
    };
  }

  const member = (lg, mid) => lg.members.find(m => m.id === mid);
  const weekOf = (day) => Math.floor(day / 7);
  const loggedToday = (lg, mid, hid) => lg.log.some(e => e.day === lg.day && e.member === mid && e.habit === hid && (e.kind === 'proof' || e.kind === 'miss' || e.kind === 'fake'));

  function streakBefore(lg, mid, hid, day) {
    let n = 0;
    for (let d = day - 1; d >= 0; d--) {
      const e = lg.log.find(x => x.day === d && x.member === mid && x.habit === hid && (x.kind === 'proof' || x.kind === 'miss' || x.kind === 'fake'));
      if (e && e.kind === 'proof') n++; else break;
    }
    return n;
  }

  function addProof(lg, mid, hid, fake) {
    const streak = streakBefore(lg, mid, hid, lg.day);
    const bonus = Math.min(SCORING.STREAK_CAP, streak * SCORING.STREAK_STEP);
    const e = { id: id('e'), day: lg.day, member: mid, habit: hid, kind: 'proof', points: SCORING.PROOF + bonus, streak: streak + 1, fake: !!fake, reacts: {}, sus: null };
    lg.log.push(e);
    return e;
  }

  // You prove one of your habits for today.
  function prove(lg, habitId) {
    assert(!lg.finished, 'The season is over.');
    const you = member(lg, 'you');
    assert(you.habits.some(h => h.id === habitId), 'That is not one of your habits.');
    assert(!loggedToday(lg, 'you', habitId), 'Already done today.');
    return addProof(lg, 'you', habitId, false);
  }

  // Close the day: bots play, your unproved habits become misses. Returns feed events.
  // autoYou: chance (0..1) to auto-prove your remaining habits (used by the "sim" buttons).
  function endDay(lg, rand, autoYou) {
    assert(!lg.finished, 'The season is over.');
    rand = rand || Math.random;
    const events = [];
    for (const m of lg.members) {
      for (const h of m.habits) {
        if (loggedToday(lg, m.id, h.id)) continue;
        const p = m.bot ? m.reliability : (autoYou || 0);
        if (rand() < p) addProof(lg, m.id, h.id, m.bot && rand() < m.shady);
        else lg.log.push({ id: id('e'), day: lg.day, member: m.id, habit: h.id, kind: 'miss', points: SCORING.MISS, reacts: {} });
      }
    }
    // bots react and sometimes call sus on each other or on you
    const today = lg.log.filter(e => e.day === lg.day && e.kind === 'proof');
    for (const e of today) {
      if (rand() < .35) { const r = pick(['🔥', '💪', '👀', '😂'], rand); e.reacts[r] = (e.reacts[r] || 0) + 1; }
    }
    if (today.length && rand() < .3) {
      const e = pick(today, rand);
      const accusers = lg.members.filter(m => m.bot && m.id !== e.member);
      if (accusers.length) {
        const by = pick(accusers, rand);
        const res = sus(lg, e.id, by.id, rand);
        events.push({ type: 'sus', by: by.id, entry: e, result: res });
      }
    }
    const endedWeek = (lg.day + 1) % 7 === 0;
    const week = weekOf(lg.day);
    lg.day++;
    if (endedWeek) {
      for (const [a, b] of lg.schedule[week]) {
        const pa = points(lg, a, week), pb = points(lg, b, week);
        lg.log.push({ id: id('e'), day: lg.day - 1, kind: 'result', week, a, b, pa, pb, reacts: {} });
        const winner = pa === pb ? null : pa > pb ? a : b, loser = winner === a ? b : winner === b ? a : null;
        if (winner && member(lg, winner).bot) lg.log.push({ id: id('e'), day: lg.day - 1, kind: 'chat', member: winner, text: member(lg, winner).lines.win, reacts: {} });
        if (loser && member(lg, loser).bot && rand() < .6) lg.log.push({ id: id('e'), day: lg.day - 1, kind: 'chat', member: loser, text: member(lg, loser).lines.lose, reacts: {} });
      }
      events.push({ type: 'week', week });
    }
    if (lg.day >= lg.days) { lg.finished = true; events.push({ type: 'season' }); }
    return events;
  }

  // Someone calls sus on a proof. Everyone except the accused votes; majority "fake" voids it.
  function sus(lg, entryId, voterId, rand) {
    rand = rand || Math.random;
    const e = lg.log.find(x => x.id === entryId);
    assert(e && e.kind === 'proof', 'You can only call sus on a proof.');
    assert(!e.sus, 'Already voted on.');
    assert(e.member !== voterId, 'You can\'t call sus on yourself.');
    let yes = 0, no = 0;
    for (const m of lg.members) {
      if (m.id === e.member) continue;
      if (m.id === voterId) { yes++; continue; }
      const p = e.fake ? .8 : .2;
      if (rand() < p) yes++; else no++;
    }
    const fake = yes > no;
    e.sus = { by: voterId, yes, no, verdict: fake ? 'fake' : 'legit' };
    if (fake) { e.kind = 'fake'; e.points = SCORING.FAKE; }
    return e.sus;
  }

  function react(lg, entryId, emoji) {
    const e = lg.log.find(x => x.id === entryId);
    assert(e, 'Not found.');
    e.reacts[emoji] = (e.reacts[emoji] || 0) + 1;
    return e.reacts[emoji];
  }

  function points(lg, mid, week) {
    return lg.log.filter(e => e.member === mid && (e.kind === 'proof' || e.kind === 'miss' || e.kind === 'fake') && (week == null || weekOf(e.day) === week))
      .reduce((n, e) => n + e.points, 0);
  }

  function matchup(lg, week, mid) {
    const pair = (lg.schedule[week] || []).find(p => p.includes(mid));
    if (!pair) return null;
    const opp = pair[0] === mid ? pair[1] : pair[0];
    return { week, me: mid, opp, mine: points(lg, mid, week), theirs: points(lg, opp, week) };
  }

  // Standings over finished weeks: wins, losses, ties, total points. Last place is the loser.
  function standings(lg) {
    const done = lg.finished ? lg.weeks : weekOf(lg.day);
    const rows = lg.members.map(m => ({ id: m.id, name: m.name, w: 0, l: 0, t: 0, pts: points(lg, m.id) }));
    const row = (mid) => rows.find(r => r.id === mid);
    for (let w = 0; w < done; w++) {
      for (const [a, b] of lg.schedule[w]) {
        const pa = points(lg, a, w), pb = points(lg, b, w);
        if (pa > pb) { row(a).w++; row(b).l++; } else if (pb > pa) { row(b).w++; row(a).l++; } else { row(a).t++; row(b).t++; }
      }
      // Odd number of players: whoever sits out plays "the field" (beat the week's average to win).
      const playing = new Set(lg.schedule[w].flat());
      const byes = lg.members.filter(m => !playing.has(m.id));
      if (byes.length) {
        const avg = lg.members.reduce((n, m) => n + points(lg, m.id, w), 0) / lg.members.length;
        for (const m of byes) { const p = points(lg, m.id, w); if (p > avg) row(m.id).w++; else if (p < avg) row(m.id).l++; else row(m.id).t++; }
      }
    }
    if (lg.chipsMode) return rows.sort((x, y) => y.pts - x.pts || (y.w + y.t / 2) - (x.w + x.t / 2) || x.name.localeCompare(y.name));
    return rows.sort((x, y) => (y.w + y.t / 2) - (x.w + x.t / 2) || y.pts - x.pts || x.name.localeCompare(y.name));
  }

  function pool(lg, tier) {
    const t = tier || lg.tier;
    return PUNISHMENTS[t].items.concat(lg.custom.filter(c => c.tier === t).map(c => c.text));
  }

  // Suggest a custom punishment. The league votes; unsafe or pricey ones are auto-rejected.
  function addCustom(lg, text, tier, rand) {
    rand = rand || Math.random;
    text = String(text || '').trim();
    assert(text.length >= 4, 'Describe the punishment.');
    assert(text.length <= 120, 'Keep it under 120 characters.');
    if (BANNED.test(text)) return { approved: false, reason: 'Rejected: punishments stay safe, legal and inside the group.' };
    const money = text.match(MONEY);
    if (money && Number(money[1]) > MONEY_CAP) return { approved: false, reason: `Rejected: nothing over $${MONEY_CAP}.` };
    const t = TIER_ORDER.includes(tier) ? tier : lg.tier;
    let yes = 1, no = 0; // you voted yes
    for (const m of lg.members) if (m.bot) { if (rand() < .85) yes++; else no++; }
    const approved = yes > no;
    if (approved) lg.custom.push({ text, tier: t });
    return { approved, yes, no, reason: approved ? `Added to ${PUNISHMENTS[t].label} (${yes}–${no}).` : `Voted down ${yes}–${no}.` };
  }

  // Season over: last place spins. Returns the result (stored on lg.result).
  function finish(lg, rand) {
    assert(lg.finished, 'The season is still going.');
    rand = rand || Math.random;
    if (lg.result) return lg.result;
    const table = standings(lg);
    const loser = table[table.length - 1].id, winner = table[0].id;
    lg.result = { winner, loser, tier: lg.tier, punishment: pick(pool(lg), rand), vetoUsed: false, proved: false };
    return lg.result;
  }

  // One veto per season: re-spin from the tier below (mild re-spins mild, excluding the current one).
  function veto(lg, rand) {
    rand = rand || Math.random;
    const r = lg.result;
    assert(r, 'Nothing to veto yet.');
    assert(!r.vetoUsed, 'Veto already used.');
    const i = TIER_ORDER.indexOf(r.tier);
    const t = TIER_ORDER[Math.max(0, i - 1)];
    const options = pool(lg, t).filter(p => p !== r.punishment);
    r.tier = t; r.punishment = pick(options, rand); r.vetoUsed = true;
    return r;
  }

  function markServed(lg) { assert(lg.result, 'No punishment yet.'); lg.result.proved = true; return lg.result; }

  // ---------- real leagues ----------
  // Chips: every player risks 10 chips a day, split across their habits. Prove a habit → its chips are safe.
  // Miss it (or get voted fake) → lose them. Fewest chips at the end does the consequence.
  const DAILY_CHIPS = 10;
  function habitChips(m, h) { return Number(h.chips) > 0 ? Number(h.chips) : Math.max(1, Math.round(DAILY_CHIPS / (m.habits.length || 1))); }
  function chipsLeft(lg, mid) { return lg.startChips + points(lg, mid); }
  // Losers: everyone tied for the fewest chips. Nobody loses if everyone is tied.
  function losers(lg) {
    const left = lg.members.map(m => ({ id: m.id, c: chipsLeft(lg, m.id) }));
    const min = Math.min(...left.map(x => x.c)), max = Math.max(...left.map(x => x.c));
    return min === max ? [] : left.filter(x => x.c === min).map(x => x.id);
  }
  // Most-voted consequence (ties → whichever was voted first).
  function consequenceTally(votes) {
    const t = {};
    votes.forEach((v, i) => { (t[v.choice] = t[v.choice] || { choice: v.choice, n: 0, first: i }).n++; });
    return Object.values(t).sort((a, b) => b.n - a.n || a.first - b.first);
  }
  // Suggest how to split 10 chips: harder habits get more.
  function splitChips(n) { return n <= 1 ? [10] : n === 2 ? [5, 5] : [4, 3, 3]; }
  // A sus vote is decided once a majority of the other members agree either way.
  function susVerdict(votes, eligible) {
    const yes = votes.filter(v => v.fake).length, no = votes.length - yes;
    if (eligible <= 0) return { yes, no, verdict: null };
    // Voiding needs a majority AND at least 2 people, so in a 2-player league your only opponent can't wipe you out alone.
    if (yes > eligible / 2 && yes >= 2) return { yes, no, verdict: 'fake' };
    if (no >= eligible / 2) return { yes, no, verdict: 'legit' };
    return { yes, no, verdict: null };
  }

  // Build a league view (same shape the demo uses) from database rows.
  // today = the league's current day number (0 = first day; negative = not started).
  // Days before today with no proof count as misses; today is still open.
  function fromCloud(data, today, me) {
    const g = data.league;
    const days = g.weeks * 7;
    const startMs = g.starts_on ? Date.parse(g.starts_on + 'T00:00:00') : 0;
    const members = data.members.slice().sort((a, b) => String(a.joined_at).localeCompare(String(b.joined_at)))
      .map(m => ({ id: m.user_id, name: (m.profile && m.profile.name) || 'Player', color: (m.profile && m.profile.color) || '#888888', habits: m.habits || [], bot: false }));
    const lg = {
      v: 1, cloud: true, chipsMode: true, id: g.id, code: g.code, host: g.created_by, me,
      startChips: g.weeks * 7 * DAILY_CHIPS, consequence: g.consequence || null,
      votes: (data.consequenceVotes || []).map(x => ({ user: x.user_id, choice: x.choice })),
      name: g.name, weeks: g.weeks, days, tier: g.tier,
      started: !!g.starts_on, day: Math.max(0, Math.min(today, days)), finished: !!g.starts_on && today >= days,
      members, schedule: roundRobin(members.map(m => m.id), g.weeks),
      custom: [], log: [], result: g.result || null
    };
    if (!g.starts_on) return lg;
    const byKey = {};
    for (const e of data.entries) if (e.kind === 'proof') byKey[e.user_id + '|' + e.habit_id + '|' + e.day] = e;
    const votesBy = {}, reactsBy = {};
    for (const v of data.votes || []) (votesBy[v.entry_id] = votesBy[v.entry_id] || []).push(v);
    for (const r of data.reactions || []) (reactsBy[r.entry_id] = reactsBy[r.entry_id] || []).push(r);
    const eligible = members.length - 1;
    const last = Math.min(today, days - 1);
    const streaks = {};
    for (let d = 0; d <= last; d++) {
      for (const m of members) {
        for (const h of m.habits) {
          const k = m.id + '|' + h.id;
          const chips = habitChips(m, h);
          const e = byKey[m.id + '|' + h.id + '|' + d];
          if (e) {
            const votes = votesBy[e.id] || [];
            const sus = votes.length ? susVerdict(votes, eligible) : null;
            const fake = sus && sus.verdict === 'fake';
            const streak = fake ? 0 : (streaks[k] || 0);
            const reacts = {}, mine = {};
            for (const r of reactsBy[e.id] || []) { reacts[r.emoji] = (reacts[r.emoji] || 0) + 1; if (r.user_id === me) mine[r.emoji] = true; }
            lg.log.push({ id: e.id, day: d, member: m.id, habit: h.id, kind: fake ? 'fake' : 'proof',
              points: fake ? -chips : 0, chips,
              streak: streak + 1, reacts, mine, sus: sus && { by: votes[0].voter_id, yes: sus.yes, no: sus.no, verdict: sus.verdict },
              myVote: votes.find(v => v.voter_id === me) || null, photo: e.photo_path, challenge: e.challenge, t: Date.parse(e.created_at) });
            streaks[k] = fake ? 0 : streak + 1;
          } else if (d < today) {
            lg.log.push({ id: 'miss_' + k + '_' + d, day: d, member: m.id, habit: h.id, kind: 'miss', points: -chips, chips, reacts: {}, t: startMs + (d + 1) * 864e5 - 1 });
            streaks[k] = 0;
          }
        }
      }
      if ((d + 1) % 7 === 0 && d < today) {
        const w = Math.floor(d / 7);
        for (const [a, b] of lg.schedule[w] || []) {
          lg.log.push({ id: 'res_' + w + a + b, day: d, kind: 'result', week: w, a, b, pa: points(lg, a, w), pb: points(lg, b, w), reacts: {}, t: startMs + (d + 1) * 864e5 });
        }
      }
    }
    for (const e of data.entries) {
      if (e.kind !== 'chat') continue;
      const reacts = {}, mine = {};
      for (const r of reactsBy[e.id] || []) { reacts[r.emoji] = (reacts[r.emoji] || 0) + 1; if (r.user_id === me) mine[r.emoji] = true; }
      lg.log.push({ id: e.id, day: Math.max(0, Math.floor((Date.parse(e.created_at) - startMs) / 864e5)), kind: 'chat', member: e.user_id, text: e.body, reacts, mine, t: Date.parse(e.created_at) });
    }
    lg.log.sort((x, y) => x.t - y.t);
    for (const p of data.punishments || []) {
      const pv = (data.punishmentVotes || []).filter(v => v.punishment_id === p.id);
      const yes = pv.filter(v => v.yes).length;
      lg.custom.push({ id: p.id, text: p.text, tier: p.tier, by: p.proposed_by, yes, no: pv.length - yes,
        approved: yes > members.length / 2, myVote: (pv.find(v => v.voter_id === me) || {}).yes });
    }
    lg.custom = lg.custom.filter(c => c.approved || c.yes + c.no < members.length).map(c => c);
    return lg;
  }

  // Approved custom punishments only (pending ones show up for voting but don't enter the wheel).
  function cloudPool(lg, tier) {
    const t = tier || lg.tier;
    return PUNISHMENTS[t].items.concat(lg.custom.filter(c => c.tier === t && c.approved).map(c => c.text));
  }
  function screenPunishment(text) {
    text = String(text || '').trim();
    if (text.length < 4) return 'Describe the punishment.';
    if (text.length > 120) return 'Keep it under 120 characters.';
    if (BANNED.test(text)) return 'Punishments stay safe, legal and inside the group.';
    const money = text.match(MONEY);
    if (money && Number(money[1]) > MONEY_CAP) return `Nothing over $${MONEY_CAP}.`;
    return null;
  }

  // =====================================================================
  // v3 table rules (leagues created with rules = 2)
  // Every player stakes STAKE chips a day on a head-to-head matchup.
  //   one completes, the other doesn't → the loser's stake goes to the winner
  //   both complete → both stakes double (each +STAKE)
  //   both fail → both stakes go to the vault (each −STAKE)
  //   bye → complete keeps the stake, fail sends it to the vault
  // "Complete" = every one of your habits has a proof that day that wasn't voted rigged.
  // =====================================================================
  const SEAT_COLORS = ['#9a2f2a', '#1f6b4f', '#2c5a8c', '#a5762a', '#6b3f5e', '#2f7d7d', '#7a5a3a', '#4f5f2a', '#8a3d52', '#3d4f7a', '#5d7a3a', '#a04a20', '#46606b', '#7d6a2f', '#5a3a6b'];
  const STAKE = 10;
  const PUNISH_TIERS = {
    mark: { label: 'The Mark', rule: 'Only the fewest credits is punished' },
    reckoning: { label: 'The Reckoning', rule: 'The bottom third is punished (at least 2)' },
    ruin: { label: 'The Ruin', rule: 'Everyone without a perfect record is punished' }
  };
  const REWARD_TIERS = {
    laurel: { label: 'Laurel', rule: 'The top 3 are rewarded', top: 3 },
    gilded: { label: 'Gilded', rule: 'The top 2 are rewarded', top: 2 },
    sovereign: { label: 'Sovereign', rule: 'Only the credit leader is rewarded', top: 1 }
  };
  function hashStr(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function seeded(seed) { let a = hashStr(String(seed)); return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function shuffled(ids, seed) { const r = seeded(seed), a = ids.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // Matchups for days 0..days-1. Same input → same schedule on every phone (no server needed).
  // 2 players: always each other. 3+: fresh random pairs daily. Odd count: the bye goes to whoever has had the fewest.
  // v3.52 Daily Drop: one shared surprise photo a day, social only (no credits).
  // The minute it lands is fixed per campaign + day (10:00 to 19:59 campaign time), so every phone agrees without a server.
  const DROP_WINDOW_MS = 2 * 60 * 1000;
  const DROP_CHALLENGES = [
    'Show exactly what is in front of you right now', 'Your shoes, wherever you are', 'Hold up three fingers next to the nearest cup or bottle',
    'The view out of the closest window', 'Your hand on the nearest door handle', 'Whatever you are reading or watching, with your thumb in shot',
    'Something blue near you, held up to the camera', 'Peace sign with the ceiling behind you', 'Your current snack or drink (or the empty table)',
    'Hold up four fingers and show the floor you are standing on', 'The nearest plant, tree or patch of grass', 'Your keys in your open hand',
    'Point at the closest clock or screen showing the time', 'Thumbs up with the sky or a light behind you', 'Your bag or backpack, open',
  ];
  function dropMinute(leagueId, day) { return 600 + Math.floor(seeded(`drop|${leagueId}|${day}`)() * 600); }
  function dropChallenge(leagueId, day) { return DROP_CHALLENGES[Math.floor(seeded(`dropch|${leagueId}|${day}`)() * DROP_CHALLENGES.length)]; }
  function dailySchedule(ids, days, seed) {
    const ids0 = ids.slice().sort(), out = [], byes = {};
    ids0.forEach(id => { byes[id] = 0; });
    for (let d = 0; d < days; d++) {
      if (ids0.length < 2) { out.push({ pairs: [], bye: ids0[0] || null }); continue; }
      if (ids0.length === 2) { out.push({ pairs: [[ids0[0], ids0[1]]], bye: null }); continue; }
      let order = shuffled(ids0, seed + ':' + d), bye = null;
      if (order.length % 2) {
        const min = Math.min(...order.map(id => byes[id]));
        bye = order.find(id => byes[id] === min);
        byes[bye]++;
        order = order.filter(id => id !== bye);
      }
      const pairs = [];
      for (let i = 0; i < order.length; i += 2) pairs.push([order[i], order[i + 1]]);
      out.push({ pairs, bye });
    }
    return out;
  }
  // Chip change for one matchup. Returns { a, b, vault } (vault = chips that left the table).
  // sa / sb = each side's own stake (the credits of their habits). The winner takes the loser's stake.
  function settle(aDone, bDone, sa = STAKE, sb = sa) {
    if (aDone && bDone) return { a: sa, b: sb, vault: 0 };
    if (aDone) return { a: sb, b: -sb, vault: 0 };
    if (bDone) return { a: -sa, b: sa, vault: 0 };
    return { a: -sa, b: -sb, vault: sa + sb };
  }
  function settleBye(done, stake = STAKE) { return done ? { a: 0, vault: 0 } : { a: -stake, vault: stake }; }

  // Ranks: chips high → low. rows: [{ id, chips }]. Ties share the better rank.
  function ranked(rows) { return rows.slice().sort((x, y) => y.chips - x.chips || String(x.id).localeCompare(String(y.id))); }
  // Who gets punished. perfect: Set/array of ids with a perfect record.
  function punished(rows, tier, perfect) {
    if (!tier || rows.length < 2) return [];
    const r = ranked(rows), n = r.length;
    if (tier === 'ruin') { const p = new Set(perfect || []); return r.filter(x => !p.has(x.id)).map(x => x.id); }
    const min = r[n - 1].chips;
    if (r[0].chips === min) return []; // everyone tied: nobody finished last
    if (tier === 'mark') return r.filter(x => x.chips === min).map(x => x.id);
    if (tier === 'reckoning') {
      const k = Math.min(n - 1, Math.max(2, Math.ceil(n / 3)));
      const cut = r[n - k].chips; // include anyone tied with the last spot in the zone
      return r.filter(x => x.chips <= cut).map(x => x.id);
    }
    return [];
  }
  // Who gets rewarded. Never everyone: capped at n − 1 so the reward means something.
  function rewarded(rows, tier) {
    if (!tier || rows.length < 2) return [];
    const r = ranked(rows), n = r.length;
    if (r[0].chips === r[n - 1].chips) return [];
    const k = Math.min(n - 1, REWARD_TIERS[tier].top);
    const cut = r[k - 1].chips;
    const out = r.filter(x => x.chips >= cut);
    return out.length >= n ? r.filter(x => x.chips > cut).map(x => x.id) : out.map(x => x.id);
  }
  // Season length in days from a duration choice.
  function durationDays(n, unit) { n = Math.max(1, Math.round(Number(n) || 1)); return unit === 'months' ? n * 30 : unit === 'weeks' ? n * 7 : n; }

  // Build the v3 league view from database rows.
  // Daily load: every habit counts its difficulty (1 Light .. 4 Elite). Same habit count + a league minimum keeps rivals level.
  const habitLevel = (h) => { const l = Number(h && h.level); return l >= 1 && l <= 4 ? l : 1; };
  const dailyLoad = (habits) => (habits || []).reduce((a, h) => a + habitLevel(h), 0);
  const meetsMin = (habits, min) => (habits || []).every(h => habitLevel(h) >= (min || 1));
  // Every level is worth a set number of credits a day, sized to the 10,000-credit start: Light 50, Steady 100, Hard 150, Elite 200.
  const START_CREDITS = 10000;
  const LEVEL_CREDITS = [0, 50, 100, 150, 200];
  const habitCredits = (h) => LEVEL_CREDITS[habitLevel(h)];
  // Honor habits (a photo can't prove you did NOT do something) stop at Steady, so trust never pays like proof.
  const HONOR_MAX_LEVEL = 2;
  // A typed habit can be set at most one level above what its words and numbers read as.
  const customMaxLevel = (graded, honor) => Math.min(honor ? HONOR_MAX_LEVEL : 4, habitLevel({ level: graded }) + 1);
  const dailyStake = (habits) => (habits || []).reduce((a, h) => a + habitCredits(h), 0) || LEVEL_CREDITS[1];

  // Proof hours: a habit with a clock time in it can only be proved around that time ("Up by 7am" at 11 PM proves nothing).
  // Read from the title, so typed habits get them too. Minutes of the day, or null when any time works.
  // Only habits picked since proof hours exist (saved with p: 2) are held to them; older campaigns score as they always did.
  const PROOF_V = 2, EVENING = 18 * 60, DAY_END = 24 * 60;
  const UPLOAD_SLACK = 10;   // minutes a proof may land after the hours close (slow uploads)
  function clockAt(t, re, half) {   // half: 'am' or 'pm' when the habit doesn't say
    const m = re.exec(t); if (!m) return null;
    if (/^noon$/i.test(m[1])) return 720;
    const h = Number(m[1]), min = Number(m[2] || 0), ap = m[3] ? m[3].toLowerCase() : null;
    if (h > 23 || h < 1 || min > 59) return null;
    if (h > 12) return h * 60 + min;
    if ((ap || half) === 'pm') return (h === 12 ? (half === 'pm' && !ap ? 24 : 12) : h + 12) * 60 + min;   // "in bed by 12" is midnight
    return (h === 12 ? (half === 'pm' ? 24 : 0) : h) * 60 + min;
  }
  function proofWindow(title) {
    const t = String(title || '').trim(), T = '(noon|\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?\\b';
    const win = (open, close) => ({ open: Math.max(0, open), close: Math.min(DAY_END, close) });
    let c = clockAt(t, new RegExp('\\b(?:up|awake|wake|out of bed)\\b.*?\\b(?:by|at|before)\\s+' + T, 'i'), 'am');
    if (c != null) return win(c - 180, c + 30);
    c = clockAt(t, new RegExp('\\b(?:bed|asleep|sleep|lights out)\\b.*?\\b(?:by|at|before)\\s+' + T, 'i'), 'pm');
    if (c != null) return c >= EVENING ? win(c - 120, c + 30) : null;   // past midnight is the next campaign day
    if (/^no excuses?\b|\bfor the first\b/i.test(t)) return null;
    c = clockAt(t, new RegExp('\\b(?:no|closed)\\b.*?\\bafter\\s+' + T, 'i'), 'pm');
    if (c != null) return c >= DAY_END ? null : /\b(phone|screens?)\b/i.test(t) ? win(c - 60, c + 30) : win(Math.max(c, EVENING), DAY_END);
    c = clockAt(t, new RegExp('\\bno\\b.*?\\bbefore\\s+' + T, 'i'), 'am');
    if (c != null) return win(c, DAY_END);
    // all-day promises: only the evening can show they were kept
    if (/^no[ -]|[ -]free day\b|^under \d|\bunder \d+ ?(m|min|minutes|h|hours?)$|\bno work today\b|\bfast day\b|^grayscale\b/i.test(t)) return win(EVENING, DAY_END);
    return null;
  }
  function proofState(habit, minute) {
    const w = habit && Number(habit.p) >= PROOF_V ? proofWindow(habit.title) : null;
    return !w ? 'open' : minute < w.open ? 'early' : minute > w.close ? 'late' : 'open';
  }
  // making one of these is slow and a campaign needs it once per proof, so each time zone's is kept
  const clocks = {};
  const clock = (tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, hourCycle: 'h23', hour: 'numeric', minute: 'numeric' });
  const clockIn = (tz) => tz ? clocks[tz] || (clocks[tz] = clock(tz)) : clock();   // the phone's own zone can change on a trip, so that one is never kept
  function minuteOfDay(ms, tz) {
    const p = Object.fromEntries(clockIn(tz).formatToParts(new Date(ms)).map(x => [x.type, Number(x.value)]));
    return (p.hour % 24) * 60 + p.minute;
  }
  // The habit's own time zone (where the player picked it), then the campaign's.
  function minuteFor(habit, ms, tz) {
    for (const z of [habit && habit.tz, tz, undefined]) { try { return minuteOfDay(ms, z); } catch (e) { /* unknown zone: try the next */ } }
    return 0;
  }
  // server time decides, so a phone with its clock changed can't get around it
  function offHours(habit, ms, tz) {
    const m = minuteFor(habit, ms, tz), s = proofState(habit, m);
    return s === 'early' || (s === 'late' && proofState(habit, m - UPLOAD_SLACK) === 'late');
  }

  function tableFromCloud(data, today, me) {
    const g = data.league;
    const days = g.days || g.weeks * 7;
    const startMs = g.starts_on ? Date.parse(g.starts_on + 'T00:00:00') : 0;
    // seat colours by join order so no two players at a table share one (card-room tones, no violet)
    const members = data.members.slice().sort((a, b) => String(a.joined_at).localeCompare(String(b.joined_at)))
      .map((m, i) => ({ id: m.user_id, name: (m.profile && m.profile.name) || 'Player', color: SEAT_COLORS[i % SEAT_COLORS.length], habits: m.habits || [] }));
    const ids = members.map(m => m.id);
    const v = {
      v: 3, cloud: true, id: g.id, code: g.code, host: g.created_by, me, name: g.name, days, habitCount: g.habit_count || 3, minLevel: g.min_level || 1,
      punishTier: g.punish_tier || (g.consequence ? 'mark' : null), punishText: g.punish_text || g.consequence || null,
      rewardTier: g.reward_tier || null, rewardText: g.reward_text || null,
      started: !!g.starts_on, day: Math.max(0, Math.min(today, days - 1)), finished: !!g.starts_on && today >= days,
      startChips: START_CREDITS, members, schedule: dailySchedule(ids, days, g.id), feed: [], chips: {}, record: {}, history: {}, streak: {}, done: {}, vault: 0, drops: {}
    };
    v.stake = {}; members.forEach(m => { v.stake[m.id] = dailyStake(m.habits); });
    ids.forEach(id => { v.chips[id] = v.startChips; v.record[id] = { w: 0, l: 0, d: 0 }; v.history[id] = []; v.streak[id] = { cur: 0, best: 0 }; v.done[id] = {}; });
    v.rows = ranked(ids.map(id => ({ id, chips: v.chips[id] })));
    const votesBy = {}, reactsBy = {}, byId = {};
    for (const x of data.votes || []) (votesBy[x.entry_id] = votesBy[x.entry_id] || []).push(x);
    for (const x of data.reactions || []) (reactsBy[x.entry_id] = reactsBy[x.entry_id] || []).push(x);
    for (const e of data.entries) byId[e.id] = e;
    const eligible = members.length - 1;
    const reacts = (id) => { const c = {}, mine = {}; for (const r of reactsBy[id] || []) { c[r.emoji] = (c[r.emoji] || 0) + 1; if (r.user_id === me) mine[r.emoji] = true; } return { reacts: c, mine }; };
    // proofs that count, per member per day
    const ok = {};
    for (const e of data.entries) {
      if (e.kind === 'proof') {
        const vs = votesBy[e.id] || [];
        const rig = vs.length ? susVerdict(vs, eligible) : null;
        const rigged = !!(rig && rig.verdict === 'fake');
        const m = members.find(x => x.id === e.user_id);
        const h = m && m.habits.find(x => x.id === e.habit_id);
        const off = !!h && offHours(h, Date.parse(e.created_at), g.tz);
        if (!rigged && !off) (ok[e.user_id + '|' + e.day] = ok[e.user_id + '|' + e.day] || new Set()).add(e.habit_id);
        v.feed.push(Object.assign({ id: e.id, kind: 'proof', member: e.user_id, habit: h ? h.title : '', habitId: e.habit_id, day: e.day, photo: e.photo_path, challenge: e.challenge,
          rigged, offHours: off, rig: rig && { yes: rig.yes, no: rig.no, verdict: rig.verdict }, myVote: vs.find(x => x.voter_id === me) || null, t: Date.parse(e.created_at) }, reacts(e.id)));
      } else if (e.kind === 'drop') {
        if (e.day != null && ids.includes(e.user_id)) (v.drops[e.day] = v.drops[e.day] || []).push({ id: e.id, member: e.user_id, photo: e.photo_path, challenge: e.challenge || '', t: Date.parse(e.created_at) });
      } else if (e.kind === 'chat') {
        const q = e.reply_to && byId[e.reply_to];
        v.feed.push(Object.assign({ id: e.id, kind: 'chat', member: e.user_id, text: e.body || '', photo: e.photo_path,
          reply: q ? { id: q.id, member: q.user_id, text: q.kind === 'proof' ? 'proof photo' : (q.body || (q.photo_path ? 'photo' : '')) } : null, t: Date.parse(e.created_at) }, reacts(e.id)));
      }
    }
    v.feed.sort((a, b) => a.t - b.t);
    v.tz = g.tz || null;
    const complete = (id, d) => { const m = members.find(x => x.id === id); const s = ok[id + '|' + d]; return !!(m && m.habits.length && s && m.habits.every(h => s.has(h.id))); };
    v.complete = complete;
    v.provedToday = (id, d) => { const m = members.find(x => x.id === id); const st = ok[id + '|' + d]; return m && st ? m.habits.filter(h => st.has(h.id)).map(h => h.id) : []; };
    v.group = { cur: 0, best: 0, lit: false, open: false, clearedToday: 0, n: ids.length, brokeYesterday: false };
    if (!g.starts_on) return v;
    const last = Math.min(today - 1, days - 1); // today is still open
    for (let d = 0; d <= last; d++) {
      const day = v.schedule[d];
      ids.forEach(id => { const c = complete(id, d); v.done[id][d] = c; const s = v.streak[id]; s.cur = c ? s.cur + 1 : 0; s.best = Math.max(s.best, s.cur); });
      for (const [a, b] of day.pairs) {
        const r = settle(v.done[a][d], v.done[b][d], v.stake[a], v.stake[b]);
        v.chips[a] += r.a; v.chips[b] += r.b; v.vault += r.vault;
        // the result is who cleared, not who gained more: with different stakes both clearing is an even day, never a loss (v3.40)
        const da = v.done[a][d], db = v.done[b][d], res = da && !db ? ['w', 'l'] : db && !da ? ['l', 'w'] : ['d', 'd'];
        v.record[a][res[0]]++; v.record[b][res[1]]++;
        v.history[a].push({ day: d, opp: b, result: res[0], chips: r.a });
        v.history[b].push({ day: d, opp: a, result: res[1], chips: r.b });
      }
      if (day.bye) { const r = settleBye(v.done[day.bye][d], v.stake[day.bye]); v.chips[day.bye] += r.a; v.vault += r.vault; v.history[day.bye].push({ day: d, opp: null, result: 'bye', chips: r.a }); }
    }
    v.rows = ranked(ids.map(id => ({ id, chips: v.chips[id] })));
    // v3.51 group streak: days in a row where EVERY player cleared everything. Today counts once it's lit,
    // and an open today never breaks it (it only breaks when a finished day had someone miss).
    { let cur = 0, best = 0; for (let d = 0; d <= last; d++) { cur = ids.length > 1 && ids.every(id => v.done[id][d]) ? cur + 1 : 0; best = Math.max(best, cur); }
      const open = !v.finished && today >= 0 && today < days, clearedToday = open ? ids.filter(id => complete(id, today)).length : 0;
      const lit = open && ids.length > 1 && clearedToday === ids.length;
      v.group = { cur: cur + (lit ? 1 : 0), best: Math.max(best, cur + (lit ? 1 : 0)), lit, open, clearedToday, n: ids.length, brokeYesterday: last >= 0 && cur === 0 && best > 0 }; }
    const daysPlayed = last + 1;
    v.perfect = ids.filter(id => daysPlayed > 0 && Object.values(v.done[id]).filter(Boolean).length === daysPlayed && (!v.finished || daysPlayed === days));
    v.punished = v.finished ? punished(v.rows, v.punishTier, v.perfect) : [];
    v.rewarded = v.finished ? rewarded(v.rows, v.rewardTier) : [];
    return v;
  }

  return {
    SCORING, PUNISHMENTS, TIER_ORDER, BOTS, MAX_HABITS, MONEY_CAP,
    create, roundRobin, prove, endDay, sus, react, points, matchup, standings, pool, addCustom, finish, veto, markServed,
    fromCloud, susVerdict, cloudPool, screenPunishment, DAILY_CHIPS, chipsLeft, losers, consequenceTally, splitChips,
    member, weekOf, streakBefore,
    DROP_WINDOW_MS, DROP_CHALLENGES, dropMinute, dropChallenge,
    STAKE, PUNISH_TIERS, REWARD_TIERS, dailySchedule, settle, settleBye, ranked, punished, rewarded, durationDays, tableFromCloud, seeded, habitLevel, dailyLoad, meetsMin, LEVEL_CREDITS, habitCredits, dailyStake, HONOR_MAX_LEVEL, customMaxLevel, START_CREDITS,
    PROOF_V, proofWindow, proofState, minuteOfDay, minuteFor, offHours
  };
});
