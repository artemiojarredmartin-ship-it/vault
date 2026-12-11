# Home intro (v3.30): depth + light masks for the user's own generated sky photo (assets/intro/sky_photo.webp).
# R = depth (1 = near: the big dark masses low in the frame; 0 = far: the bright opening and the beam),
# G = light mask (the shaft and the lit cloud rims) for the shimmer. The page scrolls each pixel by its depth so
# near clouds slide past faster than far ones (2.5D parallax).
# Run: Blender -b -P blender/sky_depth.py -- assets/intro
import bpy, sys, os
import numpy as np
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else 'assets/intro')
im = bpy.data.images.load(os.path.join(OUT, 'sky_photo.webp')); W, H = im.size
a = np.array(im.pixels[:], np.float32).reshape(H, W, 4)[::-1]       # top-down
L = a[..., 0] * 0.3 + a[..., 1] * 0.59 + a[..., 2] * 0.11
def box(x, r, axis):
    c = np.cumsum(np.pad(x, [(r + 1, r) if i == axis else (0, 0) for i in range(2)], mode='edge'), axis=axis)
    s = [slice(None)] * 2; e = [slice(None)] * 2
    s[axis] = slice(2 * r + 1, None); e[axis] = slice(0, -2 * r - 1)
    return (c[tuple(s)] - c[tuple(e)]) / (2 * r + 1)
def blur(x, r):
    for _ in range(3): x = box(box(x, r, 0), r, 1)
    return x
Y = np.linspace(0, 1, H, dtype=np.float32)[:, None] * np.ones((1, W), np.float32)
big = blur(L, 45); big = (big - big.min()) / (big.max() - big.min() + 1e-6)
mid = blur(L, 10); mid = (mid - mid.min()) / (mid.max() - mid.min() + 1e-6)
depth = 0.45 * (1 - big) + 0.15 * (1 - mid) + 0.45 * Y ** 1.3
depth = blur(depth, 8); depth = (depth - depth.min()) / (depth.max() - depth.min() + 1e-6)
light = np.clip((blur(L, 3) - 0.16) / 0.35, 0, 1)
depth, light = depth[::2, ::2], light[::2, ::2]; H2, W2 = depth.shape     # smooth maps: half size is plenty
rgba = np.ones((H2, W2, 4), np.float32); rgba[..., 0] = depth; rgba[..., 1] = light; rgba[..., 2] = 0
out = bpy.data.images.new('depth', W2, H2, alpha=False); out.colorspace_settings.name = 'Non-Color'
out.pixels.foreach_set(rgba[::-1].ravel())
sc = bpy.context.scene; sc.view_settings.view_transform = 'Standard'
sc.render.image_settings.file_format = 'WEBP'; sc.render.image_settings.quality = 92; sc.render.image_settings.color_mode = 'RGB'
out.save_render(os.path.join(OUT, 'sky_depth.webp'), scene=sc)
print('DEPTH', W, H, float(depth.mean()), float(light.mean()))
