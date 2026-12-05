// Tests the jigsaw: nothing passes to the next account on signing out, nothing unsaved is lost, and cancelled ticks give pieces back.
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert';
const s = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const cut = (a, b) => s.slice(s.indexOf(a), s.indexOf(b));
const code = cut('function puzFresh()', '// ---- what you\'ve earned') + cut('const puzSum =', 'function puzEarned()');
const store = {}, cloud = {}; let offline = false;
const ctx = { assert, setTimeout, clearTimeout, console, todayISO: () => '2026-12-03', puzShown: () => false,
  localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } } };
let user = null;
ctx.sb = { from: () => ({ select: () => ({ maybeSingle: async () => ({ data: cloud[user] ? { state: JSON.parse(cloud[user]) } : null, error: offline ? { message: 'offline' } : null }) }),
  upsert: async (r) => { if (offline) return { error: { message: 'offline' } }; cloud[r.user_id] = JSON.stringify(r.state); return { error: null }; } }) };
ctx.as = (u) => { user = u; ctx.sbUser = u ? { id: u, email: `${u}@x.com` } : null; };
ctx.net = (v) => { offline = !v; }; ctx.cloud = cloud; ctx.store = store;
vm.createContext(ctx);
await vm.runInContext(code + `(async () => {
  const won = () => ({ id: 'w', n: 'p' });
  as('a'); await puzLoadCloud(); puz.archive.push(won()); puzSave();
  await puzLeave('a@x.com', false); as(null);
  assert.equal(JSON.parse(cloud.a).archive.length, 1, 'pending save flushed');
  assert.equal(puz.archive.length, 0); assert.ok(!store.puzzles3); assert.equal(store.puzzlesAway || '{}', '{}');
  as('b'); await puzLoadCloud(); assert.equal(puz.archive.length, 0, 'b inherits nothing');
  await puzLeave('b@x.com', false); as(null);
  as('a'); await puzLoadCloud(); assert.equal(puz.archive.length, 1, 'a gets own back');
  net(false); puz.archive.push(won()); puzSave(); await puzLeave('a@x.com', false); net(true);
  assert.equal(JSON.parse(store.puzzlesAway)['a@x.com'].archive.length, 2, 'unsaved copy set aside');
  as('b'); await puzLoadCloud(); assert.equal(puz.archive.length, 0);
  await puzLeave('b@x.com', false);
  as('a'); await puzLoadCloud(); assert.equal(puz.archive.length, 2); assert.equal(JSON.parse(cloud.a).archive.length, 2, 'restored and uploaded');
  await puzLeave('a@x.com', true); assert.equal(store.puzzlesAway || '{}', '{}'); assert.ok(!store.puzzles3);
  as('a'); puzSave(); await new Promise((r) => setTimeout(r, 20)); assert.equal(JSON.parse(cloud.a).archive.length, 2, 'fresh copy never overwrites cloud');
  // the cloud copy never loaded, or the table is missing: kept for its owner
  await puzLeave('a@x.com', false); as('c'); net(false); await puzLoadCloud(); puz.archive.push(won()); puzSave(); await puzLeave('c@x.com', false); net(true);
  assert.equal(JSON.parse(store.puzzlesAway)['c@x.com'].archive.length, 1, 'never loaded: kept');
  await puzLoadCloud(); assert.equal(JSON.parse(cloud.c).archive.length, 1);
  puzCloudOff = true; puz.archive.push(won()); puzSave(); await puzLeave('c@x.com', false);
  assert.equal(JSON.parse(store.puzzlesAway)['c@x.com'].archive.length, 2, 'no table: kept');
  // pieces only this device had are still saved when the cloud copy is the newer one
  as('a'); puz.got = { 'o:here': 5 }; await puzLoadCloud(); await puzLeave('a@x.com', false);
  assert.equal(JSON.parse(cloud.a).got['o:here'], 5);
  console.log('ALL JIGSAW ACCOUNT TESTS PASSED');
})()`, ctx);

// Cancelling a tick takes its pieces back; deleting the thing doesn't.
const iso = (d) => d.toISOString().slice(0, 10), plus = (day, n) => iso(new Date(Date.parse(day) + n * 864e5));
const WK = '2026-11-30';
const ticks = { console, setTimeout, clearTimeout, assert, WK, todayISO: () => '2026-12-03', pad: (n) => String(n).padStart(2, '0'), isoDate: iso, addDaysISO: plus,
  dayDate: (wk, i) => new Date(plus(wk, i)), weekOf: () => WK, itemsOf: (w, f) => Object.entries(w.items).filter(([, it]) => it.freq === f),
  dayDone: (it, i) => it.ticks[i], periodDone: (it) => it.done, periodicOn: () => null, projById: (id) => ticks.projects.find((p) => p.id === id),
  noTime: () => true, projects: [], sbUser: null, sb: null, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } };
vm.createContext(ticks);
vm.runInContext(cut('const PUZ_COLS', '// ---- the topics') + cut('function puzFresh()', 'const puzShown =') + `
  const day = () => ({ freq: 'daily', ticks: [false, false, false, false, false, false, false] });
  var state = { weeks: { [WK]: { items: { r: day(), o: { freq: 'once', done: false }, k: { freq: 'weekly', done: false } } } }, commitments: [] };
  const it = state.weeks[WK].items, have = () => puzEarned(), look = () => { puzTakeBack(); puzSettle(); };
  puz.start = WK; look();
  it.r.ticks[3] = true; it.o.done = true; it.k.done = true; look(); assert.equal(have(), 25);
  it.r.ticks[3] = false; look(); assert.equal(have(), 15, 'untick a routine');
  it.o.done = false; it.k.done = false; look(); assert.equal(have(), 0, 'untick a task and a weekly');
  it.r.ticks[3] = true; look(); assert.equal(have(), 10, 'tick again');
  delete it.r; look(); assert.equal(have(), 10, 'deleted: stays');
  projects.push({ id: 'z', done_on: '2026-12-03' }); look(); assert.equal(have(), 40);
  projects[0].done_on = null; look(); assert.equal(have(), 10, 'project reopened');
  // placed pieces come off the board
  puzNext = null; puz.cur = { placed: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }; puz.bank = 0;
  it.k.done = true; look(); it.k.done = false; look();
  assert.equal(puz.cur.placed.join(), '1,2,3,4,5,6,7,8,9,10');
  // pieces already in a finished jigsaw are owed, not written off, and earning them again pays it
  puz = puzFresh(); puz.start = WK; puz.got = {}; puz.bank = 40; it.k.done = true; look();
  puz.archive.push({}); puz.cur = { placed: [] }; it.k.done = false; look(); look();
  assert.equal(have(), 40); assert.equal(puz.owed, 10); assert.equal(puz.bank, 40);
  it.k.done = true; look(); assert.equal(have(), 50); assert.equal(puz.owed, 0);
`, ticks);
console.log('ALL JIGSAW UNTICK TESTS PASSED');
