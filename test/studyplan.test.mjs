// Tests studyplan.js: one example week, placed item by item, and the other weeks worked out from it.
// The courses here copy how real Moodle pages are laid out (titles only).
import assert from 'node:assert';
import S from '../studyplan.js';

let id = 0;
const item = (name, type = 'resource') => ({ id: ++id, name, type, files: [] });
const section = (no, name, names, week = null, weekFrom = 'name', summary = '') => ({ id: 100 + no, no, name, week, weekFrom, summary, items: names.map((n) => (Array.isArray(n) ? item(...n) : item(n))) });
const start = (week = 1, more = {}) => ({ plan: { ...S.defaultPlan(), week, ...more }, lanes: {} });
const all = (secs) => secs.flatMap((s) => s.items);
const put = (secs, d, map) => { for (const [part, names] of Object.entries(map)) for (const n of names) d = S.place(d, all(secs).find((i) => i.name === n).id, part); return d; };
const show = (secs, d) => { const out = {}; for (const i of S.arrange(secs, d).items) (out[`${i.lane}@${i.week}`] ||= []).push(i.name); return out; };
const one = (secs, d, name) => S.arrange(secs, d).items.find((i) => i.name === name);

// --- a numbered section per week, slides named after the week's topic
const topics = ['The Market System', 'General Competitive Equilibrium', 'Social Welfare', 'Markets and Inequality', 'Moral Hazard'];
const papers = ['Roth (2007) - Repugnance as a Constraint on Markets', null, 'Backhouse et al (2020) - Revisiting the history of welfare economics', 'Starmans et al (2017) - Why people prefer unequal societies', 'Lazear (2018)'];
const micro = [section(0, 'Assessment', ['ST2023 Exam', 'ST2024 Exam']), section(20, 'Online Interactive Sessions', [['Interactive Session 1', 'folder'], 'Interactive Seession 2 - Quantitative Reading Workshop', ['Interactive Session 3', 'folder']]),
  ...topics.map((t, k) => { const n = k + 1, slides = k ? `${n}. ${t}` : '1. Course Welcome; The Market System';
    return section(n, `${n}. ${t}`, [slides, `${slides} - Handout format`, `${slides} - Notes format`, `Problem Set ${n}`, [`Problem Set ${n} - Submission Portal`, 'lti'], `Problem Set ${n} - Guideline Answers`, ...(papers[k] ? [papers[k]] : []), ...(n === 4 ? ['Gini Coefficient proof'] : [])], n); })];
let d = put(micro, start(), { lecture: ['1. Course Welcome; The Market System'] });
assert.deepEqual(show(micro, d)['lecture@1'], ['1. Course Welcome; The Market System'], 'dragging one item moves only that item');
assert.deepEqual(Object.keys(d.plan.ex).length, 1);
d = put(micro, d, { practice: ['Problem Set 1', 'Problem Set 1 - Guideline Answers'], reading: [papers[0]] });
let r = show(micro, d);
for (const n of [2, 3, 4, 5]) {
  assert.deepEqual(r[`lecture@${n}`], [`${n}. ${topics[n - 1]}`], 'only the plain slides: the handout and notes versions were left out');
  assert.deepEqual(r[`practice@${n}`], [`Problem Set ${n}`, `Problem Set ${n} - Guideline Answers`], 'and so was the portal');
  assert.deepEqual(r[`reading@${n}`], papers[n - 1] ? [papers[n - 1]] : undefined);
}
assert(one(micro, d, 'Gini Coefficient proof').unsure, 'like nothing in the example: said so, not guessed');
assert(one(micro, d, '3. Social Welfare - Notes format').leftOut);
// a different choice gives a different pattern
assert.deepEqual(show(micro, put(micro, start(), { lecture: ['1. Course Welcome; The Market System - Notes format'] }))['lecture@3'], ['3. Social Welfare - Notes format']);
// week 2 as the example, no classes in week 3
d = put(micro, start(2, { skip: [3] }), { lecture: ['2. General Competitive Equilibrium'] });
r = show(micro, d);
assert.deepEqual([r['lecture@1'], r['lecture@3'], r['lecture@4']], [['1. Course Welcome; The Market System'], undefined, ['3. Social Welfare']]);
// a numbered series outside the weeks, with one odd title
d = put(micro, start(), { lecture: ['Interactive Session 1'] });
assert.deepEqual(show(micro, d)['lecture@2'], ['Interactive Seession 2 - Quantitative Reading Workshop']);

// --- grouped by type, three lectures a week
const metrics = [section(1, 'Stata Workshops', [['Datasets', 'folder'], ...[1, 2, 3, 4, 5].map((n) => [`Stata Workshop ${n}${n > 1 ? ' -' : ' '}Ellen`, 'folder'])], 1, 'order', 'Stata Workshops will be on Friday in weeks 1, 2, 4, 6, and 9 .'),
  section(2, 'Problem Set Submission Portals', [...Array.from({ length: 10 }, (_, k) => [`Problem Set ${k + 1} Submission Portal`, 'lti']), ['Problem Set 9', 'assign']], 2, 'order'),
  section(3, 'Lectures', [['Lecture Recordings 2026', 'lti'], ...Array.from({ length: 28 }, (_, k) => `EC2C3 AT Lecture ${k + 1} 2026`), 'EC2C3 AT Revision Lecture 1', 'EC2C3 AT Revision Lecture 2', 'in lecture Dec 9'], 3, 'order'),
  section(4, 'Class Materials', [['Problem Sets', 'folder'], ...Array.from({ length: 10 }, (_, k) => [`Problem Set ${k + 1} Solutions`, 'folder'])], 4, 'order')];
const lec = (...n) => n.map((x) => `EC2C3 AT Lecture ${x} 2026`);
d = put(metrics, start(1, { skip: [6] }), { lecture: lec(1, 2, 3), practice: ['Problem Set 1 Solutions', 'Stata Workshop 1 Ellen'] });
r = show(metrics, d);
assert.deepEqual([r['lecture@1'], r['lecture@2'], r['lecture@6'], r['lecture@7'], r['lecture@11']], [lec(1, 2, 3), lec(4, 5, 6), undefined, lec(16, 17, 18), lec(28)]);
assert.equal(one(metrics, d, 'EC2C3 AT Revision Lecture 1').week, null, 'a revision lecture isn’t lecture 1');
assert.deepEqual(r['practice@4'], ['Stata Workshop 3 -Ellen', 'Problem Set 4 Solutions'], 'workshops follow the weeks Moodle lists');
assert(!Object.keys(r).some((k) => !/^other/.test(k) && r[k].some((n) => /Portal/.test(n))), 'nothing from a series you didn’t place');
assert.equal(S.arrange(metrics, d).series.lecture, 3);
// one lecture placed, "3 a week" chosen
d = put(metrics, start(), { lecture: lec(1) }); d.plan.parts.find((p) => p.id === 'lecture').per = 3;
assert.deepEqual([show(metrics, d)['lecture@1'], show(metrics, d)['lecture@2']], [lec(1, 2, 3), lec(4, 5, 6)]);
// the solutions come a week later
assert.deepEqual(show(metrics, put(metrics, start(2), { practice: ['Problem Set 1 Solutions'] }))['practice@5'], ['Problem Set 4 Solutions']);

// --- the title says the week, in many ways
const theory = [section(1, 'Lecture Materials and Videos', ['GV100 Lecture Schedule for 2026-27', ['Lecture Slides 26/27', 'folder'], 'Lecture Slides -- week 1 Plato', 'Lecture slides week 2 Plato', 'Lecture Slides week 3 - Aristotle', 'Lectures Slides week 4', 'Lecture Slides - Machiavelli, week 5', 'Lecture slides week 7 -- Hobbes', 'lecture slides week 8 -- Hobbes II', 'Lecture Slides Locke II -- week 10', 'GV100 Rousseau 1 Lecture Slides'], 1, 'order'),
  section(2, 'General Study Resources', ['Arendt Lecture Slides'], 2, 'order')];
r = show(theory, put(theory, start(1, { skip: [6] }), { lecture: ['Lecture Slides -- week 1 Plato'] }));
assert.deepEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => (r[`lecture@${n}`] || []).length), [1, 1, 1, 1, 0, 1, 1, 0, 1, 1]);
assert.deepEqual(r['lecture@11'], ['GV100 Rousseau 1 Lecture Slides'], 'one that doesn’t say follows the one before');
assert.deepEqual(r['other@null'], ['GV100 Lecture Schedule for 2026-27', 'Lecture Slides 26/27', 'Arendt Lecture Slides']);

// --- a section per lecture
const logic = Array.from({ length: 9 }, (_, k) => { const n = k + 1; return section(n, `Lecture ${n} (CSL: topic ${'abcdefghi'[k]})`, [`PH111 Lecture ${n} ${n % 2 ? 'Slides' : 'slides'}`, [`Lecture ${n} (Video)`, 'lti'], [`Quiz ${n}`, 'quiz'], `Worksheet ${n}`, `Solutions to Worksheet ${n}`, [n < 6 ? 'Optional background reading' : 'Background reading', 'page']], n); });
d = start(); d.plan.parts.push(S.makePart('quiz', 'Quizzes'));
d = put(logic, d, { lecture: ['PH111 Lecture 1 Slides'], practice: ['Worksheet 1'], quiz: ['Quiz 1'], reading: ['Optional background reading'] });
r = show(logic, d);
assert.deepEqual([r['lecture@8'], r['practice@8'], r['quiz@8'], r['reading@8'], r['other@8']], [['PH111 Lecture 8 slides'], ['Worksheet 8'], ['Quiz 8'], ['Background reading'], ['Lecture 8 (Video)', 'Solutions to Worksheet 8']]);
// three of those sections in one week
r = show(logic, put(logic, start(), { lecture: [1, 2, 3].map((n) => `PH111 Lecture ${n} ${n % 2 ? 'Slides' : 'slides'}`) }));
assert.equal(r['lecture@2'].length, 3); assert.equal(r['lecture@3'].length, 3); assert(!r['lecture@4']);

// --- correcting one item, taking one out, removing a part
const gini = all(micro).find((i) => i.name === 'Gini Coefficient proof').id;
d = S.correct(put(micro, start(), { lecture: ['1. Course Welcome; The Market System'] }), gini, 'reading', 5);
assert.deepEqual(show(micro, d)['reading@5'], ['Gini Coefficient proof']);
assert(one(micro, S.correct(d, gini, '', 0), 'Gini Coefficient proof').unsure);
assert.equal(S.hasExample(S.place(d, Number(Object.keys(d.plan.ex)[0]), S.OTHER).plan), false);
assert.equal(S.hasExample(S.removePart(d, 'lecture').plan), false);

// --- no example: automatic
r = show(metrics, start());
assert.deepEqual([r['lecture@2'], r['practice@4'].includes('Problem Set 4 Solutions')], [lec(4, 5, 6), true]);
assert.deepEqual(show(micro, start())['reading@5'], undefined);

// --- what comes back from the database is checked
assert.equal(S.cleanPlan(null), null); assert.equal(S.cleanPlan({ parts: [] }), null); assert.equal(S.cleanPlan({ parts: [{ id: '<b>' }, { id: 'other' }] }), null);
const raw = { v: 2, week: 2, parts: [{ id: 'a', name: ' X ', per: 99 }, { id: 'a' }], ex: { 1: 'a', 2: 'gone' }, weeks: { 3: '4', 5: 'x' }, skip: '11, 6 6, 0, 99' };
const back = S.cleanPlan(raw);
assert.deepEqual([back.parts.length, back.parts[0].name, back.parts[0].per, back.ex, back.weeks, back.skip], [1, 'X', S.MAX_PER, { 1: 'a' }, { 3: 4 }, [6, 11]]);
assert.deepEqual(S.cleanPlan({ ...raw, v: undefined }).ex, {}, 'a plan from the first version keeps its parts only');
console.log('ALL STUDY PLAN TESTS PASSED');
