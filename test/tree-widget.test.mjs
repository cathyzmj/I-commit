// Tests what the iPhone's Grow a tree widget is told: nothing until the tree has loaded, then its day, state and streak.
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert';
const s = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const cut = (a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, `${a} not found`); return s.slice(i, j); };
const TODAY = '2026-12-20', plus = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const ctx = { todayISO: () => TODAY, addDaysISO: plus, rngFrom: () => () => 0.5, buddyKnown: false, buddyView: null, sbUser: null };
vm.createContext(ctx);
vm.runInContext(cut('const TREE_EPOCH', 'async function loadPactTasks') + cut('function pactStreak', 'async function shareText') + cut('function treeSnapshot', '// What the widget\'s picture'), ctx);
const days = (...ago) => Object.fromEntries(ago.map((n) => [plus(TODAY, -n), { d: 1 }]));
const snap = (mine, theirs) => {
  ctx.buddyView = { id: 'p', name: 'Ours', members: [{ me: true, name: 'A', joined: '2026-11-01', days: days(...mine) }, { name: 'B', joined: '2026-11-01', days: days(...theirs) }] };
  return JSON.parse(JSON.stringify(ctx.treeSnapshot()));
};
assert.equal(ctx.treeSnapshot(), undefined, 'not loaded: the widget keeps what it has');
ctx.buddyKnown = true; assert.equal(ctx.treeSnapshot(), null, 'signed out: cleared');
ctx.sbUser = { id: 'a' };
let t = snap([0, 1, 2, 3], [1, 2, 3]);
assert.deepEqual([t.state, t.good, t.of, t.streak, t.goodToday, t.me, t.others], ['growing', 3, 7, 3, false, true, [{ n: 'B', done: false }]]);
assert.equal(t.fruit, '', 'the fruit stays a mystery');
t = snap([3, 4, 5], [3, 4, 5]); assert.deepEqual([t.state, t.good, t.left, t.streak], ['wilted', 3, 1, 0]);
t = snap([0, 1, 2, 3, 4, 5, 6], [0, 1, 2, 3, 4, 5, 6]); assert.deepEqual([t.state, t.good, t.streak, !!t.fruit], ['fruit', 7, 7, true]);
t = snap([], []); assert.deepEqual([t.state, t.good, t.streak], ['seed', 0, 0]);
console.log('ALL TREE WIDGET TESTS PASSED');
