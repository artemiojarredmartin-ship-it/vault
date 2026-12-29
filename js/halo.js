/* Vault — hero figure: a luminous human made of fine particles.
 * Three.js (MIT) + custom GLSL. The body comes from Blender: Blender Studio's realistic male base mesh (CC0),
 * posed with a small rig (blender/man_posed.blend) and sampled by blender/export_points.py into
 * assets/hero/figure.bin (points inside the body and on its skin, with normals). If that file can't load,
 * a rougher signed-distance-field body below is used instead. On the GPU every point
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
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const BLOOM_H = 860;
// phones get a lighter figure; every desktop gets exactly the preview's dot count and sharpness
const small = Math.min(screen.width, screen.height) < 700;
const TUNE = Object.assign({
  body: small ? 34000 : 88000,   // particles in the figure
  drift: small ? 2600 : 6500,    // particles leaving the skin
  rim: small ? 9000 : 22000,     // particles on the skin itself, lit only where the body turns away (the outline)
  dust: small ? 500 : 1100,      // room dust
  size: 1.9,                     // point size in CSS px
  alpha: 0.42,
  core: 0.3,                     // a little extra light at the chest
  rimAlpha: 0.8,                 // outline brightness                   // per-point opacity (additive, so dense areas turn white)
  bloom: 0.8, bloomRadius: 0.55, bloomThreshold: 0.2,
  grain: 0.12, flicker: 0.018,   // film treatment
  fill: 0.82                     // figure height as a share of the hero height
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
// Pose: a relaxed contrapposto. Weight on the leg at +x (that hip sits higher, the pelvis shifts over it),
// shoulders tilt the other way, the free leg's knee eases forward and in, arms hang loose with soft elbows
// (the -x arm a little further out), head turned and tipped a touch. Feet point down.
const LIMB = (pts, rads) => {
  // a padded box around the limb: points outside it are far enough away that a lower bound will do
  const m = 0.3 + Math.max(...rads);
  const lo = [0, 1, 2].map(k => Math.min(...pts.map(p => p[k])) - m), hi = [0, 1, 2].map(k => Math.max(...pts.map(p => p[k])) + m);
  const n = pts.length - 1, P = pts.flat();
  return (x, y, z) => {
    if (x < lo[0] || x > hi[0] || y < lo[1] || y > hi[1] || z < lo[2] || z > hi[2]) return 0.3;
    let d = 1e9;
    for (let k = 0; k < n; k++) {
      const c = cone(x, y, z, P[k * 3], P[k * 3 + 1], P[k * 3 + 2], P[k * 3 + 3], P[k * 3 + 4], P[k * 3 + 5], rads[k], rads[k + 1]);
      d = k ? smin(d, c, 0.05) : c;
    }
    return d;
  };
};
const ARM_R = LIMB([[0.68, 2.6, 0], [0.98, 1.6, -0.1], [1.3, 0.8, 0.04], [1.42, 0.36, 0.1]], [0.115, 0.086, 0.056, 0.03]);
const ARM_L = LIMB([[-0.7, 2.66, 0], [-1.03, 1.66, -0.08], [-1.38, 0.9, 0.06], [-1.5, 0.46, 0.12]], [0.115, 0.086, 0.056, 0.03]);
const LEG_W = LIMB([[0.24, 0.86, 0], [0.2, -1.12, 0.02], [0.17, -1.85, -0.05], [0.09, -3.02, -0.03], [0.05, -3.86, 0.08]], [0.23, 0.125, 0.13, 0.064, 0.024]);
const LEG_F = LIMB([[-0.22, 0.78, 0.02], [-0.17, -1.16, 0.17], [-0.15, -1.9, 0.06], [-0.07, -2.98, 0.02], [-0.04, -3.8, 0.12]], [0.23, 0.125, 0.13, 0.064, 0.024]);
function body(x, y, z) {
  const arm = Math.min(ARM_R(x, y, z), ARM_L(x, y, z));
  const leg = Math.min(LEG_W(x, y, z), LEG_F(x, y, z)); // kept apart so the two legs read separately
  if (y < 0.1 || Math.abs(x) > 1.0) { // below the pelvis or out at the hands: only limbs are near
    const d = smin(arm, leg, 0.06); return [d, arm <= leg ? 2 : 3];
  }
  let torso = ellipsoid(x + 0.02, y - 2.36, z, 0.57, 0.6, 0.3);                  // ribcage
  torso = smin(torso, ellipsoid(x - 0.01, y - 1.62, z + 0.01, 0.39, 0.56, 0.26), 0.3); // waist
  torso = smin(torso, ellipsoid(x - 0.05, y - 0.9, z + 0.01, 0.5, 0.44, 0.31), 0.28);  // pelvis, over the weight leg
  torso = smin(torso, ellipsoid(x - 0.29, y - 0.94, z, 0.2, 0.28, 0.25), 0.22);       // weight hip, higher
  torso = smin(torso, ellipsoid(x + 0.27, y - 0.84, z, 0.19, 0.28, 0.25), 0.22);        // free hip, lower
  torso = smin(torso, cone(x, y, z, 0.08, 2.84, 0, 0.64, 2.66, 0, 0.16, 0.13), 0.14);  // shoulder line, +x side lower
  torso = smin(torso, cone(x, y, z, -0.1, 2.88, 0, -0.66, 2.74, 0, 0.16, 0.13), 0.14);
  const neck = cone(x, y, z, -0.01, 2.9, 0, 0.025, 3.3, 0.04, 0.125, 0.11);
  // head turned a little toward -x and tipped: two overlapping ellipsoids give skull + jaw
  let head = ellipsoid(x - 0.045, y - 3.62, z - 0.03, 0.31, 0.39, 0.35);
  head = smin(head, ellipsoid(x - 0.03, y - 3.42, z - 0.07, 0.22, 0.25, 0.26), 0.12);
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
// coarse occupancy grid (cells of 0.1) so sampling only tries points that can be on the body
const CELL = 0.1;
let GRID = null;
function grid() {
  if (GRID) return GRID;
  const cells = [], reach = CELL * 0.9 + 0.012;
  for (let x = -1.75; x < 1.75; x += CELL) for (let y = -3.95; y < 4.1; y += CELL) for (let z = -0.45; z < 0.45; z += CELL) {
    if (body(x + CELL / 2, y + CELL / 2, z + CELL / 2)[0] < reach) cells.push(x, y, z);
  }
  return (GRID = new Float32Array(cells));
}
function sampleBody(n, shellOnly, skin = 0.03) {
  const pos = new Float32Array(n * 3), rnd = new Float32Array(n * 4), bri = new Float32Array(n), prt = new Float32Array(n), nor = shellOnly ? new Float32Array(n * 3) : null;
  const G = grid(), nc = G.length / 3;
  let i = 0, guard = 0;
  while (i < n && guard++ < n * 60) {
    const c = (Math.random() * nc | 0) * 3;
    const x = G[c] + Math.random() * CELL, y = G[c + 1] + Math.random() * CELL, z = G[c + 2] + Math.random() * CELL;
    const [d, part] = body(x, y, z);
    if (d > 0.012) continue;
    const depth = -d;
    if (shellOnly ? depth > skin : (depth > 0.08 && Math.random() > 0.16)) continue;
    // fewer points far down the legs and in the hands, so the figure fades at its ends like the light falls off
    const legFade = y < -2.2 ? 0.5 + 0.5 * Math.max(0, (y + 3.9) / 1.7) : 1;
    const handFade = part === 2 && y < 0.6 ? 0.6 + 0.4 * Math.max(0, (y - 0.05) / 0.55) : 1;
    if (Math.random() > legFade * handFade) continue;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    rnd[i * 4] = Math.random(); rnd[i * 4 + 1] = Math.random(); rnd[i * 4 + 2] = Math.random();
    const edge = Math.max(0, 1 - depth / 0.08) * (part >= 2 ? 0.75 : 0.6); // how loosely this point holds on
    rnd[i * 4 + 3] = edge;
    // brightest in the head and chest, softer in the limbs
    const coreGlow = Math.exp(-(x * x) / 0.45) * Math.min(1, Math.max(0, (y + 0.6) / 2.2));
    bri[i] = (part === 0 ? 0.95 : part === 1 ? 0.52 + 0.26 * coreGlow : part === 2 ? 0.66 : 0.6 + 0.08 * Math.max(0, Math.min(1, (y + 1.2) / 2))) * (0.7 + Math.random() * 0.3);
    prt[i] = part;
    if (nor) { const nn = normalAt(x, y, z); nor[i * 3] = nn[0]; nor[i * 3 + 1] = nn[1]; nor[i * 3 + 2] = nn[2]; }
    i++;
  }
  return { pos: pos.subarray(0, i * 3), rnd: rnd.subarray(0, i * 4), bri: bri.subarray(0, i), prt: prt.subarray(0, i), nor: nor && nor.subarray(0, i * 3), count: i };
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
uniform float uShoulder;
// uReach: 0 = the standing pose, 1 = the offer pose posed in Blender (aPos2/aNor2, blender/rigpose.py OFFER)
uniform float uReach;
attribute vec3 aPos2; attribute vec3 aNor2;
// uFall: 0 = as above, 1 = the falling pose for the home intro (aPos3/aNor3, blender/rigpose.py FALL)
// aPos4/aNor4 = the second fall pose (FALL2); uSway drifts between the two so the limbs move as he falls
uniform float uFall; uniform float uSway;
attribute vec3 aPos3; attribute vec3 aNor3; attribute vec3 aPos4; attribute vec3 aNor4;
vec3 src() { float m = uReach * uReach * (3.0 - 2.0 * uReach); float f = uFall * uFall * (3.0 - 2.0 * uFall); return mix(mix(position, aPos2, m), mix(aPos3, aPos4, uSway), f); }
// in the offer pose the legs come together and stack up, so they're dimmed there
float legDim(float part) { float m = uReach * uReach * (3.0 - 2.0 * uReach); return 1.0 - 0.35 * m * step(2.5, part); }
// arms are thin, so the outline and the few points across them read brighter than the torso: hold them back
float armDim(float part) { return 1.0 - 0.3 * step(1.5, part) * step(part, 2.5); }
vec3 srcN(vec3 n) { float m = uReach * uReach * (3.0 - 2.0 * uReach); float f = uFall * uFall * (3.0 - 2.0 * uFall); return normalize(mix(mix(n, aNor2, m), mix(aNor3, aNor4, uSway), f) + 1e-4); }
vec3 pose(vec3 p, float t, float part){
  // breathing: the chest swells a touch
  float chest = smoothstep(uShoulder - 1.3, uShoulder - 0.6, p.y) * (1.0 - smoothstep(uShoulder + 0.05, uShoulder + 0.5, p.y)) * step(part, 1.5) * step(0.5, part);
  float br = sin(t * 0.85);
  p.xz *= 1.0 + chest * 0.02 * br;
  p.y += chest * 0.012 * br;
  // shoulders lift and settle with the breath
  float sh = smoothstep(uShoulder - 0.5, uShoulder, p.y) * (1.0 - step(2.5, part)) * smoothstep(0.35, 0.8, abs(p.x));
  p.y += sh * 0.018 * br;
  // arms drift a little from the shoulder, more toward the hands
  float arm = step(1.5, part) * step(part, 2.5);
  float r = max(0.0, uShoulder - p.y);
  p.x += arm * sign(p.x) * r * sin(t * 0.45 + 0.8) * 0.03;
  p.z += arm * r * sin(t * 0.37 + sign(p.x)) * 0.025;
  // head turns and nods very slightly
  float hd = step(part, 0.5);
  float hy = uShoulder + 0.45;
  p.x += hd * (p.y - hy) * sin(t * 0.21) * 0.035;
  p.z += hd * (p.y - hy) * sin(t * 0.16 + 1.3) * 0.03;
  // legs sway a hair, feet most
  float leg = step(2.5, part);
  float lw = max(0.0, -0.2 - p.y);
  p.z += leg * lw * sin(t * 0.31 + sign(p.x) * 1.7) * 0.018;
  p.x += leg * lw * sin(t * 0.27) * 0.01;
  return p;
}
`;

const bodyVert = /* glsl */`
uniform float uTime, uSize, uPixel, uForm, uAlpha;
attribute vec4 aRand; attribute float aBright, aPart;
varying float vA;
${NOISE}
${POSE}
void main(){
  vec3 p = pose(src(), uTime, aPart);
  float edge = aRand.w;
  vec3 n = curl3(p * 0.85 + vec3(0.0, uTime * 0.12, 0.0));
  p += n * (0.006 + 0.032 * edge * edge);
  // each point slowly lets go, drifts a little outward and fades, then re-forms in place
  float speed = 0.035 + 0.05 * aRand.x;
  float life = fract(uTime * speed + aRand.y);
  float dis = smoothstep(0.82, 1.0, life) * (0.35 + 0.65 * edge);
  vec3 out3 = normalize(n + vec3(sign(p.x) * 0.4, 0.25, 0.0) + 1e-4);
  p += out3 * dis * (0.18 + 0.5 * edge);
  // entrance: start scattered, gather into the body
  p += n * (1.0 - uForm) * 2.6 * (0.4 + aRand.z);
  float born = smoothstep(0.0, 0.06, life);
  vA = aBright * uAlpha * (1.0 - dis) * mix(1.0, born, 0.6) * (0.25 + 0.75 * uForm) * legDim(aPart) * armDim(aPart);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uPixel * (0.55 + 0.9 * aRand.z) * (1.0 - 0.35 * edge);
}
`;
// the outline: points right on the skin, bright where the surface turns edge-on to the camera,
// so the silhouette reads as a fine luminous contour that follows the figure as it turns
const rimVert = /* glsl */`
uniform float uTime, uSize, uPixel, uForm, uAlpha, uRim;
attribute vec4 aRand; attribute float aBright, aPart; attribute vec3 aNormal;
varying float vA;
${NOISE}
${POSE}
void main(){
  vec3 p = pose(src(), uTime, aPart);
  vec3 n = curl3(p * 1.4 + vec3(0.0, uTime * 0.1, 0.0));
  p += n * 0.006;
  float life = fract(uTime * (0.03 + 0.04 * aRand.x) + aRand.y);
  float dis = smoothstep(0.9, 1.0, life);
  p += n * (1.0 - uForm) * 2.6 * (0.4 + aRand.z);
  vec3 nv = normalize(normalMatrix * srcN(aNormal));
  float edge = 1.0 - abs(nv.z);
  float rim = pow(edge, 2.6);
  vA = rim * uRim * (0.55 + 0.45 * aBright) * (1.0 - dis) * uForm * legDim(aPart) * armDim(aPart);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uPixel * (0.5 + 0.5 * aRand.z);
}
`;
const driftVert = /* glsl */`
uniform float uTime, uSize, uPixel, uForm, uAlpha;
attribute vec4 aRand; attribute float aBright, aPart; attribute vec3 aNormal;
varying float vA;
${NOISE}
${POSE}
void main(){
  float life = fract(uTime * (0.045 + 0.06 * aRand.x) + aRand.y);
  vec3 base = pose(src(), uTime, aPart);
  vec3 n = curl3(base * 0.6 + vec3(0.0, uTime * 0.1, aRand.z * 4.0));
  vec3 p = base + srcN(aNormal) * (0.04 + life * (0.5 + 0.9 * aRand.z)) + vec3(0.0, life * 0.55, 0.0) + n * life * 0.35;
  vA = sin(3.14159 * life) * aBright * uAlpha * 0.9 * uForm * legDim(aPart) * armDim(aPart);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uPixel * (0.4 + 0.6 * aRand.w);
}
`;
const dustVert = /* glsl */`
uniform float uTime, uPixel, uLift;
attribute vec4 aRand;
varying float vA;
void main(){
  vec3 p = position;
  p.y = mod(p.y + uTime * (0.05 + 0.1 * aRand.x) + uLift * (0.6 + 0.8 * aRand.x) + 9.0, 18.0) - 9.0;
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

// film: fine grain that changes every frame, an almost invisible flicker, and gently held-back highlights
const filmFrag = /* glsl */`
uniform sampler2D tDiffuse; uniform float uTime, uGrain, uFlicker; varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  c = c / (1.0 + 0.18 * c);                                   // soft shoulder on the whites
  c *= 1.0 + uFlicker * (h(vec2(floor(uTime * 12.0), 3.1)) - 0.5);
  float fr = floor(uTime * 24.0);
  float g = h(gl_FragCoord.xy + fr * 17.0) + h(gl_FragCoord.xy * 1.37 - fr * 5.0) - 1.0;
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  c += g * uGrain * (0.35 + 0.65 * (1.0 - lum)) * 0.5;          // grain sits mostly in the shadows
  c = max(c, vec3(0.0));
  gl_FragColor = vec4(c, 1.0);
}
`;

// orbital structure: hairlines and nodes that are brighter on the near side and fade on the far side
const lineVert = /* glsl */`
uniform float uR, uOp, uForm; attribute float aA; varying float vA;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float near = clamp((mv.z - c.z) / uR * 0.5 + 0.5, 0.0, 1.0);
  vA = uOp * aA * mix(0.22, 1.0, near) * uForm;
  gl_Position = projectionMatrix * mv;
}
`;
const lineFrag = /* glsl */`
varying float vA;
void main(){ gl_FragColor = vec4(vec3(0.9, 0.93, 1.0) * vA, vA); }
`;
const nodeVert = /* glsl */`
uniform float uTime, uPixel, uR, uOp, uForm; attribute vec4 aRand; varying float vA;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float near = clamp((mv.z - c.z) / uR * 0.5 + 0.5, 0.0, 1.0);
  float tw = 0.65 + 0.35 * sin(uTime * (0.6 + aRand.x * 1.4) + aRand.y * 6.28);
  vA = uOp * aRand.w * mix(0.2, 1.0, near) * tw * uForm;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uPixel * (1.6 + 3.4 * aRand.z * aRand.z) * mix(0.75, 1.15, near);
}
`;
const glassVert = /* glsl */`
varying vec3 vN, vV;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;
const glassFrag = /* glsl */`
uniform float uForm; varying vec3 vN, vV;
void main(){
  float f = pow(1.0 - abs(dot(vN, vV)), 3.2);
  float spec = pow(max(dot(vN, normalize(vec3(0.45, 0.75, 0.5))), 0.0), 70.0);
  float a = (f * 0.075 + spec * 0.16) * uForm;
  gl_FragColor = vec4(vec3(0.9, 0.93, 1.0) * a, a);
}
`;

// ---------- scene ----------
let countK = Math.min(2.2, 88000 / TUNE.body), reachU = { value: 0 }, fallU = { value: 0 }, swayU = { value: 0 }, liftU = { value: 0 }, hdrK = 0.08, alphaK = 1, lineMats = [], orbit = null, formU = { value: reduced ? 1 : 0 }, sizeK = 1, U, shoulder = { value: 2.48 }, sharp = null, film, renderer, composer, bloom, scene, camera, figure, mats = [], canvas, stage = null, running = false, visible = true, raf = 0, t0 = performance.now(), formStart = null, ok = true;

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
  camera = new THREE.PerspectiveCamera(28, 1, 0.1, 400);
  figure = new THREE.Group(); scene.add(figure);
  const px = small ? Math.min(2.25, window.VaultSharp.cap(devicePixelRatio, true)) : 2;   // phones: full screen, so 3x would cost double for little gain.   // desktops always render at 2x, like a Retina screen, so the dots look as fine as the preview
  U = () => ({ uTime: { value: 0 }, uSize: { value: TUNE.size * sizeK }, uPixel: { value: px }, uForm: { value: reduced ? 1 : 0 }, uAlpha: { value: TUNE.alpha * alphaK * countK }, uShoulder: shoulder, uReach: reachU, uFall: fallU, uSway: swayU });

  // haze: a soft column of light behind the body
  const hm = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: hazeFrag, uniforms: { uTime: { value: 0 }, uForm: { value: reduced ? 1 : 0 } }, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
  mats.push(hm);
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), hm); haze.position.set(0, 0.2, -0.8); figure.add(haze);

  // thin orbital rings behind the figure: true circles, centred on the upper chest
  const RADII = [1.7, 2.45, 3.25, 4.1, 5.0];
  const ring = (r, opacity, seg = 256) => {
    const arr = new Float32Array(seg * 3);
    for (let k = 0; k < seg; k++) { const a = k / seg * Math.PI * 2; arr[k * 3] = Math.cos(a) * r * 1.03; arr[k * 3 + 1] = Math.sin(a) * r; }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const lm = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity, depthWrite: false, depthTest: false });
    const loop = new THREE.LineLoop(lg, lm); loop.renderOrder = -1; return loop; // drawn first so the figure's light sits on top
  };
  const rings = new THREE.Group(); rings.position.set(0, 2.15, -2.2); rings.renderOrder = -1; scene.add(rings);
  RADII.forEach((r, i) => rings.add(ring(r, 0.12 - i * 0.017)));
  // a small halo ring around the head; it lives in the figure group so it floats with the body
  const halo = ring(0.8, 0.2, 160); halo.position.set(0.01, 3.42, -0.7); figure.add(halo); figure.userData.halo = halo;
  // a few tiny lights resting on the rings
  { const n = 14, arr = new Float32Array(n * 3), rr = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) { const r = RADII[k % RADII.length], a = Math.random() * Math.PI * 2; arr[k * 3] = Math.cos(a) * r * 1.03; arr[k * 3 + 1] = Math.sin(a) * r; rr.set([Math.random(), Math.random(), Math.random(), 0.6 + Math.random() * 0.4], k * 4); }
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(arr, 3)); gg.setAttribute('aRand', new THREE.BufferAttribute(rr, 4));
    rings.add(pts(gg, dustVert.replace('p.y = mod', 'p.y += 0.0; //'), { uTime: { value: 0 }, uPixel: { value: px * 1.3 }, uLift: { value: 0 } })); }
  figure.userData.rings = rings;
  buildOrbit(px);

  // dust in the room
  { const n = TUNE.dust, arr = new Float32Array(n * 3), rr = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) { arr.set([(Math.random() * 2 - 1) * 13, (Math.random() * 2 - 1) * 9, -7 + Math.random() * 9], k * 3); rr.set([Math.random(), Math.random(), Math.random(), Math.random()], k * 4); }
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(arr, 3)); gg.setAttribute('aRand', new THREE.BufferAttribute(rr, 4));
    scene.add(pts(gg, dustVert, { uTime: { value: 0 }, uPixel: { value: px }, uLift: liftU })); }

  renderer.setPixelRatio(px);
  let cur = px;   // a phone that can't keep up steps back toward the old 1.6x; dots keep their size on screen
  sharp = window.VaultSharp.meter(px, small ? Math.min(px, 1.6) : px, (r) => {
    mats.forEach(m => { if (m.uniforms.uPixel) m.uniforms.uPixel.value *= r / cur; }); cur = r;
    renderer.setPixelRatio(r); composer.setPixelRatio(r); resize();
  });
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), TUNE.bloom, TUNE.bloomRadius, TUNE.bloomThreshold);
  composer.addPass(bloom);
  film = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: TUNE.grain }, uFlicker: { value: TUNE.flicker } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: filmFrag });
  composer.addPass(film);
  composer.addPass(new OutputPass());
  loadFigure();
}

// ---------- the orbital structure around the figure ----------
function lineMesh(pos, alpha, R, op, loop) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aA', new THREE.BufferAttribute(alpha, 1));
  const m = new THREE.ShaderMaterial({ vertexShader: lineVert, fragmentShader: lineFrag, uniforms: { uR: { value: R }, uOp: { value: op }, uForm: formU },
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
  m.userData.op = op; lineMats.push(m); const o = loop ? new THREE.LineLoop(g, m) : new THREE.LineSegments(g, m); o.renderOrder = -1; return o;
}
function nodeMesh(pos, rnd, R, op, px) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aRand', new THREE.BufferAttribute(rnd, 4));
  const m = new THREE.ShaderMaterial({ vertexShader: nodeVert, fragmentShader: dotFrag, uniforms: { uTime: { value: 0 }, uPixel: { value: px }, uR: { value: R }, uOp: { value: op }, uForm: formU },
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
  mats.push(m); const o = new THREE.Points(g, m); o.renderOrder = -1; return o;
}
function buildOrbit(px) {
  const rand = (a, b) => a + Math.random() * (b - a);
  const root = new THREE.Group(); root.position.set(0, 0.8, -0.3); scene.add(root);
  const R = 3.4;

  // 1. an irregular geodesic cage: icosphere vertices nudged in and out, joined by hairlines, a few long chords through it
  const ico = new THREE.IcosahedronGeometry(1, 1).attributes.position;
  const key = v => v.toArray().map(n => n.toFixed(3)).join(',');
  const verts = [], index = new Map(), edges = new Set();
  const tri = [];
  for (let i = 0; i < ico.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(ico, i), k = key(v);
    if (!index.has(k)) { index.set(k, verts.length); verts.push(v.clone().multiplyScalar(R * rand(0.88, 1.1))); }
    tri.push(index.get(k));
  }
  for (let i = 0; i < tri.length; i += 3) for (let j = 0; j < 3; j++) {
    const a = tri[i + j], b = tri[i + (j + 1) % 3]; edges.add(a < b ? a + '-' + b : b + '-' + a);
  }
  for (let k = 0; k < 14; k++) { const a = Math.random() * verts.length | 0, b = Math.random() * verts.length | 0; if (a !== b && verts[a].distanceTo(verts[b]) < R * 1.5) edges.add(Math.min(a, b) + '-' + Math.max(a, b)); }
  const E = [...edges], lp = new Float32Array(E.length * 6), la = new Float32Array(E.length * 2);
  E.forEach((e, i) => { const [a, b] = e.split('-').map(Number); lp.set(verts[a].toArray(), i * 6); lp.set(verts[b].toArray(), i * 6 + 3); const al = rand(0.45, 1); la[i * 2] = al; la[i * 2 + 1] = al; });
  const cage = new THREE.Group(); root.add(cage);
  cage.add(lineMesh(lp, la, R, 0.62));
  { const np = new Float32Array(verts.length * 3), nr = new Float32Array(verts.length * 4);
    verts.forEach((v, i) => { np.set(v.toArray(), i * 3); const big = Math.random() < 0.3; nr.set([Math.random(), Math.random(), big ? rand(0.7, 1) : rand(0.1, 0.4), big ? 1 : rand(0.35, 0.7)], i * 4); });
    cage.add(nodeMesh(np, nr, R, 1.3, px)); }

  // 2. a sphere of fine drifting dots inside, gathered into loose constellations
  const dots = new THREE.Group(); root.add(dots);
  { const n = small ? 700 : 1500, r0 = R * 0.7, np = new Float32Array(n * 3), nr = new Float32Array(n * 4);
    const field = v => Math.sin(v.x * 2.3 + 1.1) * Math.sin(v.y * 2.9 - 0.4) * Math.sin(v.z * 2.1 + 2.0);
    let i = 0;
    while (i < n) {
      const v = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)); if (v.lengthSq() > 1 || v.lengthSq() < 0.01) continue;
      v.normalize(); if (Math.random() > 0.25 + 0.75 * Math.max(0, field(v) + 0.25)) continue;
      v.multiplyScalar(r0 * rand(0.94, 1.04)); np.set(v.toArray(), i * 3);
      nr.set([Math.random(), Math.random(), Math.random() * 0.45, rand(0.25, 0.9)], i * 4); i++;
    }
    dots.add(nodeMesh(np, nr, r0, 0.85, px)); }

  // 3. a glass sphere: just a faint rim and one soft highlight
  { const m = new THREE.ShaderMaterial({ vertexShader: glassVert, fragmentShader: glassFrag, uniforms: { uForm: formU }, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
    const sph = new THREE.Mesh(new THREE.SphereGeometry(R * 0.8, 72, 48), m); sph.renderOrder = -2; root.add(sph); }

  // 4. two tilted orbits spinning around the figure, each with a satellite and a fading trail
  const orbits = [];
  [[1.22, 0.35, 4.35, 0.11], [1.38, -0.9, 4.05, -0.075]].forEach(([tilt, yaw, r, speed], oi) => {
    const holder = new THREE.Group(); holder.rotation.set(tilt, yaw, 0); root.add(holder);
    const spin = new THREE.Group(); holder.add(spin);
    const seg = 360, pos = new Float32Array(seg * 6), al = new Float32Array(seg * 2);
    for (let k = 0; k < seg; k++) {
      const a0 = k / seg * Math.PI * 2, a1 = (k + 1) / seg * Math.PI * 2;
      pos.set([Math.cos(a0) * r, Math.sin(a0) * r, 0, Math.cos(a1) * r, Math.sin(a1) * r, 0], k * 6);
      const dash = oi === 1 ? ((k >> 1) % 3 === 0 ? 0 : 1) : 1;           // the second orbit is dashed
      const trail = Math.pow(1 - k / seg, 6);                             // brighter just behind the satellite
      al[k * 2] = al[k * 2 + 1] = dash * (0.35 + 2.2 * trail);
    }
    spin.add(lineMesh(pos, al, r, 0.42));
    const sp = new Float32Array([r, 0, 0, Math.cos(Math.PI * 0.9) * r, Math.sin(Math.PI * 0.9) * r, 0]);
    spin.add(nodeMesh(sp, new Float32Array([0.3, 0.2, 1, 1, 0.7, 0.5, 0.45, 0.7]), r, 1.2, px));
    orbits.push({ holder, spin, speed, yaw });
  });

  // 5. flat instruments facing the viewer: a fine dial of ticks and a dashed ring
  const flat = new THREE.Group(); flat.position.set(0, 2.15, -2.2); scene.add(flat);
  const dial = (() => {
    const n = 240, r = 4.95, pos = new Float32Array(n * 6), al = new Float32Array(n * 2);
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2, len = k % 20 === 0 ? 0.22 : k % 5 === 0 ? 0.11 : 0.055;
      pos.set([Math.cos(a) * r, Math.sin(a) * r, 0, Math.cos(a) * (r + len), Math.sin(a) * (r + len), 0], k * 6);
      al[k * 2] = al[k * 2 + 1] = k % 20 === 0 ? 1 : 0.6;
    }
    const o = lineMesh(pos, al, 1e3, 0.42); flat.add(o); return o;
  })();
  const dashed = (() => {
    const n = 120, r = 3.85, pos = new Float32Array(n * 6), al = new Float32Array(n * 2).fill(1);
    for (let k = 0; k < n; k++) { const a0 = k / n * Math.PI * 2, a1 = a0 + Math.PI * 2 / n * 0.35; pos.set([Math.cos(a0) * r, Math.sin(a0) * r, 0, Math.cos(a1) * r, Math.sin(a1) * r, 0], k * 6); }
    const o = lineMesh(pos, al, 1e3, 0.3); flat.add(o); return o;
  })();
  orbit = { root, cage, dots, orbits, dial, dashed };
}
function spinOrbit(t) {
  if (!orbit) return;
  orbit.root.position.y = 0.8 + Math.sin(t * 0.42 - 0.6) * 0.06;
  orbit.cage.rotation.set(0.32 + Math.sin(t * 0.07) * 0.08, t * 0.045, 0.1);
  orbit.dots.rotation.set(-0.2, -t * 0.07, Math.sin(t * 0.05) * 0.1);
  orbit.orbits.forEach(o => { o.spin.rotation.z = t * o.speed; o.holder.rotation.y = o.yaw + t * 0.018; });
  orbit.dial.rotation.z = -t * 0.015;
  orbit.dashed.rotation.z = t * 0.03;
}

// ---------- the body ----------
function layer(src, vert, extra) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(src.pos, 3));
  g.setAttribute('aRand', new THREE.BufferAttribute(src.rnd, 4));
  g.setAttribute('aBright', new THREE.BufferAttribute(src.bri, 1));
  g.setAttribute('aPart', new THREE.BufferAttribute(src.prt, 1));
  if (src.nor) g.setAttribute('aNormal', new THREE.BufferAttribute(src.nor, 3));
  // the offer pose: where each point goes (falls back to staying put)
  g.setAttribute('aPos2', new THREE.BufferAttribute(src.pos2 || src.pos, 3));
  g.setAttribute('aNor2', new THREE.BufferAttribute(src.nor2 || src.nor || new Float32Array(src.pos.length), 3));
  g.setAttribute('aPos3', new THREE.BufferAttribute(src.pos3 || src.pos, 3));
  g.setAttribute('aNor3', new THREE.BufferAttribute(src.nor3 || src.nor || new Float32Array(src.pos.length), 3));
  g.setAttribute('aPos4', new THREE.BufferAttribute(src.pos4 || src.pos3 || src.pos, 3));
  g.setAttribute('aNor4', new THREE.BufferAttribute(src.nor4 || src.nor3 || src.nor || new Float32Array(src.pos.length), 3));
  g.userData.idx = src.idx;
  const m = pts(g, vert, Object.assign(U(), extra || {}));
  bodyLayers.push(m);
  m.material.userData.body = true; m.material.userData.alpha = m.material.uniforms.uAlpha.value;
  m.renderOrder = 1; figure.add(m);
}
const bodyLayers = [];
// the offer pose (figure_offer.bin, 1.1 MB) is only needed for the last chapter, so on most visits it loads
// after the figure is already on screen and is patched into the same points here
function applyOffer(offer) {
  if (!offer || offer.byteLength < 8 || String.fromCharCode(...new Uint8Array(offer, 0, 4)) !== 'HOFR') return;
  const ov = new DataView(offer);
  bodyLayers.forEach(m => {
    const idx = m.geometry.userData.idx; if (!idx) return;
    const p2 = new Float32Array(idx.length * 3), n2 = new Float32Array(idx.length * 3);
    for (let i = 0; i < idx.length; i++) {
      const q = 8 + idx[i] * 9;
      p2[i * 3] = ov.getInt16(q, true) / 7000; p2[i * 3 + 1] = ov.getInt16(q + 2, true) / 7000; p2[i * 3 + 2] = ov.getInt16(q + 4, true) / 7000;
      n2[i * 3] = ov.getInt8(q + 6) / 127; n2[i * 3 + 1] = ov.getInt8(q + 7) / 127; n2[i * 3 + 2] = ov.getInt8(q + 8) / 127;
    }
    m.geometry.setAttribute('aPos2', new THREE.BufferAttribute(p2, 3));
    m.geometry.setAttribute('aNor2', new THREE.BufferAttribute(n2, 3));
  });
}
function addBody(body, drift, rim) {
  layer(body, bodyVert); layer(drift, driftVert); layer(rim, rimVert, { uRim: { value: TUNE.rimAlpha } });
  window.__haloFigure = true;
  window.dispatchEvent(new Event('halo-figure'));
  // the figure gathers itself once the loading screen has opened
  const go = () => { if (intro.wanted && intro.ready && stage && !reduced) startIntro(); else if (formStart == null) formStart = performance.now(); };   // v3.62: he starts forming at once, the words follow
  if (window.__booting) window.addEventListener('boot-done', go, { once: true }); else go();
  if (reduced && !window.__booting) draw(9);
}
// how bright a point is: strongest in the head and chest, fading and loosening down the legs
function shade(x, y, part, chord) {
  // even light everywhere: thick parts (chest, hips) stack many more points along the view, so each point there
  // is dimmer, which makes the glow read evenly from head to feet; the core keeps a little extra
  const even = part === 0 ? 0.52 : chord > 0 ? Math.pow(Math.min(1, 0.075 / chord), 0.82) : 1;   // the head glows evenly
  const k = Math.min(1, Math.max(0, (y + 3.9) / 7.9));
  let b = 0.86 + 0.14 * k;
  const core = Math.exp(-(x * x) / 0.3) * Math.exp(-Math.pow((y - 1.6) / 1.6, 2));   // the chest and solar plexus
  b *= 1 + TUNE.core * core;
  if (part === 0) b *= 1.08;
  // a wide spread per point: some dots catch the light, most stay quiet
  const r = Math.random();
  return b * even * (0.45 + 1.1 * r * r);
}
// figure.bin: 'HALO', nVolume, nSurface, then 12-byte records: int16 xyz (/7000), int8 normal (/127), uint8 depth (*0.6/255), uint8 part, uint8 body thickness (*0.4/255 m)
function readFigure(buf, offer, fall) {
  const dv = new DataView(buf);
  const ov = offer && offer.byteLength > 8 && String.fromCharCode(...new Uint8Array(offer, 0, 4)) === 'HOFR' ? new DataView(offer) : null;
  const fv = fall && fall.byteLength > 8 && String.fromCharCode(...new Uint8Array(fall, 0, 4)) === 'HFL2' ? new DataView(fall) : null;
  const fN = fv ? fv.getUint32(4, true) : 0;
  if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'HALO') throw new Error('figure.bin');
  const nv = dv.getUint32(4, true), ns = dv.getUint32(8, true);
  const take = (start, count, want, withNormal, keepFn) => {
    const pos3 = fv ? new Float32Array(want * 3) : null, nor3 = fv ? new Float32Array(want * 3) : null, pos4 = fv ? new Float32Array(want * 3) : null, nor4 = fv ? new Float32Array(want * 3) : null;
    const idx = new Uint32Array(want), pos2 = ov ? new Float32Array(want * 3) : null, nor2 = ov ? new Float32Array(want * 3) : null, pos = new Float32Array(want * 3), rnd = new Float32Array(want * 4), bri = new Float32Array(want), prt = new Float32Array(want), nor = withNormal ? new Float32Array(want * 3) : null;
    let i = 0;
    for (let k = 0; k < count && i < want; k++) {
      const o = 12 + (start + k) * 12;
      const x = dv.getInt16(o, true) / 7000, y = dv.getInt16(o + 2, true) / 7000, z = dv.getInt16(o + 4, true) / 7000;
      const depth = dv.getUint8(o + 9) * 0.6 / 255, part = dv.getUint8(o + 10), chord = dv.getUint8(o + 11) * 0.4 / 255;
      const low = Math.min(1, Math.max(0, (0.6 - y) / 4.4));
      if (keepFn && Math.random() > keepFn(y, part, low)) continue;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; idx[i] = start + k;
      if (ov) {
        const q = 8 + (start + k) * 9;
        pos2[i * 3] = ov.getInt16(q, true) / 7000; pos2[i * 3 + 1] = ov.getInt16(q + 2, true) / 7000; pos2[i * 3 + 2] = ov.getInt16(q + 4, true) / 7000;
        nor2[i * 3] = ov.getInt8(q + 6) / 127; nor2[i * 3 + 1] = ov.getInt8(q + 7) / 127; nor2[i * 3 + 2] = ov.getInt8(q + 8) / 127;
      }
      if (fv) {
        const q = 8 + (start + k) * 9;
        pos3[i * 3] = fv.getInt16(q, true) / 7000; pos3[i * 3 + 1] = fv.getInt16(q + 2, true) / 7000; pos3[i * 3 + 2] = fv.getInt16(q + 4, true) / 7000;
        nor3[i * 3] = fv.getInt8(q + 6) / 127; nor3[i * 3 + 1] = fv.getInt8(q + 7) / 127; nor3[i * 3 + 2] = fv.getInt8(q + 8) / 127;
        const r = q + fN * 9;
        pos4[i * 3] = fv.getInt16(r, true) / 7000; pos4[i * 3 + 1] = fv.getInt16(r + 2, true) / 7000; pos4[i * 3 + 2] = fv.getInt16(r + 4, true) / 7000;
        nor4[i * 3] = fv.getInt8(r + 6) / 127; nor4[i * 3 + 1] = fv.getInt8(r + 7) / 127; nor4[i * 3 + 2] = fv.getInt8(r + 8) / 127;
      }
      if (nor) { nor[i * 3] = dv.getInt8(o + 6) / 127; nor[i * 3 + 1] = dv.getInt8(o + 7) / 127; nor[i * 3 + 2] = dv.getInt8(o + 8) / 127; }
      rnd[i * 4] = Math.random(); rnd[i * 4 + 1] = Math.random(); rnd[i * 4 + 2] = Math.random();
      // how loosely the point holds on: near the skin, and more so down the legs where the figure breaks up
      rnd[i * 4 + 3] = Math.min(1, Math.max(0, 1 - depth / 0.09) * (part >= 2 ? 0.7 : 0.55) + low * 0.45);
      bri[i] = shade(x, y, part, chord); prt[i] = part;
      i++;
    }
    return { idx: idx.subarray(0, i), pos: pos.subarray(0, i * 3), rnd: rnd.subarray(0, i * 4), bri: bri.subarray(0, i), prt: prt.subarray(0, i), nor: nor && nor.subarray(0, i * 3), pos2: pos2 && pos2.subarray(0, i * 3), nor2: nor2 && nor2.subarray(0, i * 3), pos3: pos3 && pos3.subarray(0, i * 3), nor3: nor3 && nor3.subarray(0, i * 3), pos4: pos4 && pos4.subarray(0, i * 3), nor4: nor4 && nor4.subarray(0, i * 3) };
  };
  // thinner toward the feet and the fingertips
  const thin = (y, part, low) => (1 - 0.35 * low * low) * (part === 2 && y < 0.2 ? 0.9 : 1);
  const body = take(0, nv, TUNE.body, false, thin);
  const rim = take(nv, ns, TUNE.rim, true, thin);
  const drift = take(nv + TUNE.rim + 1, ns - TUNE.rim - 1, TUNE.drift, true, null);
  return { body, drift, rim };
}
function loadFigure() {
  const url = new URL('../assets/hero/figure.bin?v=' + (window.HALO_VERSION || '3.6.0'), import.meta.url);
  const offerUrl = new URL('../assets/hero/figure_offer.bin?v=' + (window.HALO_VERSION || '3.6.0'), import.meta.url);
  const getOffer = () => fetch(offerUrl).then(r => r.ok ? r.arrayBuffer() : null).catch(() => null);
  // with the intro, everything loads during the loading screen as before; otherwise the offer pose comes later
  const early = intro.wanted && !reduced;
  const offer = early ? getOffer() : Promise.resolve(null);
  // the falling pose (2.2 MB) is only fetched when the intro will actually play
  const fall = !(intro.wanted && !reduced) ? Promise.resolve(null) : fetch(new URL('../assets/hero/figure_fall.bin?v=' + (window.HALO_VERSION || '3.6.0'), import.meta.url)).then(r => r.ok ? r.arrayBuffer() : null).catch(() => null);
  fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
    .then(buf => Promise.all([offer, fall]).then(([ob, fb]) => {
      const f = readFigure(buf, ob, fb); intro.ready = !!fb; loadSky(); addBody(f.body, f.drift, f.rim);
      if (!early) setTimeout(() => getOffer().then(applyOffer), 1200);
    }))
    .catch(() => {
      // fall back to the built-in body
      shoulder.value = 2.7;
      figure.userData.halo.position.set(0.03, 3.6, -0.7); figure.userData.halo.userData.base = null;
      addBody(sampleBody(TUNE.body, false), sampleBody(TUNE.drift, true), sampleBody(TUNE.rim, true, 0.008));
    });
}

// Scroll story camera. Each chapter is a framing: vh = world height in view, fy = the figure height
// to look at, sx/sy = where that point sits on screen (sx from the centre, -.5..5; sy from the top),
// yaw = how far the figure is turned, a = point brightness. Chapter 0 is the plain hero framing.
const SHOTS = {
  wide: [
    { vh: 7.95 / TUNE.fill, fy: 0.06, sx: 0,     sy: 0.465, yaw: 0,     a: 1, r: 0 },
    { vh: 6.0,              fy: 1.55, sx: 0.2,   sy: 0.5,   yaw: 0.28,  a: 1, r: 0 },
    { vh: 3.7,              fy: 3.05, sx: 0.2,   sy: 0.5,   yaw: 0.18,  a: 0.95, r: 0 },
    { vh: 6.6,              fy: 1.1,  sx: -0.21, sy: 0.5,   yaw: 0.45,  a: 1, r: 0 },
    { vh: 9.4,              fy: 0.3,  sx: 0.22,  sy: 0.5,   yaw: 0.34,  a: 1, r: 1 },
  ],
  tall: [
    { vh: 7.95 / 0.62, fy: 0.06, sx: 0,     sy: 0.33, yaw: 0,     a: 0.6, r: 0 },
    { vh: 8.6,         fy: 1.7,  sx: 0.06,  sy: 0.3,  yaw: 0.28,  a: 0.88, r: 0 },
    { vh: 5.0,         fy: 3.0,  sx: 0.02,  sy: 0.28, yaw: 0.18,  a: 0.8, r: 0 },
    { vh: 8.6,         fy: 1.2,  sx: -0.06, sy: 0.3,  yaw: 0.45,  a: 0.88, r: 0 },
    { vh: 15.5,        fy: 0.3,  sx: 0,     sy: 0.3,  yaw: 0.3,   a: 0.66, r: 1 },
  ],
};
const KEYS = ['vh', 'fy', 'sx', 'sy', 'yaw', 'a', 'r'];
let view = { aspect: 1, portrait: false }, cam = null, lastT = null;
// hold on each chapter, then move: most of the scroll between two chapters is the camera travelling,
// with a short rest at each end so a chapter can be read
function shotAt(p) {
  const list = view.portrait ? SHOTS.tall : SHOTS.wide;
  const n = Math.min(list.length, window.__storyN || 1);
  p = Math.min(n - 1, Math.max(0, p || 0));
  const i = Math.min(n - 2, Math.floor(p)), f = p - Math.max(0, i);
  if (n < 2) return list[0];
  const u = Math.min(1, Math.max(0, (f - 0.12) / 0.76)), e = u * u * (3 - 2 * u);
  const A = list[i], B = list[i + 1], o = {};
  KEYS.forEach(k => { o[k] = A[k] + (B[k] - A[k]) * e; });
  return o;
}
function place(c, sway = 0) {
  const yaw = c.yaw + sway;
  const fov = camera.fov * Math.PI / 180;
  const D = c.vh / (2 * Math.tan(fov / 2));
  const x = -c.sx * c.vh * view.aspect;
  let y = c.fy - (0.5 - c.sy) * c.vh;
  // never let the head (top ~4.0, plus its float) slide under the header: keep it a little below
  y = Math.max(y, 4.2 - c.vh * (0.5 - hdrK - 0.03));
  camera.position.set(x, y, D);
  camera.lookAt(x, y, 0);
  figure.rotation.y = yaw;
  // the last chapter blends the figure into the offer pose
  reachU.value = c.r;
  alphaK = c.a;
  // dots keep their screen size, so up close they'd scatter: grow them a little as the camera pushes in
  const base = (view.portrait ? SHOTS.tall : SHOTS.wide)[0].vh;
  const zk = Math.min(1.8, Math.max(1, Math.pow(base / c.vh, 0.45)));
  mats.forEach(m => {
    if (m.uniforms.uAlpha) m.uniforms.uAlpha.value = TUNE.alpha * alphaK * countK;
    if (m.uniforms.uSize) m.uniforms.uSize.value = TUNE.size * sizeK * zk;
  });
  const halo = figure.userData.halo;
  if (halo) {
    // keep the head ring behind the head and facing the camera however far the figure turns
    const b = halo.userData.base || (halo.userData.base = halo.position.clone());
    // world offset (0, 0, b.z) from the head = local Ry(-yaw) * (0, 0, b.z)
    halo.position.set(b.x - b.z * Math.sin(yaw), b.y, b.z * Math.cos(yaw));
    halo.rotation.y = -yaw;
  }
}
function frame(w, h) {
  view = { aspect: w / h, portrait: w / h < 1.0 };
  const hdr = document.querySelector('.site-header, header');
  hdrK = Math.min(0.2, ((hdr ? hdr.getBoundingClientRect().height : 64) + 4) / h);
  lineMats.forEach(m => { m.uniforms.uOp.value = m.userData.op * (view.portrait ? 0.8 : 1); });
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  cam = shotAt(window.__storyP);  // jump straight to the right framing on resize, no glide
  place(cam);
}
function resize() {
  if (!stage || !renderer) return;
  const r = stage.getBoundingClientRect(), w = Math.max(1, r.width), h = Math.max(1, r.height);
  renderer.setSize(w, h, false); composer.setSize(w, h);
  // the glow is blurred in texture pixels, so give it the same texture height on every screen
  // (otherwise a low-density monitor or a bigger window spreads it differently)
  bloom.setSize(Math.round(BLOOM_H * 2 * w / h), BLOOM_H * 2);
  // bigger screens spread the same dots over more pixels: grow them a little so the figure stays as luminous
  const k = sizeK = Math.min(2.4, Math.max(0.6, h / 820));   // dots grow with the window so density looks the same
  mats.forEach(m => { if (m.uniforms.uSize) m.uniforms.uSize.value = TUNE.size * k; });
  frame(w, h);
  if (reduced && !window.__booting) draw(9);
}
// ---------- home intro: the fall ----------
// Right after the loading screen (only when it played, only on the home hero): the same particle man falls
// through a dark storm sky, seen from the side. He drops in at full speed, then time slows to slow motion as he
// passes the shaft of light; near the bottom it speeds up again and he hits. Flash, ring, his points burst and
// gather into the standing hero. Poses: blender/rigpose.py FALL + FALL2 (figure_fall.bin 'HFL2'), drifting
// between them (uSway) so the limbs move. Sky: blender/sky_scene.py → assets/intro/sky.webp, a tall plate on a
// plane far behind him that scrolls up. Any click, key, wheel or touch skips to the crash.
const FALL_S = 7.4;
let introSeen = false; try { introSeen = !!localStorage.getItem('vault.intro'); } catch (e) { /* private mode */ }
// THE FALL intro is switched OFF for the first test release (owner's call, Dec 2026). All its code and assets stay;
// the full version lives on branch keep/fall-intro (tag fall-intro-kept). Set FALL_INTRO = true to bring it back
// (it then plays once per device). ?intro still forces it for testing.
const FALL_INTRO = false;
const intro = { wanted: !!window.__booting && (/[?&]intro\b/.test(location.search) || (FALL_INTRO && !introSeen && !/[?&](nointro|mock)\b/.test(location.search))), ready: false, on: false, t0: 0, crashAt: 0, el: null, last: 0, tau: 0, sky: null, hid: null };
// how fast time runs at second s of the fall: full speed, ease into slow motion, ramp up for the impact
function fallRate(s) {
  const k = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  return 1 - 0.84 * k(0.7, 2.4, s) + 1.5 * k(FALL_S - 1.1, FALL_S, s);
}
const TAU_END = (() => { let t = 0; for (let s = 0; s < FALL_S; s += 0.01) t += fallRate(s) * 0.01; return t; })();
// The sky is the user's own generated photo (assets/intro/sky_photo.webp, 1049x1500, portrait) shown in 2.5D: a
// depth map (assets/intro/sky_depth.webp R, blender/sky_depth.py) makes near clouds slide past faster than far
// ones as the camera pans down with him; G = where the light is (rays + lit rims) for a slow shimmer and dust
// specks drifting in the beam. Image coords below: x 0..1 left→right, t 0..1 top→bottom.
const PHOTO = { aspect: 1049 / 1500, from: [0.465, 0.27], to: [0.52, 0.80] };
const SPRITE = { n: 24, cols: 6, rows: 4 };
const skyVert = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const skyFrag = /* glsl */`
uniform sampler2D tPhoto, tDepth; uniform vec4 uWin; uniform float uPar, uTime, uOp;
varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec4 at(sampler2D s, vec2 xt){ return texture2D(s, vec2(xt.x, 1.0 - xt.y)); }
void main(){
  vec2 xt = vec2(uWin.x + (vUv.x - 0.5) * uWin.z, uWin.y + (0.5 - vUv.y) * uWin.w);
  // depth parallax: near (depth 1) shifts with the pan, far stays back; two steps so edges stay put
  float d = at(tDepth, xt).r;
  vec2 q = xt + vec2(0.0, (d - 0.55) * uPar);
  d = at(tDepth, q).r; q = xt + vec2(0.0, (d - 0.55) * uPar);
  vec3 col = at(tPhoto, q).rgb;
  float g = at(tDepth, q).g;
  // the rays shimmer: slow vertical bands drifting sideways, only where there is light
  float band = 0.5 + 0.5 * sin(q.x * 210.0 + uTime * 0.9 + 3.0 * sin(q.x * 37.0 - uTime * 0.35));
  col += col * g * (band - 0.5) * 0.55;
  col *= 1.0 + g * 0.12 * sin(uTime * 0.7);
  // dust specks falling slowly through the light
  vec2 c = vec2(q.x * 320.0, q.y * 320.0 - uTime * 5.0);
  float h = hash(floor(c)); vec2 f = fract(c) - 0.5;
  col += step(0.994, h) * smoothstep(0.35, 0.0, length(f)) * g * 0.9;
  gl_FragColor = vec4(col, uOp);
}`;
function loadSky() {
  if (!intro.wanted || reduced || intro.sky) return;
  const v = window.HALO_VERSION || '3.30.0', L = new THREE.TextureLoader();
  let n = 0; const done = () => { if (++n === 3) intro.skyOk = true; };
  const tex = (f) => { const t = L.load('assets/intro/' + f + '?v=' + v, done); t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; };
  const sm = new THREE.ShaderMaterial({ vertexShader: skyVert, fragmentShader: skyFrag, transparent: true, depthWrite: false, depthTest: false,
    uniforms: { tPhoto: { value: tex('sky_photo.webp') }, tDepth: { value: tex('sky_depth.webp') }, uWin: { value: new THREE.Vector4(0.5, 0.5, 1, 1) }, uPar: { value: 0 }, uTime: { value: 0 }, uOp: { value: 0 } } });
  intro.sky = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sm); intro.sky.renderOrder = -10; intro.sky.visible = false; scene.add(intro.sky);
  // the falling man: a rim-lit silhouette sprite sheet (blender/fall_sprite.py), limbs drifting between two poses
  const st = tex('fall_sprite.webp'); st.repeat.set(1 / SPRITE.cols, 1 / SPRITE.rows);
  intro.man = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: st, transparent: true, opacity: 0, depthWrite: false, depthTest: false }));
  intro.man.renderOrder = 5; intro.man.visible = false; scene.add(intro.man);
}
function introDom() {
  const hero = stage && stage.closest('.halo-hero'); if (!hero) return null;
  const el = document.createElement('div'); el.className = 'halo-intro'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<div class="hi-ring"></div><div class="hi-flash"></div><button type="button" class="hi-skip">Skip</button>`;
  hero.appendChild(el);
  el.querySelector('.hi-skip').addEventListener('click', (e) => { e.stopPropagation(); crash(); });
  return el;
}
function skipEv(e) {
  if (!intro.on || intro.crashAt) return;
  if (e.type === 'wheel' || e.type === 'touchmove') e.preventDefault();
  e.stopImmediatePropagation(); crash();
}
const SKIP_EVS = ['wheel', 'keydown', 'pointerdown', 'touchmove'];
function startIntro() {
  try { localStorage.setItem('vault.intro', '1'); } catch (e) { /* private mode */ }
  if (intro.on) return;
  intro.el = introDom(); if (!intro.el) { formStart = performance.now() + 250; return; }
  intro.on = true; intro.t0 = performance.now(); intro.crashAt = 0; intro.tau = 0; intro.last = 0;
  // always start from the top of the page (a reload can restore a scroll position mid-story)
  if (window.scrollY) window.scrollTo(0, 0);
  fallU.value = 1; document.body.classList.add('halo-falling');
  // only the body shows while he falls: rings, head ring and haze wait
  intro.hid = figure.children.filter(c => !(c.material && c.material.userData && c.material.userData.body) && c.visible);
  intro.hid.forEach(c => { c.visible = false; });
  if (intro.sky) { intro.sky.visible = true; intro.man.visible = true; }
  SKIP_EVS.forEach(ev => window.addEventListener(ev, skipEv, { capture: true, passive: false }));
  requestAnimationFrame(() => intro.el && intro.el.classList.add('go'));
  window.dispatchEvent(new Event('halo-intro'));
}
function crash() {
  if (!intro.on || intro.crashAt) return;
  intro.crashAt = performance.now();
  SKIP_EVS.forEach(ev => window.removeEventListener(ev, skipEv, { capture: true }));
  // flash and ring where he hits
  if (intro.el && camera) {
    const v = intro.hit ? intro.hit.clone().project(camera) : new THREE.Vector3();
    intro.el.style.setProperty('--hx', ((v.x + 1) * 50).toFixed(1) + '%'); intro.el.style.setProperty('--hy', ((1 - v.y) * 50).toFixed(1) + '%');
    intro.el.classList.add('hit');
  }
  stage && stage.classList.add('hi-shake');
  // his particles burst and gather again into the standing figure: the normal entrance, from the crash
  formStart = performance.now() + 120;
  mats.forEach(m => { if (m.userData.body && m.uniforms.uAlpha) m.uniforms.uAlpha.value = m.userData.alpha; });
  figure.position.set(0, 0, 0); figure.quaternion.identity();
  setTimeout(() => { document.body.classList.remove('halo-falling'); stage && stage.classList.remove('hi-shake'); }, 380);
  setTimeout(() => { if (intro.el) { intro.el.remove(); intro.el = null; } intro.on = false; window.dispatchEvent(new Event('halo-intro-done')); }, 2600);
}
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
function introFrame() {
  const now = performance.now();
  const sky = intro.sky;
  if (intro.crashAt) {
    // after the hit: the sky goes dark while his particles gather into the standing figure
    const k = Math.min(1, (now - intro.crashAt) / 1900); fallU.value = 1 - k * k * (3 - 2 * k);
    if (intro.man) intro.man.visible = false;
    if (sky) { const u = sky.material.uniforms; u.uOp.value = Math.max(0, u.uOp.value - 0.06); if (u.uOp.value <= 0) sky.visible = false; }
    return;
  }
  const s = (now - intro.t0) / 1000;
  if (s >= FALL_S) { crash(); return; }
  const dt = Math.min(0.1, Math.max(0, s - intro.last)); intro.last = s;
  const r = fallRate(s); intro.tau += r * dt;
  const tau = intro.tau, p = Math.min(1, tau / TAU_END);
  // the particle body waits; he is the silhouette while he falls
  mats.forEach(m => { if (m.uniforms.uForm) m.uniforms.uForm.value = 0; if (m.userData.body && m.uniforms.uAlpha) m.uniforms.uAlpha.value = 0; });
  formU.value = 0;
  if (bloom) { if (intro.bloom == null) intro.bloom = bloom.strength; bloom.strength = 0; }
  const fov = camera.fov * Math.PI / 180, aspect = view.aspect || 1;
  // the window onto the photo: full width on wide screens; on narrow ones zoomed in so there is room to pan down
  const fh = Math.min(PHOTO.aspect / aspect, 0.62), fw = fh * aspect / PHOTO.aspect;
  const cx = Math.min(1 - fw / 2, Math.max(fw / 2, 0.49));
  // the camera follows him down: he starts in the upper third under the opening, the pan eases along
  const sm = (x) => x * x * (3 - 2 * x);
  const ty0 = Math.min(1 - fh / 2, Math.max(fh / 2, PHOTO.from[1] + 0.2 * fh)), ty1 = Math.min(1 - fh / 2, Math.max(fh / 2, PHOTO.to[1] - 0.16 * fh));
  const ty = ty0 + (ty1 - ty0) * sm(Math.min(1, p * 1.04));
  // where he is on the photo, then on screen
  const fx = PHOTO.from[0] + (PHOTO.to[0] - PHOTO.from[0]) * p + Math.sin(tau * 0.6) * 0.006, ft = PHOTO.from[1] + (PHOTO.to[1] - PHOTO.from[1]) * p;
  const sx = 0.5 + (fx - cx) / fw, sy = 0.5 + (ft - ty) / fh;
  if (sky) {
    const F = 300, h = 2 * F * Math.tan(fov / 2), w = h * aspect;
    sky.position.set(camera.position.x, camera.position.y, camera.position.z - F); sky.scale.set(w, h, 1);
    const u = sky.material.uniforms;
    u.uWin.value.set(cx, ty, fw, fh); u.uPar.value = (ty - ty0) * 0.45; u.uTime.value = s;
    u.uOp.value = intro.skyOk ? Math.min(1, s / 0.6) : 0;
  }
  const man = intro.man;
  if (man) {
    const F = 200, h = 2 * F * Math.tan(fov / 2), w = h * aspect;
    const size = h * (aspect < 1 ? 0.16 : 0.19);
    man.position.set(camera.position.x + (sx - 0.5) * w, camera.position.y + (0.5 - sy) * h, camera.position.z - F);
    man.scale.set(size, size, 1);
    // slowly tipping back as he falls, a little loose sway
    man.rotation.set(0, 0, 0.35 - 1.25 * sm(p) + 0.07 * Math.sin(tau * 1.1));
    // he comes out of the light: fade up over the first half second
    man.material.opacity = intro.skyOk ? Math.min(1, Math.max(0, (s - 0.15) / 0.5)) : 0;
    // limbs: play the pose loop at the speed time runs (so slow motion slows them too)
    const f = Math.floor(tau * 9) % SPRITE.n, col = f % SPRITE.cols, row = Math.floor(f / SPRITE.cols);
    man.material.map.offset.set(col / SPRITE.cols, 1 - (row + 1) / SPRITE.rows);
    intro.hit = man.position.clone();
  }
  liftU.value += dt * r * 5;
}
function introEnd() {
  if (bloom && intro.bloom != null) { bloom.strength = intro.bloom; intro.bloom = null; }
  (intro.hid || []).forEach(c => { c.visible = true; }); intro.hid = null;
  swayU.value = 0;
}

function draw(t) {
  if (!figure) return;   // v3.44: boot-done can ask for a frame before the figure has loaded
  const form = reduced ? 1 : (formStart == null ? 0 : Math.min(1, (performance.now() - formStart) / 2600));
  const eased = 1 - Math.pow(1 - form, 3);
  mats.forEach(m => { if (m.uniforms.uTime) m.uniforms.uTime.value = t; if (m.uniforms.uForm) m.uniforms.uForm.value = eased; });
  if (film) film.uniforms.uTime.value = t;
  formU.value = eased;
  spinOrbit(t);
  // weightless float: slow rise and fall, a little sway and turn
  figure.position.y = Math.sin(t * 0.42) * 0.11;
  figure.position.x = Math.sin(t * 0.23) * 0.045;
  // follow the scroll story: ease the camera toward the shot for the current scroll position
  const goal = shotAt(window.__storyP);
  const dt = lastT == null ? 0 : Math.min(0.1, Math.max(0, t - lastT)); lastT = t;
  if (!cam || reduced) cam = goal;
  else { const k = 1 - Math.exp(-dt * 3.4); KEYS.forEach(key => { cam[key] += (goal[key] - cam[key]) * k; }); }
  place(cam, 0.05 + Math.sin(t * 0.17) * 0.09);   // idle sway leans a touch to his left (screen right), never far the other way
  figure.rotation.z = Math.sin(t * 0.29) * 0.012;
  const rings = figure.userData.rings; if (rings) rings.rotation.z = t * 0.012;
  if (intro.on && !intro.crashAt) introFrame();
  else if (intro.on || fallU.value > 0) { introFrame(); if (intro.crashAt && intro.hid) introEnd(); }
  composer.render();
}
function loop() {
  raf = 0;
  if (!running || !visible || document.hidden) return;
  sharp.tick(performance.now()); draw((performance.now() - t0) / 1000);
  raf = requestAnimationFrame(loop);
}
// while the loading screen is up the hero draws nothing, so the two never compete for frames
function kick() { if (!raf && running && visible && !document.hidden && !reduced && !window.__booting) raf = requestAnimationFrame(loop); }
window.addEventListener('boot-done', () => { if (reduced) draw(9); kick(); });

const ro = new ResizeObserver(() => resize());
const io = new IntersectionObserver((es) => { visible = es[0] ? es[0].isIntersecting : true; kick(); });
document.addEventListener('visibilitychange', kick);

function attach(el) {
  if (el && el === stage && canvas && el.contains(canvas)) return;
  if (stage) { ro.unobserve(stage); io.unobserve(stage); }
  stage = el || null;
  if (!stage) { running = false; return; }
  if (!renderer && ok) build();
  if (!ok) { stage.classList.add('halo-fallback'); window.dispatchEvent(new Event('halo-figure')); return; }
  stage.appendChild(canvas);
  ro.observe(stage); io.observe(stage);
  running = true;
  resize();
  if (reduced && !window.__booting) draw(9); else kick();
  requestAnimationFrame(() => stage && stage.classList.add('on'));
}

window.Halo = { attach, TUNE, get intro() { return intro; }, skip: () => crash(), get reach() { return reachU; }, get lineMats() { return lineMats; }, get film() { return film; }, get bloom() { return bloom; }, get mats() { return mats; }, get renderer() { return renderer; } };
attach(document.querySelector('.halo-stage'));
window.dispatchEvent(new Event('halo-ready'));
