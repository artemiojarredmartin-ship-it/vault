/* Vault — the create-league stack. A tall wireframe box with one undulating wire plane per create step
 * (name, season, habit count, stakes, habits), drawn like a scientific cross-section: cream lines that run
 * red where a plane sags, peaks that rise from each answer, falling streaks, a fine grid on the box walls.
 * The active step's plane is lit and moving; finished ones settle; later ones wait, dim and flat.
 * Every frame it also places the HTML around it: the step labels beside each plane (.stk-lab) and the
 * leader line (.stk-lead) from the active plane to the form (.stk-panel).
 *
 * window.Stack.attach(el)   put the canvas in el (.stk-stage, call after each render; null pauses)
 * window.Stack.step(n)      light plane n
 * Reduced motion: still frames. No WebGL: the section gets .stk-flat and CSS lays the labels out as a list.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = Math.min(screen.width, screen.height) < 700;
const N = 5;
const W = 6, D = 6, H = 9;                       // the box
const PY = [3.05, 1.55, 0.1, -1.4, -2.95];       // plane heights, top to bottom = step order
const GRID = small ? 54 : 84;                    // lines per side of a plane
const CREAM = new THREE.Color('#f3ead2'), HOT = new THREE.Color('#ff3b2f');
// severity of the chosen habits (0 calm … 1 every slot Elite), shared by every material
const SEV = { value: 0 }; let sevGoal = 0;
const WHITE = new THREE.Color(0xffffff), EMBER = new THREE.Color('#ff5a4a');

let renderer, scene, camera, composer, bloom, canvas, stage, sect, ok = true;
let running = false, visible = true, raf = 0, lastT = null, introT = null;
const t0 = performance.now();
let cur = 0, leadK = 0, leadGo = false, view = { w: 1, h: 1, mobile: false };
const planes = [], extras = [];
let shell = null, dots = null;   // the box frame + wall grid: rises from a flat square when the page opens
const tmp = new THREE.Vector3();

const NOISE = /* glsl */`
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y); }`;

// the plane's surface: a bowl that sags in the middle, roughened by noise, rippling while lit
const SURF = /* glsl */`
uniform float uTime, uAmp, uSeed, uLit, uIntro, uSev, uKick;
uniform vec4 uSpk[6];   // spikes: centre xz, height, width (all in plane units)
${NOISE}
// mountains of rough peaks rising out of the plane, one per spike; a fresh keystroke makes them shiver
float spikes(vec2 q, float tt){
  float s = 0.0;
  for (int i = 0; i < 6; i++){
    vec4 k = uSpk[i];
    if (k.z <= 0.001) continue;
    vec2 d = q - k.xy; float r = length(d) / k.w;
    float body = exp(-r * r * 2.2);
    float jag = vn(d * 17.0 + float(i) * 7.1 + tt * 0.15) * 0.6 + vn(d * 41.0 - float(i) * 3.3) * 0.4;
    s += k.z * body * (0.62 + 0.6 * jag) * (1.0 + 0.22 * uKick * sin(tt * 26.0 + float(i) * 2.1));
  }
  return s;
}
float surf(vec2 q, out float sag){
  float r2 = dot(q, q);
  float bowl = 1.0 - smoothstep(0.0, 2.0, r2);
  float tt = uTime * (1.0 + 1.6 * uSev);                 // harsher habits: everything churns faster
  float n = vn(q * 1.5 + vec2(uSeed, tt * 0.05)) * 0.65 + vn(q * 3.3 - vec2(tt * 0.07, uSeed * 1.7)) * 0.35;
  float ridge = 1.0 - abs(vn(q * 4.2 + vec2(tt * 0.12, -uSeed)) * 2.0 - 1.0);   // sharp creases
  float amp = uAmp * (1.0 + 0.3 * uSev);
  sag = amp * bowl * (0.45 + 1.0 * n + 0.3 * uSev * ridge);
  float wave = sin(q.x * 3.1 + tt * 0.8 + uSeed) * sin(q.y * 2.7 - tt * 0.6) * (0.07 + 0.1 * uSev) * uLit * bowl;
  return -sag + wave + (n - 0.5) * (0.22 + 0.3 * uSev) * amp;
}`;

function planeMat(seed) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uSev: SEV, uKick: { value: 0 }, uSpk: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, 0.2)) }, uTime: { value: 0 }, uAmp: { value: 0.2 }, uSeed: { value: seed }, uLit: { value: 0 }, uIntro: { value: 0 },
      uOp: { value: 0.15 }, uRed: { value: 0.1 }, uCream: { value: CREAM }, uHot: { value: HOT } },
    vertexShader: /* glsl */`${SURF}
      varying float vSag, vEdge, vPeak;
      void main(){
        vec2 q = position.xz; float sag;
        float y = surf(q, sag);
        float sp = spikes(q, uTime);
        y += sp; vPeak = clamp(sp * 1.1, 0.0, 1.0);
        vSag = clamp(sag / max(0.05, uAmp * (1.0 + 0.3 * uSev) * 1.25), 0.0, 1.0);
        vEdge = 1.0 - smoothstep(0.8, 1.0, max(abs(q.x), abs(q.y)));
        float k = uIntro;
        // opening: the plane grows out of its centre dot (flat at first, taking its shape as it spreads)
        vec3 p = vec3(q.x * ${(W / 2 * 0.94).toFixed(3)} * k, y * k, q.y * ${(D / 2 * 0.94).toFixed(3)} * k);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uOp, uRed, uIntro, uSev; uniform vec3 uCream, uHot;
      varying float vSag, vEdge, vPeak;
      void main(){
        // the red spreads from the deepest sag toward the rim, and deepens to blood as severity climbs
        float hot = smoothstep(0.12 - 0.3 * uSev, 0.85 - 0.45 * uSev, vSag) * min(1.0, uRed + 0.6 * uSev);
        vec3 hotC = mix(uHot, vec3(0.62, 0.0, 0.03), uSev * smoothstep(0.3, 1.0, vSag));
        vec3 cream = mix(uCream, vec3(0.95, 0.42, 0.32), 0.45 * uSev);
        vec3 c = mix(mix(cream, hotC, hot), vec3(1.0, 0.97, 0.92), vPeak * 0.65);   // the peaks run white like the reference
        float a = uOp * sqrt(uIntro) * (0.4 + 0.6 * vEdge) * (0.8 + 0.7 * hot) * (1.0 - 0.15 * uSev) * (1.0 + 0.7 * vPeak);
        gl_FragColor = vec4(c, a);
      }`
  });
}
function gridGeo() {
  const v = [], s = 2 / GRID;
  for (let i = 0; i <= GRID; i++) {
    const a = -1 + i * s;
    for (let j = 0; j < GRID; j++) {
      const b0 = -1 + j * s, b1 = b0 + s;
      v.push(b0, 0, a, b1, 0, a, a, 0, b0, a, 0, b1);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); return g;
}
function lines(verts, op, color = 0xffffff) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending });
  const l = new THREE.LineSegments(g, m); l.userData.op = op; return l;
}
// fine grid on the box walls (the dense mesh in the reference)
function wallGrid() {
  const v = [], hw = W / 2 * 0.985, hd = D / 2 * 0.985, hh = H / 2 * 0.985, st = 0.1;
  for (let y = -hh; y <= hh; y += st) v.push(-hw, y, -hd, hw, y, -hd, hw, y, -hd, hw, y, hd, hw, y, hd, -hw, y, hd, -hw, y, hd, -hw, y, -hd);
  for (let x = -hw; x <= hw + 1e-6; x += st) v.push(x, -hh, -hd, x, hh, -hd, x, -hh, hd, x, hh, hd, x, hh, -hd, x, hh, hd);
  for (let z = -hd; z <= hd + 1e-6; z += st) v.push(-hw, -hh, z, -hw, hh, z, hw, -hh, z, hw, hh, z, -hw, hh, z, hw, hh, z);
  return lines(v, 0.022);
}
// thin streaks falling through the stack
function streaks() {
  const n = small ? 120 : 220, pos = [], seed = [], rnd = mulberry(3);
  for (let i = 0; i < n; i++) {
    const x = (rnd() * 2 - 1) * W / 2 * 0.9, z = (rnd() * 2 - 1) * D / 2 * 0.9, y0 = rnd() * H, sp = 0.25 + rnd() * 0.7, len = 0.25 + rnd() * 0.9;
    pos.push(x, 0, z, x, 1, z); seed.push(y0, sp, len, y0, sp, len);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aS', new THREE.Float32BufferAttribute(seed, 3));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uSev: SEV, uTime: { value: 0 }, uOp: { value: 0.16 } },
    vertexShader: /* glsl */`uniform float uTime, uSev; attribute vec3 aS; varying float vA;
      void main(){ float head = ${(H / 2).toFixed(2)} - mod(aS.x + uTime * aS.y * (1.0 + 2.0 * uSev), ${H.toFixed(2)});
        float y = head + position.y * aS.z;
        vA = (1.0 - position.y) * smoothstep(${(-H / 2).toFixed(2)}, ${(-H / 2 + 1).toFixed(2)}, y) * (1.0 - smoothstep(${(H / 2 - 1).toFixed(2)}, ${(H / 2).toFixed(2)}, y));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x, y, position.z, 1.0); }`,
    fragmentShader: /* glsl */`uniform float uOp, uSev; varying float vA; void main(){ gl_FragColor = vec4(mix(vec3(0.95, 0.93, 0.88), vec3(1.0, 0.25, 0.18), uSev), uOp * vA * (1.0 + uSev)); }`
  });
  return new THREE.LineSegments(g, m);
}
// one seed dot per plane at its centre: they appear top to bottom, then fade as the planes open out of them
const T_DOT = 1.7, T_GAP = 0.24, T_OPEN = T_DOT + T_GAP * (N - 1) + 0.45;
function seedDots() {
  const pos = [], idx = [];
  PY.forEach((y, i) => { pos.push(0, y, 0); idx.push(i); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aI', new THREE.Float32BufferAttribute(idx, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    uniforms: { uT: { value: 0 }, uPx: { value: Math.min(devicePixelRatio || 1, 2) } },
    vertexShader: /* glsl */`uniform float uT, uPx; attribute float aI; varying float vA;
      void main(){
        float on = clamp((uT - ${T_DOT.toFixed(2)} - aI * ${T_GAP.toFixed(2)}) / 0.22, 0.0, 1.0);
        float off = clamp((uT - ${T_OPEN.toFixed(2)}) / 0.9, 0.0, 1.0);
        float pop = 1.0 + 0.8 * on * (1.0 - on);   // a little swell as it lands
        vA = on * (1.0 - off);
        gl_PointSize = 13.0 * uPx * pop;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`varying float vA;
      void main(){
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float core = smoothstep(0.32, 0.0, d), halo = smoothstep(1.0, 0.2, d) * 0.45;
        vec3 c = mix(vec3(1.0, 0.25, 0.18), vec3(1.0, 0.96, 0.9), core);
        gl_FragColor = vec4(c, (core + halo) * vA);
      }`
  });
  const p = new THREE.Points(g, m); p.renderOrder = 5; return p;
}
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function build() {
  canvas = document.createElement('canvas');
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' }); }
  catch (e) { ok = false; return; }
  renderer.setPixelRatio(small ? Math.min(devicePixelRatio || 1, 2) : Math.min(devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(26, 1, 0.1, 200);
  // the box: two frames (the outer one a touch larger and fainter) and the fine wall grid
  const box = new THREE.BoxGeometry(W, H, D);
  const e1 = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.26, depthWrite: false }));
  const e2 = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W * 1.05, H * 1.025, D * 1.05)), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.09, depthWrite: false }));
  e1.userData.op = 0.26; e2.userData.op = 0.09;
  const wg = wallGrid();
  e1.userData.shell = e2.userData.shell = wg.userData.shell = true;
  shell = new THREE.Group(); shell.add(e1, e2, wg); scene.add(shell);
  dots = seedDots(); scene.add(dots);
  const fall = streaks();
  extras.push(e1, e2, wg, fall);
  scene.add(fall);
  const geo = gridGeo();
  for (let i = 0; i < N; i++) {
    const m = planeMat(i * 3.7 + 1.3), l = new THREE.LineSegments(geo, m);
    l.position.y = PY[i]; l.renderOrder = 2; scene.add(l);
    planes.push({ l, m, s: { op: 0.15, amp: 0.2, red: 0.1, lit: 0 }, spk: Array.from({ length: 6 }, () => ({ x: 0, z: 0, h: 0, w: 0.2 })), goal: [], text: '', kick: 0 });
  }
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.22, 0.35, 0.35);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
}

// what each plane should look like for the current step
function target(i) {
  if (i === cur) return { op: 0.62, amp: 0.85 + i * 0.12, red: 1, lit: 1 };
  if (i < cur) return { op: 0.36, amp: 0.55 + i * 0.1, red: 0.8, lit: 0.25 };
  return { op: 0.2, amp: 0.32 + i * 0.06, red: 0.45, lit: 0 };
}

function frame() {
  const r = stage.getBoundingClientRect();
  const w = Math.max(1, r.width), h = Math.max(1, r.height);
  view = { w, h, mobile: w < 760 };
  renderer.setSize(w, h, false); composer.setSize(w, h);
  camera.aspect = w / h;
  // fit the box's height into a share of the stage, then slide it to its spot on screen
  const fit = view.mobile ? 0.56 : 0.66;
  const dist = (H * 0.62) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / fit;
  camera.userData.dist = dist;
  const sx = view.mobile ? 0.53 : (w > 1100 ? 0.33 : 0.3), sy = view.mobile ? 0.53 : 0.53;
  camera.setViewOffset(w, h, (0.5 - sx) * w, (0.5 - sy) * h, w, h);
  camera.updateProjectionMatrix();
}
function place(t) {
  const a = 0.6 + Math.sin(t * 0.11) * 0.06, e = 0.3 + Math.sin(t * 0.07) * 0.025, d = camera.userData.dist || 30;
  camera.position.set(Math.sin(a) * Math.cos(e) * d, Math.sin(e) * d, Math.cos(a) * Math.cos(e) * d);
  camera.lookAt(0, -0.1, 0);
}
function toScreen(x, y, z) {
  tmp.set(x, y, z).project(camera);
  return { x: (tmp.x * 0.5 + 0.5) * view.w, y: (-tmp.y * 0.5 + 0.5) * view.h };
}
// labels beside each plane and the leader line from the lit plane to the form
function overlay(dt) {
  if (!sect) return;
  const sr = sect.getBoundingClientRect(), gr = stage.getBoundingClientRect();
  const ox = gr.left - sr.left, oy = gr.top - sr.top;
  sect.querySelectorAll('.stk-lab').forEach(el => {
    const i = Number(el.dataset.i), p = toScreen(-W / 2, PY[i] - 0.1, D / 2);
    el.style.left = (ox + p.x) + 'px'; el.style.top = (oy + p.y) + 'px';
  });
  const lead = sect.querySelector('.stk-lead'), panel = sect.querySelector('.stk-panel');
  if (!lead || !panel) return;
  const pr = panel.getBoundingClientRect();
  const P = toScreen(W / 2, PY[cur] - 0.05, D * 0.12); P.x += ox; P.y += oy;
  const tt = (performance.now() - t0) / 1000, fl = (k, a) => reduced ? 0 : Math.sin(tt * 0.9 + k) * a;   // a slow drift
  let pts;
  if (!view.mobile) {
    const A = { x: pr.left - sr.left, y: pr.top - sr.top + 30 };
    const bx = P.x + Math.max(24, (A.x - P.x) * 0.38);
    pts = [P, { x: bx, y: P.y + fl(0, 3) }, { x: A.x - 28, y: A.y + fl(1.7, 4) }, A];
  } else {
    const A = { x: pr.left - sr.left + pr.width * 0.78, y: pr.top - sr.top };
    pts = [P, { x: P.x + 22 + fl(0, 2), y: P.y }, { x: A.x + fl(1.7, 3), y: A.y - 26 }, A];
  }
  // it draws itself out from the plane: keep only the first k of the length
  if (leadGo) leadK = reduced ? 1 : Math.min(1, leadK + dt / 0.9);
  const k = 1 - Math.pow(1 - leadK, 3);
  const segs = pts.slice(1).map((q, i) => Math.hypot(q.x - pts[i].x, q.y - pts[i].y));
  let left = segs.reduce((a, b) => a + b, 0) * k, d = `M${P.x.toFixed(1)} ${P.y.toFixed(1)}`, tip = P;
  for (let i = 0; i < segs.length && left > 0; i++) {
    const f = Math.min(1, left / (segs[i] || 1)), a = pts[i], b = pts[i + 1];
    tip = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    d += ` L${tip.x.toFixed(1)} ${tip.y.toFixed(1)}`; left -= segs[i];
  }
  lead.querySelectorAll('circle').forEach(c => { c.setAttribute('cx', P.x.toFixed(1)); c.setAttribute('cy', P.y.toFixed(1)); c.style.opacity = leadGo ? 1 : 0; });
  dust(sect, pts, segs, k, tt);
}
// the leader drawn like the hero figure: a loose stream of soft points drifting toward the form
const DUST = (() => { const r = mulberry(11), g = () => (r() + r() + r() - 1.5) / 1.5; return Array.from({ length: small ? 170 : 260 }, () => ({ u: r(), off: g() * 2.4, s: 0.6 + r() * 1.3, a: 0.2 + r() * 0.65, sp: 0.018 + r() * 0.05, tw: r() * 6.28 })); })();
function dust(sect, pts, segs, k, tt) {
  const cv = sect.querySelector('.stk-dust'); if (!cv) return;
  const W2 = sect.clientWidth, H2 = sect.clientHeight, pr = Math.min(devicePixelRatio || 1, 2);
  if (cv.width !== Math.round(W2 * pr) || cv.height !== Math.round(H2 * pr)) { cv.width = Math.round(W2 * pr); cv.height = Math.round(H2 * pr); }
  const c = cv.getContext('2d');
  c.setTransform(pr, 0, 0, pr, 0, 0); c.clearRect(0, 0, W2, H2);
  const total = segs.reduce((a, b) => a + b, 0), shown = total * k;
  if (shown <= 0) return;
  const at = (L) => {
    for (let i = 0; i < segs.length; i++) {
      if (L <= segs[i] || i === segs.length - 1) { const f = Math.min(1, L / (segs[i] || 1)), a = pts[i], b = pts[i + 1], dx = b.x - a.x, dy = b.y - a.y, n = Math.hypot(dx, dy) || 1; return { x: a.x + dx * f, y: a.y + dy * f, nx: -dy / n, ny: dx / n }; }
      L -= segs[i];
    }
  };
  c.globalCompositeOperation = 'lighter';
  for (const d of DUST) {
    const L = ((d.u + (reduced ? 0 : tt * d.sp)) % 1) * total;
    if (L > shown) continue;
    const q = at(L), sway = d.off * (1 + 0.5 * Math.sin(tt * 1.1 + d.tw));
    const x = q.x + q.nx * sway, y = q.y + q.ny * sway;
    const a = d.a * (0.65 + 0.35 * Math.sin(tt * 2.3 + d.tw * 3)) * (L > shown - 24 ? (shown - L) / 24 : 1);
    if (d.s > 1.5) { c.fillStyle = `rgba(243,234,210,${(a * 0.16).toFixed(3)})`; c.beginPath(); c.arc(x, y, d.s * 2.2, 0, 6.283); c.fill(); }
    c.fillStyle = `rgba(246,240,226,${(a * 0.8).toFixed(3)})`;
    c.fillRect(x - d.s / 2, y - d.s / 2, d.s, d.s);
  }
  c.globalCompositeOperation = 'source-over';
}
function draw(t) {
  const dt = lastT == null ? 0.016 : Math.min(0.1, Math.max(0, t - lastT)); lastT = t;
  if (introT == null) introT = t;
  const k = reduced ? 1 : 1 - Math.exp(-dt * 3.2);
  planes.forEach((p, i) => {
    const g = target(i), u = p.m.uniforms;
    for (const key in g) p.s[key] += (g[key] - p.s[key]) * k;
    // spikes ease toward the shape the text asks for; a keystroke's shiver dies away
    const ks = reduced ? 1 : 1 - Math.exp(-dt * 5);
    p.spk.forEach((c, j) => { const g = p.goal[j] || { x: c.x, z: c.z, h: 0, w: c.w }; c.x = g.x; c.z = g.z; c.w = g.w; c.h += (g.h - c.h) * ks; u.uSpk.value[j].set(c.x, c.z, c.h, c.w); });
    p.kick *= Math.exp(-dt * 3.5); u.uKick.value = p.kick;
    u.uTime.value = t; u.uOp.value = p.s.op; u.uAmp.value = p.s.amp; u.uRed.value = p.s.red; u.uLit.value = p.s.lit;
    // planes drop in one after another when the page opens
    // every plane opens at once, after the last seed dot has appeared
    const it = reduced ? 1 : Math.min(1, Math.max(0, (t - introT - T_OPEN) / 1.35));
    u.uIntro.value = it * it * (3 - 2 * it);
  });
  SEV.value += (sevGoal - SEV.value) * (reduced ? 1 : 1 - Math.exp(-dt * 2.2));
  if (bloom) bloom.strength = 0.22 + 0.16 * SEV.value;
  // opening: a flat square fades in, the box rises out of it, then the layers and the rest fill in
  const ph = (a, d) => reduced ? 1 : Math.min(1, Math.max(0, (t - introT - a) / d));
  const sq = ph(0, 0.35), rise = ph(0.3, 1.3), fill = ph(T_OPEN + 0.2, 1.2);
  if (dots) { dots.material.uniforms.uT.value = reduced ? 99 : t - introT; dots.visible = reduced ? false : t - introT < T_OPEN + 1.6; }
  const r = 1 - Math.pow(1 - rise, 3);
  shell.scale.y = Math.max(0.002, r); shell.position.y = -H / 2 * (1 - r);
  extras.forEach(o => {
    const ex = o.userData.shell ? sq : fill;
    if (o.material.uniforms) { o.material.uniforms.uTime.value = t; o.material.uniforms.uOp.value = 0.16 * ex; }
    else { o.material.opacity = o.userData.op * ex; if (o.material.color) o.material.color.copy(WHITE).lerp(EMBER, 0.55 * SEV.value); }
  });
  leadGo = reduced || t - introT > T_OPEN + 1.0;
  place(reduced ? 0 : t);
  camera.updateMatrixWorld();
  composer.render();
  overlay(dt);
}
function loop() {
  raf = 0;
  if (!running || !visible || document.hidden) return;
  draw((performance.now() - t0) / 1000);
  raf = requestAnimationFrame(loop);
}
function kick() { if (!raf && running && visible && !document.hidden && !reduced) raf = requestAnimationFrame(loop); }

const ro = new ResizeObserver(() => { if (stage && renderer) { frame(); if (reduced) draw(0); } });
const io = new IntersectionObserver((es) => { visible = es[0] ? es[0].isIntersecting : true; kick(); });
document.addEventListener('visibilitychange', kick);
window.addEventListener('scroll', () => { if (reduced && running) overlay(0); }, { passive: true });

function attach(el) {
  if (el && el === stage && canvas && el.contains(canvas)) return;
  // a re-render inside the page (any click) swaps in a new stage element: carry on without fading back in
  const swap = !!(stage && running && el);
  if (stage) { ro.unobserve(stage); io.unobserve(stage); }
  stage = el || null; sect = stage ? stage.closest('.stk') : null;
  if (!stage) { running = false; introT = null; return; }
  if (!renderer && ok) build();
  if (!ok) { if (sect) sect.classList.add('stk-flat'); return; }
  stage.appendChild(canvas);
  ro.observe(stage); io.observe(stage);
  running = true;
  frame();
  if (swap) { stage.style.transition = 'none'; stage.classList.add('on'); place((performance.now() - t0) / 1000); camera.updateMatrixWorld(); overlay(0); }
  if (reduced) draw(0); else kick();
  if (!swap) requestAnimationFrame(() => stage && stage.classList.add('on'));
}
function step(n) {
  n = Math.max(0, Math.min(N - 1, n | 0));
  if (n !== cur) leadK = 0;
  cur = n;
  if (reduced && running) draw(0);
}
function severity(x) { sevGoal = Math.max(0, Math.min(1, Number(x) || 0)); if (reduced && running) draw(0); }
// spikes for plane i from that step's answer. Where they stand is fixed per plane (so every layer has its own
// skyline and typing doesn't shuffle it); each 3 characters raise one more peak, and their heights come from the
// characters themselves, so different words make different mountains.
function hashStr(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function text(i, str) {
  const p = planes[i]; if (!p) return;
  str = String(str || '');
  if (str === p.text) return;
  if (p.text !== '' || str !== '') p.kick = 1;
  p.text = str;
  const place = mulberry(1013 * (i + 1) + 77), n = Math.min(6, Math.ceil(str.length / 3));
  const lenK = 0.55 + 0.45 * Math.min(1, str.length / 16);
  p.goal = Array.from({ length: 6 }, (_, j) => {
    const x = (place() * 2 - 1) * 0.62, z = (place() * 2 - 1) * 0.62, w = 0.1 + place() * 0.17 + (j === 0 ? 0.08 : 0);
    if (j >= n) return { x, z, w, h: 0 };
    const r = mulberry(hashStr(str.slice(j * 3, j * 3 + 3) + '|' + i + '|' + j));
    return { x, z, w, h: (0.45 + r() * 1.25) * lenK * (j === 0 ? 1.2 : 1) };
  });
  if (reduced && running) draw(0);
}
// re-entering the page replays the build-up
function replay() { introT = null; leadK = 0; }

window.Stack = { attach, step, replay, severity, text, get planes() { return planes; }, get bloom() { return bloom; } };
window.dispatchEvent(new Event('stack-ready'));
