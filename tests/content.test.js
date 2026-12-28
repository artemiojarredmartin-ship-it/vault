// Habit catalog, live challenges and grading (js/content.js is plain browser data, so it's loaded in a sandbox).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const win = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/content.js'), 'utf8'), { window: win });
const C = win.Content;
const all = [];
for (const c of C.CATALOG) for (const h of c.habits) for (const [level, title] of h.levels) all.push({ cat: c.id, name: h.name, honor: h.honor, level, title });
const kind = (t) => C.challengeCategory(t).id;

test('every catalog habit gets a challenge written for it, never the generic pool', () => {
  const generic = all.filter(h => kind(h.title) === 'general').map(h => h.title);
  assert.strictEqual(generic.length, 0, 'generic: ' + generic.join(', '));
});

test('habits that used to draw the wrong challenge now draw the right one', () => {
  const want = { 'One small coding exercise': 'screenwork', "Do this week's exercise": 'journal', '5 min breathing exercise': 'quiet', 'Skip one meal': 'honor',
    'Swim 1 km': 'swim', 'Make my bed': 'makebed', 'Sink empty by bed': 'clean', 'Homework done a day early': 'study', 'Three morning pages': 'journal',
    '10 min handstand practice': 'reps', '2 min cold shower': 'shower', 'Sport practice 30 min': 'sport', 'Practice 30 min': 'practice', '8k steps': 'steps' };
  for (const [t, k] of Object.entries(want)) assert.strictEqual(kind(t), k, t);
});

test('typed habits and solo templates still find a fitting challenge', () => {
  const want = { 'wake up by 6:30': 'wake', 'run 4 miles': 'cardio', '60 pushups': 'reps', 'gym': 'gym', 'read my book': 'read', 'no soda': 'honor', 'practice guitar': 'music',
    'Up and outside by 7am': 'wake', 'Study 30 minutes': 'study', 'In bed by 11pm': 'bed', 'No phone after 10pm': 'dock', 'Clean my room': 'clean', 'walk the dog': 'walk' };
  for (const [t, k] of Object.entries(want)) assert.strictEqual(kind(t), k, t);
  assert.strictEqual(kind('zzz'), 'general'); assert.strictEqual(kind(''), 'general');
});

test('every pool has at least 3 challenges and every challenge carries something random', () => {
  for (const c of C.CHALLENGE_CATEGORIES) {
    assert.ok(c.items.length >= 3, c.id);
    for (const t of c.items) assert.match(t, /\{n\}|\{dir\}/, c.id + ': ' + t);
  }
});

test('no challenge asks for a home front, a face in bed, or a photo of the phone taking the photo', () => {
  const bad = /front door|selfie in bed|sweaty|mirror selfie|your phone (face|in a drawer)|photo of your phone/i;
  for (const c of C.CHALLENGE_CATEGORIES) for (const t of c.items) assert.doesNotMatch(t, bad, c.id);
});

test('a drawn challenge has no leftover placeholders and does not repeat', () => {
  let prev;
  for (let i = 0; i < 300; i++) { const p = C.pickChallenge('Run 5 km', prev); assert.doesNotMatch(p.text, /[{}]/); assert.notStrictEqual(p.text, prev); prev = p.text; }
});

test('every challenge can be done with one free hand (the other is holding the phone)', () => {
  for (const c of C.CHALLENGE_CATEGORIES) for (const t of c.items) assert.doesNotMatch(t, /on the other|the other pointing|both hands|your hands\b|other hand/i, c.id);
});

test('challenges fit the 200-character column', () => {
  for (const c of C.CHALLENGE_CATEGORIES) for (const t of c.items) assert.ok(t.length < 160, t);
});

const L = require('../js/league.js');
test('a habit a photo cannot prove never counts above Steady', () => {
  for (const h of all.filter(x => x.honor)) assert.ok(h.level <= L.HONOR_MAX_LEVEL, h.title + ' is level ' + h.level);
  for (const t of ['No nicotine or vaping', 'No candy ever', 'quit energy drinks forever', 'fasting all day', 'No social media today']) {
    assert.strictEqual(C.isHonor(t), true, t); assert.ok(C.gradeHabit(t) <= L.HONOR_MAX_LEVEL, t + ' graded ' + C.gradeHabit(t));
  }
  for (const t of ['Gym 45 min', 'Run 5 km', 'No phone in bed', '3L water, no sugary drinks', '1 hour, phone in another room']) assert.strictEqual(C.isHonor(t), false, t);
});

test('one-time or weekly habits are not paid as daily Hard or Elite ones', () => {
  const lv = (t) => (all.find(h => h.title === t) || {}).level;
  assert.strictEqual(lv('Social apps deleted'), 1);
  assert.strictEqual(lv('Phone charges outside the bedroom'), 2);
  assert.strictEqual(lv('Daily reading plan'), 2);
  assert.strictEqual(lv('Meal-prep the week'), undefined);
});

test('catalog levels stay unique inside a habit (the picker looks them up by level)', () => {
  for (const c of C.CATALOG) for (const h of c.habits) assert.strictEqual(new Set(h.levels.map(x => x[0])).size, h.levels.length, h.name);
});

test('a typed habit can be set one level above what it reads as, not more', () => {
  const max = (t) => L.customMaxLevel(C.gradeHabit(t), C.isHonor(t));
  assert.strictEqual(max('Blink'), 2);
  assert.strictEqual(max('Practice piano 60 min'), 4);
  assert.strictEqual(max('Draw 30 min'), 3);
  assert.strictEqual(max('No candy'), 2);
  assert.strictEqual(max('Run 10 miles'), 4);
});

test('every ready-made campaign loads habits that meet its own minimum level', () => {
  const app = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
  const focus = vm.runInNewContext(app.match(/const PRESET_FOCUS = (\[[\s\S]*?\n  \]);/)[1]), lv = vm.runInNewContext('(' + app.match(/const PRESET_LEVEL = (\{[\s\S]*?\n  \});/)[1] + ')');
  for (const f of focus) for (const l of [1, 2, 3, 4]) for (const [cat, name] of f.habits.slice(0, lv[l].count)) {
    const h = C.CATALOG.find(c => c.id === cat).habits.find(x => x.name === name);
    assert.ok(h, f.name + ': ' + name); assert.ok(h.levels.some(x => x[0] >= l), `${f.name} at level ${l}: ${name}`);
  }
});
