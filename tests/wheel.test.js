const test = require('node:test'), assert = require('node:assert');
const { pose, spring } = require('../js/wheel.js'), F = require('../js/flow.js');

test('the row in the slot is flat, full size and fully lit; the rest bend away and dim', () => {
  const a = pose(0, 140); assert.equal(a.y, 0); assert.equal(Math.abs(a.tilt), 0); assert.equal(a.scale, 1); assert.equal(a.focus, 1); assert.equal(a.fade, 1);
  let last = a; for (const d of [1, 2]) { const q = pose(d, 140), m = pose(-d, 140); assert.ok(q.y > last.y && q.scale < last.scale && q.fade < last.fade); assert.equal(q.y, -m.y); assert.equal(q.focus, 0); last = q; }
  assert.equal(pose(4, 140).fade, 0); assert.ok(pose(9, 140).y <= 140);
});
test('spinning in always lands, and barely overshoots', () => {
  let s = { x: 5, v: 0 }, low = 5, n = 0; while (Math.abs(s.x) > 0.01 || Math.abs(s.v) > 0.05) { s = spring(s, 0.008); low = Math.min(low, s.x); assert.ok(++n < 400); }
  assert.ok(low > -0.1);
});
for (const [name, w, h, rings] of [['small phone', 360, 640, [{ x: 180, y: 180, r: 164 }, { x: 180, y: 472, r: 110 }]], ['big phone', 430, 850, [{ x: 215, y: 215, r: 199 }, { x: 215, y: 542, r: 110 }]], ['laptop', 1440, 760, [{ x: 720, y: 330, r: 290 }, { x: 290, y: 600, r: 112 }]]]) {
  test(`light lines on a ${name}: plenty, on screen, never inside a ring`, () => {
    const { lines } = F.lines(w, h, rings); assert.ok(lines.length > 30 && lines.length < 400, String(lines.length));
    for (const l of lines) for (let i = 0; i < l.p.length; i += 2) { const x = l.p[i], y = l.p[i + 1]; assert.ok(isFinite(x) && isFinite(y)); for (const c of rings) assert.ok(Math.hypot(x - c.x, y - c.y) > c.r * 0.99); }
  });
}
