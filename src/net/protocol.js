// What the browser and the server agree on. No browser or Cloudflare code in here, so both sides and the tests can use it.
import { DEFAULT_CAR } from '../liveries.js';
import { CIRCUITS, circuitById } from '../sim/circuit.js';

export const VERSION = 6;
export const MAX_CARS = 24, MIN_CARS = 2, MAX_LAPS = 30, MIN_KM = 3, MAX_KM = 100, NAME_LEN = 14;
export const MAX_WARMUP = 30, MAX_RACES = 30; // minutes of practice before qualifying, and maps in a championship
export const MIN_LIMIT = 3, MAX_LIMIT = 10; // minutes that the others have after the winner is home
export const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', CODE_LEN = 6; // no 0/O or 1/I/L to mix up

export const CHOICES = {
  level: ['rookie', 'amateur', 'pro', 'elite'], weather: ['dry', 'damp', 'wet', 'rain'], time: ['midday', 'golden', 'overcast'], wear: [1, 3, 6], by: ['laps', 'km'], track: [...CIRCUITS.map((c) => c.id), 'random'],
};
/** Championship points for the first ten, and one more for the fastest lap. */
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1], FASTEST_POINT = 1;

/** `level` is what a new bot starts with. Each bot can then get its own. `warmup` are the minutes of practice before qualifying, 0 for none, `races` the maps in a championship, 1 being a single race, `cny` 1 for Chinese New Year decorations where a map has them, `fans` 0 when the host keeps the fans quiet for everyone. `by` says whether a race has `laps` or runs over `dist` kilometers. */
export const ROOM_DEFAULTS = { max: 8, by: 'laps', laps: 3, dist: 15, limit: MIN_LIMIT, level: 'amateur', weather: 'dry', time: 'midday', wear: 1, track: 'kestrel', warmup: 3, races: 1, cny: 0, fans: 1 };

/** Socket close codes after which trying again is pointless. */
export const CLOSED = { 4001: 'You opened this room in another tab.', 4003: 'This room is full.', 4004: 'This room does not exist, or it has closed.', 4005: 'The host removed you from this room.', 4006: 'The game was updated. Reload the page to join.', 4008: 'You left the room.' };

const int = (v, lo, hi, or) => ((typeof v === 'number' || typeof v === 'string') && v !== '' && Number.isFinite(+v) ? Math.min(hi, Math.max(lo, Math.round(+v))) : or);

export function cleanSettings(raw, base = ROOM_DEFAULTS) {
  const r = raw && typeof raw === 'object' ? raw : {}, out = { ...base };
  out.max = int(r.max, MIN_CARS, MAX_CARS, base.max); out.laps = int(r.laps, 1, MAX_LAPS, base.laps); out.dist = int(r.dist, MIN_KM, MAX_KM, base.dist); out.limit = int(r.limit, MIN_LIMIT, MAX_LIMIT, base.limit);
  out.warmup = int(r.warmup, 0, MAX_WARMUP, base.warmup); out.races = int(r.races, 1, MAX_RACES, base.races); out.cny = int(r.cny, 0, 1, base.cny); out.fans = int(r.fans, 0, 1, base.fans ?? 1);
  for (const k in CHOICES) if (CHOICES[k].includes(r[k])) out[k] = r[k];
  return out;
}

/** How many laps a race has on this map. A distance is always reached: 15 km on a map of 4.2 km are 4 laps. */
export const lapsFor = (st, track) => (st.by === 'km' ? Math.min(MAX_LAPS, Math.max(1, Math.ceil((st.dist * 1000) / circuitById(track).len - 1e-6))) : st.laps);

export function cleanName(raw, or = 'Driver') {
  const s = (typeof raw === 'string' ? raw : '').normalize('NFC').replace(/[\p{C}<>&"'`]/gu, '').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, NAME_LEN).join('').trim() || or;
}

export function cleanCar(raw, base = DEFAULT_CAR) {
  const r = raw && typeof raw === 'object' ? raw : {}, col = (k) => int(r[k], 0, 0xffffff, base[k]);
  return { a: col('a'), b: col('b'), c: col('c'), rim: col('rim'), st: int(r.st, 0, 3, base.st), fin: int(r.fin, 0, 2, base.fin), num: int(r.num, 1, 99, base.num) };
}

/** Bots are numbered, so they are easy to tell from people. */
export const botName = (no, name) => `[Bot ${no}] ${name}`;
export const botCode = (no) => `BO${no}`;

/** Three letters for the timing tower. */
export const shortName = (name) => ([...name.toUpperCase()].filter((c) => /[\p{L}\p{N}]/u.test(c)).slice(0, 3).join('') || 'DRV');
export const cleanCode = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LEN);

// --- Car states -----------------------------------------------------------
// One binary message holds the cars that one browser drives, all at the same moment of the race clock.
// Header: type u8, count u8, session u16, clock f32. Then one record per car.
export const HEAD = 8, REC = 64;
export const FLAG = { pit: 1, ghost: 2, done: 4, hand: 8, invalid: 16, released: 32, resets: 64 }; // the last one is a number from 0 to 2, in two bits
const F = ['x', 'z', 'yaw', 'vx', 'vz', 'wy', 'steer', 'throttle', 'brake', 'progress', 'lapT', 'fuel', 'wear', 'rpm'];

export function writeCars(list, session, clock) {
  const buf = new ArrayBuffer(HEAD + REC * list.length), v = new DataView(buf);
  v.setUint8(0, 1); v.setUint8(1, list.length); v.setUint16(2, session, true); v.setFloat32(4, clock, true);
  list.forEach((c, k) => {
    const o = HEAD + REC * k;
    v.setUint8(o, c.i); v.setUint8(o + 1, c.flags); v.setInt8(o + 2, c.gear); v.setUint8(o + 3, Math.min(255, c.lap)); v.setUint8(o + 4, c.gate); v.setUint8(o + 5, Math.min(255, c.warnings)); v.setUint8(o + 6, Math.min(255, c.stops)); v.setUint8(o + 7, Math.min(255, c.penalty));
    F.forEach((f, j) => v.setFloat32(o + 8 + j * 4, c[f], true));
  });
  return buf;
}

/** How far each value can really go, with room to spare. Physics with wilder numbers would never finish, or turn every car into nothing. */
const FAR = { x: 1e4, z: 1e4, yaw: 1e3, vx: 200, vz: 200, wy: 50, steer: 2, throttle: 2, brake: 2, progress: 1e6, lapT: 1e5, fuel: 1e3, wear: 2, rpm: 1e5 };
const real = (c) => F.every((f) => Math.abs(c[f]) <= FAR[f]) && c.fuel >= 0 && c.wear >= 0 && c.gear >= -1 && c.gear <= 6; // false for NaN too

/** Session, clock and which cars are inside, or null if the message is malformed. Cheap enough for the server to run on every message. */
export function readHead(buf) {
  if (!(buf instanceof ArrayBuffer) || buf.byteLength < HEAD + REC) return null;
  const v = new DataView(buf), n = v.getUint8(1);
  if (v.getUint8(0) !== 1 || n > MAX_CARS || buf.byteLength !== HEAD + REC * n) return null;
  const clock = v.getFloat32(4, true); if (!(Math.abs(clock) < 1e5)) return null;
  const cars = []; for (let k = 0; k < n; k++) { const o = HEAD + REC * k; cars.push({ i: v.getUint8(o), lap: v.getUint8(o + 3), progress: v.getFloat32(o + 8 + 36, true) }); }
  return { session: v.getUint16(2, true), clock, cars };
}

export function readCars(buf) {
  const h = readHead(buf); if (!h) return null;
  const v = new DataView(buf);
  h.cars = h.cars.map((_, k) => {
    const o = HEAD + REC * k, c = { i: v.getUint8(o), flags: v.getUint8(o + 1), gear: v.getInt8(o + 2), lap: v.getUint8(o + 3), gate: v.getUint8(o + 4), warnings: v.getUint8(o + 5), stops: v.getUint8(o + 6), penalty: v.getUint8(o + 7) };
    F.forEach((f, j) => (c[f] = v.getFloat32(o + 8 + j * 4, true)));
    return c;
  }).filter(real);
  return h;
}
