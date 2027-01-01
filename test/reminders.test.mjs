// Tests what the iPhone and Mac apps are asked to remind you about, and when a phone's push address is saved for nudges.
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert';
const s = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const cut = (a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, `${a} not found`); return s.slice(i, j); };
const calls = [], store = {};
const ctx = {
  addDaysISO: (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10), parseISO: (d) => new Date(d), fmtDay: (d) => d.toISOString().slice(0, 10),
  REMINDER_MAX: 60, todayISO: () => '2026-12-20', notifyAllowed: null, sbUser: { id: 'u' }, sb: { rpc: async (fn) => { calls.push(fn); return {}; } },
  window: { __pushToken: { token: 'ab', env: 'production' } },
  localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
};
vm.createContext(ctx);
vm.runInContext(cut('function reminderList', "let sentReminders = ''") + cut('let pushDevice =', '// Asks the server to notify'), ctx);

const D = '2026-12-20', now = new Date(`${D}T08:00:00`).getTime();
const p = { timed: true, lead: 10, deadlines: true, deadlineTime: '09:00', routines: true, nudgeTime: '20:00', summary: false, summaryTime: '07:30' };
const evening = (tasks, routines = [], prefs = p) => ctx.reminderList({ timed: [], deadlines: [], days: [{ date: D, tasks, routines, schedule: [], meetings: [], apps: [] }] }, prefs, now)[0];
let e = evening([{ t: 'Essay' }, { t: 'Paid', done: true }], [{ t: 'Read' }, { t: 'Gym', done: true }]);
assert.deepEqual([e.title, e.body, e.at], ['2 things still to tick', 'Essay, Read', new Date(`${D}T20:00:00`).getTime()]);
assert.equal(evening([{ t: 'Essay' }]).title, '1 task still to tick');
assert.equal(evening([], [{ t: 'Read' }, { t: 'Gym' }]).title, '2 routines still to tick');
assert.equal(evening([{ t: 'Call', time: '21:00' }]), undefined, 'not late yet');
assert.equal(evening([{ t: 'Call', time: '15:00' }]).body, 'Call');
assert.equal(evening([{ t: 'Paid', done: true }]), undefined, 'all done: quiet');
assert.equal(evening([{ t: 'Essay' }], [], { ...p, routines: false }), undefined, 'switched off');

const save = async (allowed) => { ctx.notifyAllowed = allowed; calls.length = 0; await ctx.savePushDevice(); return calls.join(); };
assert.equal(await save(null), '', 'not answered: no address saved');
assert.equal(await save(true), 'push_register');
assert.equal(await save(true), '', 'once a day');
assert.equal(await save(false), 'push_unregister', 'switched off: the address goes');
assert.equal(await save(false), '');
assert.equal(await save(true), 'push_register', 'allowed again');
console.log('ALL REMINDER TESTS PASSED');
