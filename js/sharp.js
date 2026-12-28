/* Vault: how sharply the 3D scenes draw on this screen.
 * Phones pack 3 real pixels into each layout pixel. Drawing fewer than that and stretching is what looked fuzzy, so
 * phones now start at the screen's own sharpness, and a meter steps a scene down only if this phone can't keep up.
 * Desktop keeps the same 2x cap it always had. Pure rules, no DOM: tests/sharp.test.js. */
(function (root, make) {
  const api = make();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.VaultSharp = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX = 3, SLOW = 40, SAMPLE = 45, STEP = 0.75;   // slower than 25 frames a second, judged on 45 frames in a row

  // the pixel ratio to draw at
  function cap(dpr, phone) { return Math.min(phone ? MAX : 2, Math.max(1, dpr || 1)); }

  // Feed it the time of every animation frame. It calls apply(ratio) when the scene has to drop a step.
  // It judges the middle frame, so one hiccup (a photo loading, a tab switch) never costs sharpness.
  function meter(start, floor, apply) {
    let ratio = start, last = 0, gaps = [];
    return {
      get ratio() { return ratio; },
      tick(now) {
        const gap = last ? now - last : 0; last = now;
        if (!gap || ratio <= floor) return;
        if (gap > 500) { gaps = []; return; }   // the scene was paused or hidden: not slowness
        gaps.push(gap); if (gaps.length < SAMPLE) return;
        const mid = gaps.sort((a, b) => a - b)[SAMPLE >> 1]; gaps = [];
        if (mid > SLOW) { ratio = Math.max(floor, ratio - STEP); apply(ratio); }
      }
    };
  }
  return { cap, meter };
});
