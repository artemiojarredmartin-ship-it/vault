import bpy, mathutils
def load():
    src = bpy.data.objects['GEO-body_male_realistic']
    for o in list(bpy.data.objects):
        if o != src: bpy.data.objects.remove(o)
    bpy.context.view_layer.objects.active=src; src.select_set(True)
    vs=[src.matrix_world @ v.co for v in src.data.vertices]
    cx=(min(v.x for v in vs)+max(v.x for v in vs))/2; cy=(min(v.y for v in vs)+max(v.y for v in vs))/2; z0=min(v.z for v in vs)
    src.location.x-=cx; src.location.y-=cy; src.location.z-=z0
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    return src
def shots(path, scale=2.0, zc=0.88, tag=''):
    sc=bpy.context.scene
    cam=bpy.data.cameras.new('c'); cam.type='ORTHO'; cam.ortho_scale=scale
    co=bpy.data.objects.new('c',cam); sc.collection.objects.link(co); sc.camera=co
    sc.render.engine='BLENDER_WORKBENCH'; sc.render.resolution_x=500; sc.render.resolution_y=600
    for name,loc,rot in [('front',(0,-5,zc),(1.5708,0,0)),('side',(5,0,zc),(1.5708,0,1.5708))]:
        co.location=loc; co.rotation_euler=rot
        sc.render.filepath=f'{path}/{name}{tag}.png'; bpy.ops.render.render(write_still=True)
