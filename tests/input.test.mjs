import test from 'node:test';
import assert from 'node:assert/strict';

let pads = [];
globalThis.addEventListener = () => {};
globalThis.localStorage = { getItem: () => null, setItem() {} };
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
const { Input } = await import('../src/input.js');

const pad = (...down) => ({ index: 0, id: 'pad', mapping: 'standard', axes: [0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 })) });
/** One frame in the game's order: poll, read the keys, clear them. */
const frame = (input, ...down) => { pads = [pad(...down)]; input.poll(); const got = ['KeyC', 'Escape', 'KeyR'].filter((c) => input.hit(c)); input.endFrame(); return got; };

test('Y, Menu and View on a gamepad change camera, pause and reset', () => {
  const input = new Input();
  assert.deepEqual(frame(input), []);
  assert.deepEqual(frame(input, 3), ['KeyC']);
  assert.deepEqual(frame(input, 9), ['Escape']);
  assert.deepEqual(frame(input, 8), ['KeyR']);
});

test('holding a gamepad button counts once', () => {
  const input = new Input();
  assert.deepEqual(frame(input, 9), ['Escape']);
  assert.deepEqual(frame(input, 9), []);
  assert.deepEqual(frame(input), []);
  assert.deepEqual(frame(input, 9), ['Escape']);
});
