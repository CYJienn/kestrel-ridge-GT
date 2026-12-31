// Pictures and names of the maps, for choosing one and for voting.
import { CIRCUITS, circuitById } from '../sim/circuit.js';
import { outline } from '../sim/track.js';
import { esc } from './hud.js';

/** Colors that go with each kind of land: background and line. */
const TINT = { forest: ['#24402a', '#b9e3a8'], coast: ['#1c4456', '#a7e3f0'], desert: ['#6b3018', '#ffc98a'], alpine: ['#4a5d72', '#ffffff'], autumn: ['#63331a', '#ffc15c'], tropic: ['#0f5147', '#8df0c4'], volcano: ['#2b2024', '#ff7a4a'], city: ['#333a48', '#dfe6f5'], plain: ['#4b5a1e', '#f2ec8f'], moor: ['#4a2f4c', '#e6b9e6'], stadium: ['#1f4a3c', '#ffffff'], sepang: ['#7a1620', '#ffd166'] };
const drawn = new Map();

/** The shape of a map as a small picture. The dot is the start. */
export function mapPicture(id) {
  if (drawn.has(id)) return drawn.get(id); const def = circuitById(id), [bg, line] = TINT[def.theme]; let svg;
  if (id === 'random') svg = '<svg class="map-pic" viewBox="0 0 120 80" aria-hidden="true" style="background:#30363d"><text x="60" y="58" text-anchor="middle" fill="#fff" style="font:italic 800 56px \'Barlow Condensed\',Arial">?</text></svg>';
  else {
    const P = outline(def), xs = P.map((p) => p[0]), zs = P.map((p) => p[1]), x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs) - x0, h = Math.max(...zs) - z0, k = Math.min(100 / w, 62 / h), at = ([x, z]) => `${((x - x0 - w / 2) * k + 60).toFixed(1)} ${((z - z0 - h / 2) * k + 40).toFixed(1)}`, [cx, cy] = at(P[0]).split(' ');
    svg = `<svg class="map-pic" viewBox="0 0 120 80" aria-hidden="true" style="background:${bg}"><path d="M${P.map(at).join('L')}Z" fill="none" stroke="${line}" stroke-width="3.4" stroke-linejoin="round"/><circle cx="${cx}" cy="${cy}" r="3.6" fill="#ff6a13" stroke="#0c0f12"/></svg>`;
  }
  drawn.set(id, svg); return svg;
}
export const mapName = (id) => (id === 'random' ? 'Random map' : circuitById(id).name);

/** All maps as buttons with `data-map`. `extra(id)` adds a line, `off(id)` turns one off, `on` is the chosen one. */
export function mapCards({ on, extra = () => '', off = () => false }) {
  const card = (id, name, text) => `<button type="button" class="map" data-map="${id}" data-f="map${id}" aria-pressed="${id === on}" ${off(id) ? 'disabled' : ''}>${mapPicture(id)}<b>${name}</b><span>${text}</span>${extra(id)}</button>`;
  return `<div class="maps">${CIRCUITS.map((c) => card(c.id, esc(c.name), `${c.km} km. ${esc(c.about)}`)).join('')}${card('random', 'Random', 'Leave it to chance')}</div>`;
}
