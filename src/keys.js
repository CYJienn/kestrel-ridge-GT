// Which key does what. Players can change every key; the choice is kept in the browser.
const KEY = 'krgt.keys', V = 3;
const MOVED = ['up', 'down', 'view']; // got other keys in version 2
const V2 = { up: ['KeyQ'], down: ['KeyE'] }; // version 3 swapped these two
/** id, label, default keys (up to two), group. */
export const ACTIONS = [
  ['gas', 'Accelerate', ['KeyW', 'ArrowUp'], 'Driving'], ['brake', 'Brake, reverse', ['KeyS', 'ArrowDown'], 'Driving'], ['left', 'Steer left', ['KeyA', 'ArrowLeft'], 'Driving'], ['right', 'Steer right', ['KeyD', 'ArrowRight'], 'Driving'],
  ['hand', 'Handbrake', ['Space'], 'Driving'], ['down', 'Shift down', ['KeyQ'], 'Driving'], ['up', 'Shift up', ['KeyE'], 'Driving'], ['reset', 'Back to the track', ['KeyR'], 'Driving'],
  ['view', 'Swap view (outside or driver)', ['KeyF'], 'Looking'], ['mirror', 'Rear view (hold)', ['ShiftLeft'], 'Looking'], ['cams', 'Other cameras', ['KeyC'], 'Looking'], ['back', 'Look back, full screen (hold)', ['KeyV'], 'Looking'],
  ['pause', 'Menu', ['KeyP'], 'Other'], ['yes', 'Ready, or yes to a vote', ['KeyY'], 'Other'], ['debug', 'Telemetry overlay', ['KeyT'], 'Other'], ['biasF', 'Brake bias forward', ['BracketRight'], 'Other'], ['biasR', 'Brake bias back', ['BracketLeft'], 'Other'],
];
export const DEFAULT_KEYS = Object.fromEntries(ACTIONS.map(([id, , keys]) => [id, keys]));
export const SLOTS = 2;

/** Keys the browser or Windows wants for itself. Escape always opens the menu. */
export const usable = (code) => /^(Key[A-Z]|Digit\d|Arrow(Up|Down|Left|Right)|Numpad\w+|Space|Enter|Backspace|Shift(Left|Right)|Bracket(Left|Right)|Semicolon|Quote|Comma|Period|Slash|Backslash|Backquote|Minus|Equal|IntlBackslash|Home|End|PageUp|PageDown|Insert|Delete)$/.test(code);

const NAMES = { ArrowUp: '\u2191', ArrowDown: '\u2193', ArrowLeft: '\u2190', ArrowRight: '\u2192', Space: 'Space', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Backquote: '`', Minus: '-', Equal: '=', IntlBackslash: '<', PageUp: 'Page Up', PageDown: 'Page Down' };
export const keyName = (code) => NAMES[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad(.+)/, 'Num $1');
export const keyNames = (keys, id, sep = ' or ') => keys[id].map(keyName).join(sep) || 'no key';

const store0 = () => { try { return globalThis.localStorage; } catch { return null; } };
export function loadKeys(store = store0()) {
  let saved = null; try { saved = JSON.parse(store.getItem(KEY)); } catch { /* unreadable or private mode */ }
  // Whoever had the shift keys of version 2 as they came gets them the new way round.
  if (saved?.v === 2 && Object.keys(V2).every((id) => JSON.stringify(saved[id]) === JSON.stringify(V2[id]))) for (const id in V2) delete saved[id];
  // Keys saved by version 1 get the new ones for shifting and swapping the view, unless the player uses those keys for something else.
  if (saved && !saved.v && !MOVED.flatMap((id) => DEFAULT_KEYS[id]).some((c) => Object.entries(saved).some(([id, keys]) => !MOVED.includes(id) && Array.isArray(keys) && keys.includes(c)))) for (const id of MOVED) delete saved[id];
  return Object.fromEntries(ACTIONS.map(([id, , keys]) => [id, Array.isArray(saved?.[id]) ? saved[id].filter((c) => typeof c === 'string' && usable(c)).slice(0, SLOTS) : [...keys]]));
}
export function saveKeys(keys, store = store0()) { try { store.setItem(KEY, JSON.stringify({ ...keys, v: V })); } catch { /* private mode */ } }

/** Give a key to an action. If another action had it, that one gets the key that was here before. Returns the other action's id, if any. */
export function assign(keys, id, slot, code) {
  const before = keys[id][slot], twin = keys[id].indexOf(code); if (twin === slot) return null;
  if (twin >= 0) { if (before) { keys[id][slot] = code; keys[id][twin] = before; } return null; }
  const other = Object.keys(keys).find((k) => keys[k].includes(code));
  if (other) { const i = keys[other].indexOf(code); if (before) keys[other][i] = before; else keys[other].splice(i, 1); }
  if (before) keys[id][slot] = code; else keys[id].push(code);
  return other ?? null;
}
