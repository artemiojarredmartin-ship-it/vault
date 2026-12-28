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
