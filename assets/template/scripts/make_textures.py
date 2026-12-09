"""Generates assets/grain.png (paper grain, multiply layer) and assets/cork.jpg (cork board)."""
import numpy as np, os
from PIL import Image, ImageFilter
os.makedirs('assets', exist_ok=True)
rng = np.random.default_rng(4)
g = rng.normal(0, 1, (960, 540)); Image.fromarray(np.clip(245 + g * 9, 0, 255).astype('uint8'), 'L').save('assets/grain.png')
def blot(scale, sig):
    a = rng.random((1920 // scale + 2, 1080 // scale + 2))
    im = Image.fromarray((a * 255).astype('uint8')).resize((1080, 1920), Image.BICUBIC).filter(ImageFilter.GaussianBlur(sig))
    return np.asarray(im) / 255.
n = 0.5 * blot(6, 2) + 0.3 * blot(2, 0.6) + 0.2 * rng.random((1920, 1080))
yy, xx = np.mgrid[0:1920, 0:1080]; v = 1 - 0.55 * (((xx - 540) / 760) ** 2 + ((yy - 900) / 1250) ** 2)
base = np.array([150, 110, 70]) / 255.
img = np.stack([base[i] * (0.72 + 0.5 * n) * v for i in range(3)], -1)
img[rng.random((1920, 1080)) > 0.985] *= 0.6
Image.fromarray((np.clip(img, 0, 1) * 255).astype('uint8')).save('assets/cork.jpg', quality=88)
print('textures ok')
