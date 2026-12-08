# Poses Blender Studio's realistic male base mesh (Human Base Meshes bundle v1.4.1, CC0) for the hero figure.
# Get the bundle from https://download.blender.org/demo/asset-bundles/human-base-meshes/ and unzip it into blender/basemesh/src/.
# Run from blender/basemesh:
#   Blender -b src/human-base-meshes-bundle-v1.4.1/human_base_meshes_bundle.blend --python ../pose_man.py
# Then sample it into particles (writes assets/hero/figure.bin):
#   Blender -b ../man_posed.blend --python ../export_points.py
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import math
import bpy, mathutils
from mathutils import Vector, Matrix
import common
O = common.load()
# athletic build: broader shoulders and upper back, a slightly narrower waist (a gentle V), arms moved out to match
SH = 0.024
def sm(a, b, x):
    t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
for v in O.data.vertices:
    x, z = v.co.x, v.co.z; ax = abs(x); sgn = 1 if x >= 0 else -1
    arm = ax > 0.2 and 0.6 < z < 1.36
    if arm:
        v.co.x += sgn * SH
        continue
    up = SH * sm(1.0, 1.3, z) * (1 - sm(1.45, 1.53, z)) * sm(0.04, 0.17, ax)
    waist = 0.035 * sm(0.9, 1.02, z) * (1 - sm(1.08, 1.2, z))
    v.co.x = sgn * (ax + up) * (1 - waist)
    # a touch more chest
    if 1.18 < z < 1.42 and v.co.y < 0:
        v.co.y -= 0.008 * sm(1.18, 1.3, z) * (1 - sm(1.36, 1.42, z)) * (1 - sm(0.05, 0.2, ax))
O.modifiers[0].levels = 2; O.modifiers[0].render_levels = 2
# featureless head: heavy smoothing above the chin
vg = O.vertex_groups.new(name='smoothhead')
for v in O.data.vertices:
    w = min(1, max(0, (v.co.z - 1.47) / 0.06))
    if w > 0: vg.add([v.index], w, 'REPLACE')
sm = O.modifiers.new('smooth', 'SMOOTH'); sm.factor = 1.0; sm.iterations = 400; sm.vertex_group = 'smoothhead'
# rig
arm = bpy.data.armatures.new('rig'); A = bpy.data.objects.new('rig', arm); bpy.context.scene.collection.objects.link(A)
bpy.context.view_layer.objects.active = A; bpy.ops.object.mode_set(mode='EDIT')
def B(name, h, t, parent=None, connect=False):
    b = arm.edit_bones.new(name); b.head = h; b.tail = t
    if parent: b.parent = arm.edit_bones[parent]; b.use_connect = connect
    return b
B('spine', (0,0.02,0.92), (0,0.03,1.15)); B('chest', (0,0.03,1.15), (0,0.03,1.40), 'spine', True)
B('neck', (0,0.03,1.40), (0,0.0,1.52), 'chest', True); B('head', (0,0,1.52), (0,0,1.70), 'neck', True)
for s, n in ((1,'L'), (-1,'R')):
    k = SH
    B('clav.'+n, (0.03*s,0.02,1.38), ((0.15+k)*s,0.05,1.38), 'chest')
    B('uarm.'+n, ((0.17+k)*s,0.05,1.36), ((0.28+k)*s,0.03,1.06), 'clav.'+n)
    B('farm.'+n, ((0.28+k)*s,0.03,1.06), ((0.38+k)*s,-0.03,0.85), 'uarm.'+n, True)
    B('hand.'+n, ((0.38+k)*s,-0.03,0.85), ((0.41+k)*s,-0.05,0.72), 'farm.'+n, True)
    B('thigh.'+n, (0.09*s,0.0,0.92), (0.11*s,-0.01,0.48), 'spine')
    B('shin.'+n, (0.11*s,-0.01,0.48), (0.15*s,0.04,0.10), 'thigh.'+n, True)
    B('foot.'+n, (0.15*s,0.04,0.10), (0.16*s,-0.10,0.02), 'shin.'+n, True)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='DESELECT'); O.select_set(True); A.select_set(True); bpy.context.view_layer.objects.active = A
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
print('GROUPS', len(O.vertex_groups), 'mods', [m.type for m in O.modifiers])
# pose: world-space rotations about each bone's posed head, root to leaf
D = math.radians
POSE = {
  'spine': Matrix.Rotation(D(1.5),3,'Y'),
  'chest': Matrix.Rotation(D(-2.5),3,'Y') @ Matrix.Rotation(D(2),3,'X'),
  'neck':  Matrix.Rotation(D(4),3,'X'),
  'head':  Matrix.Rotation(D(7),3,'X') @ Matrix.Rotation(D(3.5),3,'Y'),
  'uarm.L': Matrix.Rotation(D(5),3,'Y') @ Matrix.Rotation(D(5),3,'X'),
  'uarm.R': Matrix.Rotation(D(-7),3,'Y') @ Matrix.Rotation(D(6),3,'X'),
  'farm.L': Matrix.Rotation(D(-5),3,'X') @ Matrix.Rotation(D(-3),3,'Y'),
  'farm.R': Matrix.Rotation(D(-3),3,'X') @ Matrix.Rotation(D(2),3,'Y'),
  'hand.L': Matrix.Rotation(D(-8),3,'X'), 'hand.R': Matrix.Rotation(D(-6),3,'X'),
  'thigh.L': Matrix.Rotation(D(6.5),3,'Y') @ Matrix.Rotation(D(2),3,'X'),
  'thigh.R': Matrix.Rotation(D(-6),3,'Y') @ Matrix.Rotation(D(-11),3,'X'),
  'shin.R': Matrix.Rotation(D(24),3,'X') @ Matrix.Rotation(D(-2),3,'Y'),
  'shin.L': Matrix.Rotation(D(3),3,'X'),
  'foot.L': Matrix.Rotation(D(38),3,'X'), 'foot.R': Matrix.Rotation(D(30),3,'X'),
}
bpy.ops.object.mode_set(mode='POSE')
order = []
def walk(b):
    order.append(b.name); [walk(c) for c in b.children]
[walk(b) for b in arm.bones if not b.parent]
for name in order:
    pb = A.pose.bones[name]; bone = pb.bone
    Mr = bone.matrix_local
    Mi = (A.pose.bones[bone.parent.name].matrix @ bone.parent.matrix_local.inverted() @ Mr) if bone.parent else Mr.copy()
    R = POSE.get(name)
    if R:
        h = Mi.translation.copy()
        Mi = Matrix.Translation(h) @ R.to_4x4() @ Matrix.Translation(-h) @ Mi
    pb.matrix = Mi; bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode='OBJECT')
A.hide_render = True
bpy.ops.wm.save_as_mainfile(filepath='/Users/jarredmartin/vault/blender/man_posed.blend')
