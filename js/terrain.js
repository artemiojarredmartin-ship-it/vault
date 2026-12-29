/* Vault: draws the campaign map's ground. Plain WebGL1, no library.
 * Adapted from "Prism Topography" (Silk) by @moonshot, 21st.dev Shader Builder: its noise, OKLab palette, contour lines,
 * index lines, light band and packed u_* uniforms are kept. Added here: one raised mountain per campaign, slope light,
 * shadows, cracks, and lean (js/atlas.js has the same LEAN and LIFT). Its cursor, warp, blur and hue code is left
 * out because this look has them all at 0.
 *
 * Two passes. 1: the land is worked out once per dot, into a small texture. 2: every dot is drawn with the same size and
 * soft edge as the dots of the figure on the home page (js/halo.js: size, dotFrag). The dots are pinned to the ground,
 * so they travel with it when you pan.
 *
 * What moves (js/map.js says when): waves of light down a slope, a ring of light from a tap, a pool of light under the
 * pointer that lingers behind it and brings out finer lines, the sun going slowly round, cloud shadow. Pointing and tapping
 * only ever light the ground, they never change its shape.
 * Heat, how much the whole group has kept, turns the high ground gold. Other people's groups are the same land in blue.
 *
 * VaultTerrain.create(el) -> { draw(scene), gl, dispose }. No WebGL: the same land is worked out in JS and drawn still. */
(function (root, make) { root.VaultTerrain = make(root); })(self, function (root) {
  'use strict';
  const A = root.VaultAtlas, DOT = 1.9, PITCH = 2.5, MAX = 40, TAIL = 10, GLOW = 100;   // px: dot size (home page's), distance between dots; mountains on screen at once; steps the light lingers for; px: how wide it is
  const COLORS = [0x33, 0x41, 0x55, 0x94, 0xA3, 0xB8, 0xE2, 0xE8, 0xF0, 0xFF, 0xFF, 0xFF].map(v => v / 255);

  const VERT = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }';
  const HEAD = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;
  const LAND = HEAD + `
uniform vec3 u_colors[8];
uniform vec4 u_scene;      // dots across, dots down, seconds * 0.86, colour count
uniform vec4 u_shape;      // scale (world units per dot), intensity (lines), paramA (how rough the open ground is), warp (off)
uniform vec4 u_surface;    // detail, contrast, brightness, saturation
uniform vec4 u_finish;     // hue (off), vignette (off), blur (off), grain
uniform vec4 u_transform;  // seed, rotation (off), drift (off), OKLab toggle
uniform vec4 u_space;      // world position of the top left dot, camera
uniform vec4 u_cursor;     // a finger or the mouse, held like a lantern: world x, y, strength, how tight the light is
uniform vec4 u_tail[${TAIL}];   // where it has just been: world x, y, strength
uniform vec4 u_sun;        // where the light comes from: x, y; how much cloud
uniform vec4 u_ring[3];    // ripples: world x, y, radius, strength
uniform vec4 u_land[${MAX}];   // x, y, radius, height
uniform vec4 u_mood[${MAX}];   // slipping 0..1, faded 0..1, chosen 0..1, seed; faded over 1.5 = another group's
uniform vec4 u_life[${MAX}];   // heat 0..1, a wave's place (0 summit, 1 shore), its strength, pointed at 0..1
#define u_time u_scene.z
#define u_colorCount u_scene.w
#define u_seed u_transform.x
#define u_oklab u_transform.w

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
float grainHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y);
}
// two sizes of noise, each turned so its grid never shows
float rough2(vec2 p) {
  return 0.66 * noise(vec2(0.82 * p.x - 0.57 * p.y, 0.57 * p.x + 0.82 * p.y)) + 0.34 * noise(vec2(0.42 * p.x + 0.91 * p.y, 0.42 * p.y - 0.91 * p.x) * 2.3 + 7.7);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = mat2(1.62, 1.22, -1.22, 1.62) * p + vec2(17.0, 9.2);
    a *= 0.5;
  }
  return v;
}
vec3 srgbToLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 linearToSrgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 linToOklab(vec3 c) {
  float l = 0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b;
  float m = 0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b;
  float s = 0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b;
  l = pow(max(l, 0.0), 1.0 / 3.0); m = pow(max(m, 0.0), 1.0 / 3.0); s = pow(max(s, 0.0), 1.0 / 3.0);
  return vec3(
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s);
}
vec3 oklabToLin(vec3 c) {
  float l = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
  l = l * l * l; m = m * m * m; s = s * s * s;
  return vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
}
vec3 mixColour(vec3 a, vec3 b, float t) {
  if (u_oklab > 0.5) return clamp(linearToSrgb(oklabToLin(mix(linToOklab(srgbToLinear(a)), linToOklab(srgbToLinear(b)), t))), 0.0, 1.0);
  return mix(a, b, t);
}
vec3 palette(float x) {
  float n = max(u_colorCount - 1.0, 1.0);
  float f = clamp(x, 0.0, 1.0) * n;
  vec3 col = u_colors[0];
  for (int i = 0; i < 7; i++) {
    if (float(i) < n) col = mixColour(col, u_colors[i + 1], smoothstep(0.0, 1.0, clamp(f - float(i), 0.0, 1.0)));
  }
  return col;
}

// open ground: the reference's slowly shifting terrain, kept low so campaigns are what stands out
float base(vec2 p) { return u_shape.z * fbm(p * 0.034 + vec2(u_time * 0.011, -u_time * 0.008) + u_seed); }
// 1 on the peak, 0 at the shore. The shore wanders so no two campaigns are the same shape
float rise(vec2 p, vec4 l, float seed) {
  vec2 q = p - l.xy;
  float d = length(q) / l.z;
  if (d > 1.3) return 0.0;
  d *= 1.0 + 0.42 * (rough2(q * 0.07 + seed) - 0.5);
  if (d >= 1.0) return 0.0;
  float k = 1.0 - d * d;
  k = 0.45 * k * k + 0.55 * pow(1.0 - d, 1.35);
  float spur = 1.0 - abs(2.0 * noise(q / max(length(q), 0.001) * 1.9 + seed * 1.7 + q * 0.025) - 1.0);
  return k * (1.0 + (1.0 - k) * (0.95 * spur - 0.62 + 0.5 * (rough2(q * 0.12 + seed) - 0.5)));   // ridges run down from the summit, which itself stays put
}
float crack(vec2 p, float seed) { return 1.0 - smoothstep(0.0, 0.026, abs(rough2(p * 0.13 + seed * 2.3) - 0.5)); }
// the mountains alone. They come packed, so the first empty place is the end
float peaks(vec2 p) {
  float h = 0.0;
  for (int i = 0; i < ${MAX}; i++) {
    vec4 l = u_land[i];
    if (l.w <= 0.0) break;
    vec2 q = abs(p - l.xy);
    if (max(q.x, q.y) < l.z * 1.3) h += l.w * rise(p, l, u_mood[i].w);
  }
  return h;
}

void main() {
  vec2 ij = vec2(gl_FragCoord.x - 0.5, u_scene.y - gl_FragCoord.y - 0.5);
  float cell = u_shape.x;
  vec2 s = u_space.xy + ij * cell;                 // where this dot is on flat ground
  vec2 cam = u_space.zw;
  float ripple = 0.0;                              // a tap sends out a ring of light
  for (int i = 0; i < 3; i++) {
    vec4 r = u_ring[i];
    if (r.w <= 0.0) continue;
    ripple += exp(-pow((length(s - r.xy) - r.z) / 3.4, 2.0)) * r.w;
  }
  // high land leans out from the middle of the view and stands up: look for the ground that ends up under this dot
  vec2 p = s; float flat0 = base(s);               // open ground hardly changes over that distance, so it's worked out once
  for (int i = 0; i < 4; i++) { float h = flat0 + peaks(p); p = mix(p, cam + (s - cam + vec2(0.0, ${A.LIFT.toFixed(1)} * h)) / (1.0 + ${A.LEAN.toFixed(3)} * h), 0.8); }

  float n = 10.0 + u_shape.y * 12.0;
  float up = peaks(p), h0 = base(p) + up, e = cell * 0.6;
  vec2 px = p + vec2(e, 0.0), py = p + vec2(0.0, e), grad = vec2(base(px) + peaks(px) - h0, base(py) + peaks(py) - h0) / e;

  // whose land is this
  float mine = 0.0, theirs = 0.0, slip = 0.0, faded = 0.0, chosen = 0.0, shore = 0.0, top = 0.0, split = 0.0;
  float heat = 0.0, wave = 0.0, core = 0.0, near = 0.0, bad = 0.0, rim = 0.0;
  for (int i = 0; i < ${MAX}; i++) {
    vec4 l = u_land[i], m = u_mood[i], f = u_life[i];
    if (l.w <= 0.0) break;
    vec2 q = abs(p - l.xy);
    if (max(q.x, q.y) > l.z * 1.3) continue;
    float k = rise(p, l, m.w), w = smoothstep(0.0, 0.05, k);
    if (m.y > 1.5) theirs = max(theirs, w); else faded += m.y * w;
    mine = max(mine, w); slip += m.x * w; chosen += m.z * w;
    float edge = 1.0 - smoothstep(0.0, 1.0, abs(k - 0.006) / max(0.004, cell * 0.0045));
    shore = max(shore, m.z * edge); rim = max(rim, f.w * edge); bad = max(bad, m.z * m.x);
    top = max(top, smoothstep(0.86, 1.0, k) * (1.0 - m.x));
    heat = max(heat, f.x * w); near = max(near, f.w * w); core = max(core, f.x * k * k * k);
    wave = max(wave, f.z * w * exp(-pow((1.0 - k - f.y) * 9.0, 2.0)));
    split = max(split, m.x * w * crack(p - l.xy, m.w) * smoothstep(0.02, 0.2, k));
  }

  // the lantern: a pool of light under the pointer that lingers where it has been
  vec2 off = p - u_cursor.xy, id = floor(s / cell + 0.5);
  float away = dot(off, off), unlit = 1.0 - u_cursor.z * exp(-away * u_cursor.w);
  for (int i = 0; i < ${TAIL}; i++) { vec4 t = u_tail[i]; if (t.z <= 0.0) break; vec2 q = p - t.xy; unlit *= 1.0 - t.z * exp(-dot(q, q) * u_cursor.w * 2.0); }
  float lamp = 1.0 - unlit;

  // contour lines, every fifth one an index line
  float h = h0 * n, g = max(length(grad) * n * cell, 0.0005);
  float d = (0.5 - abs(fract(h) - 0.5)) / g;                                     // dots to the nearest contour
  float line = 1.0 - smoothstep(0.3, 0.95, d);
  float index = mod(floor(h + 0.5), 5.0) < 0.5 ? 1.0 : 0.0;
  float hot = smoothstep(0.12, 0.85, heat);                                      // busy land has lines between its lines
  float d2 = (0.5 - abs(fract(h * 2.0) - 0.5)) / (2.0 * g);
  line = max(line, max(0.6 * hot, 0.72 * lamp) * (1.0 - smoothstep(0.3, 0.95, d2)) * (1.0 - smoothstep(0.16, 0.34, g)));
  float d4 = (0.5 - abs(fract(h * 4.0) - 0.5)) / (4.0 * g);                       // and finer ones still come out in the light
  line = max(line, 0.5 * lamp * lamp * (1.0 - smoothstep(0.3, 0.95, d4)) * (1.0 - smoothstep(0.05, 0.12, g)));
  line *= 1.0 - 0.75 * smoothstep(0.4, 0.75, g);                                   // too steep to tell lines apart: let the slope light carry it

  // light from the north west; the far side falls into shadow, and so does the ground behind a mountain
  float lit = dot(grad, u_sun.xy) * 13.0;
  float sun = clamp(lit, 0.0, 1.0), lee = clamp(-lit, 0.0, 1.0);
  float shade = max(peaks(p - u_sun.xy * 5.1) - up - 0.05, peaks(p - u_sun.xy * 12.0) - up - 0.13);
  float dark = 1.0 - 0.74 * smoothstep(0.0, 0.2, shade);

  vec2 v = (ij - 0.5 * u_scene.xy) / min(u_scene.x, u_scene.y);
  float band = exp(-pow((v.x * 0.7 - v.y * 0.7 - 0.6 * sin(u_time * 0.15)) * 2.2, 2.0));
  float tall = clamp(h0 * 0.85, 0.0, 1.0);
  vec3 low = mix(palette(0.12), palette(0.5), band);
  vec3 tone = mix(low, palette(0.45 + 0.55 * tall), mine);
  vec3 gold = vec3(1.0, 0.7, 0.3);
  tone = mix(tone, gold * (0.95 + 0.55 * tall), hot * smoothstep(0.12, 0.75, h0));     // steel at the shore, gold on the heights

  vec3 col = tone * line * (0.26 + 0.18 * band + 0.16 * index + mine * (0.24 + 0.28 * index + 0.55 * sun - 0.2 * lee));
  col += tone * (0.1 + 0.04 * band + mine * (0.02 + 0.5 * sun * sqrt(sun) + 0.1 * tall - 0.09 * lee));   // the ground itself, so shadows have something to fall on
  col += palette(1.0) * top * (0.25 + 0.6 * sun) * mine;                         // the peak catches the light
  col *= dark;
  float cloud = u_sun.z * smoothstep(0.42, 0.72, fbm(p * 0.016 + vec2(u_time * 0.022, u_time * 0.009)));
  col *= 1.0 - cloud * (0.62 - 0.3 * mine);                                      // weather goes over; high ground stays readable
  vec3 light = mix(vec3(0.86, 0.92, 1.0), gold, hot);
  col += light * wave * (0.22 + 1.25 * line) + gold * hot * core * (0.5 + 0.13 * sin(u_time * 1.9 + p.x * 0.3 + p.y * 0.2)) * (0.45 + 0.55 * line + 0.3 * sun);
  col += tone * ripple * (0.24 + 1.1 * line);
  // in the light: slopes that face it catch it, the ones behind go dark, and a few dots glint
  float face = dot(grad, off) / sqrt(away + 20.0) * 13.0;
  float glint = step(0.965, hash21(id * 0.37 + 3.1)) * (0.5 + 0.5 * sin(u_time * 4.5 + 40.0 * hash21(id * 0.71 + 1.7)));
  col *= (1.0 + 0.45 * lamp + 0.35 * near) * (1.0 - 0.45 * lamp * clamp(-face, 0.0, 1.0));
  col += mix(vec3(1.0, 0.95, 0.87), gold, hot) * lamp * (0.08 + 0.55 * line + 0.3 * clamp(face, 0.0, 1.0) + 0.5 * glint);

  col *= 1.0 - 0.6 * clamp(slip, 0.0, 1.0);                                      // falling behind: dimmer, and cracked
  col = mix(col, vec3(0.62, 0.13, 0.09) * (0.55 + 0.45 * sun), clamp(split, 0.0, 1.0) * 0.85);
  float grey = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, vec3(grey) * 0.5, clamp(faded, 0.0, 1.0));                      // long finished
  col = mix(col, dot(col, vec3(0.299, 0.587, 0.114)) * vec3(0.5, 0.74, 1.16) * 0.92, theirs);   // another group's land: the same light, in blue
  col *= 1.0 + 0.3 * chosen;
  // the one you picked, outlined; red only if it is slipping. The one you point at gets the same line, faint
  col = mix(col, mix(vec3(0.93, 0.94, 0.96), vec3(1.0, 0.33, 0.24), step(0.34, bad)), max(shore * 0.95, rim * 0.6));

  // survey crosses every 25 units, only on open ground
  vec2 c = abs(mod(p + 12.5, 25.0) - 12.5);
  float cross = (step(c.x, cell * 0.5) * step(c.y, 1.3) + step(c.y, cell * 0.5) * step(c.x, 1.3));
  col += vec3(0.2) * min(cross, 1.0) * (1.0 - mine);

  col = (col - 0.5) * u_surface.y + 0.5 + u_surface.z;
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(luma), col, u_surface.w);
  col += (grainHash(floor(s / cell) + u_seed) - 0.5) * u_finish.w;
  float most = max(col.r, max(col.g, col.b));
  if (most > 1.0) col = mix(col / most, vec3(1.0), min(0.75, (most - 1.0) * 0.6));   // too bright goes white-hot, it doesn't change color
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;
  // a dot per cell, as round and as soft as the ones the home page figure is made of
  const DOTS = HEAD + `
uniform sampler2D u_tex; uniform vec4 u_view; uniform vec4 u_grid;   // px wide, px high, pixel ratio, dot size; dots across, down, shift x, y
void main() {
  vec2 px = vec2(gl_FragCoord.x, u_view.y * u_view.z - gl_FragCoord.y) / u_view.z;
  vec2 q = (px + u_grid.zw) / ${PITCH.toFixed(2)}, c = floor(q + 0.5);
  float d = length(q - c) * ${PITCH.toFixed(2)} / u_view.w;
  vec3 col = texture2D(u_tex, vec2(c.x + 0.5, u_grid.y - c.y - 0.5) / u_grid.xy).rgb;
  float edge = smoothstep(0.0, 22.0, px.y) * smoothstep(0.0, 22.0, u_view.y - px.y);
  gl_FragColor = vec4(vec3(0.016) + col * (0.1 + 1.12 * smoothstep(0.5, 0.2, d)) * edge, 1.0);
}`;

  // the grid of dots for a view: pinned to the ground, so its top left dot moves by less than one dot
  function grid(cam, view) {
    const u = A.unit(cam, view), left = cam.x * u - view.w / 2, top = cam.y * u - view.h / 2, i = Math.floor(left / PITCH), j = Math.floor(top / PITCH);
    return { nx: Math.ceil(view.w / PITCH) + 2, ny: Math.ceil(view.h / PITCH) + 2, x: i * PITCH / u, y: j * PITCH / u, sx: left - i * PITCH, sy: top - j * PITCH, cell: PITCH / u };
  }

  function webgl(canvas) {
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
    if (!gl || gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) < MAX * 3 + TAIL + 26) return null;
    const build = (src) => {
      const p = gl.createProgram();
      for (const [t, s] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, src]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) { console.warn('Campaign map shader:', gl.getShaderInfoLog(o)); return null; } }
      gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
      const at = {}; return { p, u: (n) => n in at ? at[n] : (at[n] = gl.getUniformLocation(p, n)) };
    };
    const land = build(LAND), dots = land && build(DOTS); if (!dots) return null;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture(), fbo = gl.createFramebuffer(); let tw = 0, th = 0;
    const L = new Float32Array(MAX * 4), M = new Float32Array(MAX * 4), F = new Float32Array(MAX * 4), R = new Float32Array(12), T = new Float32Array(TAIL * 4), C = new Float32Array(24); C.set(COLORS);
    return {
      gl: true,
      draw(s) {
        const { cam, view, dpr } = s, g = grid(cam, view), W = Math.round(view.w * dpr), HH = Math.round(view.h * dpr);
        if (canvas.width !== W || canvas.height !== HH) { canvas.width = W; canvas.height = HH; }
        gl.bindTexture(gl.TEXTURE_2D, tex);
        if (tw !== g.nx || th !== g.ny) {
          tw = g.nx; th = g.ny; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, tw, th, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
          gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        }
        L.fill(0); M.fill(0); F.fill(0); R.fill(0); T.fill(0); (s.tail || []).slice(-TAIL).forEach((t, i) => T.set([t.x, t.y, 0.55 * t.k * t.k, 0], i * 4)); (s.rings || []).slice(-3).forEach((r, i) => R.set([r.x, r.y, r.r, r.k], i * 4));
        s.land.slice(0, MAX).forEach((l, i) => { L.set([l.x, l.y, l.r, l.h], i * 4); M.set([l.slip || 0, l.foreign ? 2 : l.faded || 0, l.chosen || 0, l.seed || 0], i * 4); F.set([l.heat || 0, l.wave || 0, l.power || 0, l.near || 0], i * 4); });
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, tw, th); gl.useProgram(land.p);
        gl.uniform3fv(land.u('u_colors[0]'), C);
        const v4 = (n, a, b, c, d) => gl.uniform4f(land.u(n), a, b, c, d);
        v4('u_scene', tw, th, s.time * 0.86, 4); v4('u_shape', g.cell, (A.LINES - 10) / 12, s.rough, 0); v4('u_surface', 2.4, 1.05, 0, 1);
        v4('u_finish', 0, 0, 0, 0.03); v4('u_transform', 1, 0, 0, 1); v4('u_space', g.x, g.y, cam.x, cam.y); const c = s.cursor || { x: 0, y: 0, k: 0 }, a = s.sun == null ? Math.PI / 4 : s.sun; v4('u_cursor', c.x, c.y, c.k, (A.unit(cam, view) / GLOW) ** 2); v4('u_sun', Math.cos(a), Math.sin(a), s.cloud || 0, 0);
        gl.uniform4fv(land.u('u_land[0]'), L); gl.uniform4fv(land.u('u_mood[0]'), M); gl.uniform4fv(land.u('u_life[0]'), F); gl.uniform4fv(land.u('u_ring[0]'), R); gl.uniform4fv(land.u('u_tail[0]'), T);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, HH); gl.useProgram(dots.p);
        gl.uniform1i(dots.u('u_tex'), 0); gl.uniform4f(dots.u('u_view'), view.w, view.h, dpr, DOT); gl.uniform4f(dots.u('u_grid'), tw, th, g.sx, g.sy);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      dispose() { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
    };
  }

  // ---------- no WebGL: the same land, worked out here and drawn still ----------
  const smooth = (a, b, x) => { const t = A.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, fr = (x) => x - Math.floor(x);
  const h21 = (x, y) => { let a = fr(x * 234.34), b = fr(y * 435.345); const k = a * (a + 34.23) + b * (b + 34.23); a += k; b += k; return fr(a * b); };
  function noise(x, y) { const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b), p = h21(i, j), q = h21(i + 1, j), r = h21(i, j + 1), s = h21(i + 1, j + 1); return p + (q - p) * u + (r - p) * v + (p - q - r + s) * u * v; }
  const rough2 = (x, y) => 0.66 * noise(0.82 * x - 0.57 * y, 0.57 * x + 0.82 * y) + 0.34 * noise((0.42 * x + 0.91 * y) * 2.3 + 7.7, (0.42 * y - 0.91 * x) * 2.3 + 7.7);
  function fbm(x, y) { let v = 0, a = 0.5; for (let i = 0; i < 4; i++) { v += a * noise(x, y); const u = 1.62 * x - 1.22 * y + 17; y = 1.22 * x + 1.62 * y + 9.2; x = u; a *= 0.5; } return v; }
  function rise(x, y, l) {
    const qx = x - l.x, qy = y - l.y; let d = Math.hypot(qx, qy) / l.r; if (d > 1.3) return 0;
    d *= 1 + 0.42 * (rough2(qx * 0.07 + l.seed, qy * 0.07 + l.seed) - 0.5); if (d >= 1) return 0;
    let k = 1 - d * d; k = 0.45 * k * k + 0.55 * Math.pow(1 - d, 1.35);
    const m = Math.max(Math.hypot(qx, qy), 0.001), spur = 1 - Math.abs(2 * noise(qx / m * 1.9 + l.seed * 1.7 + qx * 0.025, qy / m * 1.9 + l.seed * 1.7 + qy * 0.025) - 1);
    return k * (1 + (1 - k) * (0.95 * spur - 0.62 + 0.5 * (rough2(qx * 0.12 + l.seed, qy * 0.12 + l.seed) - 0.5)));
  }
  const elev = (x, y, land, rough) => { let h = rough * fbm(x * 0.034 + 1, y * 0.034 + 1); for (const l of land) h += l.h * rise(x, y, l); return h; };
  function flat(canvas) {
    const small = document.createElement('canvas'), ctx = canvas.getContext('2d'); if (!ctx) return null;
    let mask = null, was = '';
    return {
      gl: false,
      draw(s) {
        const { cam, view } = s, dpr = Math.min(2, s.dpr), g = grid(cam, view), sig = JSON.stringify([cam, view, s.land, s.rough]); if (sig === was) return; was = sig;
        const W = Math.round(view.w * dpr), HH = Math.round(view.h * dpr); if (canvas.width !== W || canvas.height !== HH) { canvas.width = W; canvas.height = HH; mask = null; }
        small.width = g.nx; small.height = g.ny; const c = small.getContext('2d'), img = c.createImageData(g.nx, g.ny), hs = new Float32Array(g.nx * g.ny), px = new Float32Array(g.nx * g.ny * 2);
        for (let j = 0, o = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++, o++) {
          const sx = g.x + i * g.cell, sy = g.y + j * g.cell; let x = sx, y = sy, h = elev(x, y, s.land, s.rough);
          for (let q = 0; q < 2; q++) { x = cam.x + (sx - cam.x) / (1 + A.LEAN * h); y = cam.y + (sy - cam.y + A.LIFT * h) / (1 + A.LEAN * h); h = elev(x, y, s.land, s.rough); }
          hs[o] = h; px[o * 2] = x; px[o * 2 + 1] = y;
        }
        for (let j = 0, o = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++, o++) {
          const h = hs[o], gx = (hs[o + (i < g.nx - 1 ? 1 : 0)] - h), gy = (hs[o + (j < g.ny - 1 ? g.nx : 0)] - h), n = h * A.LINES, st = Math.max(0.0005, Math.hypot(gx, gy) * A.LINES);
          let line = 1 - smooth(0.3, 0.95, (0.5 - Math.abs(fr(n) - 0.5)) / st); line *= 1 - 0.75 * smooth(0.4, 0.75, st);
          const idx = ((Math.floor(n + 0.5) % 5) + 5) % 5 === 0 ? 1 : 0, lit = (gx + gy) * 0.7071 / g.cell * 13, sun = A.clamp(lit, 0, 1), lee = A.clamp(-lit, 0, 1);
          let mine = 0, theirs = 0, slip = 0, faded = 0, chosen = 0, top = 0, heat = 0, bad = 0; for (const l of s.land) { const k = rise(px[o * 2], px[o * 2 + 1], l); if (k <= 0) continue; const w = smooth(0, 0.05, k); if (l.foreign) theirs = Math.max(theirs, w); else { heat = Math.max(heat, (l.heat || 0) * w); faded += (l.faded || 0) * w; } mine = Math.max(mine, w); slip += (l.slip || 0) * w; chosen += (l.chosen || 0) * (k < 0.012 ? 1 : 0); bad = Math.max(bad, (l.chosen || 0) * (l.slip || 0)); top = Math.max(top, smooth(0.86, 1, k)); }
          let b = line * (0.17 + 0.1 * idx + mine * (0.24 + 0.26 * idx + 0.6 * sun - 0.2 * lee)) + 0.06 + mine * (0.02 + 0.6 * sun * Math.sqrt(sun) - 0.05 * lee + top * 0.5);
          b *= (1 - 0.6 * Math.min(1, slip)) * (1 - 0.5 * Math.min(1, faded));
          const hot = smooth(0.12, 0.85, heat) * smooth(0.12, 0.75, h), k = o * 4, edge = Math.min(1, chosen), cool = bad > 0.34 ? 0 : 1; b *= 1 + 0.35 * hot; img.data[k] = 255 * Math.min(1, b * (0.93 + 0.07 * hot - 0.43 * theirs) + edge); img.data[k + 1] = 255 * Math.min(1, b * (0.95 - 0.18 * hot - 0.2 * theirs) + edge * (0.33 + 0.67 * cool)); img.data[k + 2] = 255 * Math.min(1, b * (1 - 0.64 * hot + 0.14 * theirs) + edge * (0.24 + 0.76 * cool)); img.data[k + 3] = 255;
        }
        c.putImageData(img, 0, 0);
        const step = PITCH * dpr, ox = -(g.sx + PITCH / 2) * dpr, oy = -(g.sy + PITCH / 2) * dpr;
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.imageSmoothingEnabled = false; ctx.drawImage(small, ox, oy, g.nx * step, g.ny * step);
        if (!mask) { mask = document.createElement('canvas'); mask.width = W + Math.ceil(step * 2); mask.height = HH + Math.ceil(step * 2); const m = mask.getContext('2d'); m.fillStyle = '#fff'; m.beginPath(); for (let y = step / 2; y < mask.height; y += step) for (let x = step / 2; x < mask.width; x += step) { m.moveTo(x + 1, y); m.arc(x, y, DOT * dpr * 0.42, 0, 7); } m.fill(); }
        ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(mask, ox, oy);
        ctx.globalCompositeOperation = 'destination-over'; ctx.fillStyle = '#040404'; ctx.fillRect(0, 0, W, HH);
      },
      dispose() {}
    };
  }

  function create(el) {
    const add = () => { const c = document.createElement('canvas'); c.className = 'cm-canvas'; c.setAttribute('aria-hidden', 'true'); el.prepend(c); return c; };
    let c = add(), t = null; try { t = webgl(c); } catch (e) { t = null; }
    if (!t) { c.remove(); c = add(); t = flat(c); }   // a canvas that failed one way can't be used the other
    if (t && t.gl) c.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (t.dead) return; c.remove(); const f = flat(add()); if (f) { t.draw = f.draw; t.gl = false; } });
    const bye = t && t.dispose; if (t) t.dispose = () => { t.dead = true; bye(); el.querySelectorAll('.cm-canvas').forEach(x => x.remove()); };
    return t;
  }
  return { create, DOT, PITCH, MAX };
});
