"""Packs photographed building fronts (ambientCG, CC0) for the cities.

    python fronts.py <folder with the scans> <folder for the pictures>        (needs numpy, opencv and pillow)

fronts.webp: six fronts, each with its color and then a tile with the slope of the wall in red and green and where there is glass in blue.
towers.webp: four pictures of office towers at night, for the skyline.
"""
import sys, glob, os
import numpy as np, cv2
from PIL import Image

SRC, OUT = sys.argv[-2], sys.argv[-1]
find = lambda n: cv2.imread(glob.glob(f'{SRC}/**/{n}.jpg', recursive=True)[0])[..., ::-1]
FRONTS = ['Facade018A_1K-JPG', 'Facade019A_1K-JPG', 'Facade021A_1K-JPG', 'Facade006_1K-JPG', 'Facade001_1K-JPG', 'Facade005_1K-JPG']

if __name__ == '__main__':
    for size, q, tail in ((1024, 82, ''), (512, 80, '-small')):
        t, fit = [], lambda a: a if a.shape[0] == size else cv2.resize(a, (size, size), interpolation=cv2.INTER_AREA)
        for f in FRONTS:
            c, n, r = find(f + '_Color'), find(f + '_NormalGL').astype(np.float32), find(f + '_Roughness')[..., 0].astype(np.float32) / 255; lim = 0.42 if f in FRONTS[:3] else 0.18; glass = np.clip((lim - r) / 0.12, 0, 1)
            if size == 1024: print(f, 'glass', glass.mean().round(2), 'roughness', np.percentile(r, [5, 25, 50, 75, 95]).round(2))
            t += [fit(c), fit(np.dstack([n[..., 0], n[..., 1], glass * 255]).round().astype(np.uint8))]
        Image.fromarray(np.vstack([np.hstack(t[i:i + 4]) for i in range(0, 12, 4)])).save(f'{OUT}/fronts{tail}.webp', quality=q, method=6)
        s = size; w = [cv2.resize(find(n), (s, s), interpolation=cv2.INTER_AREA) for n in ('Facade009_2K-JPG_Color', 'Facade010_1K-JPG_Color', 'Facade011_1K-JPG_Color', 'Facade017_2K-JPG_Color')]
        w[3] = np.where(cv2.resize(find('Facade017_2K-JPG_Emission'), (s, s), interpolation=cv2.INTER_AREA).max(-1, keepdims=True) > 24, w[3], (w[3] * 0.16).astype(np.uint8)); Image.fromarray(np.vstack([np.hstack(w[:2]), np.hstack(w[2:])])).save(f'{OUT}/towers{tail}.webp', quality=q, method=6)
