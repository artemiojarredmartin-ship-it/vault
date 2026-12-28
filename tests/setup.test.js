const test = require('node:test');
const assert = require('node:assert');
const S = require('../js/setup.js');
const full = () => ({ name: 'Ana', goals: ['fit'], mode: 'friends', level: 'steady', sex: 'female' });
const ix = (k) => S.STEPS.indexOf(k);

test('the body question comes before the plan', () => {
  assert.ok(ix('body') > ix('level')); assert.strictEqual(ix('plan'), ix('body') + 1);
});

test('nobody gets past a question without an answer', () => {
  const blank = { name: '', goals: [], mode: 'friends', level: 'steady', sex: null };
  assert.strictEqual(S.at(blank, 5), ix('name'));
  assert.strictEqual(S.at({ ...full(), goals: [] }, 5), ix('goals'));
  assert.strictEqual(S.at({ ...full(), sex: null }, 5), ix('body'), 'the plan is locked until a body is chosen');
  assert.strictEqual(S.ready({ ...full(), sex: null }), false);
  assert.strictEqual(S.at(full(), 5), ix('plan')); assert.strictEqual(S.ready(full()), true);
});

test('going back works from anywhere and keeps every answer', () => {
  const o = full(), before = JSON.stringify(o);
  for (let i = 5; i >= 0; i--) assert.strictEqual(S.at(o, i), i);
  assert.strictEqual(S.at(o, -1), 0); assert.strictEqual(S.at(o, 99), 5);
  assert.strictEqual(JSON.stringify(o), before);
});

test('only male and female count as chosen; saved choices are respected', () => {
  assert.strictEqual(S.body('male'), 'male'); assert.strictEqual(S.body('female'), 'female');
  for (const x of [null, undefined, '', 'Male', 'x', 1, {}]) assert.strictEqual(S.body(x), null);
});
