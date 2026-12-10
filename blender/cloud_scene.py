# Home intro clouds: illustrated cumulus in the look of a classical engraving (flat grey tones, ink outlines,
# bright edges facing the void). Each mass is many overlapping puffs; every puff gets its own black
# "inverted hull" outline, so the edges between puffs read as drawn lines.
# Run: Blender -b -P blender/cloud_scene.py -- assets/intro   → clouds_a.png, clouds_b.png (RGBA, the void is transparent)
import bpy, math, sys, os, random
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else 'assets/intro')
os.makedirs(OUT, exist_ok=True)
for ob in list(bpy.data.objects): bpy.data.objects.remove(ob, do_unlink=True)
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
sc.render.film_transparent = True
sc.render.resolution_x = sc.render.resolution_y = 1600
sc.render.image_settings.file_format = 'WEBP'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.image_settings.quality = 82
sc.view_settings.view_transform = 'Standard'
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.0

# ---------- materials ----------
def toon():
    """No lights: the tone comes from the surface direction. Puff bodies sit in dark-to-mid greys (a little lighter
    where they face the camera), and the edges that face the void (VOID, set per mass) burn bright, like the
    rim-lit cumulus in an engraving. A faint noise keeps the greys from looking airbrushed."""
    m = bpy.data.materials.new('toon'); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links
    for n in list(N): N.remove(n)
    out = N.new('ShaderNodeOutputMaterial'); geo = N.new('ShaderNodeNewGeometry')
    def math_(op, a=None, b=None):
        n = N.new('ShaderNodeMath'); n.operation = op
        if a is not None: n.inputs[0].default_value = a
        if b is not None: n.inputs[1].default_value = b
        return n
    void = N.new('ShaderNodeCombineXYZ'); void.name = 'VOID'; void.inputs[0].default_value = 0.7; void.inputs[1].default_value = -0.7
    dv = N.new('ShaderNodeVectorMath'); dv.operation = 'DOT_PRODUCT'
    L.new(geo.outputs['Normal'], dv.inputs[0]); L.new(void.outputs[0], dv.inputs[1])
    toward = math_('MAXIMUM', None, 0.0); L.new(dv.outputs['Value'], toward.inputs[0])
    lw = N.new('ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = 0.5
    edge = math_('POWER', None, 1.5); L.new(lw.outputs['Facing'], edge.inputs[0])
    rim = math_('MULTIPLY'); L.new(edge.outputs[0], rim.inputs[0]); L.new(toward.outputs[0], rim.inputs[1])
    rimk = math_('POWER', None, 0.7); L.new(rim.outputs[0], rimk.inputs[0])
    # body: camera-facing = a little lighter
    face = math_('SUBTRACT', 1.0); L.new(lw.outputs['Facing'], face.inputs[1])
    body = math_('MULTIPLY_ADD', None, 0.05); body.inputs[2].default_value = 0.008; L.new(face.outputs[0], body.inputs[0])
    tw = math_('MULTIPLY', None, 0.09); L.new(toward.outputs[0], tw.inputs[0])
    b2 = math_('ADD'); L.new(body.outputs[0], b2.inputs[0]); L.new(tw.outputs[0], b2.inputs[1])
    noi = N.new('ShaderNodeTexNoise'); noi.inputs['Scale'].default_value = 7.0; noi.inputs['Detail'].default_value = 6.0
    nz = math_('MULTIPLY_ADD', None, 0.5); nz.inputs[2].default_value = 0.75; L.new(noi.outputs['Fac'], nz.inputs[0])
    b3 = math_('MULTIPLY'); L.new(b2.outputs[0], b3.inputs[0]); L.new(nz.outputs[0], b3.inputs[1])
    r2 = math_('MULTIPLY', None, 1.5); L.new(rimk.outputs[0], r2.inputs[0])
    tot = math_('ADD'); tot.use_clamp = True; L.new(b3.outputs[0], tot.inputs[0]); L.new(r2.outputs[0], tot.inputs[1])
    emi = N.new('ShaderNodeEmission')
    L.new(tot.outputs[0], emi.inputs['Color']); L.new(emi.outputs[0], out.inputs['Surface'])
    return m
def ink():
    m = bpy.data.materials.new('ink'); m.use_nodes = True; nt = m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial'); e = nt.nodes.new('ShaderNodeEmission')
    e.inputs['Color'].default_value = (0.0, 0.0, 0.0, 1); nt.links.new(e.outputs[0], out.inputs['Surface'])
    m.use_backface_culling = True
    return m
TOON, INK = toon(), ink()

# ---------- one cloud mass ----------
def puff(x, y, z, r):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=20, radius=r, location=(x, y, z))
    o = bpy.context.active_object
    o.scale = (1.0, 1.0, 0.55)                                 # a touch flattened toward the camera
    bpy.ops.object.shade_smooth()
    o.data.materials.append(TOON); o.data.materials.append(INK)
    s = o.modifiers.new('ink', 'SOLIDIFY'); s.thickness = r * 0.03 + 0.008; s.offset = 1.0
    s.use_flip_normals = True; s.material_offset = 1
    return o

def mass(seed, along):
    """A bank of cloud along a curved front (the edge that faces the void). along(t) -> (x, y, nx, ny) for t in 0..1,
    with (nx, ny) pointing into the void. Big dark puffs sit behind the front; small bright scallops line it."""
    rnd = random.Random(seed)
    for layer, (n, rmin, rmax, back, z) in enumerate([(40, 0.55, 1.0, 1.2, -1.2), (90, 0.26, 0.55, 0.5, -0.4), (170, 0.09, 0.26, 0.08, 0.4)]):
        for i in range(n):
            t = (i + rnd.random()) / n
            x, y, nx, ny = along(t)
            r = rnd.uniform(rmin, rmax) * (0.7 + 0.6 * math.sin(math.pi * min(1, max(0, t))))
            d = back * rnd.uniform(0.4, 1.4) + rnd.uniform(-0.12, 0.12)
            puff(x - nx * d + rnd.uniform(-.08, .08), y - ny * d + rnd.uniform(-.08, .08), z + rnd.uniform(-.25, .25), r)
        # fill behind so the bank reads solid all the way to the corner
    for i in range(110):
        t = rnd.random(); x, y, nx, ny = along(t); d = rnd.uniform(1.6, 3.8)
        puff(x - nx * d, y - ny * d, -2.2 + rnd.uniform(-.3, .3), rnd.uniform(0.7, 1.3))

# the front curve: an arc around the frame's corner (the corner sits at (-4, 4) in a frame 8 wide)
def arc(cx, cy, R, a0, a1, wob):
    def f(t):
        a = a0 + (a1 - a0) * t
        rr = R + wob * math.sin(t * 9.0) + wob * 0.6 * math.sin(t * 23.0 + 1.0)
        x, y = cx + rr * math.cos(a), cy + rr * math.sin(a)
        return x, y, math.cos(a), math.sin(a)
    return f

# light: from the void (the frame centre) toward the corner, a little from the camera side; a dim fill
def lights():
    k = bpy.data.lights.new('key', 'SUN'); k.energy = 4.0; ko = bpy.data.objects.new('key', k); sc.collection.objects.link(ko)
    ko.rotation_euler = (math.radians(52), 0, math.radians(-45 + 180))

cam = bpy.data.cameras.new('cam'); cam.type = 'ORTHO'; cam.ortho_scale = 8.0
co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
co.location = (0, 0, 20); co.rotation_euler = (0, 0, 0)

for name, seed, R in [('clouds_a', 11, 4.6), ('clouds_b', 29, 4.2)]:
    for ob in list(bpy.data.objects):
        if ob.type in ('MESH', 'LIGHT'): bpy.data.objects.remove(ob, do_unlink=True)
    mass(seed, arc(-4.6, 4.6, R, math.radians(-95), math.radians(5), 0.35))
    sc.render.filepath = os.path.join(OUT, name + '.webp'); bpy.ops.render.render(write_still=True)
    print('RENDERED', name)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'clouds.blend'))
