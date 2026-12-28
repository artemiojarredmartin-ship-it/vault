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
  // bounding sphere of the exploded lock (bolts drawn out included), so it can be centred and fitted whole
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  const pts = [];
  for (const p of meta.parts) {
    const e = p.exploded;
    for (let i = p.start; i < p.start + p.count; i += 3) for (let k = 0; k < 6; k += 3) {
      const x = q[i * 6 + k] * S + e[0], y = q[i * 6 + k + 1] * S + e[1], z = q[i * 6 + k + 2] * S + e[2];
      pts.push(x, y, z);
      lo = [Math.min(lo[0], x), Math.min(lo[1], y), Math.min(lo[2], z)]; hi = [Math.max(hi[0], x), Math.max(hi[1], y), Math.max(hi[2], z)];
    }
  }
  const c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  let rad = 0;
  for (let i = 0; i < pts.length; i += 3) rad = Math.max(rad, Math.hypot(pts[i] - c[0], pts[i + 1] - c[1], pts[i + 2] - c[2]));
  root.position.set(-c[0], -c[1], -c[2]);
  return { root, parts, rad };
}

const SMALL = Math.min(screen.width, screen.height) < 700;   // a phone, either way up
function create() {
  const canvas = document.createElement('canvas'); canvas.className = 'lk-canvas';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'lk-lines'); svg.setAttribute('aria-hidden', 'true');
  const L = { canvas, svg, ok: true, el: null, frame: null, links: [], parts: null, running: false, raf: 0, t0: performance.now(), focus: null, danger: 0, dangerGoal: 0, w: 0, h: 0, born: 0, paths: [] };
  try { L.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' }); }
  catch (e) { L.ok = false; return L; }
  L.dpr = window.VaultSharp.cap(devicePixelRatio, SMALL);
  L.sharp = window.VaultSharp.meter(L.dpr, Math.min(L.dpr, 2), (r) => { L.dpr = r; L.renderer.setPixelRatio(r); size(L); });
  L.renderer.setPixelRatio(L.dpr); L.renderer.setClearColor(0x000000, 0);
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
    const b = build(meta, buf); L.parts = b.parts; L.rad = b.rad; L.turn.add(b.root); L.born = L.t0 = performance.now();
    if (L.el) { size(L); kick(L); }  // size() needs L.rad
  }).catch(() => { L.ok = false; if (L.el) L.el.classList.add('lk-flat'); });
  return L;
}

// On phones the canvas lives inside the frame (css: .st .stg-frame > canvas), like the hourglass, so the lock is always
// drawn where its box is. On wider screens it fills the stage behind the whole poster.
const PHONE = matchMedia('(max-width: 760px)');
function mount(L) {
  const host = PHONE.matches && L.frame ? L.frame : L.el;
  if (L.canvas.parentNode !== host) host.appendChild(L.canvas);
  return host === L.frame;
}

function size(L) {
  if (!L.el) return;
  const inFrame = mount(L);
  if (inFrame) L.canvas.style.width = L.canvas.style.height = '';            // css sizes it there
  const r = (inFrame ? L.canvas : L.el).getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
  // setSize wipes the canvas, and iPhones fire resize while the address bar slides: only when it really changed
  const resized = L.w !== r.width || L.h !== r.height || L.at !== L.dpr;
  if (resized) { L.w = r.width; L.h = r.height; L.at = L.dpr; L.renderer.setSize(r.width, r.height, false); }
  if (!inFrame) { L.canvas.style.width = r.width + 'px'; L.canvas.style.height = r.height + 'px'; }
  L.svg.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
  // fit the lock into the frame box: start from its bounding sphere, then measure the real outline it sweeps
  // over a whole cycle of motion (sway, roll, opened out, bolts out) and centre + scale that box in the frame
  let f = L.frame ? L.frame.getBoundingClientRect() : r;
  const fill = inFrame ? 1 : 0.92;   // on phones the canvas runs a little past the frame, so the lock may use all of it
  let fw = f.width * fill, fh = f.height * fill;
  // desktop: the lock is the main focus, so it may use the full height between the header and the section row
  // (and a little past the frame's sides), still clear of the log and description columns
  if (L.below && r.width >= 760) {
    const b = L.below.getBoundingClientRect();
    f = { left: f.left - 40, right: f.right + 40, top: r.top + 12, bottom: b.top - 18 };
    f.width = f.right - f.left; f.height = f.bottom - f.top;
    fw = f.width; fh = f.height;
  }
  const cx = f.left + f.width / 2 - r.left, cy = f.top + f.height / 2 - r.top;
  let dist = (L.rad || 3.4) / Math.sin(THREE.MathUtils.degToRad(L.camera.fov / 2)) * (r.height / Math.max(120, Math.min(fw, fh)));
  let ox = 0, oy = 0;
  L.camera.aspect = r.width / r.height;
  const place = () => {
    L.camera.position.set(0, 0, dist); L.camera.lookAt(0, 0, 0);
    L.camera.setViewOffset(r.width, r.height, r.width / 2 - cx + ox, r.height / 2 - cy + oy, r.width, r.height);
    L.camera.updateProjectionMatrix();
  };
  place();
  if (L.parts) {
    // centre on where the lock sits on average; scale so its furthest reach either side still fits
    for (let it = 0; it < 3; it++) {
      const b = sweep(L); if (!b) break;
      ox += b.cx - cx; oy += b.cy - cy; place();
      const b2 = sweep(L);
      const hx = Math.max(b2.cx - b2.box[0], b2.box[2] - b2.cx), hy = Math.max(b2.cy - b2.box[1], b2.box[3] - b2.cy);
      dist /= Math.min(fw / 2 / hx, fh / 2 / hy); place();
    }
    Object.values(L.parts).forEach(p => p.spins.forEach(s => { s.mat.uniforms.uSpan.value = dist; }));
  }
}

// screen box swept by the opened lock over its whole motion (pose at many moments, project a sample of points)
const sv = new THREE.Vector3();
function sweep(L) {
  let mn = [1e9, 1e9], mx = [-1e9, -1e9];
  const sample = [];
  for (const P of Object.values(L.parts)) for (const s of P.spins) {
    const a = s.spin.children[0].geometry.attributes.position;
    for (let i = 0; i < a.count; i += 29) sample.push([s.spin.children[0], i, a]);
  }
  const span = reduced ? [9] : Array.from({ length: 45 }, (_, i) => i * 2.0);
  let sx = 0, sy = 0;
  for (const t of span) {
    pose(L, t, 1, 0, false);
    L.scene.updateMatrixWorld(true);
    let a0 = 1e9, a1 = 1e9, b0 = -1e9, b1 = -1e9;
    for (const [ls, i, a] of sample) {
      sv.fromBufferAttribute(a, i); ls.localToWorld(sv); sv.project(L.camera);
      const x = (sv.x + 1) / 2 * L.w, y = (1 - sv.y) / 2 * L.h;
      if (x < a0) a0 = x; if (y < a1) a1 = y; if (x > b0) b0 = x; if (y > b1) b1 = y;
    }
    sx += (a0 + b0) / 2; sy += (a1 + b1) / 2;
    mn = [Math.min(mn[0], a0), Math.min(mn[1], a1)]; mx = [Math.max(mx[0], b0), Math.max(mx[1], b1)];
  }
  return mn[0] < 1e8 ? { box: [mn[0], mn[1], mx[0], mx[1]], cx: sx / span.length, cy: sy / span.length } : null;
}

// place every part for time t, opened-ness ex (0 closed … 1 exploded), bolts drawn back un
function pose(L, t, ex, un, live) {
  L.turn.rotation.z = reduced ? 0.3 : 0.3 + t * (Math.PI * 2 / 90);                   // the whole lock rolls on its axis, one turn / 90 s
  L.sway.rotation.y = reduced ? 0 : Math.sin(t * Math.PI * 2 / 26) * 0.42;            // and sways side to side in space
  L.sway.rotation.x = reduced ? 0 : Math.sin(t * Math.PI * 2 / 37) * 0.12;
  const dial = dialAt(t) * Math.PI * 2;
  for (const [name, P] of Object.entries(L.parts)) {
    const m = P.meta, a = m.assembled, e = m.exploded;
    P.holder.position.set(a[0] + (e[0] - a[0]) * ex, a[1] + (e[1] - a[1]) * ex, a[2] + (e[2] - a[2]) * ex);
    if (name === 'bolts') P.holder.position.x -= 0.75 * un;
    P.spins.forEach((s, i) => {
      let ang = 0;
      if (name === 'dial' || name === 'spindle' || name === 'cam') ang = -dial;
      if (name === 'tumblers') ang = -dialAt(t - 0.35 * (i + 1)) * Math.PI * 2 * (1 - 0.18 * i);
      s.spin.rotation.z = ang + (live ? P.kick : 0);
    });
  }
}

const tmp = new THREE.Vector3();
function frame(L, now) {
  const t = reduced ? 9 : (now - L.t0) / 1000;
  const age = (now - L.born) / 1000;
  // arrive as a closed vault: lines draw in, it holds a beat, then opens out into its parts
  const ex = reduced ? 1 : ease(Math.min(1, Math.max(0, (age - 2.0) / 2.0)));
  L.dust.rotation.y = t * 0.01;
  L.danger += (L.dangerGoal - L.danger) * 0.08;
  const un = Math.max(unlockAt(t), L.danger);
  for (const P of Object.values(L.parts)) P.kick *= 0.9;
  pose(L, t, ex, un, true);
  for (const [name, P] of Object.entries(L.parts)) {
    P.spins.forEach((s) => {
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
    const vis = reduced ? 1 : Math.min(1, Math.max(0, (age - 3.8 - i * 0.12) / 0.6));
    E.p.style.opacity = E.c.style.opacity = (L.focus && !on ? 0.25 : 1) * vis;
  });
}

// The opening (closed vault → opens out) must play where you can see it: while the loading screen is up,
// the tab is in the background, or the lock's data is still loading, keep the clock at the start.
function holdStart(L) {
  const now = performance.now();
  if (window.__booting || document.hidden || !L.parts) { L.born = L.t0 = now; L.paths = []; return true; }
  return false;
}
addEventListener('boot-done', () => { if (R && R.el) { R.born = R.t0 = performance.now(); R.paths = []; kick(R); } });
document.addEventListener('visibilitychange', () => {
  if (!R || !R.el || document.hidden) return;
  if ((performance.now() - R.born) / 1000 < 4.5) { R.born = R.t0 = performance.now(); R.paths = []; }   // opened before you saw it: replay
  kick(R);
});
function loop(L) {
  L.raf = 0;
  if (!L.running || !L.el) return;
  if (holdStart(L)) { if (!reduced) L.raf = requestAnimationFrame(() => loop(L)); return; }
  if (L.parts) { L.sharp.tick(performance.now()); frame(L, performance.now()); }
  if (!reduced) L.raf = requestAnimationFrame(() => loop(L));
}
function kick(L) { if (L.running && !L.raf) L.raf = requestAnimationFrame(() => loop(L)); }

function attach(el, opts = {}) {
  if (!el) return;
  if (!R) R = create();
  if (!R.ok) { el.classList.add('lk-flat'); return; }
  if (R.el !== el || R.frame !== (opts.frame || null) || !document.body.contains(R.canvas)) {
    R.ro.disconnect();
    const fresh = !R.el || !document.body.contains(R.el);
    R.el = el; el.appendChild(R.svg); R.ro.observe(el);
    if (opts.frame) R.ro.observe(opts.frame);
    if (fresh) { R.born = R.t0 = performance.now(); R.paths = []; }
  }
  R.frame = opts.frame || null; R.below = opts.below || null; R.links = opts.links || []; R.paths = [];
  R.running = true; size(R); kick(R);
  if (reduced && R.parts) frame(R, performance.now());
}
function detach() { if (!R) return; R.running = false; if (R.raf) cancelAnimationFrame(R.raf); R.raf = 0; R.ro.disconnect(); R.el = null; }
function focus(part) { if (R) { R.focus = part || null; if (reduced && R.parts && R.el) frame(R, performance.now()); } }
function pulse(part) {
  if (!R || !R.parts || !R.parts[part]) return;
  const P = R.parts[part]; P.flash = 1.1; P.kick = part === 'housing' || part === 'bolts' ? 0 : 0.5;
}
function danger(on) { if (R) R.dangerGoal = on ? 1 : 0; }
addEventListener('resize', () => { if (R && R.el) size(R); });

window.VaultLock = { attach, detach, focus, pulse, danger, _R: () => R, _sweep: () => R && R.parts ? sweep(R) : null };
dispatchEvent(new Event('lock-ready'));
