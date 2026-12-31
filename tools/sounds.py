"""Cuts the recordings that the game plays out of their originals. Sources and licenses are in public/licenses.txt.

    python3 tools/sounds.py <folder with the originals> public/sound        (needs ffmpeg, numpy and scipy)
"""
import subprocess, sys
import numpy as np
from scipy.signal import resample_poly, butter, sosfilt

src, out, RATE = sys.argv[1], sys.argv[2], 44100
rng = np.random.default_rng(5)


def load(name, channels=1):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{src}/{name}', '-ac', str(channels), '-ar', str(RATE), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, channels).astype(np.float64)


def save(name, x, kbps):
    x = np.clip(x, -1, 1).astype(np.float32)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', str(x.shape[1]), '-i', '-', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', f'{out}/{name}'], input=x.tobytes(), check=True)
    print(name, f'{len(x) / RATE:.2f} s, peak {np.abs(x).max():.2f}, rms {x.std():.3f}')


def fade(x, a, b):
    n, m, x = int(a * RATE), int(b * RATE), x.copy()
    if n: x[:n] *= np.linspace(0, 1, n)[:, None]
    if m: x[-m:] *= np.linspace(1, 0, m)[:, None] ** 1.5
    return x


def cut(x, a, b): return x[int(a * RATE):int(b * RATE)]


# A full grandstand: a hall of cheering people, laid over itself many times at slightly different pitches, as a loop without an end.
hall = [cut(load('5-221567-A-22.wav'), 0.05, 2.7)[:, 0], cut(load('5-221568-A-22.wav'), 0.05, 1.75)[:, 0]]
n = int(7.5 * RATE)
crowd = np.zeros((n, 2))
for k in range(64):
    p = hall[k % 2]
    p = p / p.std()
    p = resample_poly(p, 100, int(rng.integers(90, 114)))
    w = np.sin(np.linspace(0, np.pi, len(p))) ** 0.8
    side = rng.uniform(0.15, 0.85)
    at = (int((k / 64 + rng.uniform(-0.01, 0.01)) * n) + np.arange(len(p))) % n
    np.add.at(crowd[:, 0], at, p * w * np.cos(side * np.pi / 2))
    np.add.at(crowd[:, 1], at, p * w * np.sin(side * np.pi / 2))
crowd *= 0.17 / crowd.std()
save('cheer.mp3', np.tanh(crowd * 1.15) / 1.15, 80)

# Fireworks: seven bursts, each at the start of a slot of two seconds.
shots = [('2-117616-A-48.wav', 0.02, 0.78), ('2-117616-A-48.wav', 1.93, 3.35), ('2-117615-C-48.wav', 3.31, 4.7), ('2-117615-D-48.wav', 1.95, 3.45), ('2-117615-E-48.wav', 0.9, 2.3), ('2-117615-E-48.wav', 3.46, 4.98), ('1-160563-B-48.wav', 2.4, 3.1)]
rack = np.zeros((2 * RATE * len(shots), 1))
for k, (f, a, b) in enumerate(shots):
    p = fade(cut(load(f), a, b), 0.003, 0.35)
    p = p / np.abs(p).max() * (0.5 if f.startswith('2-117616') else 0.9)
    rack[2 * RATE * k:2 * RATE * k + len(p)] = p
save('fireworks.mp3', rack, 72)

drums = fade(cut(load('lion.mp3'), 0.62, 13.6), 0.01, 1.6)
save('lion-drums.mp3', drums * (0.85 / np.abs(drums).max()), 72)

song = load('joyful.mp3', 2)
end = fade(cut(song, 132.95, 149.2), 0.04, 0.5)
short = fade(cut(song, 14.72, 24.75), 0.04, 1.3)
gain = 0.9 / max(np.abs(end).max(), np.abs(short).max())
save('new-year-end.mp3', end * gain, 96)
save('new-year-short.mp3', short * gain, 96)
