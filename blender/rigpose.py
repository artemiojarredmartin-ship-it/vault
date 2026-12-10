# Shared posing for the hero man: world-space rotations about each bone's posed head, root to leaf.
# A pose entry is either a 3x3 Matrix or a function(axis) -> Matrix, where axis is the bone's current
# direction (handy for twisting a forearm about itself to turn the palm up).
import math
import bpy
from mathutils import Matrix
D = math.radians
def rx(d): return Matrix.Rotation(D(d), 3, 'X')
def ry(d): return Matrix.Rotation(D(d), 3, 'Y')
def rz(d): return Matrix.Rotation(D(d), 3, 'Z')
def twist(d): return lambda axis: Matrix.Rotation(D(d), 3, axis)
def chain(*parts):
    def f(axis):
        M = Matrix.Identity(3)
        for p in parts: M = (p(axis) if callable(p) else p) @ M
        return M
    return f

# Blender axes: +X is his left, -Y is his front, +Z up.
# Y rotation (+) swings a hanging right arm out to his right; (-) does the same for the left arm.
# X rotation (-) brings a hanging limb forward, (+) back; Z rotation (+) turns his right side forward.
STAND = {
  'spine': ry(1.5),
  'chest': ry(-2.5) @ rx(2),
  'neck':  rx(4),
  'head':  rx(7) @ ry(3.5),
  'uarm.L': ry(5) @ rx(5),
  'uarm.R': ry(-7) @ rx(6),
  'farm.L': rx(-5) @ ry(-3),
  'farm.R': rx(-3) @ ry(2),
  'hand.L': rx(-8), 'hand.R': rx(-6),
  'thigh.L': ry(6.5) @ rx(2),
  'thigh.R': ry(-6) @ rx(-11),
  'shin.R': rx(24) @ ry(-2),
  'shin.L': rx(3),
  'foot.L': rx(38), 'foot.R': rx(30),
}

# The offer: weightless, chest open, his right arm reaching out toward the Start button with the palm up,
# the left hanging loose near his side with a soft elbow; hips a little turned, the left leg trailing with the knee soft,
# toes pointed. Small angles everywhere: it should read as calm, not a gesture.
OFFER = {
  'spine': rz(6) @ ry(-2) @ rx(-3),
  'chest': rz(8) @ ry(-3) @ rx(-5),
  'neck':  rx(2) @ rz(-5),
  'head':  rx(3) @ rz(-7) @ ry(-5),
  'clav.R': ry(6),
  'clav.L': ry(-2),
  'uarm.R': rz(-4) @ ry(42),
  'farm.R': chain(ry(16), rz(4), twist(95)),
  'hand.R': chain(twist(25), ry(8)),
  'uarm.L': rx(-7) @ ry(13),
  'farm.L': chain(rx(-14), ry(-6), twist(35)),
  'hand.L': chain(twist(10), rx(-6)),
  'thigh.R': rx(-12) @ ry(-3),
  'shin.R': rx(18),
  'foot.R': rx(52),
  'thigh.L': rx(6) @ ry(4),
  'shin.L': rx(44),
  'foot.L': rx(55),
}

def apply(A, POSE):
    arm = A.data
    bpy.context.view_layer.objects.active = A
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
        if R is not None:
            axis = (Mi.to_3x3() @ Matrix.Identity(3).col[1]).normalized()
            R3 = R(axis) if callable(R) else R
            h = Mi.translation.copy()
            Mi = Matrix.Translation(h) @ R3.to_4x4() @ Matrix.Translation(-h) @ Mi
        pb.matrix = Mi; bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode='OBJECT')

# The fall (Solo-era home intro): weightless, falling back first with the camera above, so the air pushes
# every limb toward the viewer (forward, -Y). Head thrown back, back arched, arms flung wide and up,
# the left knee pulled high, the right leg trailing bent. Asymmetric on purpose: it should read as a fall, not a pose.
FALL = {
  'spine': rx(-8) @ rz(9),
  'chest': rx(-8) @ ry(6),
  'neck':  rx(-10),
  'head':  rx(-24) @ rz(14),
  'clav.R': ry(8), 'clav.L': ry(-6),
  'uarm.R': rx(-34) @ ry(104),
  'farm.R': chain(ry(22), rx(-10), twist(70)),
  'hand.R': ry(14),
  'uarm.L': rx(-40) @ ry(-52),
  'farm.L': chain(rx(-34), ry(-12), twist(-30)),
  'hand.L': rx(-14),
  'thigh.L': rx(-72) @ ry(-34),
  'shin.L': rx(98),
  'foot.L': rx(48),
  'thigh.R': rx(-22) @ ry(16),
  'shin.R': rx(38),
  'foot.R': rx(52),
}
