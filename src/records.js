// The fastest valid lap on each map and in each weather, kept in the browser. Wet laps are slower, so they must not replace dry ones.
const KEY = 'krgt.best';
const usable = (r) => r?.t > 0 && Array.isArray(r.rows);

function readAll(store) {
  let all = null; try { all = JSON.parse(store.getItem(KEY)); } catch { /* unreadable: start again */ }
  if (!all || typeof all !== 'object') return {};
  // Older versions kept a single lap, with its weather in `w`.
  return 'rows' in all ? (usable(all) && all.w ? { [all.w]: all } : {}) : all;
}

/** Laps on the first map were saved before there were others, under the weather alone. */
const name = (weather, track) => (track === 'kestrel' ? weather : `${track}/${weather}`);
export function loadBest(weather, track = 'kestrel', store = globalThis.localStorage) { const r = readAll(store)[name(weather, track)]; return usable(r) ? r : null; }
export function saveBest(lap, track = 'kestrel', store = globalThis.localStorage) { store.setItem(KEY, JSON.stringify({ ...readAll(store), [name(lap.w, track)]: lap })); }
