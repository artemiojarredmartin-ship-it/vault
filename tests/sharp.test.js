const test = require('node:test'), assert = require('node:assert');
const S = require('../js/sharp.js');
const run = (m, gap, n, t = 1000) => { for (let i = 0; i < n; i++) m.tick(t += gap); return t; };

test('phones draw at their own sharpness, desktop keeps its 2x cap', () => {
  assert.equal(S.cap(3, true), 3); assert.equal(S.cap(2, true), 2); assert.equal(S.cap(4, true), 3);
  assert.equal(S.cap(3, false), 2); assert.equal(S.cap(1, false), 1); assert.equal(S.cap(undefined, true), 1);
});
test('a smooth phone never drops, not even at a steady 30 frames a second', () => {
  const m = S.meter(3, 1.5, () => assert.fail('dropped')); run(m, 16.7, 400); run(m, 33.4, 400, 9000); assert.equal(m.ratio, 3);
});
test('a struggling phone steps down and stops at the floor', () => {
  const got = [], m = S.meter(3, 1.5, r => got.push(r)); run(m, 60, 400); assert.deepEqual(got, [2.25, 1.5]);
});
test('hiccups and pauses are not slowness', () => {
  const m = S.meter(3, 1.5, () => assert.fail('dropped')); let t = 1000;
  for (let i = 0; i < 300; i++) m.tick(t += i % 5 ? 16.7 : 120);
  m.tick(t += 60000); run(m, 16.7, 100, t + 90000); assert.equal(m.ratio, 3);
});
