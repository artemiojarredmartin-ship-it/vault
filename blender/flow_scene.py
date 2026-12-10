# Vault – My leagues background: flow lines around two rings, light pulses running along them.
# Run: Blender -b -P blender/flow_scene.py -- [still|anim] OUTDIR
import bpy, math, random, sys, cmath
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
MODE = argv[0] if argv else 'still'
OUT = argv[1] if len(argv) > 1 else '/tmp'
random.seed(7)
W, H = 16.0, 10.0                    # world units seen by the camera (16:10)
FRAMES = 192                         # 8 s loop at 24 fps

# ---------- flow field: uniform stream + two cylinders (doublets) + circulation ----------
U = 1.0; ALPHA = math.radians(-28)   # stream heads right and slightly down
RINGS = [ (complex(0.0, 0.45), 3.3, -8.0),      # big ring (centre, radius, circulation); the page lines its content up with it
          (complex(-4.75, -2.85), 1.25, 3.2) ]  # small ring
def vel(z):
    d = U * cmath.exp(-1j * ALPHA)
    for c, R, G in RINGS:
        dz = z - c
        d -= U * cmath.exp(1j * ALPHA) * R * R / (dz * dz)
        d += 1j * G / (2 * math.pi * dz)
    v = d.conjugate()
    return v
def inside(z):
    return any(abs(z - c) < R * 1.003 for c, R, _ in RINGS)
def stream(z0, h=0.02, n=4000, sgn=1):
    pts = []; z = z0; entered = False
    for _ in range(n):
        def f(p):
            v = vel(p); m = abs(v) or 1e-9
            return sgn * v / m
        k1 = f(z); k2 = f(z + h/2*k1); k3 = f(z + h/2*k2); k4 = f(z + h*k3)
        z = z + h/6 * (k1 + 2*k2 + 2*k3 + k4)
        if inside(z): break
        out = abs(z.real) > W/2 + 1.5 or abs(z.imag) > H/2 + 1.5
        if out and entered: break
        if not out: entered = True; pts.append(z)
        elif pts: break
    return pts

# seeds: a line upstream, perpendicular to the stream, denser through the gap between the rings
seeds = []
perp = cmath.exp(1j * (ALPHA + math.pi/2)); back = -cmath.exp(1j * ALPHA)
base = complex(-2.4, -1.4) + back * 11
for i in range(112):
    s = (i / 111 - 0.5) * 2
    s = math.copysign(abs(s) ** 1.45, s)           # a little denser through the middle, still filling the corners
    seeds.append(base + perp * s * 12.5 + perp * random.uniform(-.03, .03))
lines = []
for z0 in seeds:
    p = stream(z0)
    if len(p) > 40: lines.append(p)
# extra lines through the quiet wake right of / below the big ring (traced both ways from a seed inside it)
def near(z, d=0.11):
    return any(min(abs(z - q) for q in L[::6]) < d for L in lines)
extra = 0
for k in range(70):
    z0 = complex(random.uniform(2.2, 8.2), random.uniform(-5.0, 1.6))
    if inside(z0) or abs(z0 - RINGS[0][0]) < RINGS[0][1] * 1.08 or near(z0): continue
    back_ = stream(z0, sgn=-1); fwd = stream(z0)
    p = back_[::-1] + [z0] + fwd
    if len(p) > 60: lines.append(p); extra += 1
print('EXTRA', extra)

# ---------- mesh: camera-facing ribbons with arc length in UV ----------
def ribbon_mesh(name, polys, widths, bright, phase):
    verts, faces, uvs, attr_b, attr_p = [], [], [], [], []
    for li, pts in enumerate(polys):
        w = widths[li]; L = 0.0; start = len(verts)
        for k, z in enumerate(pts):
            a = pts[max(0, k-1)]; b = pts[min(len(pts)-1, k+1)]
            t = (b - a); t = t / (abs(t) or 1); nrm = t * 1j
            if k: L += abs(z - pts[k-1])
            for sgn in (-1, 1):
                q = z + nrm * w * 0.5 * sgn
                verts.append((q.real, q.imag, 0.0)); uvs.append((L, (sgn + 1) / 2))
                attr_b.append(bright[li]); attr_p.append(phase[li])
        n = len(pts)
        for k in range(n - 1):
            i0 = start + 2*k
            faces.append((i0, i0+1, i0+3, i0+2))
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    uvl = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        for li_ in poly.loop_indices:
            uvl.data[li_].uv = uvs[me.loops[li_].vertex_index]
    ab = me.attributes.new('bright', 'FLOAT', 'POINT'); ab.data.foreach_set('value', attr_b)
    ap = me.attributes.new('phase', 'FLOAT', 'POINT'); ap.data.foreach_set('value', attr_p)
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    return ob

def circle(c, R, n=360):
    return [c + R * cmath.exp(1j * 2 * math.pi * k / n) for k in range(n + 1)]

# ---------- scene ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x, sc.render.resolution_y = 1920, 1200
sc.render.fps = 24; sc.frame_start, sc.frame_end = 1, FRAMES
try: sc.eevee.taa_render_samples = 32
except Exception: pass
sc.view_settings.view_transform = 'Standard'
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (0.0055, 0.0055, 0.006, 1)
cam_d = bpy.data.cameras.new('cam'); cam_d.type = 'ORTHO'; cam_d.ortho_scale = W
cam = bpy.data.objects.new('cam', cam_d); cam.location = (0, 0, 10); sc.collection.objects.link(cam); sc.camera = cam

# material: dim base line + a comet of light running along it (seamless over the loop)
def line_mat(name, base_k, pulse_k, period):
    m = bpy.data.materials.new(name); m.use_nodes = True; m.surface_render_method = 'BLENDED'; nt = m.node_tree; N = nt.nodes; Lk = nt.links
    N.clear()
    out = N.new('ShaderNodeOutputMaterial'); em = N.new('ShaderNodeEmission')
    uv = N.new('ShaderNodeUVMap'); sep = N.new('ShaderNodeSeparateXYZ')
    ab = N.new('ShaderNodeAttribute'); ab.attribute_name = 'bright'
    ap = N.new('ShaderNodeAttribute'); ap.attribute_name = 'phase'
    tval = N.new('ShaderNodeValue'); tval.name = 'T'
    def math_(op, a=None, b=None):
        n = N.new('ShaderNodeMath'); n.operation = op
        for i, v in enumerate((a, b)):
            if v is None: continue
            if isinstance(v, (int, float)): n.inputs[i].default_value = v
            else: Lk.new(v, n.inputs[i])
        return n.outputs[0]
    Lk.new(uv.outputs[0], sep.inputs[0])
    x = math_('DIVIDE', sep.outputs[0], period)
    x = math_('ADD', x, ap.outputs['Fac'])
    x = math_('SUBTRACT', x, tval.outputs[0])
    x = math_('FRACT', x)
    tail = math_('POWER', x, 14.0)
    # soft edge across the ribbon
    v = math_('SUBTRACT', sep.outputs[1], 0.5); v = math_('ABSOLUTE', v); v = math_('MULTIPLY', v, 2.0)
    edge = math_('SUBTRACT', 1.0, v); edge = math_('POWER', edge, 0.6)
    s = math_('MULTIPLY', tail, pulse_k); s = math_('ADD', s, base_k)
    s = math_('MULTIPLY', s, ab.outputs['Fac']); s = math_('MULTIPLY', s, edge)
    Lk.new(s, em.inputs['Strength']); em.inputs['Color'].default_value = (0.93, 0.94, 0.97, 1)
    ad = N.new('ShaderNodeAddShader'); tr = N.new('ShaderNodeBsdfTransparent')
    Lk.new(em.outputs[0], ad.inputs[0]); Lk.new(tr.outputs[0], ad.inputs[1]); Lk.new(ad.outputs[0], out.inputs['Surface'])
    fc = tval.outputs[0].driver_add('default_value'); fc.driver.expression = f'(frame-1)/{FRAMES}'
    return m

PER = 13.0  # world units between pulses on a line
lm = line_mat('lines', 0.2, 3.0, PER)
widths = [random.choice([0.010, 0.012, 0.012, 0.016]) for _ in lines]
bright = [random.uniform(0.15, 1.0) ** 1.8 for _ in lines]
phase = [random.random() if random.random() < .55 else 0.5 + random.random() * 1e-3 for _ in lines]
ob = ribbon_mesh('flow', lines, widths, bright, phase); ob.data.materials.append(lm)

# dust: fine dots drifting along some lines, in patches (the particle feel of the home figure)
def dust_mat():
    m = bpy.data.materials.new('dust'); m.use_nodes = True; m.surface_render_method = 'BLENDED'; nt = m.node_tree; N = nt.nodes; Lk = nt.links; N.clear()
    out = N.new('ShaderNodeOutputMaterial'); em = N.new('ShaderNodeEmission')
    uv = N.new('ShaderNodeUVMap'); sep = N.new('ShaderNodeSeparateXYZ'); Lk.new(uv.outputs[0], sep.inputs[0])
    ap = N.new('ShaderNodeAttribute'); ap.attribute_name = 'phase'
    ab = N.new('ShaderNodeAttribute'); ab.attribute_name = 'bright'
    tval = N.new('ShaderNodeValue')
    fc = tval.outputs[0].driver_add('default_value'); fc.driver.expression = f'(frame-1)/{FRAMES}'
    def M(op, a=None, b=None):
        n = N.new('ShaderNodeMath'); n.operation = op
        for i, v in enumerate((a, b)):
            if v is None: continue
            if isinstance(v, (int, float)): n.inputs[i].default_value = v
            else: Lk.new(v, n.inputs[i])
        return n.outputs[0]
    t22 = M('MULTIPLY', tval.outputs[0], 22.0); t2 = M('MULTIPLY', tval.outputs[0], 2.0)
    x = M('ADD', M('DIVIDE', sep.outputs[0], 0.11), ap.outputs['Fac']); x = M('FRACT', M('SUBTRACT', x, t22))
    dot = M('POWER', x, 26.0)
    pch = M('ADD', M('DIVIDE', sep.outputs[0], 4.0), M('MULTIPLY', ap.outputs['Fac'], 3.0)); pch = M('FRACT', M('SUBTRACT', pch, t2))
    pch = M('POWER', M('SINE', M('MULTIPLY', pch, 3.14159)), 6.0)
    s_ = M('MULTIPLY', M('MULTIPLY', dot, pch), 2.4); s_ = M('MULTIPLY', s_, ab.outputs['Fac'])
    Lk.new(s_, em.inputs['Strength']); em.inputs['Color'].default_value = (0.95, 0.95, 0.98, 1)
    ad = N.new('ShaderNodeAddShader'); tr = N.new('ShaderNodeBsdfTransparent')
    Lk.new(em.outputs[0], ad.inputs[0]); Lk.new(tr.outputs[0], ad.inputs[1]); Lk.new(ad.outputs[0], out.inputs['Surface']); return m
dsel = [i for i in range(len(lines)) if random.random() < .45]
dl = [[z + 0.03j * cmath.exp(1j * ALPHA) for z in lines[i]] for i in dsel]
ob_d = ribbon_mesh('dust', dl, [0.016] * len(dl), [random.uniform(.5, 1) for _ in dl], [random.random() for _ in dl])
ob_d.data.materials.append(dust_mat()); ob_d.location.z = 0.01

# spin helper: k full turns per loop about the object's origin (seamless: frame FRAMES+1 == frame 1)
def spin(ob, turns):
    ob.rotation_euler.z = 0; ob.keyframe_insert('rotation_euler', index=2, frame=1)
    ob.rotation_euler.z = 2 * math.pi * turns; ob.keyframe_insert('rotation_euler', index=2, frame=FRAMES + 1)
    ad = ob.animation_data
    try:
        fcs = ad.action.fcurves
    except Exception:
        fcs = [fc for layer in ad.action.layers for strip in layer.strips for bag in strip.channelbags for fc in bag.fcurves]
    for fc in fcs:
        for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
def local(polys, c): return [[z - c for z in pts] for pts in polys]
def place(ob, c, z=0.0): ob.location = (c.real, c.imag, z)

# the rings: a bright main stroke + fine concentric arcs that slowly turn (small ring's arcs spin a full turn per loop)
rm = line_mat('rings', 0.55, 1.4, 11.0)
for ri, (c, R, _) in enumerate(RINGS):
    ob = ribbon_mesh(f'ring{ri}', local([circle(c, R * 1.004)], c), [0.034 if R > 2 else 0.026], [1.0], [random.random()])
    ob.data.materials.append(rm); place(ob, c)
    for k in range(5 if R > 2 else 6):
        rr = R * (1.02 + 0.02 * k + random.uniform(0, .01))
        a0 = random.uniform(0, 6.28); span = random.uniform(1.0, 3.0)
        arc = [c + rr * cmath.exp(1j * (a0 + span * t / 200)) for t in range(201)]
        ob = ribbon_mesh(f'arc{ri}_{k}', local([arc], c), [0.008], [random.uniform(.3, .6)], [random.random()])
        ob.data.materials.append(rm); place(ob, c)
        if R < 2: spin(ob, (1 if k % 2 else -1))
        elif k % 2: spin(ob, 1 if k % 4 == 1 else -1)

# bubbles where the stream leaves the small ring: each a broken ring that spins on its own centre
bm = line_mat('bubbles', 0.6, 0.0, 99.0)
c2, R2, _ = RINGS[1]
nb = 0
BUBBLES = False                      # v3.23: user asked to take the bubbles (and orbit dots) away
for i in range(52 if BUBBLES else 0):
    t = random.random()
    p = c2 + cmath.exp(1j * math.radians(-12)) * (R2 * 1.15 + t * 2.8) + complex(random.gauss(0, .38), random.gauss(0, .38) * (1 - t * .5))
    if inside(p): continue
    r = random.choice([.035, .045, .06, .08, .1, .13]) * (1.25 - t * .6)
    gap = random.uniform(.18, .32)                     # the missing slice that makes the turn visible
    arc = [p + r * cmath.exp(1j * 2 * math.pi * (gap + (1 - gap) * k / 48)) for k in range(49)]
    ring = circle(p, r * 1.0, 48)
    br = random.uniform(.45, .95)
    ob = ribbon_mesh(f'bub{i}', local([arc, ring], p), [0.011, 0.004], [br, br * .35], [0, 0])
    ob.data.materials.append(bm); place(ob, p, 0.02)
    spin(ob, random.choice([1, 1, 2, -1, -1, -2]))
    nb += 1
# a few tiny dots orbiting the small ring
for k in range(3 if BUBBLES else 0):
    rr = R2 * (1.25 + .16 * k)
    dots = [[c2 + rr * cmath.exp(1j * (a + d / 30.0)) for d in range(6)] for a in (k * 2.1, k * 2.1 + 3.1)]
    ob = ribbon_mesh(f'orb{k}', local(dots, c2), [0.03, 0.03], [.9, .6], [0, 0])
    ob.data.materials.append(bm); place(ob, c2, 0.02)
    spin(ob, -1 if k % 2 else 1)
print('BUBBLES', nb)

# soft glow (compositor). Best effort: skipped if this Blender's compositor API differs.
try:
    tree = bpy.data.node_groups.new('comp', 'CompositorNodeTree'); sc.compositing_node_group = tree
    rl = tree.nodes.new('CompositorNodeRLayers'); gl = tree.nodes.new('CompositorNodeGlare')
    gl.inputs['Type'].default_value = 'Bloom'
    for key, val in (('Quality', 'High'), ('Size', 0.6), ('Strength', 0.55), ('Threshold', 0.3), ('Smoothness', 0.4)):
        if key in gl.inputs:
            try: gl.inputs[key].default_value = val
            except Exception: pass
    out = tree.nodes.new('NodeGroupOutput'); tree.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    tree.links.new(rl.outputs['Image'], gl.inputs['Image']); tree.links.new(gl.outputs['Image'], out.inputs[0])
    print('GLOW OK')
except Exception as e:
    print('GLOW SKIPPED', e)

print('LINES', len(lines))
if MODE == 'still':
    sc.frame_set(1); sc.render.image_settings.file_format = 'PNG'
    sc.render.filepath = OUT + '/still.png'; bpy.ops.render.render(write_still=True)
else:
    im = sc.render.image_settings
    try: im.media_type = 'VIDEO'
    except Exception: pass
    im.file_format = 'FFMPEG'
    ff = sc.render.ffmpeg; ff.format = 'MPEG4'; ff.codec = 'H264'
    ff.constant_rate_factor = 'MEDIUM'; ff.ffmpeg_preset = 'BEST'; ff.gopsize = 24; ff.audio_codec = 'NONE'
    sc.render.filepath = OUT + '/flow.mp4'
    bpy.ops.render.render(animation=True)
