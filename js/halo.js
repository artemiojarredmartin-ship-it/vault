/* Vault — hero figure: a luminous human made of fine particles.
 * Three.js (MIT) + custom GLSL. No model file: the body is a signed distance field built from
 * ellipsoids and tapered capsules (head, torso, arms slightly out, legs together, feet pointing down),
 * and tens of thousands of points are sampled on and just inside its surface. On the GPU every point
 * breathes with noise, slowly dissolves outward and re-forms; a second layer drifts off the skin and fades;
 * fine dust, thin orbital rings and a soft bloom finish the look.
 *
 * window.Halo.attach(el)  put the canvas inside el (call after each render; null pauses it)
 * Reduced motion: one still frame. No WebGL: the stage gets .halo-fallback (a CSS glow).
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = Math.min(screen.width, screen.height) < 700 || (navigator.hardwareConcurrency || 8) <= 4;
const TUNE = Object.assign({
  body: small ? 26000 : 64000,   // particles in the figure
  drift: small ? 2600 : 6500,    // particles leaving the skin
  dust: small ? 500 : 1100,      // room dust
  size: 1.35,                    // point size in CSS px
  alpha: 0.62,                   // per-point opacity (additive, so dense areas turn white)
  bloom: 0.9, bloomRadius: 0.45, bloomThreshold: 0.1,
  fill: 0.76                     // figure height as a share of the hero height
}, window.HALO_TUNE || {});

// ---------- the body as a distance field (units: the figure is ~7.9 tall, y up) ----------
function ellipsoid(px, py, pz, rx, ry, rz) {
  const ax = px / rx, ay = py / ry, az = pz / rz;
  const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
  const bx = px / (rx * rx), by = py / (ry * ry), bz = pz / (rz * rz);
  const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
  return k1 > 0 ? k0 * (k0 - 1) / k1 : -Math.min(rx, ry, rz);
}
// tapered capsule from a (radius r1) to b (radius r2), Inigo Quilez
function cone(px, py, pz, ax, ay, az, bx, by, bz, r1, r2) {
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const l2 = bax * bax + bay * bay + baz * baz, rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  const pax = px - ax, pay = py - ay, paz = pz - az;
  const y = pax * bax + pay * bay + paz * baz, z = y - l2;
  const xx = pax * l2 - bax * y, xy = pay * l2 - bay * y, xz = paz * l2 - baz * y;
  const x2 = xx * xx + xy * xy + xz * xz, y2 = y * y * l2, z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}
function smin(a, b, k) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }

// returns [distance, part] ; part: 0 head, 1 torso, 2 arm, 3 leg
function body(x, y, z) {
  const ax = Math.abs(x); // the figure is mirror-symmetric
  let torso = ellipsoid(x, y - 2.38, z, 0.58, 0.62, 0.31);
  torso = smin(torso, ellipsoid(x, y - 1.62, z + 0.01, 0.4, 0.58, 0.27), 0.28);
  torso = smin(torso, ellipsoid(x, y - 0.92, z, 0.58, 0.48, 0.33), 0.26);
  torso = smin(torso, cone(ax, y, z, 0.1, 2.8, 0, 0.6, 2.72, 0, 0.16, 0.13), 0.14);
  const neck = cone(x, y, z, 0, 2.9, 0, 0, 3.32, 0.02, 0.15, 0.13);
  const head = ellipsoid(x, y - 3.6, z - 0.03, 0.31, 0.41, 0.35);
  let arm = cone(ax, y, z, 0.66, 2.64, 0, 0.97, 1.52, 0.03, 0.115, 0.088);
  arm = smin(arm, cone(ax, y, z, 0.97, 1.52, 0.03, 1.3, 0.55, 0.09, 0.084, 0.058), 0.05);
  arm = smin(arm, cone(ax, y, z, 1.3, 0.55, 0.09, 1.43, 0.08, 0.12, 0.058, 0.032), 0.05);
  let leg = cone(ax, y, z, 0.22, 0.82, 0, 0.165, -1.18, 0.03, 0.26, 0.14);
  leg = smin(leg, cone(ax, y, z, 0.165, -1.18, 0.03, 0.105, -3.05, -0.02, 0.13, 0.068), 0.06);
  leg = smin(leg, cone(ax, y, z, 0.105, -3.05, -0.02, 0.075, -3.86, 0.09, 0.066, 0.026), 0.04);
  let d = smin(torso, neck, 0.1); d = smin(d, head, 0.08); const core = d;
  d = smin(d, arm, 0.06); d = smin(d, leg, 0.12);
  let part = 1;
  if (head < 0.02 && y > 3.15) part = 0; else if (arm < core && arm <= leg) part = 2; else if (leg < core && leg < arm) part = 3;
  return [d, part];
}
function normalAt(x, y, z) {
  const e = 0.01, d = (a, b, c) => body(a, b, c)[0];
  const nx = d(x + e, y, z) - d(x - e, y, z), ny = d(x, y + e, z) - d(x, y - e, z), nz = d(x, y, z + e) - d(x, y, z - e);
  const l = Math.hypot(nx, ny, nz) || 1; return [nx / l, ny / l, nz / l];
}

// sample points on and just inside the skin; a few deeper ones give the body its inner glow
function sampleBody(n, shellOnly) {
  const pos = new Float32Array(n * 3), rnd = new Float32Array(n * 4), bri = new Float32Array(n), nor = shellOnly ? new Float32Array(n * 3) : null;
  let i = 0, guard = 0;
  while (i < n && guard++ < n * 400) {
    const x = (Math.random() * 2 - 1) * 1.55, y = -3.95 + Math.random() * 8.05, z = (Math.random() * 2 - 1) * 0.45;
    const [d, part] = body(x, y, z);
    if (d > 0.012) continue;
    const depth = -d;
    if (shellOnly ? depth > 0.03 : (depth > 0.08 && Math.random() > 0.16)) continue;
    // fewer points far down the legs and in the hands, so the figure fades at its ends like the light falls off
    const legFade = y < -1.6 ? 0.45 + 0.55 * Math.max(0, (y + 3.9) / 2.3) : 1;
    const handFade = part === 2 && y < 0.6 ? 0.6 + 0.4 * Math.max(0, (y - 0.05) / 0.55) : 1;
    if (Math.random() > legFade * handFade) continue;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    rnd[i * 4] = Math.random(); rnd[i * 4 + 1] = Math.random(); rnd[i * 4 + 2] = Math.random();
    const edge = Math.max(0, 1 - depth / 0.08) * (part >= 2 ? 0.75 : 0.6); // how loosely this point holds on
    rnd[i * 4 + 3] = edge;
    // brightest in the head and chest, softer in the limbs
    const coreGlow = Math.exp(-(x * x) / 0.45) * Math.min(1, Math.max(0, (y + 0.6) / 2.2));
    bri[i] = (part === 0 ? 0.95 : part === 1 ? 0.52 + 0.26 * coreGlow : part === 2 ? 0.66 : 0.5 + 0.08 * Math.max(0, Math.min(1, (y + 1.2) / 2))) * (0.7 + Math.random() * 0.3);
    if (nor) { const nn = normalAt(x, y, z); nor[i * 3] = nn[0]; nor[i * 3 + 1] = nn[1]; nor[i * 3 + 2] = nn[2]; }
    i++;
  }
  return { pos: pos.subarray(0, i * 3), rnd: rnd.subarray(0, i * 4), bri: bri.subarray(0, i), nor: nor && nor.subarray(0, i * 3), count: i };
}

// ---------- shaders ----------
const NOISE = /* glsl */`
// 3D simplex noise, Ashima Arts / Stefan Gustavson (MIT)
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
vec3 curl3(vec3 p){ return vec3(snoise(p), snoise(p+vec3(19.1,7.3,3.7)), snoise(p+vec3(-5.2,31.7,11.3))); }
`;

// shared pose motion: breathing chest, arms drifting a little at the shoulders
const POSE = /* glsl */`
vec3 pose(vec3 p, float t){
  float chest = smoothstep(1.1, 2.0, p.y) * (1.0 - smoothstep(2.85, 3.2, p.y));
  float br = sin(t * 0.85);
  p.xz *= 1.0 + chest * 0.022 * br;
  p.y += chest * 0.012 * br;
  float arm = smoothstep(0.55, 0.8, abs(p.x)) * step(p.y, 2.75);
  float sw = sin(t * 0.45 + 0.8) * 0.035;
  float r = (2.7 - p.y) * sw;          // swing grows toward the hands
  p.x += arm * sign(p.x) * r;
  p.z += arm * sin(t * 0.37) * (2.7 - p.y) * 0.02;
  return p;
}
`;

const bodyVert = /* glsl */`
uniform float uTime, uSize, uPixel, uForm, uAlpha;
attribute vec4 aRand; attribute float aBright;
varying float vA;
${NOISE}
${POSE}
void main(){
  vec3 p = pose(position, uTime);
  float edge = aRand.w;
  vec3 n = curl3(p * 0.85 + vec3(0.0, uTime * 0.12, 0.0));
  p += n * (0.008 + 0.05 * edge * edge);
  // each point slowly lets go, drifts a little outward and fades, then re-forms in place
  float speed = 0.035 + 0.05 * aRand.x;
  float life = fract(uTime * speed + aRand.y);
  float dis = smoothstep(0.82, 1.0, life) * (0.35 + 0.65 * edge);
  vec3 out3 = normalize(n + vec3(sign(p.x) * 0.4, 0.25, 0.0) + 1e-4);
  p += out3 * dis * (0.18 + 0.5 * edge);
  // entrance: start scattered, gather into the body
  p += n * (1.0 - uForm) * 2.6 * (0.4 + aRand.z);
  float born = smoothstep(0.0, 0.06, life);
  vA = aBright * uAlpha * (1.0 - dis) * mix(1.0, born, 0.6) * (0.25 + 0.75 * uForm);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uPixel * (0.55 + 0.9 * aRand.z) * (1.0 - 0.35 * edge);
}
`;
const driftVert = /* glsl */`
uniform float uTime, uSize, uPixel, uForm, uAlpha;
attribute vec4 aRand; attribute float aBright; attribute vec3 aNormal;
varying float vA;
${NOISE}
${POSE}
void main(){
  float life = fract(uTime * (0.045 + 0.06 * aRand.x) + aRand.y);
  vec3 base = pose(position, uTime);
  vec3 n = curl3(base * 0.6 + vec3(0.0, uTime * 0.1, aRand.z * 4.0));
  vec3 p = base + aNormal * (0.04 + life * (0.5 + 0.9 * aRand.z)) + vec3(0.0, life * 0.55, 0.0) + n * life * 0.35;
  vA = sin(3.14159 * life) * aBright * uAlpha * 0.9 * uForm;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uPixel * (0.4 + 0.6 * aRand.w);
}
`;
const dustVert = /* glsl */`
uniform float uTime, uPixel;
attribute vec4 aRand;
varying float vA;
void main(){
  vec3 p = position;
  p.y = mod(p.y + uTime * (0.05 + 0.1 * aRand.x) + 9.0, 18.0) - 9.0;
  p.x += sin(uTime * 0.13 + aRand.y * 6.28) * 0.25;
  float tw = 0.5 + 0.5 * sin(uTime * (0.4 + aRand.z) + aRand.w * 6.28);
  vA = (0.08 + 0.3 * aRand.w) * (0.4 + 0.6 * tw);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uPixel * (0.8 + 1.2 * aRand.z);
}
`;
const dotFrag = /* glsl */`
varying float vA;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = vA * smoothstep(0.5, 0.2, d);
  if (a < 0.002) discard;
  gl_FragColor = vec4(vec3(0.93, 0.95, 1.0) * a, a);
}
`;
const hazeFrag = /* glsl */`
varying vec2 vUv; uniform float uTime, uForm;
void main(){
  vec2 q = (vUv - 0.5) * vec2(1.0, 1.0);
  float body = exp(-pow(q.x / 0.13, 2.0) - pow((q.y - 0.06) / 0.34, 2.0));
  float halo = exp(-dot(q, q) / 0.05);
  float a = (body * 0.12 + halo * 0.06) * (0.92 + 0.08 * sin(uTime * 0.6)) * uForm;
  gl_FragColor = vec4(vec3(0.9, 0.93, 1.0) * a, a);
}
`;

// ---------- scene ----------
let renderer, composer, bloom, scene, camera, figure, mats = [], canvas, stage = null, running = false, visible = true, raf = 0, t0 = performance.now(), formStart = null, ok = true;

function pts(geo, vert, uniforms) {
  const m = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: dotFrag, uniforms, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
  mats.push(m); return new THREE.Points(geo, m);
}
function build() {
  try {
    renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' });
  } catch (e) { ok = false; return; }
  if (!renderer.getContext()) { ok = false; return; }
  // work in plain display values end to end, so the near-black background and the faint dots stay exactly as written
  THREE.ColorManagement.enabled = false;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0x111113, 1);
  renderer.toneMapping = THREE.NoToneMapping;
  canvas = renderer.domElement; canvas.className = 'halo-canvas';
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
  figure = new THREE.Group(); scene.add(figure);
  const px = Math.min(devicePixelRatio || 1, small ? 1.6 : 2);
  const U = () => ({ uTime: { value: 0 }, uSize: { value: TUNE.size }, uPixel: { value: px }, uForm: { value: reduced ? 1 : 0 }, uAlpha: { value: TUNE.alpha } });

  const b = sampleBody(TUNE.body, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(b.pos, 3));
  g.setAttribute('aRand', new THREE.BufferAttribute(b.rnd, 4));
  g.setAttribute('aBright', new THREE.BufferAttribute(b.bri, 1));
  figure.add(pts(g, bodyVert, U()));

  const d = sampleBody(TUNE.drift, true);
  const gd = new THREE.BufferGeometry();
  gd.setAttribute('position', new THREE.BufferAttribute(d.pos, 3));
  gd.setAttribute('aRand', new THREE.BufferAttribute(d.rnd, 4));
  gd.setAttribute('aBright', new THREE.BufferAttribute(d.bri, 1));
  gd.setAttribute('aNormal', new THREE.BufferAttribute(d.nor, 3));
  figure.add(pts(gd, driftVert, U()));

  // haze: a soft column of light behind the body
  const hm = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: hazeFrag, uniforms: { uTime: { value: 0 }, uForm: { value: reduced ? 1 : 0 } }, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
  mats.push(hm);
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), hm); haze.position.set(0, 0.2, -0.8); figure.add(haze);

  // thin orbital rings behind the figure, slightly tilted so they read as ellipses
  const rings = new THREE.Group(); rings.position.set(0, 1.55, -2.2); rings.rotation.x = 0.32; rings.renderOrder = -1; scene.add(rings);
  [2.2, 2.9, 3.7, 4.6, 5.6].forEach((r, i) => {
    const seg = 256, arr = new Float32Array(seg * 3);
    for (let k = 0; k < seg; k++) { const a = k / seg * Math.PI * 2; arr[k * 3] = Math.cos(a) * r * 0.86; arr[k * 3 + 1] = Math.sin(a) * r; }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const lm = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.11 - i * 0.014, depthWrite: false, depthTest: false });
    const loop = new THREE.LineLoop(lg, lm); loop.renderOrder = -1; rings.add(loop); // drawn first so the figure's light sits on top
  });
  // a few tiny lights resting on the rings
  { const n = 14, arr = new Float32Array(n * 3), rr = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) { const r = [2.2, 2.9, 3.7, 4.6, 5.6][k % 5], a = Math.random() * Math.PI * 2; arr[k * 3] = Math.cos(a) * r * 0.86; arr[k * 3 + 1] = Math.sin(a) * r; rr.set([Math.random(), Math.random(), Math.random(), 0.6 + Math.random() * 0.4], k * 4); }
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(arr, 3)); gg.setAttribute('aRand', new THREE.BufferAttribute(rr, 4));
    rings.add(pts(gg, dustVert.replace('p.y = mod', 'p.y += 0.0; //'), { uTime: { value: 0 }, uPixel: { value: px * 1.3 } })); }
  figure.userData.rings = rings;

  // dust in the room
  { const n = TUNE.dust, arr = new Float32Array(n * 3), rr = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) { arr.set([(Math.random() * 2 - 1) * 13, (Math.random() * 2 - 1) * 9, -7 + Math.random() * 9], k * 3); rr.set([Math.random(), Math.random(), Math.random(), Math.random()], k * 4); }
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(arr, 3)); gg.setAttribute('aRand', new THREE.BufferAttribute(rr, 4));
    scene.add(pts(gg, dustVert, { uTime: { value: 0 }, uPixel: { value: px } })); }

  renderer.setPixelRatio(px);
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), TUNE.bloom, TUNE.bloomRadius, TUNE.bloomThreshold);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
}

function frame(w, h) {
  // figure ~7.9 units tall; fit it to TUNE.fill of the hero height, centred a little above the middle
  // on tall phone screens the copy takes the lower half, so the figure is smaller and sits higher
  const portrait = w / h < 0.8;
  const H = 7.95 / (portrait ? 0.54 : TUNE.fill), fov = camera.fov * Math.PI / 180;
  const D = H / (2 * Math.tan(fov / 2));
  const ft = portrait ? 0.33 : 0.465;                 // where the figure's middle sits, from the top
  const cy = 0.06 - (0.5 - ft) * H;
  camera.aspect = w / h;
  camera.position.set(0, cy, D);
  camera.lookAt(0, cy, 0);
  camera.updateProjectionMatrix();
}
function resize() {
  if (!stage || !renderer) return;
  const r = stage.getBoundingClientRect(), w = Math.max(1, r.width), h = Math.max(1, r.height);
  renderer.setSize(w, h, false); composer.setSize(w, h);
  bloom.resolution.set(w / 2, h / 2);
  // bigger screens spread the same dots over more pixels: grow them a little so the figure stays as luminous
  const k = Math.min(1.5, Math.max(0.85, h / 820));
  mats.forEach(m => { if (m.uniforms.uSize) m.uniforms.uSize.value = TUNE.size * k; });
  frame(w, h);
  if (reduced) draw(9);
}
function draw(t) {
  const form = reduced ? 1 : (formStart == null ? 0 : Math.min(1, (performance.now() - formStart) / 2600));
  const eased = 1 - Math.pow(1 - form, 3);
  mats.forEach(m => { if (m.uniforms.uTime) m.uniforms.uTime.value = t; if (m.uniforms.uForm) m.uniforms.uForm.value = eased; });
  // weightless float: slow rise and fall, a little sway and turn
  figure.position.y = Math.sin(t * 0.42) * 0.11;
  figure.position.x = Math.sin(t * 0.23) * 0.045;
  figure.rotation.y = Math.sin(t * 0.17) * 0.16;
  figure.rotation.z = Math.sin(t * 0.29) * 0.012;
  const rings = figure.userData.rings; if (rings) rings.rotation.z = t * 0.012;
  composer.render();
}
function loop() {
  raf = 0;
  if (!running || !visible || document.hidden) return;
  draw((performance.now() - t0) / 1000);
  raf = requestAnimationFrame(loop);
}
function kick() { if (!raf && running && visible && !document.hidden && !reduced) raf = requestAnimationFrame(loop); }

const ro = new ResizeObserver(() => resize());
const io = new IntersectionObserver((es) => { visible = es[0] ? es[0].isIntersecting : true; kick(); });
document.addEventListener('visibilitychange', kick);

function attach(el) {
  if (el === stage && canvas && el.contains(canvas)) return;
  if (stage) { ro.unobserve(stage); io.unobserve(stage); }
  stage = el || null;
  if (!stage) { running = false; return; }
  if (!renderer && ok) build();
  if (!ok) { stage.classList.add('halo-fallback'); return; }
  stage.appendChild(canvas);
  ro.observe(stage); io.observe(stage);
  running = true;
  if (formStart == null) formStart = performance.now() + 250;
  resize();
  if (reduced) draw(9); else kick();
  requestAnimationFrame(() => stage && stage.classList.add('on'));
}

window.Halo = { attach, TUNE, get bloom() { return bloom; }, get mats() { return mats; }, get renderer() { return renderer; } };
attach(document.querySelector('.halo-stage'));
window.dispatchEvent(new Event('halo-ready'));
