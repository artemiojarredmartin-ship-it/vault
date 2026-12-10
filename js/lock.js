/* Vault — the Settings lock. An exploded combination lock drawn in contour lines (made in Blender:
 * blender/lock_scene.py → assets/settings/lock.bin + lock.json). It turns slowly in space while the dial
 * works a combination: the tumblers pick up one after another, the bolts slide back (unlocked), then lock again.
 * Each settings section is tied to one part with a leader line.
 *
 * window.VaultLock.attach(stageEl, { frame: el, links: [{ part, el }] })   stageEl gets the canvas + an SVG overlay;
 *   the lock is fitted into `frame`'s box; leader lines run from each link el to its part.
 * Lock.focus(part|null)   light one part, dim the rest        Lock.pulse(part)   a flash + a small turn/click
 * Lock.danger(on)         bolts pull back, tinted red          Lock.detach()
 * Parts: dial, spindle, tumblers, cam, housing, bolts. Reduced motion: still, exploded. No WebGL: stage gets .lk-flat.
 */
import * as THREE from 'three';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const CREAM = new THREE.Color('#f2eee6'), RED = new THREE.Color('#ff3b2f');
const LOOP = 16;                               // seconds per combination cycle
const V = '3.24.0';
let R = null, dataP = null;

function loadData() {
  if (!dataP) dataP = Promise.all([
    fetch(`assets/settings/lock.json?v=${V}`).then(r => r.json()),
    fetch(`assets/settings/lock.bin?v=${V}`).then(r => r.arrayBuffer()),
  ]);
  return dataP;
}

const VS = `
attribute float kind;
uniform float uReveal, uSpan;
varying float vA; varying float vK;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float front = clamp(0.5 - (mv.z + uSpan) / (uSpan * 1.6), 0.0, 1.0);
  float rev = smoothstep(position.x - 0.25, position.x + 0.05, mix(-2.2, 2.4, uReveal));
  vA = mix(0.28, 1.0, front) * rev; vK = kind;
}`;
const FS = `
uniform vec3 uCol; uniform float uAlpha, uHi;
varying float vA; varying float vK;
void main() {
  float a = vA * uAlpha * (vK > 0.5 ? 0.95 : 0.36) * uHi;
  gl_FragColor = vec4(uCol * a, 1.0);
}`;

// smooth step between keyed angles (turns): [time, turns]
const COMBO = [[0, 0], [3.2, 3.15], [3.8, 3.15], [6.2, 1.4], [6.8, 1.4], [8.4, 2.05], [12.4, 2.05], [15.4, 3.0], [16, 3.0]];
const ease = (x) => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
function dialAt(t) {
  t = ((t % LOOP) + LOOP) % LOOP;
  for (let i = 1; i < COMBO.length; i++) if (t <= COMBO[i][0]) {
    const [t0, a0] = COMBO[i - 1], [t1, a1] = COMBO[i];
    return a0 + (a1 - a0) * ease((t - t0) / (t1 - t0));
  }
  return COMBO[COMBO.length - 1][1];
}
function unlockAt(t) {         // 0 = locked, 1 = bolts drawn back
  t = ((t % LOOP) + LOOP) % LOOP;
  if (t < 8.6) return 0; if (t < 9.6) return ease(t - 8.6); if (t < 11.6) return 1; if (t < 12.6) return 1 - ease(t - 11.6); return 0;
}

function build(meta, buf) {
  const n = meta.segments, S = meta.scale / 32767;
  const q = new Int16Array(buf, 0, n * 6), kinds = new Uint8Array(buf, n * 12, n);
  const root = new THREE.Group(), parts = {};
  for (const p of meta.parts) {
    const holder = new THREE.Group(); root.add(holder);
    const subs = p.name === 'tumblers' ? [[0.3, 9], [-0.3, 0.3], [-9, -0.3]] : [[-9, 9]];
    const spins = [];
    subs.forEach(([zlo, zhi]) => {
      const pos = [], kd = [];
      for (let i = p.start; i < p.start + p.count; i++) {
        const z = (q[i * 6 + 2] + q[i * 6 + 5]) * 0.5 * S;
        if (z < zlo || z >= zhi) continue;
        for (let k = 0; k < 6; k++) pos.push(q[i * 6 + k] * S);
        kd.push(kinds[i], kinds[i]);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('kind', new THREE.Float32BufferAttribute(kd, 1));
      const mat = new THREE.ShaderMaterial({
        vertexShader: VS, fragmentShader: FS, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uCol: { value: CREAM.clone() }, uAlpha: { value: 1 }, uHi: { value: 1 }, uReveal: { value: reduced ? 1 : 0 }, uSpan: { value: 9 } },
      });
      const ls = new THREE.LineSegments(g, mat); ls.frustumCulled = false;
      const spin = new THREE.Group(); spin.add(ls); holder.add(spin); spins.push({ spin, mat });
    });
    parts[p.name] = { meta: p, holder, spins, hi: 1, hiGoal: 1, flash: 0, red: 0, kick: 0 };
  }
  return { root, parts };
}

function create() {
  const canvas = document.createElement('canvas'); canvas.className = 'lk-canvas';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'lk-lines'); svg.setAttribute('aria-hidden', 'true');
  const L = { canvas, svg, ok: true, el: null, frame: null, links: [], parts: null, running: false, raf: 0, t0: performance.now(), focus: null, danger: 0, dangerGoal: 0, w: 0, h: 0, born: 0, paths: [] };
  try { L.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' }); }
  catch (e) { L.ok = false; return L; }
  L.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); L.renderer.setClearColor(0x000000, 0);
  L.scene = new THREE.Scene();
  L.camera = new THREE.PerspectiveCamera(26, 1, 0.1, 100);
  L.sway = new THREE.Group(); L.tilt = new THREE.Group(); L.turn = new THREE.Group();
  L.sway.add(L.tilt); L.tilt.add(L.turn); L.scene.add(L.sway);
  // lay the lock's axis on a steep diagonal like a data poster: the dial up and to the right, toward you
  L.tilt.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0.52, 0.66, 0.54).normalize());
  // a faint field of dust
  const dn = 260, dp = new Float32Array(dn * 3);
  for (let i = 0; i < dn; i++) { dp[i * 3] = (Math.random() - .5) * 9; dp[i * 3 + 1] = (Math.random() - .5) * 9; dp[i * 3 + 2] = (Math.random() - .5) * 6; }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  L.dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0x8a867e, size: 1.4, sizeAttenuation: false, transparent: true, opacity: .45, depthWrite: false }));
  L.scene.add(L.dust);
  L.ro = new ResizeObserver(() => size(L));
  L.canvas.addEventListener('webglcontextlost', e => e.preventDefault());
  loadData().then(([meta, buf]) => {
    const b = build(meta, buf); L.parts = b.parts; b.root.position.z = -0.85; L.turn.add(b.root); L.born = performance.now();
    if (L.el) { size(L); kick(L); }
  }).catch(() => { L.ok = false; if (L.el) L.el.classList.add('lk-flat'); });
  return L;
}

function size(L) {
  if (!L.el) return;
  const r = L.el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
  L.w = r.width; L.h = r.height;
  L.renderer.setSize(r.width, r.height, false);
  L.canvas.style.width = r.width + 'px'; L.canvas.style.height = r.height + 'px';
  L.svg.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
  // fit the lock (radius ~3.4 units) into the frame box, centred on it
  const f = L.frame ? L.frame.getBoundingClientRect() : r;
  const fh = Math.max(120, Math.min(f.height, f.width * 1.05));
  const k = Math.min(1, (r.width < 700 ? 1.15 : 1));
  const dist = 2.75 / Math.tan(THREE.MathUtils.degToRad(L.camera.fov / 2)) * (r.height / fh) / k;
  L.camera.aspect = r.width / r.height; L.camera.position.set(0, 0, dist); L.camera.lookAt(0, 0, 0);
  const cx = f.left + f.width / 2 - r.left, cy = f.top + f.height / 2 - r.top;
  L.camera.setViewOffset(r.width, r.height, r.width / 2 - cx, r.height / 2 - cy, r.width, r.height);
  L.camera.updateProjectionMatrix();
  if (L.parts) Object.values(L.parts).forEach(p => p.spins.forEach(s => { s.mat.uniforms.uSpan.value = dist; }));
}

const tmp = new THREE.Vector3();
function frame(L, now) {
  const t = reduced ? 9 : (now - L.t0) / 1000;
  const age = (now - L.born) / 1000;
  const ex = reduced ? 1 : ease(Math.min(1, Math.max(0, (age - 0.5) / 1.8)));        // slide apart after the lines draw in
  L.turn.rotation.z = reduced ? 0.3 : 0.3 + t * (Math.PI * 2 / 90);                   // the whole lock rolls on its axis, one turn / 90 s
  L.sway.rotation.y = reduced ? 0 : Math.sin(t * Math.PI * 2 / 26) * 0.42;            // and sways side to side in space
  L.sway.rotation.x = reduced ? 0 : Math.sin(t * Math.PI * 2 / 37) * 0.12;
  L.dust.rotation.y = t * 0.01;
  L.danger += (L.dangerGoal - L.danger) * 0.08;
  const dial = dialAt(t) * Math.PI * 2, un = Math.max(unlockAt(t), L.danger);
  for (const [name, P] of Object.entries(L.parts)) {
    const m = P.meta, a = m.assembled, e = m.exploded;
    P.holder.position.set(a[0] + (e[0] - a[0]) * ex, a[1] + (e[1] - a[1]) * ex, a[2] + (e[2] - a[2]) * ex);
    if (name === 'bolts') P.holder.position.x -= 0.75 * un;
    P.kick *= 0.9;
    P.spins.forEach((s, i) => {
      let ang = 0;
      if (name === 'dial' || name === 'spindle' || name === 'cam') ang = -dial;
      if (name === 'tumblers') ang = -dialAt(t - 0.35 * (i + 1)) * Math.PI * 2 * (1 - 0.18 * i);
      s.spin.rotation.z = ang + P.kick;
      const u = s.mat.uniforms;
      u.uReveal.value = reduced ? 1 : Math.min(1, Math.max(0, (age - 0.08 * Object.keys(L.parts).indexOf(name)) / 1.4));
      P.hiGoal = L.focus ? (L.focus === name ? 1.6 : 0.4) : 1;
      P.hi += (P.hiGoal - P.hi) * 0.12; P.flash *= 0.93;
      u.uHi.value = P.hi + P.flash;
      const red = name === 'bolts' ? L.danger : 0;
      u.uCol.value.copy(CREAM).lerp(RED, Math.min(1, red + (name === 'bolts' ? un * 0.25 : 0)));
    });
  }
  L.renderer.render(L.scene, L.camera);
  leaders(L);
}

function leaders(L) {
  if (!L.links.length || !L.parts) { L.svg.innerHTML = ''; return; }
  const sr = L.el.getBoundingClientRect();
  if (L.paths.length !== L.links.length) {
    L.svg.innerHTML = L.links.map(() => '<path class="lk-l"/><circle class="lk-d" r="2.5"/>').join('');
    L.paths = [...L.svg.querySelectorAll('path')].map((p, i) => ({ p, c: L.svg.querySelectorAll('circle')[i] }));
  }
  const age = (performance.now() - L.born) / 1000;
  L.links.forEach((ln, i) => {
    const P = L.parts[ln.part], E = L.paths[i]; if (!P || !ln.el.isConnected) return;
    const an = P.meta.anchor; tmp.set(an[0], an[1], an[2]); P.holder.localToWorld(tmp); tmp.project(L.camera);
    const ax = (tmp.x + 1) / 2 * L.w, ay = (1 - tmp.y) / 2 * L.h;
    const er = ln.el.getBoundingClientRect();
    const bx = er.left + Math.min(18, er.width / 2) - sr.left, by = er.top - sr.top - 10;
    const midY = Math.min(by - 14, Math.max(ay + 30, by - 60));
    E.p.setAttribute('d', `M${bx.toFixed(1)} ${by.toFixed(1)} V${midY.toFixed(1)} L${ax.toFixed(1)} ${ay.toFixed(1)}`);
    E.c.setAttribute('cx', ax.toFixed(1)); E.c.setAttribute('cy', ay.toFixed(1));
    const on = L.focus === ln.part;
    E.p.classList.toggle('on', on); E.c.classList.toggle('on', on);
    const vis = reduced ? 1 : Math.min(1, Math.max(0, (age - 2.0 - i * 0.12) / 0.6));
    E.p.style.opacity = E.c.style.opacity = (L.focus && !on ? 0.25 : 1) * vis;
  });
}

function loop(L) {
  L.raf = 0;
  if (!L.running || !L.el) return;
  if (!document.hidden && L.parts) frame(L, performance.now());
  if (!reduced) L.raf = requestAnimationFrame(() => loop(L));
}
function kick(L) { if (L.running && !L.raf) L.raf = requestAnimationFrame(() => loop(L)); }

function attach(el, opts = {}) {
  if (!el) return;
  if (!R) R = create();
  if (!R.ok) { el.classList.add('lk-flat'); return; }
  if (R.el !== el || !el.contains(R.canvas)) {
    if (R.el) R.ro.unobserve(R.el);
    const fresh = !R.el || !document.body.contains(R.el);
    R.el = el; el.appendChild(R.canvas); el.appendChild(R.svg); R.ro.observe(el);
    if (opts.frame) R.ro.observe(opts.frame);
    if (fresh) { R.born = performance.now(); R.paths = []; }
  }
  R.frame = opts.frame || null; R.links = opts.links || []; R.paths = [];
  R.running = true; size(R); kick(R);
  if (reduced && R.parts) frame(R, performance.now());
}
function detach() { if (!R) return; R.running = false; if (R.raf) cancelAnimationFrame(R.raf); R.raf = 0; if (R.el) R.ro.unobserve(R.el); R.el = null; }
function focus(part) { if (R) { R.focus = part || null; if (reduced && R.parts && R.el) frame(R, performance.now()); } }
function pulse(part) {
  if (!R || !R.parts || !R.parts[part]) return;
  const P = R.parts[part]; P.flash = 1.1; P.kick = part === 'housing' || part === 'bolts' ? 0 : 0.5;
}
function danger(on) { if (R) R.dangerGoal = on ? 1 : 0; }
addEventListener('resize', () => { if (R && R.el) size(R); });

window.VaultLock = { attach, detach, focus, pulse, danger };
dispatchEvent(new Event('lock-ready'));
