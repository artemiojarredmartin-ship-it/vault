const test = require('node:test');
const assert = require('node:assert');
const F = require('../js/folds.js');

test('first visit: the lobby opens on Getting started, a live campaign on your matchup, the rest folded', () => {
  assert.deepStrictEqual(F.SECTIONS.lobby.filter(k => F.isOpen({}, 'a', 'lobby', k)), ['start']);
  assert.deepStrictEqual(F.SECTIONS.live.filter(k => F.isOpen({}, 'a', 'live', k)), ['you']);
});

test('a section stays how you left it, and only in that campaign and phase', () => {
  let s = F.toggle({}, 'a', 'lobby', 'invite');
  assert.strictEqual(F.isOpen(s, 'a', 'lobby', 'invite'), true);
  assert.strictEqual(F.isOpen(s, 'b', 'lobby', 'invite'), false);
  s = F.toggle(s, 'a', 'lobby', 'start');
  assert.strictEqual(F.isOpen(s, 'a', 'lobby', 'start'), false, 'a default-open section can be closed');
  s = F.set(s, 'a', 'live', 'lounge', true);
  assert.strictEqual(F.isOpen(s, 'a', 'lobby', 'lounge'), false);
  assert.strictEqual(F.isOpen(F.parse(JSON.stringify(s)), 'a', 'lobby', 'invite'), true, 'survives a reload');
});

test('changing a store never edits the old one, and unknown sections are ignored', () => {
  const s = Object.freeze({ 'a:lobby': Object.freeze({ start: false }) });
  F.toggle(s, 'a', 'lobby', 'start');
  assert.deepStrictEqual(F.set(s, 'a', 'lobby', 'nope', true), { 'a:lobby': { start: false } });
});

test('broken saves fall back to the defaults', () => {
  for (const bad of [null, '', 'not json', '[]', '"x"', '{"a:lobby":5}', '{"a:lobby":null}']) {
    const s = F.parse(bad);
    assert.strictEqual(F.isOpen(s, 'a', 'lobby', 'start'), true); assert.strictEqual(F.isOpen(s, 'a', 'lobby', 'invite'), false);
  }
});

test('only the newest campaigns are remembered', () => {
  let s = {}; for (let i = 0; i < F.KEEP + 5; i++) s = F.set(s, 'c' + i, 'live', 'credits', true);
  assert.strictEqual(Object.keys(s).length, F.KEEP);
  assert.strictEqual(F.isOpen(s, 'c0', 'live', 'credits'), false); assert.strictEqual(F.isOpen(s, 'c' + (F.KEEP + 4), 'live', 'credits'), true);
});

test('the sample campaign opens on its matchup and its lounge; real ones do not', () => {
  assert.equal(F.isOpen({}, 'example', 'live', 'lounge'), true);
  assert.equal(F.isOpen({}, 'example', 'live', 'credits'), false);
  assert.equal(F.isOpen({}, 'abc', 'live', 'lounge'), false);
  assert.equal(F.isOpen(F.set({}, 'example', 'live', 'lounge', false), 'example', 'live', 'lounge'), false);
});
