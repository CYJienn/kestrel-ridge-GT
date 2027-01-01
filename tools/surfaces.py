"""Packs photographed surfaces (ambientCG and Poly Haven, CC0) into one picture of 4 by 4 square tiles for the ground and the buildings.

    python surfaces.py <folder with the scans> <folder for the pictures>        (needs numpy, opencv and pillow)

Each surface gives two tiles. The first is its color divided by its own average, so that every map can give it its own shade (half brightness
means no change). The second holds the slope of the surface in red and green, and how high a point lies in blue.
"""
import sys, glob, os
import numpy as np, cv2
from PIL import Image

SRC, OUT = sys.argv[-2].split(','), sys.argv[-1]
#          name       color                       normal map                     how much color variation stays, strength of the slope
SURFACES = [('grass', 'Grass004_1K-JPG_Color', 'Grass004_1K-JPG_NormalGL', 1.0, 1.0), ('gravel', 'gravel_floor_02_alb', 'gravel_floor_02_nrm', 1.0, 1.0), ('rock', 'Rock030_2K-JPG_Color', 'Rock030_2K-JPG_NormalGL', 0.9, 1.0),
            ('sand', 'sandy_gravel_02_alb', 'sandy_gravel_02_nrm', 1.0, 1.0), ('dry', 'sparse_grass_alb', 'sparse_grass_nrm', 0.85, 1.0), ('concrete', 'Concrete031_1K-JPG_Color', 'Concrete031_1K-JPG_NormalGL', 0.9, 1.0), ('plaster', 'rough_concrete_alb', 'rough_concrete_nrm', 0.9, 1.0), ('road', 'Asphalt025C_2K-JPG_Color', 'Asphalt025C_2K-JPG_NormalGL', 1.0, 1.0)]


def find(name): return next(p for s in SRC for p in glob.glob(f'{s}/**/{name}.jpg', recursive=True))


def height(nx, ny):
    """The surface whose slopes these are, by way of its waves (Frankot and Chellappa)."""
    h, w = nx.shape; fx, fy = np.meshgrid(np.fft.fftfreq(w), np.fft.fftfreq(h)); d = fx ** 2 + fy ** 2; d[0, 0] = 1; F = (-1j * fx * np.fft.fft2(-nx) - 1j * fy * np.fft.fft2(ny)) / d; F[0, 0] = 0; z = np.fft.ifft2(F).real
    a, b = np.percentile(z, [1, 99]); return np.clip((z - a) / (b - a), 0, 1)


if __name__ == '__main__':
    for size, q, tail in ((1024, 62, ''), (512, 74, '-small')):
        sheet = []
        for name, col, nrm, keep, slope in SURFACES:
            c = (cv2.imread(find(col)).astype(np.float32)[..., ::-1] / 255) ** 2.2; n = cv2.imread(find(nrm)).astype(np.float32)[..., ::-1] / 127.5 - 1
            if c.shape[0] > size: c = cv2.resize(c, (size, size), interpolation=cv2.INTER_AREA); n = cv2.resize(n, (size, size), interpolation=cv2.INTER_AREA)
            # no large light or dark spots: they would show where the picture repeats
            k = size // 6; big = cv2.GaussianBlur(np.pad(c, ((k, k), (k, k), (0, 0)), 'wrap'), (0, 0), size / 9)[k:-k, k:-k]; d = c / np.maximum(big, 1e-3); d = d ** keep; d /= d.mean((0, 1))
            sheet.append(np.clip((d * 0.5), 0, 1) ** (1 / 2.2)); nx, ny = n[..., 0] * slope, n[..., 1] * slope; nx -= nx.mean(); ny -= ny.mean(); sheet.append(np.dstack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, height(nx, ny)]).clip(0, 1)); print(size, name, 'color', c.mean((0, 1)).round(3), 'varies', d.std((0, 1)).round(2), 'slope', np.hypot(nx, ny).mean().round(3))
        os.makedirs(OUT, exist_ok=True); Image.fromarray((np.vstack([np.hstack(sheet[i:i + 4]) for i in range(0, 16, 4)]) * 255).round().astype(np.uint8)).save(f'{OUT}/surfaces{tail}.webp', quality=q, method=6)
