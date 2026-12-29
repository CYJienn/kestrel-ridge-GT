// The player's name and car, kept in the browser.
import { cleanName, cleanCar } from './net/protocol.js';

const KEY = 'krgt.driver';
export function loadProfile(store = globalThis.localStorage) {
  let p = null; try { p = JSON.parse(store.getItem(KEY)); } catch { /* unreadable or private mode */ }
  return { name: p?.name ? cleanName(p.name, '') : '', car: cleanCar(p?.car) };
}
export function saveProfile(p, store = globalThis.localStorage) { try { store.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ } }

/** Identifies this tab to a room, so a reload gets the same seat back. */
export function seatToken(store = globalThis.sessionStorage) {
  let t = null; try { t = store.getItem('krgt.seat'); } catch { /* private mode */ }
  if (!t) { t = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''); try { store.setItem('krgt.seat', t); } catch { /* private mode */ } }
  return t;
}
