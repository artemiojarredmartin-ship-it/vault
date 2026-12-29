'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Cue = require('../js/cue.js');
const area = { x: 0, y: 70, w: 390, h: 705 };
const over = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

test('shows only with real content below, and only before you scroll', () => {
  assert.equal(Cue.more(1400, 844, 0), true);
  assert.equal(Cue.more(844, 844, 0), false);
  assert.equal(Cue.more(880, 844, 0), false, 'a sliver is not worth pointing at');
  assert.equal(Cue.more(1400, 844, 40), false);
});

test('an empty strip: centred, just above the tab bar', () => {
  const s = Cue.pick(area, []);
  assert.equal(s.x + s.w / 2, 195); assert.equal(s.y + s.h, 763); assert.equal(s.line, false);
});

test('it moves off words and controls instead of covering them', () => {
  const button = { x: 16, y: 700, w: 200, h: 50, act: true }, s = Cue.pick(area, [button]);
  assert.ok(!over(s, button)); assert.equal(s.line, false);
  const words = [{ x: 0, y: 400, w: 390, h: 375, act: false }], l = Cue.pick(area, words);
  assert.equal(l.line, true, 'no room for the word: only the line, in the margin'); assert.ok(l.x > 375);
});

test('never on something you can tap, even when the screen is full', () => {
  const wall = { x: 0, y: 70, w: 390, h: 705, act: true };
  assert.equal(Cue.pick(area, [wall]), null);
  const dock = { x: 0, y: 712, w: 390, h: 63, act: true }, words = { x: 0, y: 300, w: 390, h: 412, act: false };
  assert.ok(!over(Cue.pick(area, [dock, words]), dock));
});
