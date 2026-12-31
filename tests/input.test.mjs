import test from 'node:test';
import assert from 'node:assert/strict';

let pads = [];
globalThis.addEventListener = () => {};
globalThis.localStorage = { getItem: () => null, setItem() {} };
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
const { Input } = await import('../src/input.js');
const { stick } = await import('../src/ui/touch.js');
const { loadSettings } = await import('../src/ui/screens.js');
const { loadKeys, saveKeys, assign } = await import('../src/keys.js');

const pad = (...down) => ({ index: 0, id: 'pad', mapping: 'standard', axes: [0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 })) });
/** One frame in the game's order: poll, read the keys, clear them. */
const frame = (input, ...down) => { pads = [pad(...down)]; input.poll(); const got = ['view', 'pause', 'reset'].filter((c) => input.hit(c)); input.endFrame(); return got; };

test('Y, Menu and View on a gamepad change the view, pause and reset', () => {
  const input = new Input();
  assert.deepEqual(frame(input), []);
  assert.deepEqual(frame(input, 3), ['view']);
  assert.deepEqual(frame(input, 9), ['pause']);
  assert.deepEqual(frame(input, 8), ['reset']);
});

test('holding a gamepad button counts once', () => {
  const input = new Input();
  assert.deepEqual(frame(input, 9), ['pause']);
  assert.deepEqual(frame(input, 9), []);
  assert.deepEqual(frame(input), []);
  assert.deepEqual(frame(input, 9), ['pause']);
});

test('keys can be changed, and a key never does two things', () => {
  const keys = loadKeys(null); assert.deepEqual([keys.up, keys.down, keys.view], [['KeyE'], ['KeyQ'], ['KeyF']]); assert.deepEqual(keys.mirror, ['ShiftLeft']);
  const all = Object.values(keys).flat(); assert.equal(new Set(all).size, all.length, 'defaults do not clash');
  assert.equal(assign(keys, 'view', 0, 'KeyR'), 'reset'); assert.deepEqual([keys.view, keys.reset], [['KeyR'], ['KeyF']], 'the two swap');
  assert.equal(assign(keys, 'hand', 1, 'KeyX'), null); assert.deepEqual(keys.hand, ['Space', 'KeyX']);
  assert.equal(assign(keys, 'mirror', 1, 'KeyX'), 'hand'); assert.deepEqual([keys.hand, keys.mirror], [['Space'], ['ShiftLeft', 'KeyX']]);
  assign(keys, 'gas', 0, 'ArrowUp'); assert.deepEqual(keys.gas, ['ArrowUp', 'KeyW']); assert.equal(new Set(Object.values(keys).flat()).size, Object.values(keys).flat().length);
  const box = { v: null, getItem() { return this.v; }, setItem(k, v) { this.v = v; } }; saveKeys(keys, box); assert.deepEqual(loadKeys(box), keys);
  box.v = JSON.stringify({ gas: ['F5', 'KeyW', 7], view: 'x' }); assert.deepEqual([loadKeys(box).gas, loadKeys(box).view], [['KeyW'], ['KeyF']], 'nonsense is ignored');
});

test('keys saved before the change get the new ones for shifting and the view', () => {
  const load = (o) => loadKeys({ getItem: () => JSON.stringify(o) }), old = { gas: ['KeyW', 'ArrowUp'], hand: ['KeyB'], up: ['KeyE'], down: ['KeyF'], view: ['KeyG'] };
  const k = load(old); assert.deepEqual([k.up, k.down, k.view, k.hand], [['KeyE'], ['KeyQ'], ['KeyF'], ['KeyB']], 'the rest stays');
  const v2 = load({ ...old, up: ['KeyQ'], down: ['KeyE'], v: 2 }); assert.deepEqual([v2.up, v2.down, v2.view], [['KeyE'], ['KeyQ'], ['KeyG']], 'the defaults of version 2 are swapped'); assert.deepEqual(load({ ...old, up: ['KeyQ'], down: ['KeyZ'], v: 2 }).up, ['KeyQ'], 'own choices are not');
  assert.deepEqual(load({ ...old, hand: ['KeyQ'] }).view, ['KeyG'], 'a key the player uses for something else is not taken away'); assert.deepEqual(load({ ...old, v: 2 }).view, ['KeyG'], 'later choices count');
});

test('touch steering, pedals and held buttons drive the car', () => {
  pads = []; const input = new Input(), car = { ctl: {}, vf: 10, speed: 10, gear: 2, beta: 0, wy: 0, assist: { auto: true }, spec: { a: 1.4, b: 1.3, steerMax: 0.42, anglePeak: 0.128 } };
  input.touch = { steer: 1, held: new Set(['gas', 'mirror']) }; for (let i = 0; i < 120; i++) input.apply(car, 1 / 120, {});
  assert.ok(car.ctl.steer > 0.3, 'steers left'); assert.equal(car.ctl.throttle, 1); assert.ok(input.on('mirror')); input.touch = { steer: null, held: new Set(['brake']) }; for (let i = 0; i < 120; i++) input.apply(car, 1 / 120, {});
  assert.ok(Math.abs(car.ctl.steer) < 0.01); assert.equal(car.ctl.brake, 1);
});

test('the joystick steers gently near its middle and fully near its edge', () => {
  assert.equal(stick(0), 0); assert.ok(Math.abs(stick(0.04)) === 0, 'a resting thumb does nothing'); assert.equal(stick(1), 1); assert.equal(stick(-1), -1); assert.equal(stick(0.86), 1, 'full lock before the very edge');
  let last = 0; for (let x = 0.05; x <= 1; x += 0.05) { const s = stick(x); assert.ok(s >= last && s <= 1, String(x)); assert.ok(Math.abs(s + stick(-x)) < 1e-12, 'the same both ways'); last = s; } assert.ok(stick(0.4) < 0.4, 'gentle in the middle');
});

test('phones steer with two buttons unless a joystick is chosen', () => {
  const real = globalThis.localStorage, saved = (o) => { globalThis.localStorage = { getItem: () => (o ? JSON.stringify(o) : null), setItem() {} }; return loadSettings().steer; };
  assert.equal(saved(null), 'buttons'); assert.equal(saved({ v: 2, steer: 'slide' }), 'buttons', 'the default of earlier versions'); assert.equal(saved({ v: 2, steer: 'fixed' }), 'fixed'); assert.equal(saved({ v: 2, steer: 'moving' }), 'moving'); globalThis.localStorage = real;
  assert.equal(stick(NaN), 0, 'never a steering angle that is not a number');
});
