# Renders the man in a pose for checking: Blender -b ../man_posed.blend --python preview_pose.py -- OFFER out_dir
import sys, os, math; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, bpy, rigpose; importlib.reload(rigpose)
argv = sys.argv[sys.argv.index('--') + 1:]
name, out = argv[0], argv[1]
A = bpy.data.objects['rig']; rigpose.apply(A, getattr(rigpose, name))
sc = bpy.context.scene
cam = bpy.data.cameras.new('pc'); cam.type = 'ORTHO'; cam.ortho_scale = 2.3
co = bpy.data.objects.new('pc', cam); sc.collection.objects.link(co); sc.camera = co
sc.render.engine = 'BLENDER_WORKBENCH'; sc.render.resolution_x = 520; sc.render.resolution_y = 600
sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'SINGLE'
for tag, ang in [('front', 0), ('q', -25), ('side', 90)]:
    a = math.radians(ang); r = 6
    co.location = (r * math.sin(a), -r * math.cos(a), 0.9); co.rotation_euler = (math.pi / 2, 0, a)
    sc.render.filepath = f'{out}/{name.lower()}_{tag}.png'; bpy.ops.render.render(write_still=True)
# close-up of the gesturing (right) hand from above and in front, to check the palm faces up
hb = A.pose.bones['hand.R']; hp = A.matrix_world @ hb.tail
co.data.ortho_scale = 0.55
co.location = (hp.x - 0.25, hp.y - 0.9, hp.z + 0.8)
d = (hp - co.location).normalized()
co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
sc.render.filepath = f'{out}/{name.lower()}_hand.png'; bpy.ops.render.render(write_still=True)
