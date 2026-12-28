// The fastest valid lap in each weather, kept in the browser. Wet laps are slower, so they must not replace dry ones.
const KEY = 'krgt.best';
const usable = (r) => r?.t > 0 && Array.isArray(r.rows);

function readAll(store) {
  let all = null; try { all = JSON.parse(store.getItem(KEY)); } catch { /* unreadable: start again */ }
  if (!all || typeof all !== 'object') return {};
  // Older versions kept a single lap, with its weather in `w`.
  return 'rows' in all ? (usable(all) && all.w ? { [all.w]: all } : {}) : all;
}

export function loadBest(weather, store = globalThis.localStorage) { const r = readAll(store)[weather]; return usable(r) ? r : null; }
export function saveBest(lap, store = globalThis.localStorage) { store.setItem(KEY, JSON.stringify({ ...readAll(store), [lap.w]: lap })); }
