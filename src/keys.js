// Which key does what. Players can change every key; the choice is kept in the browser.
const KEY = 'krgt.keys';

/** id, label, default keys (up to two), group. */
export const ACTIONS = [
  ['gas', 'Accelerate', ['KeyW', 'ArrowUp'], 'Driving'], ['brake', 'Brake, reverse', ['KeyS', 'ArrowDown'], 'Driving'], ['left', 'Steer left', ['KeyA', 'ArrowLeft'], 'Driving'], ['right', 'Steer right', ['KeyD', 'ArrowRight'], 'Driving'],
  ['hand', 'Handbrake', ['Space'], 'Driving'], ['up', 'Shift up', ['KeyE'], 'Driving'], ['down', 'Shift down', ['KeyF'], 'Driving'], ['reset', 'Back to the track', ['KeyR'], 'Driving'],
  ['view', 'Swap view (outside or driver)', ['KeyQ'], 'Looking'], ['mirror', 'Rear view (hold)', ['ShiftLeft'], 'Looking'], ['cams', 'Other cameras', ['KeyC'], 'Looking'], ['back', 'Look back, full screen (hold)', ['KeyV'], 'Looking'],
  ['pause', 'Menu', ['KeyP'], 'Other'], ['debug', 'Telemetry overlay', ['KeyT'], 'Other'], ['biasF', 'Brake bias forward', ['BracketRight'], 'Other'], ['biasR', 'Brake bias back', ['BracketLeft'], 'Other'],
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
  return Object.fromEntries(ACTIONS.map(([id, , keys]) => [id, Array.isArray(saved?.[id]) ? saved[id].filter((c) => typeof c === 'string' && usable(c)).slice(0, SLOTS) : [...keys]]));
}
export function saveKeys(keys, store = store0()) { try { store.setItem(KEY, JSON.stringify(keys)); } catch { /* private mode */ } }

/** Give a key to an action. If another action had it, that one gets the key that was here before. Returns the other action's id, if any. */
export function assign(keys, id, slot, code) {
  const before = keys[id][slot], twin = keys[id].indexOf(code); if (twin === slot) return null;
  if (twin >= 0) { if (before) { keys[id][slot] = code; keys[id][twin] = before; } return null; }
  const other = Object.keys(keys).find((k) => keys[k].includes(code));
  if (other) { const i = keys[other].indexOf(code); if (before) keys[other][i] = before; else keys[other].splice(i, 1); }
  if (before) keys[id][slot] = code; else keys[id].push(code);
  return other ?? null;
}
