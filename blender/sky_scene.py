# Home intro sky (v3.29): matches the user's reference image — near-black storm clouds, a bright opening high in
# the middle, one soft shaft of light falling straight down through it, and thin silver edges where the light
# catches the cloud tops. One fixed view (not a scrolling plate). Rendered twice: wide (laptops) and tall (phones).
# Writes assets/intro/sky_wide.webp, sky_tall.webp and sky.json (where the opening and the shaft's foot sit on
# each image, so the page can drop the figure out of the light).
# Run: Blender -b -P blender/sky_scene.py -- assets/intro [preview] [wide|tall]
import bpy, math, sys, os, json
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else 'assets/intro'); PREVIEW = 'preview' in argv
ONLY = 'wide' if 'wide' in argv else 'tall' if 'tall' in argv else None
os.makedirs(OUT, exist_ok=True)
for ob in list(bpy.data.objects): bpy.data.objects.remove(ob, do_unlink=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
cy = sc.cycles; cy.device = 'CPU'
cy.samples = 12 if PREVIEW else 40; cy.use_denoising = True
cy.volume_step_rate = 4.0 if PREVIEW else 2.0; cy.volume_max_steps = 256; cy.max_bounces = 4; cy.volume_bounces = 1
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - High Contrast'
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0

# clouds: noisy ellipsoids. density = (1 - ellipsoid distance) + fbm, thresholded hard so edges are crisp and the
# light makes thin bright rims on the tops. (cx, cy, cz, rx, ry, rz); camera at the origin looking +y.
BLOBS = [
    # the ceiling, with the opening between the two halves at x ~ -1.5
    (-13.5, 40, 9.5, 11.5, 9, 3.2), (10.5, 40, 9.8, 11.5, 9, 3.4), (-1.5, 52, 12.5, 9, 6, 2.2),
    # a high wisp that catches the light right under the opening
    (-0.5, 37, 6.4, 3.6, 3, 0.7),
    # the middle bank the shaft lands on (its top edge goes silver)
    (2.5, 34, 2.0, 8.5, 5, 1.3), (-9.5, 33, 1.2, 6.5, 5, 1.6), (14, 36, 2.6, 7, 6, 1.8),
    # lower bank, lit along one ragged edge
    (2.0, 28, -3.2, 6.5, 4, 1.5), (-10, 29, -3.6, 7, 5, 2.0), (15, 30, -2.6, 7, 5, 2.0),
    # dark masses at the bottom, close
    (-12, 21, -8.0, 11, 6, 4.0), (11, 22, -8.5, 12, 6, 4.0), (0, 25, -11, 15, 8, 4.0),
]
m = bpy.data.materials.new('cloud'); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links
for n in list(N): N.remove(n)
out = N.new('ShaderNodeOutputMaterial'); vol = N.new('ShaderNodeVolumePrincipled')
vol.inputs['Color'].default_value = (0.85, 0.87, 0.9, 1); vol.inputs['Anisotropy'].default_value = 0.55
geo = N.new('ShaderNodeNewGeometry')
def M(op, a=None, b=None, clamp=False):
    n = N.new('ShaderNodeMath'); n.operation = op; n.use_clamp = clamp
    for i, v in enumerate((a, b)):
        if isinstance(v, (int, float)): n.inputs[i].default_value = v
        elif v is not None: L.new(v, n.inputs[i])
    return n.outputs[0]
def V(op, a, b=None):
    n = N.new('ShaderNodeVectorMath'); n.operation = op
    for i, v in enumerate((a, b)):
        if v is None: continue
        if isinstance(v, (tuple, list)): n.inputs[i].default_value = v
        else: L.new(v, n.inputs[i])
    return n.outputs['Value'] if op == 'LENGTH' else n.outputs['Vector']
nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 0.22; nz.inputs['Detail'].default_value = 14; nz.inputs['Roughness'].default_value = 0.6
L.new(geo.outputs['Position'], nz.inputs['Vector'])
fb = M('SUBTRACT', nz.outputs['Fac'], 0.5)
total = None
for (cx, cy_, cz, rx, ry, rz) in BLOBS:
    d = V('LENGTH', V('DIVIDE', V('SUBTRACT', geo.outputs['Position'], (cx, cy_, cz)), (rx, ry, rz)))
    f = M('ADD', M('SUBTRACT', 1.0, d), M('MULTIPLY', fb, 1.6))
    total = f if total is None else M('MAXIMUM', total, f)
dens = M('MULTIPLY', M('SUBTRACT', total, 0.12), 6.0, clamp=True)
L.new(M('MULTIPLY', dens, 4.0), vol.inputs['Density'])
L.new(vol.outputs[0], out.inputs['Volume'])
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 36, 0)); dom = bpy.context.active_object; dom.scale = (60, 44, 34); dom.data.materials.append(m)

# haze: faint, so the shaft shows as a beam
hm = bpy.data.materials.new('haze'); hm.use_nodes = True
for n in list(hm.node_tree.nodes): hm.node_tree.nodes.remove(n)
hz = hm.node_tree.nodes.new('ShaderNodeVolumePrincipled'); hz.inputs['Density'].default_value = 0.018; hz.inputs['Anisotropy'].default_value = 0.3
hm.node_tree.links.new(hz.outputs[0], hm.node_tree.nodes.new('ShaderNodeOutputMaterial').inputs['Volume'])
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 34, 0)); hb = bpy.context.active_object; hb.scale = (60, 40, 30); hb.data.materials.append(hm)

# light: the opening glows; one spot shines straight down through it; a whisper of fill for the dark masses
OPEN = Vector((-1.5, 40, 8.6))
sp = bpy.data.lights.new('shaft', 'SPOT'); sp.energy = 2.6e5; sp.spot_size = math.radians(13); sp.spot_blend = 0.35; sp.shadow_soft_size = 1.2
so = bpy.data.objects.new('shaft', sp); sc.collection.objects.link(so); so.location = (-1.5, 41, 20); so.rotation_euler = (math.radians(-3), math.radians(-2), 0)
gl = bpy.data.lights.new('glow', 'POINT'); gl.energy = 9000; gl.shadow_soft_size = 2.5
go = bpy.data.objects.new('glow', gl); sc.collection.objects.link(go); go.location = (-1.5, 42, 10.8)
fl = bpy.data.lights.new('fill', 'SUN'); fl.energy = 0.05; fl.color = (0.8, 0.84, 1.0)
fo = bpy.data.objects.new('fill', fl); sc.collection.objects.link(fo); fo.rotation_euler = (math.radians(60), 0, math.radians(15))

# camera: looking level into the clouds, a touch upward
cam = bpy.data.cameras.new('cam')
co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
co.location = (0, 0, 0); co.rotation_euler = (math.radians(92), 0, 0)
FOOT = Vector((-1.2, 30, -6.5))    # where the shaft fades out at the bottom
meta = {}
for name, (W, H, lens) in {'wide': (1600, 900, 30), 'tall': (900, 1600, 24)}.items():
    if ONLY and name != ONLY: continue
    if PREVIEW: W, H = W // 5, H // 5
    cam.lens = lens; cam.sensor_fit = 'AUTO'
    sc.render.resolution_x, sc.render.resolution_y = W, H
    bpy.context.view_layer.update()
    o = world_to_camera_view(sc, co, OPEN); f = world_to_camera_view(sc, co, FOOT)
    meta[name] = {'open': [round(o.x, 4), round(1 - o.y, 4)], 'foot': [round(f.x, 4), round(1 - f.y, 4)]}
    sc.render.image_settings.file_format = 'WEBP'; sc.render.image_settings.color_mode = 'RGB'; sc.render.image_settings.quality = 90
    sc.render.filepath = os.path.join(OUT, f'sky_{name}{"_preview" if PREVIEW else ""}.webp')
    bpy.ops.render.render(write_still=True); print('RENDERED', name, meta[name], flush=True)
if not PREVIEW and not ONLY: json.dump(meta, open(os.path.join(OUT, 'sky.json'), 'w'))
print('META', json.dumps(meta))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sky.blend'))
