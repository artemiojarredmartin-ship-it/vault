/* Vault — the Solo hourglass. Contour-line glass + hexagon frame made in Blender (blender/hourglass_scene.py →
 * assets/solo/hourglass.bin + .json, which also carries the glass profile). The sand is live: it fills the
 * profile with points and shows the real time left on a bet — top = time left, bottom = time gone, a thin stream
 * falls through the neck while the clock runs. It arrives by drawing in, then flipping over (starting the clock).
 *
 * window.VaultGlass.attach(stageEl, { frame })      fit into frame's box
 * VaultGlass.set({ start, end, offset })             a bet's window (ms; offset = app clock offset) — or set(null) = idle
 * VaultGlass.detach()
 */
import * as THREE from 'three';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const CREAM = new THREE.Color('#f2eee6'), RED = new THREE.Color('#ff3b2f');
const V = '3.26.0';
let G = null, dataP = null;
const ease = (x) => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
const clamp01 = (x) => Math.min(1, Math.max(0, x));

function loadData() {
  if (!dataP) dataP = Promise.all([
    fetch(`assets/solo/hourglass.json?v=${V}`).then(r => r.json()),
    fetch(`assets/solo/hourglass.bin?v=${V}`).then(r => r.arrayBuffer()),
  ]);
  return dataP;
}

const LVS = `
attribute float kind;
uniform float uReveal, uSpan;
varying float vA; varying float vK;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float front = clamp(0.5 - (mv.z + uSpan) / (uSpan * 1.6), 0.0, 1.0);
  float rev = smoothstep(position.z - 0.25, position.z + 0.05, mix(-2.2, 2.2, uReveal));
  vA = mix(0.3, 1.0, front) * rev; vK = kind;
}`;
const LFS = `
uniform vec3 uCol; uniform float uAlpha;
varying float vA; varying float vK;
void main() { gl_FragColor = vec4(uCol * vA * uAlpha * (vK > 0.5 ? 0.85 : 0.34), 1.0); }`;

const SVS = `
attribute float rank; attribute float seed;
uniform float uShow, uPx, uSpan; uniform float uStream, uTime, uTopZ, uBotZ;
varying float vA;
void main() {
  vec3 p = position;
  float on = step(rank, uShow);
  if (seed < 0.0) {                       // stream grain: falls from the neck to the pile
    float ph = fract(-seed * 7.31 + uTime * 0.9);
    p.z = mix(uTopZ, uBotZ, ph);
    on = uStream;
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float front = clamp(0.5 - (mv.z + uSpan) / (uSpan * 1.6), 0.0, 1.0);
  vA = on * mix(0.45, 1.0, front);
  gl_PointSize = on > 0.5 ? uPx : 0.0;
}`;
const SFS = `
uniform vec3 uCol; uniform float uAlpha;
varying float vA;
void main() { vec2 c = gl_PointCoord - 0.5; if (dot(c, c) > 0.25) discard; gl_FragColor = vec4(uCol * vA * uAlpha * 0.8, 1.0); }`;

function build(meta, buf) {
  const n = meta.segments, S = meta.scale / 32767;
  const q = new Int16Array(buf, 0, n * 6), kinds = new Uint8Array(buf, n * 12, n);
  const body = new THREE.Group(), mats = [];
  for (const p of meta.parts) {
    const pos = new Float32Array(p.count * 6), kd = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { for (let k = 0; k < 6; k++) pos[i * 6 + k] = q[(p.start + i) * 6 + k] * S; kd[i * 2] = kd[i * 2 + 1] = kinds[p.start + i]; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('kind', new THREE.BufferAttribute(kd, 1));
    const m = new THREE.ShaderMaterial({ vertexShader: LVS, fragmentShader: LFS, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uCol: { value: CREAM.clone() }, uAlpha: { value: 1 }, uReveal: { value: reduced ? 1 : 0 }, uSpan: { value: 9 } } });
    const ls = new THREE.LineSegments(g, m); ls.frustumCulled = false; body.add(ls); mats.push(m);
  }
  // ----- sand: points inside the glass profile, ordered so a "fill amount" shows a natural pile -----
  const prof = meta.parts.find(p => p.profile).profile;
  const rAt = (z) => {
    const u = Math.abs(z);
    for (let i = 1; i < prof.length; i++) { const [z0, r0] = prof[i - 1], [z1, r1] = prof[i]; if (z0 <= u && u <= z1) return r0 + (r1 - r0) * (u - z0) / (z1 - z0); }
    return 0;
  };
  const ZT = prof[prof.length - 1][0];
  const grains = (top) => {
    const pts = [];
    for (let tries = 0; pts.length < 5200 && tries < 200000; tries++) {
      const z = (top ? 1 : -1) * (0.03 + Math.random() * (ZT - 0.06));
      const R = rAt(z) * 0.9; if (R < 0.03) continue;
      const rn = Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2;
      // fill order: bottom pile heaps up in the middle; the top drains from the middle (a crater over the neck)
      const key = top ? z + 0.32 * (1 - rn) : (z + ZT) - 0.28 * (1 - rn);
      pts.push([R * rn * Math.cos(a), R * rn * Math.sin(a), z, key]);
    }
    pts.sort((A, B) => A[3] - B[3]);
    return pts.slice(0, Math.floor(pts.length * 0.62));       // the glass is never filled to the brim
  };
  const sand = {};
  for (const top of [true, false]) {
    const P = grains(top), N = P.length;
    const pos = new Float32Array(N * 3), rank = new Float32Array(N), seed = new Float32Array(N);
    P.forEach((p, i) => { pos[i * 3] = p[0]; pos[i * 3 + 1] = p[1]; pos[i * 3 + 2] = p[2]; rank[i] = (i + 0.5) / N; seed[i] = Math.random(); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('rank', new THREE.BufferAttribute(rank, 1)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({ vertexShader: SVS, fragmentShader: SFS, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uCol: { value: CREAM.clone() }, uAlpha: { value: 0 }, uShow: { value: 0 }, uPx: { value: 2 }, uSpan: { value: 9 }, uStream: { value: 0 }, uTime: { value: 0 }, uTopZ: { value: 0 }, uBotZ: { value: 0 } } });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; body.add(pts);
    sand[top ? 'top' : 'bot'] = { m, keys: P.map(p => p[3]) };
  }
  // the falling stream through the neck
  const SN = 140, sp = new Float32Array(SN * 3), sr = new Float32Array(SN), ss = new Float32Array(SN);
  for (let i = 0; i < SN; i++) { sp[i * 3] = (Math.random() - .5) * 0.018; sp[i * 3 + 1] = (Math.random() - .5) * 0.018; sr[i] = 0; ss[i] = -(i + Math.random()) / SN; }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('rank', new THREE.BufferAttribute(sr, 1)); sg.setAttribute('seed', new THREE.BufferAttribute(ss, 1));
  const sm = sand.top.m.clone(); sm.uniforms = THREE.UniformsUtils.clone(sand.top.m.uniforms);
  const stream = new THREE.Points(sg, sm); stream.frustumCulled = false; body.add(stream);
  sand.stream = { m: sm };
  return { body, mats, sand, ZT };
}

const SMALL = Math.min(screen.width, screen.height) < 700;   // a phone, either way up
function create() {
  const canvas = document.createElement('canvas'); canvas.className = 'gl-canvas';
  const L = { canvas, ok: true, el: null, frame: null, running: false, holding: true, raf: 0, born: 0, w: 0, h: 0, win: null, shown: { top: 0, bot: 0 } };
  try { L.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' }); }
  catch (e) { L.ok = false; return L; }
  L.dpr = window.VaultSharp.cap(devicePixelRatio, SMALL);
  L.sharp = window.VaultSharp.meter(L.dpr, Math.min(L.dpr, 2), (r) => { L.dpr = r; L.renderer.setPixelRatio(r); size(L); });
  L.renderer.setPixelRatio(L.dpr); L.renderer.setClearColor(0x000000, 0);
  L.scene = new THREE.Scene(); L.camera = new THREE.PerspectiveCamera(24, 1, 0.1, 100);
  L.sway = new THREE.Group(); L.spin = new THREE.Group(); L.flip = new THREE.Group();
  L.scene.add(L.sway); L.sway.add(L.spin); L.spin.add(L.flip);
  L.sway.rotation.x = 0.22;                                     // look slightly down onto the top plate
  const dn = 220, dp = new Float32Array(dn * 3);
  for (let i = 0; i < dn; i++) { dp[i * 3] = (Math.random() - .5) * 8; dp[i * 3 + 1] = (Math.random() - .5) * 7; dp[i * 3 + 2] = (Math.random() - .5) * 5; }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  L.dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0x8a867e, size: 1.4, sizeAttenuation: false, transparent: true, opacity: .4, depthWrite: false }));
  L.scene.add(L.dust);
  L.ro = new ResizeObserver(() => size(L));
  L.canvas.addEventListener('webglcontextlost', e => e.preventDefault());
  loadData().then(([meta, buf]) => {
    const b = build(meta, buf); Object.assign(L, { body: b.body, mats: b.mats, sand: b.sand, ZT: b.ZT });
    b.body.rotation.x = -Math.PI / 2;                         // model z (up) → screen up
    L.flip.add(b.body); L.born = performance.now();
    if (L.el) { size(L); kick(L); }
  }).catch(() => { L.ok = false; if (L.el) L.el.classList.add('gl-flat'); });
  return L;
}

// On phones the canvas lives inside the frame (css: .stg-frame > canvas), so it always sits where the hourglass is
// drawn no matter how much text is above it. On wider screens it fills the stage behind the whole poster.
const PHONE = matchMedia('(max-width: 760px)');
function mount(L) {
  const host = PHONE.matches && L.frame ? L.frame : L.el;
  if (L.canvas.parentNode !== host) host.appendChild(L.canvas);
}

function size(L) {
  if (!L.el) return;
  mount(L);
  const inFrame = L.canvas.parentNode === L.frame;
  if (inFrame) { L.canvas.style.width = L.canvas.style.height = ''; }        // css sizes it there
  const r = (inFrame ? L.canvas : L.el).getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
  // setSize wipes the canvas, and iPhones fire resize while the address bar slides: only when it really changed
  const resized = L.w !== r.width || L.h !== r.height;
  if (resized) { L.w = r.width; L.h = r.height; L.renderer.setSize(r.width, r.height, false); }
  if (!inFrame) { L.canvas.style.width = r.width + 'px'; L.canvas.style.height = r.height + 'px'; }
  const f = L.frame ? L.frame.getBoundingClientRect() : r;
  // the hourglass is ~3.6 tall and ~2.6 wide (frame turning included); fit both into the frame box
  const t = Math.tan(THREE.MathUtils.degToRad(L.camera.fov / 2));
  const needH = 3.75 / (f.height * 0.94), needW = 2.75 / (f.width * 0.94);
  const dist = Math.max(needH, needW) * r.height / (2 * t);
  L.camera.aspect = r.width / r.height; L.camera.position.set(0, 0, dist); L.camera.lookAt(0, 0, 0);
  const cx = f.left + f.width / 2 - r.left, cy = f.top + f.height / 2 - r.top;
  L.camera.setViewOffset(r.width, r.height, r.width / 2 - cx, r.height / 2 - cy, r.width, r.height);
  L.camera.updateProjectionMatrix();
  L.dist = dist; L.px = Math.max(1.4, Math.min(2.6, f.height / 260)) * L.dpr;
  if (resized && L.body && !L.holding && L.running) frame(L, performance.now());   // redraw in the same step, so it never blinks
}

function fraction(L) {
  const w = L.win; if (!w) return { f: 0, live: false, urgent: false };
  const nowMs = Date.now() + (w.offset || 0), left = w.end - nowMs, span = Math.max(1, w.end - w.start);
  if (w.draft) return { f: clamp01(Math.sqrt(Math.max(0, left) / (7 * 864e5))), live: false, urgent: left < 3600e3 * 1.05 };
  return { f: clamp01(left / span), live: left > 0, urgent: left > 0 && (left < 3600e3 || left / span < 0.1) };
}

function frame(L, now) {
  const t = (now - L.born) / 1000;
  const T = reduced ? 30 : t;
  // arrival: lines draw in (0–1.3 s), it flips over to start the clock (1.4–2.7 s), then the sand appears
  const flip = reduced ? 1 : ease(clamp01((t - 1.4) / 1.3));
  L.flip.rotation.z = Math.PI * (1 - flip);
  L.spin.rotation.y = reduced ? 0.5 : 0.5 + T * (Math.PI * 2 / 60);
  L.sway.rotation.z = reduced ? 0 : Math.sin(T * Math.PI * 2 / 23) * 0.05;
  L.dust.rotation.y = T * 0.01;
  const reveal = reduced ? 1 : clamp01(t / 1.3);
  const { f, live, urgent } = fraction(L);
  const col = urgent ? RED : CREAM;
  L.mats.forEach(m => { m.uniforms.uReveal.value = reveal; m.uniforms.uSpan.value = L.dist; });
  const sandA = reduced ? 1 : clamp01((t - 2.7) / 0.8);
  // ease the visible amounts toward the targets (so hovering another bet pours, not snaps)
  L.shown.top += (f - L.shown.top) * 0.08; L.shown.bot += ((L.win ? (L.win.draft ? 0 : 1 - f) : 1) - L.shown.bot) * 0.08;
  for (const k of ['top', 'bot']) {
    const u = L.sand[k].m.uniforms;
    u.uShow.value = L.shown[k]; u.uAlpha.value = sandA; u.uPx.value = L.px; u.uSpan.value = L.dist; u.uCol.value.copy(col);
  }
  // stream: from the neck down to the top of the bottom pile
  const keys = L.sand.bot.keys, kb = keys[Math.min(keys.length - 1, Math.floor(L.shown.bot * keys.length))] || 0;
  const pileTop = Math.min(-0.05, kb + 0.28 - L.ZT);
  const su = L.sand.stream.m.uniforms;
  Object.assign(su.uTopZ, { value: -0.02 }); Object.assign(su.uBotZ, { value: pileTop });
  su.uStream.value = live && flip > 0.99 && L.shown.top > 0.002 ? 1 : 0; su.uTime.value = T; su.uAlpha.value = sandA; su.uPx.value = L.px * 0.9; su.uSpan.value = L.dist; su.uCol.value.copy(col);
  L.renderer.render(L.scene, L.camera);
}

function holdStart(L) {
  L.holding = !!(window.__booting || document.hidden || !L.body);
  if (L.holding) L.born = performance.now();
  return L.holding;
}
addEventListener('boot-done', () => { if (G && G.el) { G.born = performance.now(); kick(G); } });
document.addEventListener('visibilitychange', () => {
  if (!G || !G.el || document.hidden) return;
  if ((performance.now() - G.born) / 1000 < 4) G.born = performance.now();
  kick(G);
});
function loop(L) {
  L.raf = 0;
  if (!L.running || !L.el) return;
  if (holdStart(L)) { if (!reduced) L.raf = requestAnimationFrame(() => loop(L)); return; }
  L.sharp.tick(performance.now()); frame(L, performance.now());
  if (!reduced) L.raf = requestAnimationFrame(() => loop(L));
  else setTimeout(() => kick(L), 1000);                     // reduced motion: still, but the sand still counts down
}
function kick(L) { if (L.running && !L.raf) L.raf = requestAnimationFrame(() => loop(L)); }

function attach(el, opts = {}) {
  if (!el) return;
  if (!G) G = create();
  if (!G.ok) { el.classList.add('gl-flat'); return; }
  const fr = opts.frame || null;
  if (G.el !== el || G.frame !== fr || !document.body.contains(G.canvas)) {
    G.ro.disconnect();
    const fresh = !G.el || !document.body.contains(G.canvas);
    G.el = el; G.frame = fr; G.ro.observe(el); if (fr) G.ro.observe(fr);
    if (fresh) { G.born = performance.now(); G.shown = { top: 0, bot: 0 }; }
  }
  G.running = true; size(G); kick(G);
}
function set(win) { if (G) G.win = win && win.end ? win : null; }
function detach() { if (!G) return; G.running = false; if (G.raf) cancelAnimationFrame(G.raf); G.raf = 0; G.ro.disconnect(); G.el = null; }
addEventListener('resize', () => { if (G && G.el) size(G); });

window.VaultGlass = { attach, detach, set, _G: () => G };
dispatchEvent(new Event('glass-ready'));
