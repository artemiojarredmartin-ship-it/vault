/* Vault — the league ridge. Every player is a peak in a dotted mountain range: the better you're doing,
 * the taller and sharper your mountain (leader tallest). Drawn as a stipple point cloud like a data poster,
 * with a fine spray of dots off the summits. A second instance draws "credits over time": one dotted ridge per
 * player in their colour, with a centre line along each ridge.
 *
 * window.Ridge.attach(el, data)   el = [data-ridge="board" | "trend"] (call after each render; same el = update)
 *   board: { peaks: [{ id, h (0…1), you, lead, name, sub }], tags: element for the peak labels }
 *   trend: { lanes: [{ id, series: [credits…], color, you, name, sub }], span: days shown, tags }
 * Reduced motion: still frame. No WebGL: the section gets .rd-flat.
 */
import * as THREE from 'three';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = Math.min(screen.width, screen.height) < 700;
const MAXP = 16;
const CREAM = new THREE.Color('#f7f2e8'), HOT = new THREE.Color('#ff3b2f');

// label widths are re-measured once the custom font has loaded (measured early they came out too narrow, so edge tags didn't flip)
let fontsOk = false; if (document.fonts) document.fonts.ready.then(() => { fontsOk = true; });

// ---------- tiny seeded noise (CPU, built once per data shape) ----------
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function h2(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
// The noise sits on a grid of random numbers, and one range asks for the same few thousand squares of it millions of times.
// So each square's four corners are worked out once and kept: x, y, then the corners. Its slot is the low bits of x and y.
// Starting from zeros is fine: square 0,0 is the only one they could be mistaken for, and slot 0 is marked as not done.
const grid = new Float64Array((1 << 17) * 6); grid[0] = 0.5;
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, j = ((iy & 255) << 9 | ix & 511) * 6;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  if (grid[j] !== ix || grid[j + 1] !== iy) { grid[j] = ix; grid[j + 1] = iy; grid[j + 2] = h2(ix, iy); grid[j + 3] = h2(ix + 1, iy); grid[j + 4] = h2(ix, iy + 1); grid[j + 5] = h2(ix + 1, iy + 1); }
  const a = grid[j + 2], b = grid[j + 3], c = grid[j + 4], d = grid[j + 5];
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm(x, y) { let s = 0, a = 0.5; for (let i = 0; i < 4; i++) { s += a * vnoise(x, y); x *= 2.03; y *= 2.03; a *= 0.5; } return s; }
// sharp crests: the jagged look of the reference mountains
function ridged(x, y) { let s = 0, a = 0.55; for (let i = 0; i < 4; i++) { const n = 1 - Math.abs(vnoise(x, y) * 2 - 1); s += a * n * n; x *= 2.1; y *= 2.1; a *= 0.5; } return s; }
function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

const VERT = /* glsl */`
uniform float uH[${MAXP}];
uniform float uTime, uGrow, uSize, uScale, uYou, uTop;
uniform vec2 uEdge;   // board ground half-size; dots fade out toward its rims so no hard edge or corner shows (0 = off)
attribute float aBase, aRand, aSpray, aLit;
attribute vec2 aPeak, aShape;
attribute vec3 aCol;
varying float vB, vA, vYou;
varying vec3 vCol;
void main(){
  int i0 = int(aPeak.x), i1 = int(aPeak.y);
  float hp = uH[i0] * aShape.x + uH[i1] * aShape.y;
  float g = clamp((uGrow - aRand * 0.35) / 0.65, 0.0, 1.0);
  g = 1.0 - pow(1.0 - g, 3.0);
  float y = (aBase + hp) * g;
  y += aSpray * (0.15 + 0.5 * hp) * g;                       // dust above the summits
  vec3 p = vec3(position.x, y, position.z);
  p.y += sin(uTime * 0.9 + aRand * 31.0 + position.x * 0.6) * 0.012 * (0.4 + hp);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.7 + aRand * 0.7) * uScale / -mv.z;
  float lift = clamp(y / uTop, 0.0, 1.0);
  vB = (0.3 + 0.7 * pow(lift, 0.6)) * (0.45 + 0.75 * aLit);
  vA = (aSpray > 0.0 ? 0.35 : 1.0) * (0.72 + 0.28 * sin(uTime * 1.7 + aRand * 60.0));
  if (uEdge.x > 0.0) vA *= smoothstep(0.0, 0.3, 1.0 - abs(position.x) / uEdge.x) * smoothstep(0.0, 1.8, uEdge.y - abs(position.z));
  vYou = (float(i0) == uYou ? aShape.x : 0.0) + (float(i1) == uYou ? aShape.y : 0.0);
  vYou = clamp(vYou * 1.6, 0.0, 1.0);
  vCol = aCol;
}`;
const FRAG = /* glsl */`
uniform vec3 uCream, uHot;
uniform float uFade, uUseCol;
varying float vB, vA, vYou;
varying vec3 vCol;
void main(){
  vec2 c = gl_PointCoord - 0.5; float d = length(c);
  if (d > 0.5) discard;
  float soft = smoothstep(0.5, 0.1, d);
  vec3 col = uUseCol > 0.5 ? vCol : mix(uCream, uHot, vYou * 0.85);
  gl_FragColor = vec4(col * min(1.0, vB * 1.25), soft * vA * uFade * (0.45 + 0.75 * vB));
}`;

// ---------- one instance per stage ----------
function create(kind) {
  const R = { kind, el: null, canvas: null, renderer: null, scene: null, camera: null, pts: null, mat: null, sig: '',
    hGoal: new Float32Array(MAXP), hCur: new Float32Array(MAXP), peaks: [], tags: null, tagEls: [], growT: null, running: false, raf: 0,
    mx: 0, my: 0, tx: 0, ty: 0, w: 1, h: 1, top: 5, span: 18, ok: true };
  try {
    R.canvas = document.createElement('canvas');
    R.renderer = new THREE.WebGLRenderer({ canvas: R.canvas, alpha: true, antialias: false, powerPreference: 'high-performance' });
  } catch (e) { R.ok = false; return R; }
  R.dpr = window.VaultSharp.cap(devicePixelRatio, small);
  R.sharp = window.VaultSharp.meter(R.dpr, Math.min(R.dpr, 2), (r) => { R.dpr = r; R.renderer.setPixelRatio(r); size(R); });
  R.renderer.setPixelRatio(R.dpr);
  R.renderer.setClearColor(0x000000, 0);
  R.scene = new THREE.Scene();
  R.camera = new THREE.PerspectiveCamera(kind === 'board' ? 30 : 26, 1, 0.1, 100);
  R.mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uH: { value: R.hCur }, uTime: { value: 0 }, uGrow: { value: reduced ? 1 : 0 }, uSize: { value: kind === 'board' ? 0.019 : 0.015 },
      uScale: { value: 1 }, uYou: { value: -1 }, uTop: { value: 5 }, uEdge: { value: new THREE.Vector2(0, 0) }, uFade: { value: 1 }, uUseCol: { value: kind === 'trend' ? 1 : 0 }, uCream: { value: CREAM }, uHot: { value: HOT } }
  });
  if (kind === 'trend') {
    R.canvas.addEventListener('pointermove', (e) => hoverLane(R, pickLane(R, e.clientX, e.clientY)));
    R.canvas.addEventListener('pointerleave', () => hoverLane(R, -1));
    R.canvas.addEventListener('click', (e) => { const i = pickLane(R, e.clientX, e.clientY); if (i >= 0) dispatchEvent(new CustomEvent('ridge-pick', { detail: { id: R.laneIds[i] } })); });
  }
  // phones drop WebGL when memory is tight; let it come back and redraw instead of staying blank
  R.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); }, false);
  R.canvas.addEventListener('webglcontextrestored', () => { R.last = 0; if (R.data) { if (kind === 'board') setBoard(R, R.data); else setTrend(R, R.data); } paint(R); kick(R); }, false);
  R.ro = new ResizeObserver(() => size(R));
  R.io = new IntersectionObserver(es => { R.vis = es[0].isIntersecting; if (R.vis) kick(R); }, { rootMargin: '120px' });
  R.vis = true;
  addEventListener('pointermove', (e) => { R.tx = e.clientX / innerWidth - 0.5; R.ty = e.clientY / innerHeight - 0.5; kick(R); }, { passive: true });
  return R;
}

function size(R) { if (!R.el) return; measure(R); settle(R); }
// the stage's real size, and the camera to match
function measure(R) {
  const r = R.el.getBoundingClientRect(); R.w = Math.max(1, r.width); R.h = Math.max(1, r.height);
  R.renderer.setSize(R.w, R.h, false);
  R.canvas.style.width = '100%'; R.canvas.style.height = '100%';
  R.camera.aspect = R.w / R.h;
  // wide screens: the range keeps to the left of the leaderboard (the board column is ~30% on the right),
  // so frame it into the left part of the view and slide the picture over
  R.keep = 1; // v3.10: the range owns the whole poster now; the leaderboard folds into a button
  if (R.keep < 1) R.camera.setViewOffset(R.w, R.h, R.w * (1 - R.keep) / 2, 0, R.w, R.h); else R.camera.clearViewOffset();
  R.camera.updateProjectionMatrix();
  R.mat.uniforms.uScale.value = R.h * R.dpr / 2 / Math.tan(R.camera.fov * Math.PI / 360);
}
// a range made for a much wider or narrower stage is made again
function settle(R) {
  if (R.kind === 'board' && R.lastPeaks && R.floorFor) {
    const want = Math.max(R.span / 2 + 1.5, floorHalf(R, R.span));
    if (want > R.floorFor * 1.08 || want < R.floorFor * 0.7) { buildBoard(R, R.lastPeaks); if (!R.rise) R.mat.uniforms.uGrow.value = 1; }
  }
  frameCam(R, 0); draw(R, 0);
}

function frameCam(R, t) {
  const fovH = 2 * Math.atan(Math.tan(R.camera.fov * Math.PI / 360) * R.camera.aspect);
  const board = R.kind === 'board';
  // pull back until the whole range fits across, and the summit fits under the top edge
  const needW = (R.span * (board ? (R.w < 700 ? 0.6 : 0.45) : 0.5) / (R.keep || 1)) / Math.tan(fovH / 2);
  const needH = (Math.max(board ? 6.4 : 0, R.top) * (board ? 0.92 : 1.0)) / Math.tan(R.camera.fov * Math.PI / 360);
  const dist = Math.max(needW, needH, board ? 11 : 8);
  // the credits chart: when the box is wider than the strands, stretch them so day 1 and the last day meet the box edges
  if (!board) { const k = Math.max(1, Math.min(3, dist * Math.tan(fovH / 2) * 0.96 / (TX + 0.5))); R.sx = k; if (R.pts) R.pts.scale.x = k; if (R.lines) R.lines.scale.x = k; }
  R.mx += (R.tx - R.mx) * 0.04; R.my += (R.ty - R.my) * 0.04;
  const sway = reduced ? 0 : Math.sin(t * 0.07) * (board ? 0.1 : 0.05);
  const a = sway + R.mx * (board ? 0.12 : 0.06), el = (board ? 0.2 : 0.3) - R.my * 0.05;
  const look = new THREE.Vector3(0, Math.max(board ? 6.4 : 0, R.top) * (board ? 0.46 : 0.3), 0);
  R.camera.position.set(Math.sin(a) * dist * Math.cos(el), look.y + Math.sin(el) * dist, Math.cos(a) * dist * Math.cos(el));
  R.camera.lookAt(look);
}

// ---------- geometry ----------
// how far the ground has to reach (half-width, world units) so it runs past both screen edges at this size
function floorHalf(R, span) {
  const aspect = (R.w || 1) / (R.h || 1), tv = Math.tan(R.camera.fov * Math.PI / 360), th = tv * aspect;
  const dist = Math.max(span * (R.w < 700 ? 0.6 : 0.45) / th, 8.3 * 0.92 / tv, 11);
  return (dist + 4.2) * th * 1.18;
}
function buildBoard(R, peaks) {
  R.lastPeaks = peaks;
  const n = peaks.length;
  const span = Math.max(9, Math.min(19, 4 + n * 2.6));
  // spread the peaks across the screen: the first sits just right of the credit scale, the last the same distance from the right edge
  const visHalf = floorHalf(R, span) / 1.18;
  const half = n > 1 ? Math.max((span - 4) / 2, visHalf * (R.w < 700 ? 0.66 : 0.6)) : 0;
  const step = n > 1 ? (2 * half) / (n - 1) : 0;
  R.span = span;
  // fixed spots, in join order: spread across, alternating a little front/back
  R.peaks = peaks.map((p, i) => {
    const r = mulberry(hashStr(p.id));
    return { id: p.id, x: n > 1 ? -half + i * step + (i && i < n - 1 ? (r() - 0.5) * step * 0.2 : 0) : 0, z: (i % 2 ? -0.7 : 0.6) + (r() - 0.5) * 0.6,
      w: Math.max(1.0, Math.min(2.3, (step || 3.6) * 0.56)), seed: r() * 100 };
  });
  // the range keeps its density; the ground now runs edge to edge, with extra dots for the extra width
  const X0 = span / 2 + 1.5, X = Math.max(X0, floorHalf(R, span)), Z = 4.2;
  // the ground fades out a little past the outer peaks: far-off floor dots used to pile up into a bright line near the
  // horizon and the floor's corners swung in and out of view with the camera sway (the "glitching corners")
  R.floorFor = X; R.mat.uniforms.uEdge.value.set(Math.min(X, n > 1 ? half * 1.24 + 1.5 : span / 2 + 3), Z);
  const N0 = small ? 70000 : 170000, NP = Math.round(N0 * 0.66), NF = Math.min(Math.round(N0 * 0.48 * X / X0), small ? 110000 : 260000), N = NP + NF;
  const pos = new Float32Array(N * 3), base = new Float32Array(N), rnd = new Float32Array(N), spray = new Float32Array(N),
    pk = new Float32Array(N * 2), sh = new Float32Array(N * 2), lt = new Float32Array(N);
  // a few milliseconds of dots at a time, so the page is there at once and nothing on it stops moving. They show together
  // at the end. A newer range, or leaving the page, drops this one. All in one go when nobody is looking
  const job = R.job = {};
  const more = (k) => { if (R.job !== job) return; const until = document.hidden ? Infinity : performance.now() + 8;
  for (; k < N; k++) {
    if (!(k & 255) && performance.now() > until) { setTimeout(more, 0, k); return; }
    let x, z;
    if (k >= NP || !n) { x = (Math.random() * 2 - 1) * X; z = (Math.random() * 2 - 1) * Z; }
    else { const p = R.peaks[Math.floor(Math.random() * n)]; x = p.x + gauss() * p.w * 0.95; z = p.z + gauss() * p.w * 0.9; }
    x = Math.max(-X, Math.min(X, x)); z = Math.max(-Z, Math.min(Z, z));
    // the floor: low rolling ground that falls away at the edges
    const edge = Math.min(1, Math.min(X - Math.abs(x), Z - Math.abs(z)) / 1.4);
    base[k] = (0.12 + 0.32 * fbm(x * 0.35 + 7, z * 0.35)) * edge;
    // each dot belongs to its two strongest peaks; a jagged shape factor carries the crests
    let b0 = 0, b1 = 0, s0 = 0, s1 = 0, lit = 0.35 + 0.4 * fbm(x * 0.9, z * 0.9 + 3);
    for (let i = 0; i < n; i++) {
      const p = R.peaks[i], dx = (x - p.x) / p.w, dz = (z - p.z) / (p.w * 0.9);
      const d2 = dx * dx + dz * dz;
      if (d2 > 9) continue;
      const g = Math.exp(-d2 * 0.62);
      const jag = 0.62 + 0.62 * ridged(x * 1.05 + p.seed, z * 1.05 - p.seed);
      const s = g * jag * (0.8 + 0.45 * Math.exp(-d2 * 2.6));
      if (s > s0) { b1 = b0; s1 = s0; b0 = i; s0 = s; lit = Math.min(1, 0.25 + 0.9 * Math.pow(jag - 0.62, 1) / 0.62 * 0.8 + 0.35 * g); } else if (s > s1) { b1 = i; s1 = s; }
    }
    pos[k * 3] = x; pos[k * 3 + 1] = 0; pos[k * 3 + 2] = z;
    rnd[k] = Math.random();
    pk[k * 2] = b0; pk[k * 2 + 1] = b1; sh[k * 2] = s0; sh[k * 2 + 1] = s1;
    spray[k] = s0 > 0.35 && Math.random() < 0.07 ? Math.random() : 0;
    lt[k] = s0 < 0.05 ? Math.min(1, lit + 0.3) : lit;   // open ground away from the peaks reads a touch brighter
  }
  R.job = null; setGeo(R, pos, base, rnd, spray, pk, sh, lt); start(R); };
  setTimeout(more, 0, 0);
}

// credits over time: one dotted ridge per player (in their colour) running left to right through the days,
// with a crisp centre line along each ridge so every player's path reads at a glance
const TX = 9;
function laneGeom(n) { const laneW = Math.min(1.3, 6.4 / Math.max(1, n)); return { laneW, Z: laneW * n / 2 }; }
function buildTrend(R, lanes, span) {
  const n = lanes.length;
  let lo = Infinity, hi = -Infinity;
  lanes.forEach(l => l.series.forEach(v => { lo = Math.min(lo, v); hi = Math.max(hi, v); }));
  if (!isFinite(lo)) { lo = 0; hi = 1; }
  const rng = Math.max(20, hi - lo), { laneW, Z } = laneGeom(n);
  R.span = TX * 2 + 1; R.top = 5.2;
  // height of lane L at 0…1 through the shown days (after the last played day it stays level, dim)
  const prof = (L, tx) => {
    const s = L.series.length > 1 ? L.series : [L.series[0] ?? lo, L.series[0] ?? lo];
    const played = (L.series.length - 1) / Math.max(1, span - 1);
    const f = Math.min(tx / Math.max(1e-6, played), 1) * (s.length - 1);
    const i0 = Math.floor(f), i1 = Math.min(s.length - 1, i0 + 1), fr = f - i0, sm = fr * fr * (3 - 2 * fr);
    return { h: 0.35 + 4.6 * ((s[i0] + (s[i1] - s[i0]) * sm) - lo) / rng, fut: tx > played + 0.002, played };
  };
  R.prof = prof;
  const N = small ? 24000 : 52000;
  const pos = new Float32Array(N * 3), base = new Float32Array(N), rnd = new Float32Array(N), spray = new Float32Array(N),
    pk = new Float32Array(N * 2), sh = new Float32Array(N * 2), lt = new Float32Array(N), col = new Float32Array(N * 3);
  const cols = lanes.map(l => new THREE.Color(l.color || '#f3ead2'));
  for (let k = 0; k < N; k++) {
    const li = Math.floor(Math.random() * n), L = lanes[li];
    const tx = Math.random(), x = -TX + tx * 2 * TX;
    const zc = -Z + laneW * (li + 0.5), z = zc + gauss() * laneW * 0.17;
    const p = prof(L, tx), off = Math.abs(z - zc) / (laneW * 0.5);
    const rg = ridged(x * 0.9 + li * 13, z * 2.2);
    const hgt = p.h * Math.max(0, 1 - off * off) * (0.82 + 0.3 * rg);
    pos[k * 3] = x; pos[k * 3 + 1] = 0; pos[k * 3 + 2] = z;
    base[k] = hgt; rnd[k] = Math.random();
    lt[k] = p.fut ? 0.1 : Math.min(1, 0.35 + 0.7 * rg * (1 - off * 0.6));
    pk[k * 2] = 1; pk[k * 2 + 1] = 1;
    col[k * 3] = cols[li].r; col[k * 3 + 1] = cols[li].g; col[k * 3 + 2] = cols[li].b;
    spray[k] = !p.fut && Math.random() < 0.025 ? Math.random() * 0.5 : 0;
  }
  R.hGoal.fill(0); R.hCur.fill(0);
  setGeo(R, pos, base, rnd, spray, pk, sh, lt, col);
  // centre lines
  if (R.lines) { R.scene.remove(R.lines); R.lines.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
  R.lines = new THREE.Group();
  R.ends = [];
  lanes.forEach((L, li) => {
    const zc = -Z + laneW * (li + 0.5), pts = [];
    const played = prof(L, 0).played, steps = 160;
    for (let j = 0; j <= steps; j++) { const tx = j / steps * Math.max(played, 0.0001); pts.push(new THREE.Vector3(-TX + tx * 2 * TX, prof(L, tx).h * 1.02 + 0.04, zc)); }
    const m = new THREE.LineBasicMaterial({ color: cols[li], transparent: true, opacity: L.you ? 1 : 0.85, depthWrite: false });
    R.lines.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), m));
    // the days still to play: a faint level guide
    const fut = [pts[pts.length - 1].clone(), new THREE.Vector3(TX, pts[pts.length - 1].y, zc)];
    R.lines.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(fut), new THREE.LineBasicMaterial({ color: cols[li], transparent: true, opacity: 0.16, depthWrite: false })));
    R.ends.push(pts[pts.length - 1]);
  });
  R.scene.add(R.lines);
  R.laneIds = lanes.map(l => l.id); R.youLane = lanes.findIndex(l => l.you); R.hover = -2;
}
// which strand is under the pointer (screen distance to each centre line, sampled)
function pickLane(R, cx, cy) {
  if (!R.lines) return -1;
  const r = R.el.getBoundingClientRect(), px = cx - r.left, py = cy - r.top;
  let best = -1, bd = 16 * 16;
  R.lines.children.forEach((ln, j) => {
    if (j % 2) return;                                     // skip the faint "days to play" guides
    const a = ln.geometry.attributes.position, sy = R.lines.scale.y;
    for (let k = 0; k < a.count; k += 4) {
      tmp.set(a.getX(k) * (R.sx || 1), a.getY(k) * sy, a.getZ(k)).project(R.camera);
      const dx = (tmp.x + 1) / 2 * R.w - px, dy = (1 - tmp.y) / 2 * R.h - py, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = j / 2; }
    }
  });
  return best;
}
function hoverLane(R, i) {
  if (R.hover === i) return;
  R.hover = i;
  R.canvas.style.cursor = i >= 0 ? 'pointer' : '';
  if (R.lines) R.lines.children.forEach((ln, j) => { if (j % 2 === 0) ln.material.opacity = i < 0 ? (j / 2 === R.youLane ? 1 : 0.85) : j / 2 === i ? 1 : 0.25; });
  R.mat.uniforms.uFade.value = 1;
  (R.tagEls || []).forEach((el, j) => el.classList.toggle('hot', j === i));
  kick(R);
}
function setTrend(R, data) {
  const lanes = data.lanes || [];
  const sig = JSON.stringify([lanes.map(l => [l.id, l.series, l.color]), data.span]);
  R.tags = data.tags || null;
  if (sig !== R.sig) { R.sig = sig; buildTrend(R, lanes, Math.max(2, data.span || 7)); }
  R.mat.uniforms.uTop.value = R.top;
  if (R.tags) {
    R.tags.innerHTML = lanes.map(l => `<button type="button" class="rd-lane${l.you ? ' you' : ''}" style="--c:${l.color}" data-action="pf-open" data-id="${l.id}" aria-label="${l.name}: open stats"><b>${l.name}</b><em>${l.sub || ''}</em></button>`).join('');
    R.tagEls = [...R.tags.children];
    R.tagEls.forEach((el, j) => { el.addEventListener('pointerenter', () => hoverLane(R, j)); el.addEventListener('pointerleave', () => hoverLane(R, -1)); });
  }
}

function clear(R) { if (R.pts) { R.scene.remove(R.pts); R.pts.geometry.dispose(); R.pts = null; } }
function setGeo(R, pos, base, rnd, spray, pk, sh, lt, col) {
  clear(R);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aBase', new THREE.BufferAttribute(base, 1));
  g.setAttribute('aRand', new THREE.BufferAttribute(rnd, 1));
  g.setAttribute('aSpray', new THREE.BufferAttribute(spray, 1));
  g.setAttribute('aPeak', new THREE.BufferAttribute(pk, 2));
  g.setAttribute('aShape', new THREE.BufferAttribute(sh, 2));
  g.setAttribute('aLit', new THREE.BufferAttribute(lt, 1));
  g.setAttribute('aCol', new THREE.BufferAttribute(col || new Float32Array(pos.length), 3));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 40);
  R.pts = new THREE.Points(g, R.mat);
  R.scene.add(R.pts);
}

// ---------- data ----------
function setBoard(R, data) {
  const peaks = (data.peaks || []).slice(0, MAXP);
  const sig = peaks.map(p => p.id).join('|');
  if (sig !== R.sig) { R.sig = sig; clear(R); flatten(R); buildBoard(R, peaks); }   // the last campaign's mountains never show under these names
  let top = 0;
  peaks.forEach((p, i) => { R.hGoal[i] = 1.1 + 6.6 * Math.max(0, Math.min(1, p.h)); top = Math.max(top, R.hGoal[i]); });
  R.top = Math.max(3, top + 0.6);
  R.mat.uniforms.uTop.value = R.top * 0.92;
  R.mat.uniforms.uYou.value = peaks.findIndex(p => p.you);
  R.tags = data.tags || null;
  R.tagData = peaks;
  if (R.tags) {
    // v3.49: a crowded campaign only labels the top 3 and you; everyone else is on the leaderboard
    const keep = peaks.length > 10 ? new Set([...peaks].sort((x, y) => y.h - x.h).slice(0, 3).map(x => x.id)) : null;
    R.tags.innerHTML = peaks.map(p => `<button type="button" class="rd-tag${p.you ? ' you' : ''}${p.lead ? ' lead' : ''}${keep && !p.you && !keep.has(p.id) ? ' minor' : ''}" style="--c:${p.color || '#f3ead2'}" data-action="pf-open" data-id="${p.id}" aria-label="${p.name}: open stats"><i></i><b>${p.name}</b><em>${p.sub || ''}</em></button>`).join('');
    R.tagEls = [...R.tags.children];
  }
}
// ---------- frame ----------
const tmp = new THREE.Vector3();
function draw(R, t) {
  if (!R.ok || !R.el) return;
  for (let i = 0; i < MAXP; i++) R.hCur[i] += (R.hGoal[i] - R.hCur[i]) * (reduced ? 1 : 0.06);
  R.mat.uniforms.uTime.value = t;
  if (R.growT != null) R.mat.uniforms.uGrow.value = Math.min(1, (performance.now() - R.growT) / 2200);
  if (R.lines) { const g = R.mat.uniforms.uGrow.value; R.lines.scale.y = Math.max(0.001, 1 - Math.pow(1 - g, 3)); }
  R.renderer.render(R.scene, R.camera);
  // labels follow the summits
  if (R.tags && R.tagEls.length) {
    const g = R.mat.uniforms.uGrow.value, ease = 1 - Math.pow(1 - Math.min(1, g * 1.1), 3);
    if (R.kind === 'trend') {
      // names sit in a column on the right, each level with its strand's latest point, pushed apart so none overlap
      const ys = (R.ends || []).map((p, i) => { tmp.set(p.x, p.y * ease, p.z).project(R.camera); return { i, y: (1 - tmp.y) / 2 * R.h }; }).sort((a, b) => a.y - b.y);
      for (let k = 1; k < ys.length; k++) if (ys[k].y - ys[k - 1].y < 19) ys[k].y = ys[k - 1].y + 19;
      const over = ys.length ? ys[ys.length - 1].y - (R.h - 10) : 0;
      if (over > 0) ys.forEach(o => { o.y -= over; });
      ys.forEach(o => {
        const el = R.tagEls[o.i]; if (!el) return;
        el.style.transform = `translate(${(R.w + 8).toFixed(1)}px, ${o.y.toFixed(1)}px)`;
        el.style.opacity = String(Math.min(1, Math.max(0, (g - 0.5) * 3)));
      });
    }
    else {
      // dots sit on the summits; labels flip left near the right edge and step up when they would overlap another
      const pts = R.peaks.map((p, i) => { tmp.set(p.x, (0.3 + R.hCur[i] * 1.18) * ease + 0.3, p.z).project(R.camera); return { i, x: (tmp.x + 1) / 2 * R.w, y: (1 - tmp.y) / 2 * R.h }; });
      const boxes = [];
      pts.slice().sort((a, b) => a.y - b.y).forEach(o => {
        const el = R.tagEls[o.i]; if (!el || el.classList.contains('minor')) return;
        if (!el._w || el._wf !== fontsOk) { el._wf = fontsOk; const bw = el.querySelector('b'), ew = el.querySelector('em'); el._w = Math.max(bw ? bw.offsetWidth : 0, ew ? ew.offsetWidth : 0) || 80; }
        const flip = o.x + 10 + el._w > R.w - 16;
        const x0 = flip ? o.x - 10 - el._w : o.x + 10, x1 = x0 + el._w;
        let lift = 0;
        for (let k = 0; k < 7; k++) {
          const y0 = o.y - 16 - lift, y1 = o.y + 9 - lift;
          if (!boxes.some(b => x0 < b[1] + 4 && x1 > b[0] - 4 && y0 < b[3] && y1 > b[2])) break;
          lift += 26;
        }
        boxes.push([x0, x1, o.y - 16 - lift, o.y + 9 - lift]);
        el.classList.toggle('flip', flip);
        el.style.setProperty('--lift', lift + 'px');
        el.style.transform = `translate(${o.x.toFixed(1)}px, ${o.y.toFixed(1)}px)`;
        el.style.opacity = String(Math.min(1, Math.max(0, (g - 0.55) * 3)));
      });
    }
  }
}
function loop(R) {
  if (!R.running) { R.raf = 0; return; }
  if (!R.vis || document.hidden) { R.raf = 0; return; }
  if (!R.job) R.sharp.tick(performance.now()); paint(R);
  const settled = reduced && Math.abs(R.mx - R.tx) < 0.002 && Math.abs(R.my - R.ty) < 0.002;
  R.raf = settled ? 0 : requestAnimationFrame(() => loop(R));
}
function kick(R) { if (R.running && !R.raf) R.raf = requestAnimationFrame(() => loop(R)); }
// flat, until start() lets it rise. With reduced motion it's never flat
function flatten(R) { if (reduced) return; R.rise = true; R.growT = null; R.mat.uniforms.uGrow.value = 0; }
// the range is made: on the first open of the page it rises, after that it just stands there
function start(R) {
  if (R.rise) { R.rise = false; R.growT = performance.now(); if (R.kind === 'board') R.hCur.fill(0); }
  paint(R); kick(R);
}
// one frame right now, without waiting for the browser's animation clock
function paint(R) {
  if (!R.ok || !R.el) return;
  try { const t = (performance.now() - T0) / 1000; frameCam(R, t); draw(R, t); R.last = performance.now(); } catch (e) { console.warn("ridge paint", e); }
}
// Safety net: if frames stop arriving (page opened in the background, a paused animation clock, a missed
// visibility event) the range would sit flat. Every ~0.7 s, any attached range that hasn't drawn lately draws itself.
setInterval(() => Object.values(inst).forEach(R => {
  if (!R.running || !R.el || !document.body.contains(R.el)) return;
  if (performance.now() - (R.last || 0) < 900) return;
  const r = R.el.getBoundingClientRect();
  if (r.bottom > -120 && r.top < innerHeight + 120) R.vis = true;
  if (R.w < 2 || Math.abs(R.w - r.width) > 1 || Math.abs(R.h - r.height) > 1) size(R);
  R.el.classList.add('on');
  paint(R); if (R.raf) { cancelAnimationFrame(R.raf); R.raf = 0; } kick(R);
}), 700);
const T0 = performance.now();

const inst = {};
function attach(el, data) {
  if (!el) return;
  const kind = el.dataset.ridge || 'board';
  const R = inst[kind] || (inst[kind] = create(kind));
  const section = el.closest('.rd, .rd2');
  if (!R.ok) { if (section) section.classList.add('rd-flat'); return; }
  if (R.el !== el || !el.contains(R.canvas)) {
    if (R.el) { R.ro.unobserve(R.el); R.io.unobserve(R.el); }
    const fresh = R.el === null || !document.body.contains(R.el);
    R.el = el; el.appendChild(R.canvas); R.vis = true; if (R.raf) { cancelAnimationFrame(R.raf); R.raf = 0; }
    R.ro.observe(el); R.io.observe(el);
    // first open of the page: the range rises; a re-render inside the page keeps it standing
    if (fresh) flatten(R);
  }
  R.data = data || {};
  measure(R);                                 // first, or the range is made for a stage of no size and then all over again
  if (kind === 'board') setBoard(R, data || {}); else setTrend(R, data || {});
  R.running = true;
  settle(R);
  if (!R.job) start(R);                       // draw straight away, even before the first animation frame
  requestAnimationFrame(() => el.classList.add('on')); setTimeout(() => el.classList.add('on'), 120);
  kick(R);
}
function detach() { Object.values(inst).forEach(R => { R.running = false; if (R.job) { R.job = null; R.sig = ''; } if (R.raf) cancelAnimationFrame(R.raf); R.raf = 0; if (R.el) { R.ro.unobserve(R.el); R.io.unobserve(R.el); } R.el = null; }); }

document.addEventListener('visibilitychange', () => Object.values(inst).forEach(kick));
// are there mountains still on their way up? Their names aren't in place until they are (js/cue.js waits for that)
const rising = () => Object.values(inst).some(R => R.running && (R.job || R.rise || (R.growT != null && performance.now() - R.growT < 1500)));
window.Ridge = { attach, detach, rising, _inst: inst };
window.dispatchEvent(new Event('ridge-ready'));
