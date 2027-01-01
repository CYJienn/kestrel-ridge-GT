// What the land of each map looks like. Colors are linear RGB; the shape of the land is in sim/circuit.js, because cars can drive on it.

/**
 * `ground`: three shades of what grows or lies there, dark to light, then the worn strip beside the road, rock on steep slopes and
 * the bands in it, sand at the shore, and the gravel traps (two shades). `look`: [rock on steep slopes 0..1, height in metres above
 * the sea up to which there is a beach, pattern (0 none, 1 fields, 2 mown stripes, 3 paving, 4 glowing cracks), how much of the land is snow].
 * `base` is what covers the land: grass if nothing is said, or sand, snow, ash, stone. `tufts` is the color of the grass blades beside the road, or null. `trees`: how much of round, tall, conifer and palm trees, how
 * dense, and leaf colors. `haze` tints the fog, `curbs`
 * are the two colors of the curbs. Then what else stands around.
 */
export const THEMES = {
  forest: { ground: [[0.045, 0.078, 0.016], [0.105, 0.135, 0.036], [0.17, 0.15, 0.06], [0.13, 0.105, 0.062], [0.1, 0.095, 0.08], [0.13, 0.12, 0.1], [0.4, 0.34, 0.22], [0.3, 0.25, 0.17], [0.44, 0.385, 0.285]], look: [0, 0, 0, 0], tufts: [0.062, 0.098, 0.02], trees: { mix: [1, 1, 1, 0], dense: 1 } },
  coast: { ground: [[0.075, 0.09, 0.032], [0.15, 0.155, 0.062], [0.25, 0.22, 0.115], [0.3, 0.25, 0.16], [0.2, 0.19, 0.165], [0.3, 0.28, 0.23], [0.5, 0.43, 0.3], [0.4, 0.34, 0.24], [0.55, 0.48, 0.36]], look: [0.8, 3.2, 0, 0], tufts: [0.12, 0.13, 0.045], trees: { mix: [0.5, 0.2, 1, 0], dense: 0.4 }, rocks: { n: 160, color: 0x8d877a } },
  desert: { base: 'sand', ground: [[0.31, 0.155, 0.078], [0.42, 0.235, 0.125], [0.5, 0.32, 0.18], [0.36, 0.2, 0.105], [0.33, 0.11, 0.055], [0.46, 0.225, 0.125], [0.5, 0.32, 0.18], [0.4, 0.27, 0.18], [0.54, 0.39, 0.28]], look: [1, 0, 0, 0], tufts: [0.2, 0.17, 0.07], trees: { mix: [0, 0, 0, 0], dense: 0 }, cactus: 330, shrubs: 1100, rocks: { n: 340, color: 0xa3603c }, haze: [1.12, 0.98, 0.86] },
  alpine: { base: 'snow', ground: [[0.36, 0.41, 0.49], [0.5, 0.54, 0.6], [0.42, 0.47, 0.55], [0.3, 0.29, 0.28], [0.09, 0.09, 0.095], [0.15, 0.15, 0.155], [0.45, 0.49, 0.55], [0.26, 0.265, 0.28], [0.42, 0.44, 0.47]], look: [1, 0, 0, 1], tufts: null, trees: { mix: [0, 0, 1, 0], dense: 0.9, snow: true }, rocks: { n: 260, color: 0x74777c }, haze: [0.95, 1, 1.08] },
  autumn: { ground: [[0.075, 0.078, 0.02], [0.14, 0.12, 0.034], [0.27, 0.135, 0.035], [0.19, 0.105, 0.05], [0.1, 0.09, 0.075], [0.14, 0.12, 0.1], [0.4, 0.34, 0.22], [0.3, 0.25, 0.17], [0.44, 0.385, 0.285]], look: [0.5, 0, 0, 0], tufts: [0.13, 0.105, 0.028], trees: { mix: [1, 1, 0.22, 0], dense: 1.25, leaf: 'autumn' }, haze: [1.05, 1, 0.94] },
  tropic: { ground: [[0.03, 0.085, 0.016], [0.075, 0.15, 0.03], [0.15, 0.16, 0.05], [0.28, 0.21, 0.12], [0.11, 0.105, 0.085], [0.16, 0.15, 0.12], [0.68, 0.59, 0.42], [0.46, 0.38, 0.25], [0.64, 0.55, 0.4]], look: [0.6, 3.4, 0, 0], tufts: [0.045, 0.11, 0.02], trees: { mix: [0.45, 0.25, 0, 1], dense: 0.9, near: 1 }, rocks: { n: 120, color: 0x6d675c } },
  // Sepang: palm oil country, with red earth where the grass is worn.
  sepang: { ground: [[0.036, 0.088, 0.018], [0.085, 0.145, 0.034], [0.15, 0.155, 0.055], [0.24, 0.115, 0.055], [0.15, 0.085, 0.05], [0.2, 0.12, 0.07], [0.4, 0.34, 0.22], [0.36, 0.3, 0.22], [0.52, 0.45, 0.34]], look: [0.6, 0, 0, 0], tufts: [0.05, 0.108, 0.022], trees: { mix: [0.35, 0.2, 0, 1], dense: 1.15 } },
  volcano: { base: 'ash', ground: [[0.022, 0.021, 0.021], [0.045, 0.042, 0.04], [0.095, 0.05, 0.032], [0.05, 0.042, 0.038], [0.026, 0.022, 0.021], [0.08, 0.035, 0.024], [0.05, 0.05, 0.05], [0.085, 0.05, 0.04], [0.15, 0.095, 0.075]], look: [1, 0, 4, 0], tufts: null, trees: { mix: [0, 0, 1, 0], dense: 0.16 }, shrubs: 500, rocks: { n: 700, color: 0x3a3433 }, haze: [1.02, 0.97, 0.94] },
  city: { base: 'stone', ground: [[0.13, 0.13, 0.128], [0.19, 0.188, 0.18], [0.23, 0.22, 0.205], [0.17, 0.168, 0.16], [0.2, 0.2, 0.19], [0.2, 0.2, 0.19], [0.24, 0.235, 0.22], [0.2, 0.2, 0.195], [0.28, 0.275, 0.26]], look: [0, 0, 3, 0], tufts: null, trees: { mix: [1, 0.6, 0, 0], dense: 0.1 }, city: true },
  marina: { base: 'stone', ground: [[0.05, 0.058, 0.04], [0.082, 0.085, 0.07], [0.11, 0.108, 0.095], [0.1, 0.1, 0.095], [0.12, 0.12, 0.115], [0.12, 0.12, 0.115], [0.2, 0.195, 0.18], [0.16, 0.16, 0.155], [0.22, 0.215, 0.2]], look: [0, 0, 3, 0], tufts: null, trees: { mix: [1, 0.5, 0, 0.7], dense: 0.22 }, city: true },
  plain: { ground: [[0.055, 0.095, 0.018], [0.12, 0.165, 0.04], [0.2, 0.185, 0.07], [0.15, 0.12, 0.066], [0.1, 0.095, 0.08], [0.13, 0.12, 0.1], [0.4, 0.34, 0.22], [0.3, 0.25, 0.17], [0.44, 0.385, 0.285]], look: [0, 0, 1, 0], tufts: [0.075, 0.115, 0.024], trees: { mix: [1, 0.7, 0, 0], dense: 0.16 }, turbines: 16 },
  moor: { ground: [[0.062, 0.062, 0.026], [0.13, 0.082, 0.075], [0.24, 0.085, 0.19], [0.12, 0.09, 0.06], [0.12, 0.115, 0.105], [0.17, 0.165, 0.15], [0.3, 0.27, 0.2], [0.26, 0.23, 0.18], [0.4, 0.36, 0.29]], look: [0.9, 0, 0, 0], tufts: [0.13, 0.065, 0.085], trees: { mix: [0.15, 0, 0.3, 0], dense: 0.09 }, shrubs: 1300, rocks: { n: 520, color: 0x7d7a74 }, haze: [0.98, 1, 1.02] },
};

/** Sepang at Chinese New Year: the same land with blossom on the trees and gold in the curbs. */
THEMES.sepangFest = { ...THEMES.sepang, trees: { mix: [0.75, 0.3, 0, 1], dense: 1.2, leaf: ['blossom', ''] }, curbs: [[0.46, 0.014, 0.012], [0.78, 0.45, 0.04]], fest: true, haze: [1.04, 1, 0.97] };
/** Singapore at Chinese New Year. */
THEMES.marinaFest = { ...THEMES.marina, curbs: THEMES.sepangFest.curbs, fest: true };
/** How a track is dressed: `track.fest` picks the festive look where there is one. */
export const lookOf = (track) => (track.fest && THEMES[`${track.def.theme}Fest`]) || THEMES[track.def.theme];
