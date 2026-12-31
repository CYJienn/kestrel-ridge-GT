import * as THREE from 'three';
import { rng } from '../sim/math.js';

export function canvas(w, h, draw, opt = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opt.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = opt.aniso ?? 8;
  if (opt.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Pictures that every map needs are drawn once and kept. */
const once = (draw) => { const made = new Map(); return (key = '') => { if (!made.has(key)) made.set(key, draw(key)); return made.get(key); }; };

/** Tileable RGBA noise: R fine grain, G soft clouds, B stones, A streaks. */
export function noiseTexture(size = 512) {
  const R = rng(42), data = new Uint8Array(size * size * 4);
  const layer = (cells) => {
    const g = Float32Array.from({ length: cells * cells }, () => R());
    return (x, y) => {
      const u = (x / size) * cells, v = (y / size) * cells, i = u | 0, j = v | 0;
      let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
      const p = g[j * cells + i], q = g[j * cells + ((i + 1) % cells)];
      const r = g[((j + 1) % cells) * cells + i], s = g[((j + 1) % cells) * cells + ((i + 1) % cells)];
      return p + (q - p) * a + (r - p) * b + (p - q - r + s) * a * b;
    };
  };
  const soft = [4, 8, 16, 32, 64].map(layer), grain = [128, 256].map(layer);
  const N = 60, pts = Array.from({ length: N * N }, () => [R(), R(), R()]);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = (y * size + x) * 4;
    let c = 0, a = 0.5;
    for (const f of soft) { c += f(x, y) * a; a *= 0.55; }
    const u = (x / size) * N, v = (y / size) * N, i = u | 0, j = v | 0;
    let d1 = 9, tone = 0;
    for (let m = -1; m < 2; m++) for (let n = -1; n < 2; n++) {
      const p = pts[((j + m + N) % N) * N + ((i + n + N) % N)];
      const d = (i + n + p[0] - u) ** 2 + (j + m + p[1] - v) ** 2;
      if (d < d1) { d1 = d; tone = p[2]; }
    }
    data[o] = 255 * (grain[0](x, y) * 0.45 + grain[1](x, y) * 0.35 + R() * 0.2);
    data[o + 1] = 255 * Math.min(1, c);
    data[o + 2] = 255 * Math.max(0, 1 - Math.sqrt(d1) * 1.1) * (0.55 + 0.45 * tone);
    data[o + 3] = 255 * layerStreak(x, y);
  }
  function layerStreak(x, y) { return 0.5 * soft[3](x, (y * 0.125) % size) + 0.5 * soft[4](x, (y * 0.0625) % size); }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

export const leafTexture = once((kind) => canvas(256, 256, (g, w) => {
  const R = rng(5), fall = kind === 'autumn', pink = kind === 'blossom';
  for (let i = 0; i < 420; i++) {
    const a = R() * 6.28, r = Math.sqrt(R()) * w * 0.44, x = w / 2 + Math.cos(a) * r, y = w / 2 + Math.sin(a) * r;
    const l = 20 + R() * 24 + (1 - y / w) * 9;
    g.fillStyle = pink ? (R() < 0.16 ? `hsl(${88 + R() * 20} 40% ${l}%)` : `hsl(${336 + R() * 18} ${58 + R() * 30}% ${l + 36}%)`) : fall ? `hsl(${12 + R() ** 1.4 * 42} ${62 + R() * 26}% ${l + 8}%)` : `hsl(${78 + R() * 32} ${34 + R() * 20}% ${l}%)`;
    g.save(); g.translate(x, y); g.rotate(R() * 6.28); g.beginPath(); g.ellipse(0, 0, 5 + R() * 7, 2.5 + R() * 3.4, 0, 0, 6.28); g.fill(); g.restore();
  }
}));
/** One palm leaf, from the stem at the left to the tip at the right. */
export const palmTexture = once(() => canvas(512, 128, (g, w, h) => {
  const R = rng(21); g.strokeStyle = '#8b8a4a'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w - 8, h / 2); g.stroke();
  for (let i = 0; i < 230; i++) { const x = 18 + (i / 230) * (w - 34), side = i % 2 ? 1 : -1, t = x / w, len = (0.5 - 0.02) * h * Math.min(1, 0.35 + t * 3.2) * (1.05 - t * 0.75) * (0.82 + R() * 0.24); g.strokeStyle = `hsl(${76 + R() * 30} ${38 + R() * 20}% ${22 + R() * 20}%)`; g.lineWidth = 3 + R() * 1.6; g.beginPath(); g.moveTo(x, h / 2); g.quadraticCurveTo(x + len * 0.3, h / 2 + side * len * 0.6, x + len * 0.62, h / 2 + side * len); g.stroke(); }
}));
/** A name on a strip of cloth, for the start gantry. */
export const nameTexture = (text) => canvas(1024, 128, (g, w, h) => { g.fillStyle = '#e8e4d8'; g.fillRect(0, 0, w, h); g.fillStyle = '#1c2b39'; g.textAlign = 'center'; g.textBaseline = 'middle'; let s = 104; do { g.font = `italic 800 ${s}px "Barlow Condensed", "Arial Narrow", Arial`; s -= 3; } while (g.measureText(text).width > w * 0.92); g.fillText(text, w / 2, h / 2 + 5); g.fillStyle = '#ff6a13'; g.fillRect(0, h - 9, w, 9); });
export const needleTexture = once(() => canvas(256, 256, (g, w) => {
  const R = rng(9);
  g.strokeStyle = '#3a2f22'; g.lineWidth = 4; g.beginPath(); g.moveTo(w / 2, w); g.lineTo(w / 2, 12); g.stroke();
  for (let i = 0; i < 3000; i++) {
    const y = R() * w, side = R() < 0.5 ? -1 : 1, len = (0.16 + 0.84 * (y / w)) * w * 0.46 * (0.35 + 0.65 * R());
    g.strokeStyle = `hsl(${98 + R() * 36} ${28 + R() * 18}% ${14 + R() * 19}%)`; g.lineWidth = 1.5 + R() * 1.4;
    const x0 = w / 2 + side * R() * len * 0.7; g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + side * len * 0.36, y - 6 - R() * 16); g.stroke();
  }
}));

export const SPONSORS = [
  ['HALCYON', '#0d1b2a', '#f2e9d8'], ['NORTHLINE', '#f4f4ef', '#b3261e'], ['PALISADE BRAKES', '#c8102e', '#ffffff'], ['ORBIT TELEMETRY', '#101418', '#53d3c7'],
  ['FERNWAY', '#1f5c3a', '#f3f0dc'], ['KESTREL RIDGE', '#e8e4d8', '#1c2b39'], ['MERIDIAN OIL', '#f0b323', '#161616'], ['TALLOW & PIKE', '#2a2d63', '#f6d9a8'],
];
/** Fonts with Chinese characters on phones and computers. */
export const HAN = '"Noto Sans SC","PingFang SC","Microsoft YaHei","Noto Sans CJK SC","Heiti SC",sans-serif';
/** The same boards with new year greetings. */
export const greetingTexture = once(() => canvas(2048, 256, (g) => {
  [['\u65b0\u5e74\u5feb\u4e50', 1], ['GONG XI FA CAI', 0], ['\u606d\u559c\u53d1\u8d22', 1], ['\u4e07\u4e8b\u5982\u610f', 0], ['HAPPY NEW YEAR', 1], ['\u5927\u5409\u5927\u5229', 1], ['\u5e74\u5e74\u6709\u4f59', 0], ['SELAMAT TAHUN BARU CINA', 0]].forEach(([t, red], i) => {
    const x = (i % 4) * 512, y = (i >> 2) * 128; g.fillStyle = red ? '#b5121b' : '#e9b12b'; g.fillRect(x, y, 512, 128); g.strokeStyle = g.fillStyle = red ? '#ffd566' : '#8c0c13'; g.lineWidth = 5; g.strokeRect(x + 9, y + 9, 494, 110); g.textAlign = 'center'; g.textBaseline = 'middle';
    let s = 84; do { g.font = /[A-Z]/.test(t) ? `italic 800 ${s}px "Barlow Condensed", "Arial Narrow", Arial` : `900 ${s}px ${HAN}`; s -= 3; } while (g.measureText(t).width > 440); g.fillText(t, x + 256, y + 68);
  });
}));
/** One strip holding every trackside board, eight cells wide. */
export const boardTexture = once(() => canvas(2048, 256, (g, w, h) => {
  SPONSORS.forEach(([t, bg, fg], i) => {
    const x = (i % 4) * 512, y = (i >> 2) * 128;
    g.fillStyle = bg; g.fillRect(x, y, 512, 128);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    let s = 76; do { g.font = `italic 800 ${s}px "Barlow Condensed", "Arial Narrow", Arial`; s -= 3; } while (g.measureText(t).width > 455);
    g.fillText(t, x + 256, y + 68); g.fillRect(x + 24, y + 112, 464, 4);
  });
}));
export const crowdTexture = once(() => canvas(1024, 64, (g, w, h) => {
  const R = rng(77), cols = ['#b33a3a', '#e8e6df', '#2d4d7c', '#26282c', '#d8b04a', '#577a5b', '#8e4f77', '#c9c3b8', '#3b6a87', '#dd7a3c'];
  for (let x = 0; x < w; x += 15) {
    if (R() < 0.16) continue;
    const y = 16 + R() * 9, c = cols[(R() * cols.length) | 0];
    g.fillStyle = c; g.beginPath(); g.roundRect(x, y + 10, 13, 44, 5); g.fill();
    g.fillStyle = `hsl(${18 + R() * 14} ${30 + R() * 22}% ${26 + R() * 44}%)`; g.beginPath(); g.arc(x + 6.5, y + 5, 5.4, 0, 6.3); g.fill();
    g.fillStyle = R() < 0.4 ? cols[(R() * cols.length) | 0] : '#2c221b'; g.beginPath(); g.arc(x + 6.5, y + 3.4, 5.4, Math.PI, 0); g.fill();
  }
}));
export const fenceTexture = once(() => canvas(128, 128, (g, w) => {
  g.strokeStyle = 'rgba(150,156,160,.95)'; g.lineWidth = 2.2;
  for (let i = -w; i < w * 2; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + w, w); g.moveTo(i + w, 0); g.lineTo(i, w); g.stroke(); }
}, { repeat: true }));
export const tireWallTexture = once(() => canvas(256, 128, (g, w, h) => {
  g.fillStyle = '#101112'; g.fillRect(0, 0, w, h);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    const x = c * 64, y = r * 32, gr = g.createLinearGradient(x, 0, x + 64, 0);
    gr.addColorStop(0, '#070707'); gr.addColorStop(0.5, '#3a3b3d'); gr.addColorStop(1, '#070707');
    g.fillStyle = gr; g.fillRect(x + 1, y + 2, 62, 28); g.fillStyle = '#0006'; for (let k = 6; k < 60; k += 6) g.fillRect(x + k, y + 4, 1.6, 24);
  }
  g.fillStyle = '#d9d7d0'; g.fillRect(0, 34, w, 26); g.fillStyle = '#b8292f'; g.fillRect(0, 34, 128, 26);
}, { repeat: true }));
export const garageTexture = () => canvas(512, 256, (g, w, h) => {
  g.fillStyle = '#c9ccce'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#16222c'; g.fillRect(0, 18, w, 74); g.strokeStyle = '#8b959c'; g.lineWidth = 3;
  for (let x = 0; x <= w; x += 32) { g.beginPath(); g.moveTo(x, 18); g.lineTo(x, 92); g.stroke(); }
  const s = g.createLinearGradient(0, 18, 0, 92); s.addColorStop(0, '#9fc0d466'); s.addColorStop(1, '#9fc0d411'); g.fillStyle = s; g.fillRect(0, 18, w, 74);
  for (let i = 0; i < 2; i++) {
    const x = i * 256 + 18, gr = g.createLinearGradient(0, 120, 0, h); gr.addColorStop(0, '#e9e4d4'); gr.addColorStop(0.35, '#6d6a62'); gr.addColorStop(1, '#2c2d30');
    g.fillStyle = gr; g.fillRect(x, 124, 220, 132); g.fillStyle = '#1b1d20'; g.fillRect(x + 14, 176, 40, 64); g.fillRect(x + 160, 186, 46, 54);
    g.fillStyle = ['#b3261e', '#23527c'][i]; g.fillRect(x, 104, 220, 18); g.fillStyle = '#fff'; g.font = '700 15px Arial'; g.fillText(`GARAGE ${i + 1}`, x + 8, 118);
  }
}, { repeat: true });
export const softSprite = () => canvas(64, 64, (g) => {
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.45, 'rgba(255,255,255,.42)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
}, { linear: true });
