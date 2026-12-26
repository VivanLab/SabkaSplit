#!/usr/bin/env python3
"""SabkaSplit icons from user-supplied artwork (assets/sabkasplit-icon-source.jpg):
orange gradient, white split receipt with rupee + lines. Generates web PWA set
+ Android mipmaps/splash/store icon. Maskable gets safe-zone padding on a
matching orange gradient."""
from PIL import Image, ImageDraw
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = Image.open(os.path.join(ROOT, 'assets', 'sabkasplit-icon-source.jpg')).convert('RGB')
# sampled from source corners
GRAD_A = (254, 163, 22)   # top-left  #fea316
GRAD_B = (254, 68, 71)    # bottom-right #fe4447

def gradient(size):
    img = Image.new('RGB', (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * max(size - 1, 1))
            px[x, y] = tuple(int(GRAD_A[i] + (GRAD_B[i] - GRAD_A[i]) * t) for i in range(3))
    return img

def rounded(img, radius_frac=0.22):
    size = img.width
    mask = Image.new('L', (size * 4, size * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, size * 4, size * 4], radius=size * 4 * radius_frac, fill=255)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.paste(img.convert('RGB'), (0, 0))
    out.putalpha(mask.resize((size, size), Image.LANCZOS))
    return out

def full(size, round_corners=True):
    img = SRC.resize((size, size), Image.LANCZOS)
    return rounded(img) if round_corners else img

def maskable(size):
    # artwork at 78% on matching gradient: receipt stays inside safe zone
    bg = gradient(size)
    inner = int(size * 0.78)
    art = SRC.resize((inner, inner), Image.LANCZOS)
    bg.paste(art, ((size - inner) // 2, (size - inner) // 2))
    return bg

def splash(size):
    # transparent canvas, rounded icon centred (TWA paints bg colour behind)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    inner = int(size * 0.72)
    art = rounded(SRC.resize((inner, inner), Image.LANCZOS))
    out.paste(art, ((size - inner) // 2, (size - inner) // 2), art)
    return out

def save(img, path):
    if img.mode == 'RGBA':
        img = img.quantize(colors=256, method=Image.FASTOCTREE)
    elif img.mode == 'RGB':
        img = img.quantize(colors=256, method=Image.MEDIANCUT)
    img.save(path, optimize=True)

WEB = os.path.join(ROOT, 'public')
for name, img in [
    ('icon-192.png', full(192)),
    ('icon-512.png', full(512)),
    ('icon-maskable-512.png', maskable(512)),
    ('apple-touch-icon.png', full(180, round_corners=False)),
    ('favicon-32.png', full(32)),
]:
    save(img, os.path.join(WEB, name)); print('public/' + name, img.size)

RES = os.path.join(ROOT, 'android', 'app', 'src', 'main', 'res')
for density, launcher, mask, spl in [
    ('mdpi', 48, 82, 300), ('hdpi', 72, 123, 450), ('xhdpi', 96, 164, 600),
    ('xxhdpi', 144, 246, 900), ('xxxhdpi', 192, 328, 1200),
]:
    save(full(launcher), os.path.join(RES, f'mipmap-{density}', 'ic_launcher.png'))
    save(maskable(mask), os.path.join(RES, f'mipmap-{density}', 'ic_maskable.png'))
    save(splash(spl), os.path.join(RES, f'drawable-{density}', 'splash.png'))
    print(density, launcher, mask, spl)
save(full(512, round_corners=False), os.path.join(ROOT, 'android', 'store_icon.png'))
print('android/store_icon.png 512')
