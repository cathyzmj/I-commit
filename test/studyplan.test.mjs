// Tests studyplan.js: sorting a course's Moodle items into your parts and weeks from one example week.
import assert from 'node:assert';
import S from '../studyplan.js';

let id = 0;
const item = (name, type = 'resource', file = '') => ({ id: ++id, name, type, files: file ? [{ name: file }] : [] });
const section = (no, name, items, week = null, weekFrom = 'name') => ({ id: 100 + no, no, name, week, weekFrom, summary: '', items });
const show = (sections, d, offset = 0) => {
  const out = {};
  for (const i of S.arrange(sections, { ...d, offset }).items) (out[`${i.lane}@${i.week}`] ||= []).push(i.name);
  return out;
};
const start = (week = 1, more = {}) => ({ plan: { ...S.defaultPlan(), week, ...more }, lanes: {} });
const find = (sections, name) => sections.flatMap((s) => s.items).find((i) => i.name === name).id;
const per = (d, p) => d.plan.parts.find((x) => x.id === p).per;

// --- a course grouped by type: nine lectures, three problem sets
const byType = [
  section(1, 'Lectures', Array.from({ length: 9 }, (_, k) => item(`Lecture ${k + 1}`)), 1, 'order'),
  section(2, 'Problem sets', Array.from({ length: 3 }, (_, k) => item(`Problem set ${k + 1}`)), 2, 'order')];
let d = S.setPer(byType, start(), 0, 'lecture', 3);
let r = show(byType, d);
assert.deepEqual([r['lecture@1'], r['lecture@3']], [['Lecture 1', 'Lecture 2', 'Lecture 3'], ['Lecture 7', 'Lecture 8', 'Lecture 9']], '3 a week');
assert.deepEqual(r['practice@2'], ['Problem set 2']);

// dragging lectures 2 and 3 into week 1 says the same thing
d = S.place(byType, start(), 0, find(byType, 'Lecture 2'), 'lecture');
d = S.place(byType, d, 0, find(byType, 'Lecture 3'), 'lecture');
assert.equal(per(d, 'lecture'), 3);
assert.deepEqual(show(byType, d)['lecture@2'], ['Lecture 4', 'Lecture 5', 'Lecture 6']);
// taking one out makes it two a week, and it moves on to week 2
d = S.place(byType, d, 0, find(byType, 'Lecture 3'), 'other');
assert.equal(per(d, 'lecture'), 2);
assert.deepEqual(show(byType, d)['lecture@2'], ['Lecture 3', 'Lecture 4']);
// a gap is filled by the item you dragged, not by moving everything
d = S.place(byType, S.setPer(byType, start(), 0, 'lecture', 2), 0, find(byType, 'Lecture 7'), 'lecture');
assert(show(byType, d)['lecture@1'].includes('Lecture 7'));

// problem sets that start in week 2: the example moves all of them
d = S.place(byType, start(2, {}), 0, find(byType, 'Problem set 1'), 'practice');
d = S.setPer(byType, d, 0, 'practice', 1);
r = show(byType, d);
assert.deepEqual([r['practice@2'], r['practice@4']], [['Problem set 1'], ['Problem set 3']]);
// the example week can be a later one
d = S.setPer(byType, start(2), 0, 'lecture', 3);
assert.deepEqual(show(byType, d)['lecture@2'], ['Lecture 4', 'Lecture 5', 'Lecture 6']);
// a course that starts in term week 3
assert.deepEqual(show(byType, S.setPer(byType, start(3), 2, 'lecture', 3), 2)['lecture@3'], ['Lecture 1', 'Lecture 2', 'Lecture 3']);

// --- no classes in week 6: counting jumps over it
const long = [section(1, 'Lectures', Array.from({ length: 24 }, (_, k) => item(`Lecture ${k + 1}`)), 1, 'order'),
  section(2, 'Problem sets', Array.from({ length: 8 }, (_, k) => item(`Problem set ${k + 1}`)), 2, 'order'), section(3, 'Notes', [item('Week 6 notes')], 3, 'order')];
d = S.setPer(long, start(1, { skip: [6] }), 0, 'lecture', 3);
r = show(long, d);
assert.deepEqual([r['lecture@5'][0], r['lecture@6'], r['lecture@7'][0]], ['Lecture 13', undefined, 'Lecture 16']);
assert.deepEqual([r['practice@5'], r['practice@6'], r['practice@7']], [['Problem set 5'], undefined, ['Problem set 6']], 'also where the week comes from the title’s number');
assert.deepEqual(r['other@6'], ['Week 6 notes'], 'what Moodle itself puts in week 6 stays');
// an example week after the break counts back over it, and skip weeks are term weeks
d = S.setPer(long, start(7, { skip: [6] }), 0, 'lecture', 3);
d = S.place(long, d, 0, find(long, 'Lecture 19'), 'lecture');
assert.equal(show(long, d)['lecture@6'], undefined);
assert.deepEqual(show(long, S.setPer(long, start(1, { skip: [6] }), 2, 'lecture', 3), 2)['lecture@7'][0], 'Lecture 10');
assert.deepEqual(S.cleanSkip('11, 6 6, 0, 99, x'), [6, 11]);

// --- your own parts: look-alikes in other weeks follow the example
const weekly = [1, 2, 3].map((w) => section(w, `Week ${w}: Topic`, [item(`Lecture ${w * 2 - 1} slides`), item(`Lecture ${w * 2} slides`), item(`Seminar ${w} sheet`), item(`Chapter ${w}`), item(`Handout ${'abc'[w - 1]}`, 'page')], w));
d = start();
d.plan.parts.push(S.makePart('sem', 'Seminars'));
assert.deepEqual(show(weekly, d)['sem@2'], ['Seminar 2 sheet'], 'the part’s name is enough');
d = S.place(weekly, d, 0, find(weekly, 'Handout a'), 'sem');
assert.deepEqual(show(weekly, d)['sem@3'], ['Seminar 3 sheet', 'Handout c'], 'the same kind of item in other weeks follows');
// where Moodle names the week, a count never moves things out of it
assert.deepEqual(show(weekly, S.setPer(weekly, d, 0, 'lecture', 3))['lecture@3'], ['Lecture 5 slides', 'Lecture 6 slides']);
// taking one out of such a week leaves it out of your parts
d = S.place(weekly, d, 0, find(weekly, 'Chapter 1'), 'other');
assert.deepEqual(show(weekly, d)['other@2'], ['Chapter 2']);
// an item brought in from another week stays where you put it, alone
d = S.place(weekly, start(), 0, find(weekly, 'Chapter 3'), 'reading');
r = show(weekly, d);
assert.deepEqual([r['reading@1'], r['reading@2'], r['reading@3']], [['Chapter 1', 'Chapter 3'], ['Chapter 2'], undefined]);

// --- sections called "Lecture 1", "Lecture 2"…, three a week: their other items come along
const byLecture = Array.from({ length: 6 }, (_, k) => section(k + 1, `Lecture ${k + 1}: Topic`, [item(`Lecture ${k + 1} slides`), item(`Exercise sheet ${'abcdef'[k]}`)], k + 1));
r = show(byLecture, S.setPer(byLecture, start(), 0, 'lecture', 3));
assert.equal(r['lecture@2'].length, 3); assert.equal(r['practice@2'].length, 3); assert(!r['practice@3']);

// --- removing a part, and an item-by-item choice
d = S.removePart(start(), 'reading');
assert.deepEqual(show(weekly, d)['other@1'], ['Seminar 1 sheet', 'Chapter 1', 'Handout a']);
assert.equal(S.removePart({ plan: { ...d.plan, parts: d.plan.parts.slice(0, 1) }, lanes: {} }, 'lecture').plan.parts.length, 1, 'one part always stays');
assert(show(weekly, { ...start(), lanes: { [find(weekly, 'Chapter 2')]: 'practice' } })['practice@2'].includes('Chapter 2'));

// --- what comes back from the database is checked
assert.equal(S.cleanPlan(null), null); assert.equal(S.cleanPlan({ parts: [] }), null); assert.equal(S.cleanPlan({ parts: [{ id: '<b>' }, { id: 'other' }] }), null);
const back = S.cleanPlan(JSON.parse(JSON.stringify({ week: 2, parts: [{ id: 'a', name: ' X ', per: 99 }, { id: 'a' }], ex: { 1: 'a', 2: 'gone' }, weeks: { 3: '4', 5: 'x' } })));
assert.deepEqual([back.parts.length, back.parts[0].name, back.parts[0].per, back.ex, back.weeks], [1, 'X', S.MAX_PER, { 1: 'a' }, { 3: 4 }]);
console.log('ALL STUDY PLAN TESTS PASSED');
