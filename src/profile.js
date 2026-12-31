// The player's name and car, kept in the browser.
import { cleanName, cleanCar } from './net/protocol.js';

const KEY = 'krgt.driver';
export function loadProfile(store = globalThis.localStorage) {
  let p = null; try { p = JSON.parse(store.getItem(KEY)); } catch { /* unreadable or private mode */ }
  return { name: p?.name ? cleanName(p.name, '') : '', car: cleanCar(p?.car) };
}
export function saveProfile(p, store = globalThis.localStorage) { try { store.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ } }

/**
 * The secret that belongs to this player's seat in a room. A reload gets the same seat back, and so does whoever closes the tab
 * and opens the invite link again. Two open tabs are two players: each tab locks its secret for as long as it is open.
 */
const SEATS = 'krgt.seats', KEEP = 12 * 3600e3; // ms
const fresh = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
export async function claimSeat(code, { tab = globalThis.sessionStorage, all = globalThis.localStorage, locks = globalThis.navigator?.locks } = {}) {
  const get = (s, k) => { try { return s.getItem(k); } catch { return null; } }, set = (s, k, v) => { try { s.setItem(k, v); } catch { /* private mode */ } };
  let seats = {}; try { seats = JSON.parse(get(all, SEATS)) ?? {}; } catch { /* unreadable */ } for (const c in seats) if (!(Date.now() - seats[c]?.at < KEEP)) delete seats[c];
  const lock = (t) => (locks ? new Promise((r) => locks.request(`krgt.${t}`, { ifAvailable: true }, (l) => { r(!!l); return l ? new Promise(() => {}) : null; }).catch(() => r(false))) : Promise.resolve(false));
  let t = get(tab, 'krgt.seat'); if (t) lock(t); // a duplicated tab has the same one: the room then keeps the newer of the two
  else { for (const q of [seats[code]?.t].flat().filter((q) => typeof q === 'string')) if (await lock(q)) { t = q; break; } if (!t) { t = fresh(); lock(t); } }
  const mine = [t, ...[seats[code]?.t].flat().filter((q) => typeof q === 'string' && q !== t)].slice(0, 6); set(tab, 'krgt.seat', t); seats[code] = { t: mine, at: Date.now() }; set(all, SEATS, JSON.stringify(seats)); return t;
}
