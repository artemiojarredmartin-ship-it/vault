# Home intro (v3.30): the falling man as a clear silhouette (dark body, silver rim light), rendered side-on as a
# looping sprite sheet. The limbs drift between rigpose.FALL and FALL2 (loose, natural); the page rotates and
# moves the sprite and plays the frames at the speed time runs (so slow motion slows the limbs too).
# Run: Blender -b man_posed.blend -P fall_sprite.py -- ../assets/intro
import sys, os, math; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, bpy, rigpose; importlib.reload(rigpose)
import numpy as np
from mathutils import Matrix
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else '../assets/intro'); TMP = os.path.join(OUT, '_frames'); os.makedirs(TMP, exist_ok=True)
N, S, COLS = 24, 256, 6
A = bpy.data.objects['rig']
def grab():
    return {pb.name: pb.matrix_basis.copy() for pb in A.pose.bones}
rigpose.apply(A, rigpose.FALL); PA = grab()
rigpose.apply(A, rigpose.FALL2); PB = grab()
def setw(w):
    for pb in A.pose.bones:
        a, b = PA[pb.name], PB[pb.name]
        qa, qb = a.to_quaternion(), b.to_quaternion()
        q = qa.slerp(qb, w); t = a.translation.lerp(b.translation, w)
        pb.matrix_basis = Matrix.Translation(t) @ q.to_matrix().to_4x4()
    bpy.context.view_layer.update()
sc = bpy.context.scene
for o in list(bpy.data.objects):
    if o.type in ('LIGHT', 'CAMERA'): bpy.data.objects.remove(o, do_unlink=True)
# silhouette material: near-black body, silver rim (facing), a little brighter on the top/front side
mat = bpy.data.materials.new('sil'); mat.use_nodes = True; nt = mat.node_tree; N_ = nt.nodes; L = nt.links
for n in list(N_): N_.remove(n)
out = N_.new('ShaderNodeOutputMaterial'); em = N_.new('ShaderNodeEmission')
lw = N_.new('ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = 0.35
geo = N_.new('ShaderNodeNewGeometry'); sep = N_.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Normal'], sep.inputs[0])
def M(op, a, b=None, clamp=False):
    n = N_.new('ShaderNodeMath'); n.operation = op; n.use_clamp = clamp
    for i, v in enumerate((a, b)):
        if v is None: continue
        if isinstance(v, (int, float)): n.inputs[i].default_value = v
        else: L.new(v, n.inputs[i])
    return n.outputs[0]
rim = M('POWER', lw.outputs['Facing'], 2.2)
side = M('ADD', 0.45, M('MULTIPLY', M('ADD', M('MULTIPLY', sep.outputs['Z'], 0.6), M('MULTIPLY', sep.outputs['Y'], -0.4)), 0.55))
val = M('ADD', 0.018, M('MULTIPLY', M('MULTIPLY', rim, side), 1.35))
L.new(val, em.inputs['Strength']); em.inputs['Color'].default_value = (0.92, 0.94, 1.0, 1)
L.new(em.outputs[0], out.inputs['Surface'])
BODY = [o for o in bpy.data.objects if o.type == 'MESH' and any(m.type == 'ARMATURE' for m in o.modifiers)]
for o in bpy.data.objects:
    if o.type == 'MESH' and o not in BODY: o.hide_render = True     # floor / helper planes showed up as lines edge-on
for o in BODY:
    o.data.materials.clear(); o.data.materials.append(mat)
    for slot in o.material_slots: slot.material = mat
# three-quarter side view (60° round from the front) so arms and legs separate; framed on the body over both poses
from mathutils import Vector
ANG = math.radians(60)
fwd = Vector((-math.sin(ANG), math.cos(ANG), 0)); right = Vector((math.cos(ANG), math.sin(ANG), 0)); up = Vector((0, 0, 1))
lo = [1e9, 1e9]; hi = [-1e9, -1e9]
dg = bpy.context.evaluated_depsgraph_get()
for w in (0.0, 0.5, 1.0):
    setw(w); dg = bpy.context.evaluated_depsgraph_get()
    for o in BODY:
        ev = o.evaluated_get(dg); me = ev.to_mesh()
        for v in list(me.vertices)[::7]:
            p = ev.matrix_world @ v.co; a, b = p.dot(right), p.dot(up)
            lo = [min(lo[0], a), min(lo[1], b)]; hi = [max(hi[0], a), max(hi[1], b)]
        ev.to_mesh_clear()
cx, cz = (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2; ext = max(hi[0] - lo[0], hi[1] - lo[1]) * 1.08
cam = bpy.data.cameras.new('sc'); cam.type = 'ORTHO'; cam.ortho_scale = ext
co = bpy.data.objects.new('sc', cam); sc.collection.objects.link(co); sc.camera = co
co.location = right * cx + up * cz - fwd * 8; co.rotation_euler = (math.pi / 2, 0, ANG)
print('FRAME', cx, cz, ext)
sc.render.engine = 'BLENDER_EEVEE'; sc.render.film_transparent = True
sc.render.resolution_x = sc.render.resolution_y = S
sc.view_settings.view_transform = 'Standard'
try: sc.eevee.taa_render_samples = 16
except Exception: pass
sc.world = sc.world or bpy.data.worlds.new('w')
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
for i in range(N):
    setw(0.5 - 0.5 * math.cos(2 * math.pi * i / N))
    sc.render.filepath = os.path.join(TMP, f'f{i:02d}.png'); bpy.ops.render.render(write_still=True)
ROWS = math.ceil(N / COLS)
sheet = np.zeros((ROWS * S, COLS * S, 4), np.float32)
for i in range(N):
    im = bpy.data.images.load(os.path.join(TMP, f'f{i:02d}.png'))
    px = np.array(im.pixels[:], np.float32).reshape(S, S, 4)[::-1]
    r, c = divmod(i, COLS); sheet[r * S:(r + 1) * S, c * S:(c + 1) * S] = px
    bpy.data.images.remove(im)
img = bpy.data.images.new('sheet', COLS * S, ROWS * S, alpha=True); img.alpha_mode = 'STRAIGHT'
img.pixels.foreach_set(sheet[::-1].ravel())
sc.render.image_settings.file_format = 'WEBP'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.image_settings.quality = 90
img.save_render(os.path.join(OUT, 'fall_sprite.webp'), scene=sc)
import shutil; shutil.rmtree(TMP)
print('SPRITE', N, S, COLS, ROWS)
