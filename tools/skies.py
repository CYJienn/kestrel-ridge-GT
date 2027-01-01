"""Packs the upper half of photographed skies (Poly Haven, CC0) into small pictures that still hold bright light.

    python skies.py <folder with the .hdr files> <folder for the pictures>        (needs numpy and pillow)

A value c of the sky is stored as (g c / (1 + g c)) ^ (1 / 2.2), so the clouds around the sun keep their light. `src/render/sky.js` turns it back.
"""
import sys, glob, os
import numpy as np
from PIL import Image

SRC, OUT = sys.argv[-2], sys.argv[-1]
SKIES = {'midday': ('kloofendal_48d_partly_cloudy_puresky_4k', 1.0), 'golden': ('kloppenheim_06_puresky_4k', 1.0), 'overcast': ('overcast_soil_puresky_2k', 1.0)}
GAIN, MARGIN = 0.8, 0.52  # MARGIN: a little below the horizon is kept, so that it is not blurred


def read(path):
    b = open(path, 'rb').read(); i = b.index(b'\n\n') + 2; j = b.index(b'\n', i); _, h, _, w = b[i:j].split(); h, w = int(h), int(w); o = np.zeros((h, w, 4), np.uint8); q, a = j + 1, np.frombuffer(b, np.uint8)
    for y in range(h):
        q += 4
        for c in range(4):
            x = 0
            while x < w:
                n = int(a[q]); q += 1
                if n > 128: n -= 128; o[y, x:x + n, c] = a[q]; q += 1
                else: o[y, x:x + n, c] = a[q:q + n]; q += n
                x += n
    e = o[..., 3:].astype(np.int32); return np.where(e > 0, o[..., :3] * np.exp2(e - 136.0), 0)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for name, (f, k) in SKIES.items():
        a = read(glob.glob(f'{SRC}/**/{f}.hdr', recursive=True)[0]) * k; h, w = a.shape[:2]; row = lambda v: np.minimum(a[int(h * v)], 4).mean(0).round(3).tolist()
        l = np.minimum(a[:h // 2], 60) @ [0.2126, 0.7152, 0.0722]; y, x = np.unravel_index(l.argmax(), l.shape); print(name, 'sun', round((x / w - 0.5) * 2 * np.pi, 4), 'el', round(np.pi / 2 - np.pi * y / h, 4), 'horizon', row(0.485), 'zenith', row(0.1))
        c = a[:int(h * MARGIN)] * GAIN; rng = np.random.default_rng(1); v = (c / (1 + c)) ** (1 / 2.2) * 255 + rng.random(c.shape[:2] + (1,)) - 0.5; im = Image.fromarray(v.clip(0, 255).round().astype(np.uint8)); H = 2048 if w == 4096 else 1024
        im = im.resize((4096, 1064), Image.LANCZOS); im.save(f'{OUT}/{name}.webp', quality=95, method=6); im.resize((2048, 532), Image.LANCZOS).save(f"{OUT}/{name}-small.webp", quality=93, method=6)
