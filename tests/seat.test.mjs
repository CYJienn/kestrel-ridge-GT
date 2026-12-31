import test from 'node:test';
import assert from 'node:assert/strict';
import { claimSeat } from '../src/profile.js';

const box = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
/** Locks of one browser: each is held until its tab closes. */
const browser = () => { const held = new Map(); return { all: box(), open: () => { const mine = []; return { tab: box(), locks: { request: async (name, opt, fn) => { const free = !held.has(name); if (free) { held.set(name, 1); mine.push(name); } fn(free ? {} : null); } }, close: () => mine.forEach((n) => held.delete(n)) }; } }; };

test('a reload, and the invite link opened again after closing the tab, give the same seat back', async () => {
  const B = browser(), one = B.open(), use = (t, room = 'ABC234') => claimSeat(room, { tab: t.tab, all: B.all, locks: t.locks }); const a = await use(one); assert.match(a, /^[0-9a-f]{32}$/); assert.equal(await use(one), a, 'reload');
  one.close(); const two = B.open(); assert.equal(await use(two), a, 'a new tab later'); const three = B.open(), c = await use(three); assert.notEqual(c, a, 'two open tabs are two players'); two.close(); three.close(); const again = [await use(B.open()), await use(B.open())]; assert.deepEqual(new Set(again), new Set([a, c]), 'both can come back');
  assert.ok(![a, c].includes(await use(B.open(), 'ZZZ999')), 'another room, another seat');
});

test('without storage or locks everyone still gets a seat', async () => {
  const none = { getItem() { throw new Error('private'); }, setItem() { throw new Error('private'); } }; assert.match(await claimSeat('ABC234', { tab: none, all: none, locks: undefined }), /^[0-9a-f]{32}$/); const all = box(); all.setItem('krgt.seats', '{"ABC234":5,"x":null}'); assert.match(await claimSeat('ABC234', { tab: box(), all, locks: undefined }), /^[0-9a-f]{32}$/);
});
