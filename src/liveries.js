// Paint schemes: a is the main color, b the second, c the accent. `st` picks the pattern.
export const LIVERIES = [
  { a: 0xb5121b, b: 0xf0ece2, c: 0x101010, st: 0 }, { a: 0x10305a, b: 0xf07a1a, c: 0xf4f1e8, st: 1 }, { a: 0xe9e6dc, b: 0x12604a, c: 0xd9b340, st: 2 }, { a: 0xf2b705, b: 0x17181a, c: 0xffffff, st: 3 },
  { a: 0x1b1d20, b: 0x26a69a, c: 0xe9e6dc, st: 1 }, { a: 0x6aa8d8, b: 0xe2571e, c: 0x0f2338, st: 0 }, { a: 0xd8d9d6, b: 0xb3122a, c: 0x15171a, st: 1 }, { a: 0x2c5f2d, b: 0xeadf9f, c: 0xf4f1e8, st: 0 },
  { a: 0xea5b0c, b: 0x1c1f24, c: 0xf4f1e8, st: 2 }, { a: 0x3b2a6b, b: 0xe8c547, c: 0xf4f1e8, st: 3 }, { a: 0xf4f3ee, b: 0x1e4fa3, c: 0xc3172b, st: 0 }, { a: 0x7a0f22, b: 0xd9c6a0, c: 0xd9c6a0, st: 2 },
  { a: 0x0f6f73, b: 0xf4f1e8, c: 0xe2571e, st: 3 }, { a: 0x9aa3a8, b: 0x15171a, c: 0xe33d2e, st: 1 }, { a: 0xe5b8c5, b: 0x26304a, c: 0xf4f1e8, st: 2 }, { a: 0x22262b, b: 0xc9d43a, c: 0xc9d43a, st: 0 },
  { a: 0x1f8a5b, b: 0xf4f1e8, c: 0x15171a, st: 3 }, { a: 0xf4f1e8, b: 0xd6336c, c: 0x26304a, st: 1 }, { a: 0x4a2c1a, b: 0xf0a04b, c: 0xf4f1e8, st: 0 }, { a: 0x5b6ee1, b: 0xf4f1e8, c: 0xf2b705, st: 2 },
  { a: 0xc9c2b4, b: 0x3b2a6b, c: 0xe2571e, st: 3 }, { a: 0x8e1b5c, b: 0x15171a, c: 0xf4f1e8, st: 1 }, { a: 0x2b3a42, b: 0xff8fa3, c: 0xf4f1e8, st: 2 }, { a: 0xb7d63b, b: 0x1c2f6b, c: 0xf4f1e8, st: 0 }, { a: 0x9fd8d0, b: 0x7a0f22, c: 0x15171a, st: 3 },
];
export const PATTERNS = ['Stripes', 'Split', 'Two-tone', 'Chevrons'];
export const FINISHES = ['Metallic', 'Gloss', 'Satin'];
export const RIM_DEFAULT = 0xffffff; // white stands for bare metal

/** The car a new player starts with. */
export const DEFAULT_CAR = { ...LIVERIES[0], rim: RIM_DEFAULT, fin: 0, num: 27 };
const MORE = [5, 8, 14, 24, 32, 44, 61, 78];
/** Bots keep the paint and number that go with their name. */
export const botCar = (rid) => ({ ...LIVERIES[1 + (rid % (LIVERIES.length - 1))], rim: RIM_DEFAULT, fin: 0, num: rid < 16 ? 3 + rid * 6 + (rid % 3) : MORE[rid - 16] });
export const hex = (n) => '#' + (n & 0xffffff).toString(16).padStart(6, '0');
