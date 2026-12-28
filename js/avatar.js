/* Vault — the Avatar. A floating figure made of light (Blender Studio base meshes, CC0, sampled by
 * blender/avatar_points.py into assets/avatar/male.bin + female.bin). It grows with the player: every perfect day
 * (all tasks in every live campaign proved) is one level. Each level fills in more of the body and makes it brighter;
 * milestone levels add pieces around it (window.AV_STEPS in app.js names them; KEYS below draw them).
 *
 * window.Avatar.attach(stageEl, { level, sex })   Avatar.set({ level, sex })   Avatar.upgrade(from, to)   Avatar.detach()
 * Reduced motion: no bob/turn/burst, the figure is drawn already formed. No WebGL: stage gets .av-flat.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const V = '4';
const STEEL = new THREE.Color('#8f9bb0'), CREAM = new THREE.Color('#f4efe4'), RED = new THREE.Color('#ff3b2f'), GOLD = new THREE.Color('#f0cf7a');
// level at which each piece appears (keep in step with AV_STEPS in app.js)
const AT = { dial: 1, halo: 2, scan: 3, core: 4, orbit: 5, sparks: 7, cage: 10, orbit2: 14, gold: 21, lattice: 30, aura: 45, crown: 60 };
const bins = {};
let R = null;

function loadBody(sex) {
  if (!bins[sex]) bins[sex] = fetch(`assets/avatar/${sex}.bin?v=${V}`).then(r => { if (!r.ok) throw new Error('avatar'); return r.arrayBuffer(); }).then(buf => {
    const dv = new DataView(buf);
    if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'AVT2') throw new Error('avatar.bin');
    // 'AVT2': n, hasB, then block A (and block B: the athletic build, same points) of int16 xyz/8000 + int8 normal/127
    const n = dv.getUint32(4, true), hasB = dv.getUint32(8, true) === 1;
    const block = (o0) => { const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
      for (let i = 0, o = o0; i < n; i++, o += 9) for (let k = 0; k < 3; k++) { pos[i * 3 + k] = dv.getInt16(o + k * 2, true) / 8000; nor[i * 3 + k] = dv.getInt8(o + 6 + k) / 127; }
      return { pos, nor }; };
    const A = block(12), B = hasB ? block(12 + n * 9) : A;
    return { n, pos: A.pos, nor: A.nor, pos2: B.pos, nor2: B.nor, hasB };
  });
  return bins[sex];
}

// ---------- the body ----------
const bodyVS = `
attribute vec3 aNor; attribute vec3 aPos2; attribute vec3 aNor2; attribute vec4 aRnd; attribute float aIdx;
uniform float uTime, uFill, uFillOld, uSweep, uForm, uBurst, uPx, uScan, uH, uLevel, uBuild;
varying float vA; varying float vRim; varying float vH; varying float vScan; varying float vCore;
void main() {
  vec3 base = mix(position, aPos2, uBuild); vec3 bn = normalize(mix(aNor, aNor2, uBuild) + 1e-5);
  // new points reveal from the feet up as uSweep runs 0 -> 1.2
  float shown = aIdx < uFillOld ? 1.0 : (aIdx < uFill ? smoothstep(0.0, 0.08, uSweep - base.y / uH) : 0.0);
  vec3 p = base + bn * (0.004 * sin(uTime * 1.7 + aRnd.w * 40.0));
  vec3 dir = normalize(aRnd.xyz - 0.5 + 0.0001);
  float f = 1.0 - uForm; f = f * f;
  p += dir * f * (0.9 + aRnd.w * 1.6) + vec3(0.0, f * (aRnd.y - 0.3) * 1.2, 0.0);
  p += bn * uBurst * (0.05 + 0.18 * aRnd.w);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vec3 n = normalize(normalMatrix * bn);
  vRim = 1.0 - abs(dot(n, normalize(-mv.xyz)));
  vH = base.y / uH;
  float s = fract(uTime * 0.16);
  vScan = uScan * exp(-pow((vH - (s * 1.3 - 0.15)) * 26.0, 2.0));
  vCore = exp(-pow(length(base - vec3(0.0, uH * 0.72, 0.02)) * 9.0, 2.0));
  vA = shown * (0.55 + 0.45 * aRnd.z) * (0.25 + 0.75 * uForm);
  gl_PointSize = uPx * (1.0 + 0.9 * aRnd.z + uBurst * 1.5) * (2.4 / -mv.z);
  if (shown < 0.01) gl_PointSize = 0.0;
  gl_Position = projectionMatrix * mv;
}`;
const bodyFS = `
uniform vec3 uBase, uRimC, uAccent; uniform float uBright, uRimK, uCoreK, uBurst;
varying float vA; varying float vRim; varying float vH; varying float vScan; varying float vCore;
void main() {
  vec2 c = gl_PointCoord - 0.5; float d = dot(c, c); if (d > 0.25) discard;
  float a = smoothstep(0.25, 0.0, d);
  float rim = pow(vRim, 2.2);
  vec3 col = mix(uBase * (0.35 + 0.25 * vH), uRimC, rim * uRimK) + uAccent * vCore * uCoreK + vec3(1.0, 0.97, 0.92) * vScan;
  col *= uBright * (0.55 + 0.9 * rim * uRimK) * (1.0 + uBurst * 0.3);
  gl_FragColor = vec4(col * a * vA, 1.0);
}`;

// lines that fade on the far side of their group's centre
const lineVS = `attribute float aA; uniform float uOp; varying float vA;
void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vec4 c = modelViewMatrix * vec4(0.0,0.0,0.0,1.0);
  vA = aA * uOp * mix(0.35, 1.0, smoothstep(0.6, -0.6, mv.z - c.z)); gl_Position = projectionMatrix * mv; }`;
const lineFS = `uniform vec3 uCol; varying float vA; void main(){ gl_FragColor = vec4(uCol * vA, 1.0); }`;
const dotVS = `attribute float aS; uniform float uOp, uPx, uTime; varying float vA;
void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vA = uOp * (0.6 + 0.4 * sin(uTime * 2.0 + aS * 30.0));
  gl_PointSize = uPx * (1.0 + aS * 2.5) * (2.4 / -mv.z); gl_Position = projectionMatrix * mv; }`;
const dotFS = `uniform vec3 uCol; varying float vA; void main(){ vec2 c = gl_PointCoord - 0.5; float d = dot(c,c); if (d > 0.25) discard; gl_FragColor = vec4(uCol * vA * smoothstep(0.25,0.0,d), 1.0); }`;

function lineMat(col) {
  return new THREE.ShaderMaterial({ vertexShader: lineVS, fragmentShader: lineFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uOp: { value: 0 }, uCol: { value: col.clone() } } });
}
function dotMat(col, px) {
  return new THREE.ShaderMaterial({ vertexShader: dotVS, fragmentShader: dotFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uOp: { value: 0 }, uCol: { value: col.clone() }, uPx: { value: px }, uTime: { value: 0 } } });
}
function segs(arr, alpha, mat) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
  g.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(alpha), 1));
  return new THREE.LineSegments(g, mat);
}
function circle(r, seg, y = 0, a = 1, dash = 0) {
  const p = [], al = [];
  for (let i = 0; i < seg; i++) {
    if (dash && i % dash >= dash / 2) continue;
    const t0 = i / seg * Math.PI * 2, t1 = (i + 1) / seg * Math.PI * 2;
    p.push(Math.cos(t0) * r, y, Math.sin(t0) * r, Math.cos(t1) * r, y, Math.sin(t1) * r); al.push(a, a);
  }
  return [p, al];
}
function dots(arr, sizes, mat) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
  g.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(sizes), 1));
  return new THREE.Points(g, mat);
}

// ---------- the pieces around the figure ----------
function buildPieces(H, px, body) {
  const P = {}, mats = [];
  const add = (key, obj, mat) => { P[key] = { obj, mats: Array.isArray(mat) ? mat : [mat], op: 0 }; obj.visible = false; R.scene.add(obj); };
  // floor dial: two rings + ticks, under the feet
  { const m = lineMat(CREAM), g = new THREE.Group();
    const [a, aa] = circle(0.46, 160, 0, 0.7), [b, ba] = circle(0.6, 160, 0, 0.35, 4);
    const t = [], ta = [];
    for (let i = 0; i < 72; i++) { const q = i / 72 * Math.PI * 2, l = i % 6 ? 0.03 : 0.07; t.push(Math.cos(q) * 0.5, 0, Math.sin(q) * 0.5, Math.cos(q) * (0.5 + l), 0, Math.sin(q) * (0.5 + l)); ta.push(0.8, 0.8); }
    g.add(segs(a.concat(b, t), aa.concat(ba, ta), m)); g.position.y = -0.12; add('dial', g, m); }
  // halo ring behind the head
  { const m = lineMat(CREAM), g = new THREE.Group(); const [a, aa] = circle(0.17, 120, 0, 1), [b, ba] = circle(0.205, 120, 0, 0.4, 6);
    const s = segs(a.concat(b), aa.concat(ba), m); s.rotation.x = Math.PI / 2; g.add(s); g.position.set(0, H * 0.985, -0.1); add('halo', g, m); }
  // red core in the chest
  { const m = dotMat(RED, px * 2.2), arr = [], sz = [];
    for (let i = 0; i < 90; i++) { const r = Math.pow(Math.random(), 1.6) * 0.07, q = Math.random() * 6.283, z = (Math.random() - 0.5) * 0.06; arr.push(Math.cos(q) * r, H * 0.72 + Math.sin(q) * r, 0.02 + z); sz.push(Math.random()); }
    add('core', dots(arr, sz, m), m); }
  // first orbit: tilted ring + two satellites
  { const m = lineMat(CREAM), dm = dotMat(CREAM, px * 3), g = new THREE.Group(), spin = new THREE.Group();
    const [a, aa] = circle(0.78, 220, 0, 0.55); spin.add(segs(a, aa, m));
    spin.add(dots([0.78, 0, 0, -0.78 * Math.cos(0.5), 0, 0.78 * Math.sin(0.5)], [1, 0.6], dm));
    g.add(spin); g.rotation.set(0.32, 0, 0.22); g.position.y = H * 0.55; g.userData.spin = spin; add('orbit', g, [m, dm]); }
  // sparks rising around the body
  { const m = dotMat(CREAM, px * 1.4), n = 220, arr = new Float32Array(n * 3), sz = [];
    for (let i = 0; i < n; i++) { const q = Math.random() * 6.283, r = 0.25 + Math.random() * 0.5; arr[i * 3] = Math.cos(q) * r; arr[i * 3 + 1] = Math.random() * H * 1.2; arr[i * 3 + 2] = Math.sin(q) * r; sz.push(Math.random()); }
    const o = dots(arr, sz, m); o.userData.rise = Array.from({ length: n }, () => 0.05 + Math.random() * 0.12); add('sparks', o, m); }
  // geodesic cage
  { const m = lineMat(CREAM), dm = dotMat(CREAM, px * 2.4), ico = new THREE.IcosahedronGeometry(1.05, 1), pa = ico.attributes.position, seen = new Set(), p = [], al = [], vs = [];
    const key = (i) => `${pa.getX(i).toFixed(3)},${pa.getY(i).toFixed(3)},${pa.getZ(i).toFixed(3)}`;
    for (let i = 0; i < pa.count; i += 3) for (const [u, v] of [[i, i + 1], [i + 1, i + 2], [i + 2, i]]) {
      const k = [key(u), key(v)].sort().join('|'); if (seen.has(k)) continue; seen.add(k);
      p.push(pa.getX(u), pa.getY(u), pa.getZ(u), pa.getX(v), pa.getY(v), pa.getZ(v)); al.push(0.4, 0.4);
    }
    const vk = new Set(); for (let i = 0; i < pa.count; i++) { const k = key(i); if (!vk.has(k)) { vk.add(k); vs.push(pa.getX(i), pa.getY(i), pa.getZ(i)); } }
    const g = new THREE.Group(); g.add(segs(p, al, m)); g.add(dots(vs, vs.map(() => Math.random()), dm)); g.position.y = H * 0.52; add('cage', g, [m, dm]); }
  // second orbit (dashed) + a tick dial at the waist
  { const m = lineMat(CREAM), g = new THREE.Group(), spin = new THREE.Group();
    const [a, aa] = circle(0.95, 260, 0, 0.45, 6), t = [], ta = [];
    for (let i = 0; i < 120; i++) { const q = i / 120 * 6.283, l = i % 10 ? 0.025 : 0.06; t.push(Math.cos(q) * 0.66, 0, Math.sin(q) * 0.66, Math.cos(q) * (0.66 + l), 0, Math.sin(q) * (0.66 + l)); ta.push(0.5, 0.5); }
    spin.add(segs(a, aa, m)); const tick = segs(t, ta, m); g.add(spin, tick); g.rotation.set(-0.42, 0, -0.3); g.position.y = H * 0.5; g.userData.spin = spin; add('orbit2', g, m); }
  // lattice: lines joining near points on the body
  { const m = lineMat(GOLD), pts = [], p = [], al = [], N = Math.min(body.n, 900);
    const bp = body.pos2 || body.pos; for (let i = 0; i < N; i++) pts.push([bp[i * 3], bp[i * 3 + 1], bp[i * 3 + 2]]);
    for (let i = 0; i < N; i++) {
      const near = [];
      for (let j = 0; j < N; j++) if (j !== i) { const d = (pts[i][0] - pts[j][0]) ** 2 + (pts[i][1] - pts[j][1]) ** 2 + (pts[i][2] - pts[j][2]) ** 2; if (d < 0.012) near.push([d, j]); }
      near.sort((x, y) => x[0] - y[0]).slice(0, 2).forEach(([, j]) => { if (j > i) { p.push(...pts[i], ...pts[j]); al.push(0.55, 0.55); } });
    }
    add('lattice', segs(p, al, m), m); }
  // aura: a sphere of fine dots
  { const m = dotMat(CREAM, px), arr = [], sz = [], n = 1400, ga = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < n; i++) { const y = 1 - (i / (n - 1)) * 2, r = Math.sqrt(1 - y * y), q = ga * i; arr.push(Math.cos(q) * r * 1.28, y * 1.28 + H * 0.52, Math.sin(q) * r * 1.28); sz.push(Math.random() * 0.4); }
    add('aura', dots(arr, sz, m), m); }
  // crown: shards of light standing over the head
  { const m = lineMat(GOLD), p = [], al = [];
    for (let i = 0; i < 9; i++) { const q = i / 9 * 6.283, r = 0.15, l = i % 3 ? 0.07 : 0.13; p.push(Math.cos(q) * r, 0, Math.sin(q) * r, Math.cos(q) * r * 1.05, l, Math.sin(q) * r * 1.05); al.push(1, 0.1); }
    const g = new THREE.Group(); g.add(segs(p, al, m)); g.position.y = H * 1.03; add('crown', g, m); }
  return P;
}

function targetOp(key, level) { return level >= AT[key] ? 1 : 0; }
function look(level) {
  const g = 1 - Math.exp(-level / 12);
  const b = Math.min(1, level / 30);
  return {
    build: b * b * (3 - 2 * b),   // the male body grows from his starting build into the athletic one by level 30
    fill: 0.34 + 0.66 * (1 - Math.exp(-level / 9)),
    bright: (1.3 + 0.45 * g) * Math.pow(0.34 / (0.34 + 0.66 * (1 - Math.exp(-level / 9))), 0.8),   // denser body = dimmer points, same overall light
    rimK: 0.6 + 0.6 * g,
    base: STEEL.clone().lerp(CREAM, Math.min(1, level / 6)),
    rim: level >= AT.gold ? GOLD : CREAM.clone().lerp(new THREE.Color('#ffffff'), Math.min(1, level / 10)),
    coreK: level >= AT.core ? 0.8 + 0.6 * g : 0,
    scan: level >= AT.scan ? 0.35 + 0.4 * g : 0,
    bloom: 0.45 + 0.5 * g,
  };
}

function attach(stage, opts = {}) {
  if (!stage) return detach();
  if (R && R.stage === stage) { set(opts); return; }
  detach();
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'high-performance' }); }
  catch (e) { stage.classList.add('av-flat'); return; }
  // phones draw at the screen's own sharpness (it was 1.5x, stretched: the fuzzy outline); a slow phone steps down to the old 1.5x
  const phone = Math.min(screen.width, screen.height) < 700, dpr = window.VaultSharp.cap(devicePixelRatio, phone);
  renderer.setPixelRatio(dpr); renderer.setClearColor(0x000000, 0);
  renderer.domElement.className = 'av-canvas'; stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
  const comp = new EffectComposer(renderer); comp.addPass(new RenderPass(scene, cam));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.55, 0.3); comp.addPass(bloom); comp.addPass(new OutputPass());
  R = { stage, renderer, scene, cam, comp, bloom, dpr, level: Math.max(0, opts.level | 0), sex: opts.sex === 'female' ? 'female' : 'male', t0: performance.now(), raf: 0,
    form: reduced ? 1 : 0, burst: 0, sweep: 1.2, fillOld: 0, up: null, pieces: null, body: null, H: 1.7, root: new THREE.Group(), w: 0, h: 0 };
  R.sharp = window.VaultSharp.meter(dpr, phone ? 1.5 : dpr, sharpen);
  scene.add(R.root);
  const ro = new ResizeObserver(size); ro.observe(stage); R.ro = ro;
  // v3.50: stop drawing when the stage is off screen; idle frames run at ~30fps (the sway is slow)
  R.vis = true; R.last = 0;
  R.io = new IntersectionObserver(es => { if (R) R.vis = es[0].isIntersecting; }, { rootMargin: '80px' }); R.io.observe(stage);
  size(); build();
  R.raf = requestAnimationFrame(loop);
}

function build() {
  const r = R, sex = r.sex;
  loadBody(sex).then(b => {
    if (R !== r || r.sex !== sex) return;
    if (r.points) { r.root.remove(r.points); r.points.geometry.dispose(); }
    if (r.pieces) Object.values(r.pieces).forEach(p => { r.scene.remove(p.obj); });
    let ymax = 0; for (let i = 1; i < b.pos.length; i += 3) ymax = Math.max(ymax, b.pos[i]);
    r.H = ymax;
    const g = new THREE.BufferGeometry(), n = b.n, rnd = new Float32Array(n * 4), idx = new Float32Array(n);
    for (let i = 0; i < n; i++) { rnd[i * 4] = Math.random(); rnd[i * 4 + 1] = Math.random(); rnd[i * 4 + 2] = Math.random(); rnd[i * 4 + 3] = Math.random(); idx[i] = i / n; }
    g.setAttribute('position', new THREE.BufferAttribute(b.pos, 3)); g.setAttribute('aNor', new THREE.BufferAttribute(b.nor, 3));
    g.setAttribute('aPos2', new THREE.BufferAttribute(b.pos2, 3)); g.setAttribute('aNor2', new THREE.BufferAttribute(b.nor2, 3));
    g.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4)); g.setAttribute('aIdx', new THREE.BufferAttribute(idx, 1));
    const L = look(r.level);
    r.mat = new THREE.ShaderMaterial({ vertexShader: bodyVS, fragmentShader: bodyFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uFill: { value: L.fill }, uFillOld: { value: L.fill }, uSweep: { value: 1.2 }, uForm: { value: r.form }, uBurst: { value: 0 },
        uPx: { value: 1.45 * r.dpr }, uScan: { value: L.scan }, uH: { value: r.H }, uLevel: { value: r.level }, uBuild: { value: L.build },
        uBase: { value: L.base }, uRimC: { value: L.rim.clone() }, uAccent: { value: RED.clone() }, uBright: { value: L.bright }, uRimK: { value: L.rimK }, uCoreK: { value: L.coreK } } });
    r.points = new THREE.Points(g, r.mat); r.points.frustumCulled = false; r.root.add(r.points);
    r.body = b;
    r.pieces = buildPieces(r.H, 1.25 * r.dpr, b);
    Object.entries(r.pieces).forEach(([k, p]) => { p.op = reduced ? targetOp(k, r.level) : 0; });
    if (!reduced) { r.form = 0; r.formT = performance.now(); }
    size(); r.stage.classList.add('av-ready');   // v3.44: hides the 'Waking your avatar' line
  }).catch(() => { if (R === r) r.stage.classList.add('av-flat'); });
}

function size() {
  if (!R) return;
  const w = R.stage.clientWidth, h = R.stage.clientHeight; if (!w || !h) return;
  R.w = w; R.h = h;
  R.renderer.setSize(w, h, false); R.comp.setSize(w, h);
  // the glow is blurred in texture pixels: give it desktop's 2x size, so it spreads the same and costs no more on a 3x phone
  const g = Math.min(2, R.dpr); R.bloom.setSize(Math.round(w * g), Math.round(h * g)); R.bloom.resolution.set(w / 2, h / 2);
  R.cam.aspect = w / h;
  // fit the figure plus its widest pieces: height ~2.6 world units, width ~2.7
  const vfov = R.cam.fov * Math.PI / 180, needH = 2.45, needW = 2.6;
  const dH = needH / 2 / Math.tan(vfov / 2), dW = needW / 2 / (Math.tan(vfov / 2) * R.cam.aspect);
  R.dist = Math.max(dH, dW);
  R.cam.updateProjectionMatrix();
}

// this phone can't keep up: redraw with fewer pixels, dots keep their size on screen
function sharpen(ratio) {
  const k = ratio / R.dpr; R.dpr = ratio;
  R.renderer.setPixelRatio(ratio); R.comp.setPixelRatio(ratio);
  if (R.mat) R.mat.uniforms.uPx.value *= k;
  if (R.pieces) Object.values(R.pieces).forEach(p => p.mats.forEach(m => { if (m.uniforms.uPx) m.uniforms.uPx.value *= k; }));
  size();
}

function set(opts = {}) {
  if (!R) return;
  if (opts.sex && opts.sex !== R.sex) { R.sex = opts.sex === 'female' ? 'female' : 'male'; if (opts.level != null) R.level = opts.level | 0; build(); return; }
  if (opts.level != null && (opts.level | 0) !== R.level) { R.level = opts.level | 0; applyLook(); }
}
function applyLook() {
  if (!R.mat) return;
  const L = look(R.level), u = R.mat.uniforms;
  u.uBuild.value = L.build;
  u.uFill.value = L.fill; u.uFillOld.value = Math.min(u.uFillOld.value, L.fill); if (!R.up) { u.uFillOld.value = L.fill; u.uSweep.value = 1.2; }
  u.uScan.value = L.scan; u.uBase.value.copy(L.base); u.uRimC.value.copy(L.rim); u.uBright.value = L.bright; u.uRimK.value = L.rimK; u.uCoreK.value = L.coreK;
}
// the level-up moment: glow + a burst out, the new points climb in from the feet, new pieces draw in
function upgrade(from, to) {
  if (!R) return;
  const go = () => {
    if (!R.mat) return setTimeout(go, 120);
    R.level = from | 0; applyLook();
    if (reduced) { R.level = to | 0; applyLook(); Object.entries(R.pieces).forEach(([k, p]) => { p.op = targetOp(k, R.level); }); return; }
    R.up = { t0: performance.now() + (R.form < 1 ? 1600 : 200), from: from | 0, to: to | 0, fillOld: look(from | 0).fill };
  };
  go();
}

function loop(now) {
  if (!R) return;
  R.raf = requestAnimationFrame(loop);
  if (document.hidden || !R.mat || !R.w || !R.vis) return;
  if (R.form >= 1 && !R.up && now - R.last < (reduced ? 500 : 32)) return;
  R.last = now; R.sharp.tick(now);
  const t = (now - R.t0) / 1000, u = R.mat.uniforms;
  if (R.form < 1) { R.form = Math.min(1, (now - (R.formT || now)) / 2200); }
  const fe = 1 - Math.pow(1 - R.form, 3);
  u.uForm.value = fe; u.uTime.value = t;
  // level-up timeline
  let burst = 0, push = 0;
  if (R.up) {
    const k = (now - R.up.t0) / 1000;
    if (k >= 0) {
      if (k < 0.05 && R.level !== R.up.to) { R.level = R.up.to; applyLook(); u.uFillOld.value = R.up.fillOld; u.uSweep.value = 0; }
      burst = k < 0.35 ? k / 0.35 : Math.max(0, 1 - (k - 0.35) / 1.1);
      burst = burst * burst * (3 - 2 * burst);
      push = Math.sin(Math.min(1, k / 3) * Math.PI);
      u.uSweep.value = Math.min(1.2, Math.max(0, (k - 0.3) / 1.6) * 1.2);
      if (k > 3.2) { u.uFillOld.value = u.uFill.value; u.uSweep.value = 1.2; R.up = null; }
    }
  }
  u.uBurst.value = burst * 0.6;
  // pieces fade toward their target; during a level-up they wait for the burst
  const waiting = R.up && (now - R.up.t0) < 700;
  for (const [k, p] of Object.entries(R.pieces)) {
    const target = waiting && !(R.up.from >= AT[k]) ? 0 : targetOp(k, R.level) * fe;
    p.op += (target - p.op) * (reduced ? 1 : 0.035);
    p.obj.visible = p.op > 0.004;
    if (!p.obj.visible) continue;
    p.mats.forEach(m => { m.uniforms.uOp.value = p.op * ({ lattice: 0.35, aura: 0.5, cage: 0.42, orbit2: 0.7 }[k] || 0.9); if (m.uniforms.uTime) m.uniforms.uTime.value = t; });
    const s = 0.9 + 0.1 * p.op; p.obj.scale.setScalar(k === 'halo' || k === 'crown' ? s : 1);
  }
  const P = R.pieces;
  const m = reduced ? 0 : 1;
  const bob = Math.sin(t * 0.9) * 0.035 * m, turn = reduced ? -0.25 : Math.sin(t * 0.17) * 0.55 - 0.1;
  R.root.position.y = bob; R.root.rotation.y = turn;
  P.halo.obj.position.y = R.H * 0.985 + bob; P.halo.obj.rotation.y = turn; P.halo.obj.position.x = Math.sin(turn) * -0.1; P.halo.obj.position.z = Math.cos(turn) * -0.1;
  P.halo.obj.rotation.z = t * 0.15 * m;
  P.core.obj.position.y = bob; P.core.obj.rotation.y = turn;
  P.lattice.obj.position.y = bob; P.lattice.obj.rotation.y = turn;
  P.crown.obj.position.y = R.H * 1.03 + bob; P.crown.obj.rotation.y = t * 0.3 * m;
  P.dial.obj.rotation.y = t * 0.08 * m;
  P.orbit.obj.userData.spin.rotation.y = t * 0.45 * m;
  P.orbit2.obj.userData.spin.rotation.y = -t * 0.22 * m; P.orbit2.obj.rotation.y = t * 0.05 * m;
  P.cage.obj.rotation.y = t * 0.06 * m; P.cage.obj.rotation.x = Math.sin(t * 0.1) * 0.2 * m;
  P.aura.obj.rotation.y = -t * 0.03 * m;
  if (P.sparks.obj.visible && !reduced) {
    const a = P.sparks.obj.geometry.attributes.position, rise = P.sparks.obj.userData.rise;
    for (let i = 0; i < a.count; i++) { let y = a.getY(i) + rise[i] / 60; if (y > R.H * 1.25) y = -0.05; a.setY(i, y); }
    a.needsUpdate = true;
  }
  // camera: slight push in on a level-up
  const d = R.dist * (1 - 0.07 * push);
  R.cam.position.set(0, R.H * 0.55, d); R.cam.lookAt(0, R.H * 0.53, 0);
  R.bloom.strength = look(R.level).bloom * (1 + burst * 0.45); R.bloom.radius = 0.55;
  R.comp.render();
}

function detach() {
  if (!R) return;
  cancelAnimationFrame(R.raf); if (R.ro) R.ro.disconnect(); if (R.io) R.io.disconnect();
  R.renderer.dispose(); R.renderer.domElement.remove();
  R = null;
}

window.Avatar = { attach, set, upgrade, detach, get _R() { return R; } };
window.dispatchEvent(new Event('avatar-ready'));
