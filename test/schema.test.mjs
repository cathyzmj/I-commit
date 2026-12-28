// Tests supabase/schema.sql in an in-memory Postgres (PGlite) with the small parts of Supabase it
// relies on (auth.users, auth.uid(), auth.jwt(), the anon/authenticated roles): who can see and
// change what, the invite flow, ticks, and shared calendars.
import assert from 'node:assert';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  create publication supabase_realtime;
  grant usage on schema public, auth to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`);
await db.exec(fs.readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
await db.exec(fs.readFileSync(new URL('../supabase/calendar-sharing.sql', import.meta.url), 'utf8'));
await db.exec(fs.readFileSync(new URL('../supabase/projects.sql', import.meta.url), 'utf8'));
await db.exec(fs.readFileSync(new URL('../supabase/projects.sql', import.meta.url), 'utf8')); // safe to run again
await db.exec(fs.readFileSync(new URL('../supabase/academics.sql', import.meta.url), 'utf8'));
await db.exec(fs.readFileSync(new URL('../supabase/focus-puzzle.sql', import.meta.url), 'utf8'));
await db.exec(fs.readFileSync(new URL('../supabase/tree.sql', import.meta.url), 'utf8'));

const ids = { cathy: '00000000-0000-0000-0000-00000000000c', han: '00000000-0000-0000-0000-00000000000a', eve: '00000000-0000-0000-0000-00000000000e' };
const emails = { cathy: 'Cathy@Gmail.com', han: 'han@gmail.com', eve: 'eve@gmail.com' };
for (const [who, id] of Object.entries(ids)) {
  await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [id, emails[who], JSON.stringify({ full_name: who[0].toUpperCase() + who.slice(1) })]);
}
// Runs SQL as a signed-in person (or as a signed-out visitor), like requests through Supabase's API.
async function as(who, sql, params = []) {
  await db.exec('reset role');
  const claims = who ? JSON.stringify({ sub: ids[who], email: emails[who].toLowerCase(), role: 'authenticated' }) : '{}';
  await db.query("select set_config('request.jwt.claims', $1, false)", [claims]);
  await db.exec(`set role ${who ? 'authenticated' : 'anon'}`);
  try { return (await db.query(sql, params)).rows; } finally { await db.exec('reset role'); }
}
const fails = async (who, sql, params, re) => {
  let err = null;
  try { await as(who, sql, params); } catch (e) { err = e; }
  assert(err, `expected ${who} to be refused: ${sql}`);
  if (re) assert.match(err.message, re);
};

// --- sign-up makes a profile (email lower-cased, name from Google)
assert.deepEqual((await as('cathy', 'select email, name, share_calendar from profiles')), [{ email: 'cathy@gmail.com', name: 'Cathy', share_calendar: 'off' }]);
assert.equal((await as('han', 'select * from profiles')).length, 1, 'strangers only see themselves');

// --- Cathy starts a pact and invites Han by Gmail
const [{ create_pact: pact }] = await as('cathy', "select create_pact('Daily online test')");
await as('cathy', 'insert into pact_invites (pact_id, email) values ($1, $2)', [pact, 'han@gmail.com']);
await fails('eve', 'insert into pact_invites (pact_id, email) values ($1, $2)', [pact, 'eve2@gmail.com'], /row-level security/);

// --- Han sees the invite (and who sent it); Eve sees nothing
const hanInv = await as('han', 'select * from my_invites()');
assert.equal(hanInv.length, 1);
assert.deepEqual(hanInv[0].from_names, ['Cathy']);
assert.equal((await as('han', 'select * from pacts')).length, 1, 'invited people can see the pact');
assert.equal((await as('han', 'select * from pact_members')).length, 0, 'but not its members yet');
assert.deepEqual((await as('han', 'select name from profiles order by name')).map((r) => r.name), ['Cathy', 'Han'], 'and the inviter\'s name');
assert.equal((await as('eve', 'select * from my_invites()')).length, 0);
assert.equal((await as('eve', 'select * from pacts')).length, 0);
await fails('eve', 'select accept_invite($1)', [pact], /taken back/);

// --- Han accepts
await as('han', 'select accept_invite($1)', [pact]);
assert.equal((await as('han', 'select * from pact_members')).length, 2);
assert.equal((await as('cathy', 'select * from pact_invites')).length, 0, 'the invite is used up');

// --- ticks: your own only; members see each other's
await as('han', "insert into pact_days (pact_id, day, note) values ($1, '2026-10-18', 'SHL 14/18')", [pact]);
await fails('han', "insert into pact_days (pact_id, user_id, day) values ($1, $2, '2026-10-18')", [pact, ids.cathy], /row-level security/);
assert.equal((await as('cathy', 'select * from pact_days')).length, 1, 'Cathy sees Han\'s tick');
assert.equal((await as('eve', 'select * from pact_days')).length, 0);
await as('cathy', "delete from pact_days where user_id = $1", [ids.han]);
assert.equal((await as('han', 'select * from pact_days')).length, 1, 'nobody can untick someone else');

// --- shared calendars
await as('cathy', "insert into events (id, day, starts, ends, title) values ('e1', '2026-10-20', '10:00', '12:00', 'Microeconomics lecture')");
await fails('han', "insert into events (user_id, id, day) values ($1, 'x', '2026-10-20')", [ids.cathy], /row-level security/);
assert.equal((await as('han', 'select * from events')).length, 0, 'events are private by default');
assert.equal((await as('han', "select * from buddy_events('2026-10-19', '2026-10-25')")).length, 0, 'sharing is off');
await as('cathy', "update profiles set share_calendar = 'busy' where id = $1", [ids.cathy]);
let seen = await as('han', "select name, title, starts from buddy_events('2026-10-19', '2026-10-25')");
assert.deepEqual(seen.map((r) => [r.name, r.title, r.starts]), [['Cathy', '', '10:00:00']], 'busy hides the name');
await as('cathy', "update profiles set share_calendar = 'names' where id = $1", [ids.cathy]);
seen = await as('han', "select title from buddy_events('2026-10-19', '2026-10-25')");
assert.equal(seen[0].title, 'Microeconomics lecture');
assert.equal((await as('eve', "select * from buddy_events('2026-10-19', '2026-10-25')")).length, 0, 'not shared outside the pact');
await as('han', "update profiles set share_calendar = 'off' where id = $1", [ids.cathy]);
assert.equal((await as('cathy', 'select share_calendar from profiles where id = $1', [ids.cathy]))[0].share_calendar, 'names', 'nobody changes someone else\'s profile');

// --- signed-out visitors get nothing
assert.equal((await as(null, 'select * from pacts')).length, 0);
await fails(null, 'select * from my_invites()', [], /permission denied/);

// --- leaving; the last one out deletes the pact
await as('han', 'select leave_pact($1)', [pact]);
assert.equal((await as('cathy', 'select * from pact_members')).length, 1);
assert.equal((await as('cathy', 'select * from pact_days')).length, 0, 'Han\'s ticks went with Han');
await as('cathy', 'select leave_pact($1)', [pact]);
assert.equal((await db.query('select count(*)::int as n from pacts')).rows[0].n, 0);
// --- sharing calendars with anyone (no pact needed)
await fails('cathy', "insert into calendar_links (to_email) values ('cathy@gmail.com')", [], /row-level security/); // not with yourself
await as('cathy', "insert into calendar_links (to_email) values ('han@gmail.com')");
let hanPeople = await as('han', 'select * from calendar_people()');
assert.equal(hanPeople.length, 1);
assert.deepEqual([hanPeople[0].name, hanPeople[0].incoming, hanPeople[0].accepted], ['Cathy', true, false], 'Han sees Cathy\'s invite');
assert.equal((await as('eve', 'select * from calendar_people()')).length, 0, 'Eve sees nothing');
await fails('eve', 'select accept_calendar_link($1)', [hanPeople[0].link_id], /taken back/);
assert.equal((await as('han', "select * from shared_events('2026-10-19', '2026-10-25')")).length, 0, 'nothing shared before accepting');
await as('han', 'select accept_calendar_link($1)', [hanPeople[0].link_id]);
const cathyPeople = await as('cathy', 'select * from calendar_people()');
assert.deepEqual([cathyPeople[0].name, cathyPeople[0].accepted, cathyPeople[0].incoming], ['Han', true, false]);
await as('han', "insert into events (id, day, starts, ends, title) values ('h1', '2026-10-21', '09:00', '10:00', 'Accounting')");
let s1 = await as('han', "select name, title from shared_events('2026-10-19', '2026-10-25')");
assert.deepEqual(s1.map((r) => [r.name, r.title]), [['Cathy', 'Microeconomics lecture']], 'Han sees Cathy\'s calendar with names');
let s2 = await as('cathy', "select name, title from shared_events('2026-10-19', '2026-10-25')");
assert.deepEqual(s2.map((r) => [r.name, r.title]), [['Han', 'Accounting']], 'and Cathy sees Han\'s ("ours")');
await as('cathy', "select set_calendar_level($1, 'busy')", [cathyPeople[0].link_id]);
s1 = await as('han', "select title, starts from shared_events('2026-10-19', '2026-10-25')");
assert.deepEqual(s1.map((r) => [r.title, r.starts]), [['', '10:00:00']], 'busy hides Cathy\'s names but keeps the times');
assert.equal((await as('cathy', "select title from shared_events('2026-10-19', '2026-10-25')"))[0].title, 'Accounting', 'Han\'s own level is unchanged');
await as('han', "update calendar_links set from_level = 'names'"); // no rule allows it, so nothing changes
assert.equal((await as('han', 'select their_level from calendar_people()'))[0].their_level, 'busy', 'Han can\'t change Cathy\'s level');
assert.equal((await as('eve', "select * from shared_events('2026-10-19', '2026-10-25')")).length, 0, 'Eve sees nobody\'s calendar');
await as('han', 'delete from calendar_links');
assert.equal((await as('cathy', "select * from shared_events('2026-10-19', '2026-10-25')")).length, 0, 'either side can stop sharing');
// --- Gallery projects: private to their owner
const [{ id: proj }] = await as('cathy', "insert into projects (name, start_date) values ('Castore consulting project', '2026-09-28') returning id");
await as('cathy', "insert into project_steps (project_id, title, week_from, week_to) values ($1, 'Step 1A', 2, 4)", [proj]);
await as('cathy', "insert into project_meetings (project_id, title, kind, week) values ($1, 'Final presentation', 'final', 8)", [proj]);
const [{ id: c1 }] = await as('cathy', "insert into project_cards (project_id, text) values ($1, 'Interview customers') returning id", [proj]);
const [{ id: c2 }] = await as('cathy', "insert into project_cards (project_id, text) values ($1, 'Map pricing') returning id", [proj]);
await as('cathy', 'insert into project_links (project_id, from_card, to_card) values ($1, $2, $3)', [proj, c1, c2]);
await as('cathy', "insert into project_refs (project_id, title, url) values ($1, 'Castore annual report', 'https://example.com/report.pdf')", [proj]);
await as('cathy', "insert into project_refs (project_id, url, kind) values ($1, 'https://drive.google.com/drive/folders/x', 'file')", [proj]);
await fails('cathy', "insert into project_refs (project_id, url, kind) values ($1, 'https://x.com', 'other')", [proj], /check/);
// running the setup again moves an old single Drive link into Files
await as('cathy', "update projects set drive_url = 'https://onedrive.live.com/old' where id = $1", [proj]);
await db.exec(fs.readFileSync(new URL('../supabase/projects.sql', import.meta.url), 'utf8'));
assert.deepEqual((await as('cathy', "select url from project_refs where kind = 'file' order by created_at")).map((r) => r.url),
  ['https://drive.google.com/drive/folders/x', 'https://onedrive.live.com/old']);
assert.equal((await as('cathy', 'select drive_url from projects'))[0].drive_url, '', 'and clears the old field');
assert.equal((await as('cathy', 'select * from project_cards')).length, 2);
for (const table of ['projects', 'project_steps', 'project_meetings', 'project_cards', 'project_links', 'project_refs']) {
  assert.equal((await as('han', `select * from ${table}`)).length, 0, `others can't see ${table}`);
}
await fails('han', "insert into project_steps (project_id, title, week_from, week_to) values ($1, 'x', 1, 1)", [proj], /row-level security/);
await fails('han', "insert into projects (owner, name, start_date) values ($1, 'x', '2026-10-05')", [ids.cathy], /row-level security/);
await as('han', "update project_cards set text = 'hacked'");
assert.equal((await as('cathy', "select text from project_cards where id = $1", [c1]))[0].text, 'Interview customers', 'nobody else can edit');
await fails('cathy', "insert into project_steps (project_id, title, week_from, week_to) values ($1, 'bad', 3, 2)", [proj], /check/);
await as('cathy', "update projects set color = '#ffde01', layout = 'months', logo = 'data:image/png;base64,iVBORw0KGgo=' where id = $1", [proj]);
assert.deepEqual(Object.values((await as('cathy', 'select color, layout from projects'))[0]), ['#ffde01', 'months'], 'any colour, monthly format');
await fails('cathy', "update projects set color = 'red; drop' where id = $1", [proj], /check/);
await fails('cathy', "update projects set logo = 'javascript:alert(1)' where id = $1", [proj], /check/);
await fails('cathy', "update projects set layout = 'years' where id = $1", [proj], /check/);
await as('cathy', "update projects set layout = 'none' where id = $1", [proj]); // ongoing, no timeline
await as('cathy', "update projects set starts_on = '2026-09-30', ends_on = '2026-11-20' where id = $1", [proj]);
await fails('cathy', "update projects set starts_on = '2026-12-01', ends_on = '2026-11-20' where id = $1", [proj], /check/);
await fails('han', "insert into project_refs (project_id, url) values ($1, 'https://x.com')", [proj], /row-level security/);
await as('cathy', 'delete from projects where id = $1', [proj]);
assert.equal((await db.query('select count(*)::int as n from project_cards')).rows[0].n, 0, 'deleting a project removes its board');
assert.equal((await db.query('select count(*)::int as n from project_refs')).rows[0].n, 0, 'and its references');
// --- Academics: private to you
await as('cathy', "insert into academic_progress (item_id, course_id) values (1001, 11)");
await as('cathy', "insert into academic_courses (course_id, notes_url) values (11, 'onenote:https://d.docs.live.net/abc/Microeconomics')");
await as('cathy', "update academic_courses set kind = 'qual', lanes = '{\"11042\": \"reading\"}' where course_id = 11");
await fails('cathy', "update academic_courses set kind = 'weird' where course_id = 11", [], /check/);
await as('cathy', "update academic_courses set week_offset = 2 where course_id = 11");
await as('cathy', "update academic_courses set lectures_per_week = 2 where course_id = 11");
await fails('cathy', "update academic_courses set lectures_per_week = 9 where course_id = 11", [], /check/);
await fails('cathy', "update academic_courses set week_offset = -1 where course_id = 11", [], /check/);
await fails('cathy', "update academic_courses set lanes = '[1]' where course_id = 11", [], /check/);
await db.exec(fs.readFileSync(new URL('../supabase/academics.sql', import.meta.url), 'utf8')); // safe to run again
await as('cathy', "insert into academic_settings (term_start) values ('2026-09-28')");
for (const table of ['academic_progress', 'academic_courses', 'academic_settings']) {
  assert.equal((await as('han', `select * from ${table}`)).length, 0, `others can't see ${table}`);
  assert.equal((await as('cathy', `select * from ${table}`)).length, 1);
}
await fails('han', "insert into academic_progress (user_id, item_id, course_id) values ($1, 5, 1)", [ids.cathy], /row-level security/);
await as('han', "delete from academic_progress");
assert.equal((await as('cathy', 'select * from academic_progress')).length, 1, 'nobody else can untick your items');
await as('cathy', "insert into academic_progress (item_id, course_id) values (1001, 11) on conflict (user_id, item_id) do nothing"); // ticking twice is fine
assert.equal((await as('cathy', 'select * from academic_progress')).length, 1);
assert.equal((await as(null, 'select * from academic_progress')).length, 0, 'signed-out visitors see nothing');
// --- focus sessions and puzzles: private to you
await as('cathy', "insert into focus_sessions (task_id, task_name, day, minutes, mode) values ('t1', 'Problem set 7', '2026-11-23', 42.5, 'down')");
await fails('cathy', "insert into focus_sessions (task_id, task_name, day, minutes, mode) values ('t1', 'x', '2026-11-23', 0, 'up')", [], /check/);
await fails('cathy', "insert into focus_sessions (task_id, task_name, day, minutes, mode) values ('t1', 'x', '2026-11-23', 5, 'sideways')", [], /check/);
await as('cathy', `insert into puzzle_state (state) values ('{"start":"2026-11-23","archive":[{"name":"Paris"}]}')`);
await as('cathy', `update puzzle_state set state = '{"start":"2026-11-23","archive":[]}'`);
await fails('cathy', `insert into puzzle_state (state) values ('{}')`, [], /duplicate key/); // one row each
for (const table of ['focus_sessions', 'puzzle_state']) {
  assert.equal((await as('han', `select * from ${table}`)).length, 0, `others can't see ${table}`);
  assert.equal((await as('cathy', `select * from ${table}`)).length, 1);
}
await fails('han', `insert into puzzle_state (user_id, state) values ($1, '{}')`, [ids.cathy], /row-level security/);
await as('han', `update puzzle_state set state = '{}'`);
assert.deepEqual((await as('cathy', 'select state from puzzle_state'))[0].state.archive, [], 'nobody else can change your puzzles');
await fails('cathy', `update puzzle_state set state = jsonb_build_object('x', repeat('a', 450000))`, [], /check/);
await as('cathy', `update projects set done_on = '2026-11-23' where name = 'Castore consulting project'`); // completing a project
await db.exec(fs.readFileSync(new URL('../supabase/focus-puzzle.sql', import.meta.url), 'utf8')); // safe to run again
// --- build a tree together: shared tasks, each ticks their own
const [{ create_pact: grove }] = await as('cathy', "select create_pact('Our tree')");
await as('cathy', "insert into pact_invites (pact_id, email) values ($1, 'han@gmail.com')", [grove]);
await as('han', 'select accept_invite($1)', [grove]);
const [{ id: task }] = await as('cathy', "insert into pact_tasks (pact_id, title) values ($1, 'Career prep practice') returning id", [grove]);
await as('han', "insert into pact_tasks (pact_id, title) values ($1, 'Five things')", [grove]);
await fails('han', "insert into pact_tasks (pact_id, title) values ($1, 'Five things')", [grove], /duplicate key/);
assert.equal((await as('han', 'select * from pact_tasks where pact_id = $1', [grove])).length, 2, 'both see the tasks');
assert.equal((await as('eve', 'select * from pact_tasks')).length, 0, 'outsiders see no tasks');
await fails('eve', "insert into pact_tasks (pact_id, title) values ($1, 'x')", [grove], /row-level security/);
await as('han', "insert into pact_task_ticks (task_id, pact_id, day) values ($1, $2, '2026-11-25')", [task, grove]);
await fails('han', "insert into pact_task_ticks (task_id, pact_id, user_id, day) values ($1, $2, $3, '2026-11-25')", [task, grove, ids.cathy], /row-level security/);
await fails('eve', "insert into pact_task_ticks (task_id, pact_id, day) values ($1, $2, '2026-11-25')", [task, grove], /row-level security/);
assert.equal((await as('cathy', 'select * from pact_task_ticks')).length, 1, 'your buddy sees your tick');
await as('cathy', 'delete from pact_task_ticks');
assert.equal((await as('han', 'select * from pact_task_ticks')).length, 1, 'only you can untick yours');
await as('cathy', 'delete from pact_tasks where id = $1', [task]);
assert.equal((await as('han', 'select * from pact_task_ticks')).length, 0, 'removing a task removes its ticks');
// a task for one of you: either can add or hand it over, only its owner ticks it
const [{ id: hans }] = await as('cathy', "insert into pact_tasks (pact_id, title, owner_id) values ($1, 'Gym', $2) returning id", [grove, ids.han]);
await fails('cathy', "insert into pact_task_ticks (task_id, pact_id, day) values ($1, $2, '2026-11-25')", [hans, grove], /row-level security/);
await as('han', "insert into pact_task_ticks (task_id, pact_id, day) values ($1, $2, '2026-11-25')", [hans, grove]);
await fails('cathy', "insert into pact_tasks (pact_id, title, owner_id) values ($1, 'Read', $2)", [grove, ids.eve], /row-level security/);
await as('han', 'update pact_tasks set owner_id = null where id = $1', [hans]);
await as('cathy', "insert into pact_task_ticks (task_id, pact_id, day) values ($1, $2, '2026-11-25')", [hans, grove]);
await db.exec(fs.readFileSync(new URL('../supabase/tree.sql', import.meta.url), 'utf8')); // safe to run again
// --- five things: yours to write, readable by your buddy as soon as they're saved
await db.exec(fs.readFileSync(new URL('../supabase/five-things.sql', import.meta.url), 'utf8'));
const today = (await db.query('select current_date::text as d')).rows[0].d;
const five = "insert into pact_five (pact_id, day, things) values ($1, $2, array['a','b','c','d','e'])";
await as('cathy', five, [grove, today]);
await fails('han', "insert into pact_five (pact_id, day, things) values ($1, $2, array['a','b','c','d',' '])", [grove, today], /check/);
await fails('han', "insert into pact_five (pact_id, day, things) values ($1, $2, array['a','b'])", [grove, today], /check/);
await fails('eve', five, [grove, today], /row-level security/);
await fails('han', "insert into pact_five (pact_id, user_id, day, things) values ($1, $2, $3, array['a','b','c','d','e'])", [grove, ids.cathy, '2026-01-01'], /row-level security/);
assert.equal((await as('han', 'select * from pact_five')).length, 1, 'Han reads them straight away, before writing');
assert.equal((await as('eve', 'select * from pact_five')).length, 0, 'outsiders read nothing');
assert.equal((await as('han', 'select * from five_days($1)', [grove])).length, 1, 'the calendar knows who wrote');
assert.equal((await as('eve', 'select * from five_days($1)', [grove])).length, 0, 'outsiders learn nothing');
await as('han', five, [grove, today]);
assert.equal((await as('han', 'select * from pact_five')).length, 2, 'both entries');
await as('han', "update pact_five set things = array['z','b','c','d','e'] where user_id = $1", [ids.cathy]);
assert.equal((await as('cathy', 'select things from pact_five where user_id = $1', [ids.cathy]))[0].things[0], 'a', 'nobody else can change yours');
await as('cathy', five, [grove, '2026-01-02']);
assert.equal((await as('han', 'select * from pact_five where day = $1', ['2026-01-02'])).length, 1, 'any day');
const starter = Object.keys(ids)[0]; // whoever started the tree
await as(starter, "update pact_five set things = array['new','b','c','d','e'] where day = $1", ['2026-01-02']);
assert.equal((await as(starter, 'select things from pact_five where day = $1', ['2026-01-02']))[0].things[0], 'new', 'you can change an earlier day');
await db.exec(fs.readFileSync(new URL('../supabase/five-things.sql', import.meta.url), 'utf8')); // safe to run again
await as('han', 'select leave_pact($1)', [grove]);
assert.equal((await as('cathy', 'select distinct user_id from pact_five')).length, 1, 'leaving removes your entries');
// --- delete account: the person and everything of theirs goes; everyone else keeps their own
const delSql = fs.readFileSync(new URL('../supabase/delete-account.sql', import.meta.url), 'utf8');
await db.exec(delSql);
await db.exec(delSql); // safe to run again
await fails(null, 'select delete_my_account()', [], /permission denied/);
const count = async (sql, params) => Number((await db.query(sql, params)).rows[0].n);
assert((await count('select count(*) n from public.pacts where created_by = $1', [ids.cathy])) > 0, 'Cathy has pacts to lose');
await as('cathy', 'select delete_my_account()');
assert.equal(await count('select count(*) n from auth.users where id = $1', [ids.cathy]), 0, 'gone from Supabase\'s users');
for (const [table, col] of [['profiles', 'id'], ['pacts', 'created_by'], ['pact_members', 'user_id'], ['pact_days', 'user_id'], ['events', 'user_id'],
  ['pact_five', 'user_id'], ['pact_task_ticks', 'user_id'], ['calendar_links', 'from_user'], ['calendar_links', 'to_user'], ['projects', 'owner']]) {
  assert.equal(await count(`select count(*) n from public.${table} where ${col} = $1`, [ids.cathy]), 0, `nothing of Cathy's left in ${table}.${col}`);
}
assert.equal((await as('han', 'select * from profiles where id = $1', [ids.han])).length, 1, 'Han keeps their account');
assert.equal(await count('select count(*) n from auth.users'), 2, 'only Cathy was deleted');
// --- report or block: people you share with or who invited you
const safetySql = fs.readFileSync(new URL('../supabase/safety.sql', import.meta.url), 'utf8');
await db.exec(safetySql);
await db.exec(safetySql); // safe to run again
for (const [who, id] of [['mia', '00000000-0000-0000-0000-00000000000b'], ['zed', '00000000-0000-0000-0000-00000000000f']]) {
  ids[who] = id; emails[who] = `${who}@gmail.com`;
  await db.query('insert into auth.users (id, email) values ($1, $2)', [id, emails[who]]);
}
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const [{ create_pact: oak }] = await as('han', "select create_pact('Oak')");
await as('han', "insert into pact_invites (pact_id, email) values ($1, 'eve@gmail.com')", [oak]);
await as('eve', 'select accept_invite($1)', [oak]);
await as('eve', "insert into pact_days (pact_id, day, note) values ($1, $2, 'rude note')", [oak, today]);
await as('eve', "insert into pact_five (pact_id, day, things) values ($1, $2, array['rude','b','c','d','e'])", [oak, today]);
await as('eve', "insert into pact_tasks (pact_id, title, owner_id) values ($1, 'Her task', $2)", [oak, ids.eve]);
await as('eve', "insert into calendar_links (to_email) values ('han@gmail.com')");
await fails('mia', 'select report_user($1, $2)', [ids.eve, 'spam'], /only report/);
await fails('mia', 'select block_user($1)', [ids.han], /only block/);
await fails('han', 'select block_user($1)', [ids.han], /only block/);
await fails('han', 'select report_user($1, $2)', [ids.eve, 'blocked'], /Choose a reason/);
await fails(null, 'select block_user($1)', [ids.eve], /permission denied/);
await fails('han', 'select connected_to($1)', [ids.eve], /permission denied/);
await fails('han', 'select blocked_pair($1, $2)', [ids.eve, ids.han], /permission denied/);
await fails('han', "select file_report($1, 'spam', '')", [ids.eve], /permission denied/);
await as('han', "select report_user($1, 'inappropriate', 'Look at the note')", [ids.eve]);
let [rep] = await rows('select * from reports');
assert.deepEqual([rep.reporter, rep.reported, rep.reported_email, rep.reason, rep.status], [ids.han, ids.eve, 'eve@gmail.com', 'inappropriate', 'open']);
assert.deepEqual([rep.shared.notes, rep.shared.five[0][0], rep.shared.trees[0].tree], [['rude note'], 'rude', 'Oak'], 'what they shared is kept with the report');
assert.equal((await as('han', 'select * from reports')).length, 0, 'reports can\'t be read through the app');
await fails('han', "insert into reports (reported, reported_email, reason) values ($1, 'x', 'spam')", [ids.eve], /row-level security/);
await db.query("insert into app_admins (email) values ('mia@gmail.com')");
assert.equal((await as('mia', 'select reports_waiting() n'))[0].n, 1, 'the owner is told');
assert.equal((await as('han', 'select reports_waiting() n'))[0].n, 0, 'nobody else is');
assert.equal((await as('han', 'select * from app_admins')).length, 0);

// --- the whiteboard: everyone in the tree reads it, you write as yourself and wipe off only your own
const boardSql = fs.readFileSync(new URL('../supabase/board.sql', import.meta.url), 'utf8');
await db.exec(boardSql);
await db.exec(boardSql); // safe to run again
const write = 'insert into pact_messages (pact_id, body) values ($1, $2)';
await as('han', write, [oak, 'Back at 7']);
await as('eve', write, [oak, 'rude message']);
assert.equal((await as('han', 'select * from pact_messages')).length, 2, 'both see both');
assert.equal((await as('mia', 'select * from pact_messages')).length, 0, 'outsiders see nothing');
await fails('mia', write, [oak, 'hi'], /row-level security/);
await fails('han', write, [oak, '  '], /check/);
await fails('han', write, [oak, 'x'.repeat(301)], /check/);
await fails('han', 'insert into pact_messages (pact_id, user_id, body) values ($1, $2, $3)', [oak, ids.eve, 'not me'], /row-level security/);
await as('eve', "delete from pact_messages where body = 'Back at 7'");
await as('eve', "update pact_messages set body = 'changed'");
assert.deepEqual((await as('han', 'select body from pact_messages order by body')).map((r) => r.body), ['Back at 7', 'rude message'], 'nobody else can wipe off or change yours');
await as('han', "select report_user($1, 'harassment')", [ids.eve]);
assert.deepEqual((await rows("select shared from reports where reason = 'harassment'"))[0].shared.board, ['rude message'], 'a report keeps what they wrote');
await db.exec("delete from reports where reason = 'harassment'");

await as('han', 'select block_user($1)', [ids.eve]);
await as('han', 'select block_user($1)', [ids.eve]); // twice is fine
assert.deepEqual((await as('han', 'select user_id from pact_members where pact_id = $1', [oak])).map((r) => r.user_id), [ids.han], 'they leave your tree');
for (const table of ['pact_days', 'pact_five', 'pact_tasks', 'pact_messages']) {
  const col = table === 'pact_tasks' ? 'owner_id' : 'user_id';
  assert.equal((await rows(`select * from ${table} where pact_id = $1 and ${col} = $2`, [oak, ids.eve])).length, 0, `their ${table} are gone`);
}
assert.equal((await as('han', 'select * from calendar_people()')).length, 0, 'calendar sharing ends');
assert.equal((await rows('select * from reports')).length, 1, 'just reported, so blocking files nothing more');
assert.deepEqual((await as('han', 'select blocked, name from blocks')), [{ blocked: ids.eve, name: 'Eve' }]);
assert.equal((await as('eve', 'select * from blocks')).length, 0, 'they are not told');
const [{ create_pact: yew }] = await as('eve', "select create_pact('Yew')");
await fails('eve', "insert into pact_invites (pact_id, email) values ($1, 'han@gmail.com')", [yew], /can’t invite/);
await fails('eve', "insert into calendar_links (to_email) values ('han@gmail.com')", [], /can’t invite/);
await fails('han', "insert into calendar_links (to_email) values ('eve@gmail.com')", [], /can’t invite/);
await fails('han', "insert into pact_invites (pact_id, email) values ($1, 'eve@gmail.com')", [oak], /can’t invite/);
await as('eve', "insert into pact_invites (pact_id, email) values ($1, 'mia@gmail.com')", [yew]);
await as('mia', 'select accept_invite($1)', [yew]);
await fails('mia', "insert into pact_invites (pact_id, email) values ($1, 'han@gmail.com')", [yew], /can’t invite/); // not through a friend either
await as('han', 'delete from blocks where blocked = $1', [ids.eve]);
await as('eve', "insert into calendar_links (to_email) values ('han@gmail.com')");

// blocking straight from an invite: it goes, and the owner is told
const [{ create_pact: elm }] = await as('zed', "select create_pact('Elm')");
await as('zed', "insert into pact_invites (pact_id, email) values ($1, 'han@gmail.com')", [elm]);
await as('han', 'select block_user($1)', [ids.zed]);
assert.equal((await as('han', 'select * from my_invites()')).length, 0);
assert.equal((await rows("select reason from reports where reported = $1", [ids.zed]))[0].reason, 'blocked');

// a group of three that someone else started: the one blocking leaves, the others stay
const [{ create_pact: ash }] = await as('mia', "select create_pact('Ash')");
for (const who of ['han', 'eve']) {
  await as('mia', 'insert into pact_invites (pact_id, email) values ($1, $2)', [ash, `${who}@gmail.com`]);
  await as(who, 'select accept_invite($1)', [ash]);
}
await as('han', 'select block_user($1)', [ids.eve]);
assert.deepEqual((await rows('select user_id from pact_members where pact_id = $1', [ash])).map((r) => r.user_id).sort(), [ids.mia, ids.eve].sort());

// deleting accounts: your reports stay for the owner; reports about a deleted account go
await as('han', 'select delete_my_account()');
assert.equal((await rows('select * from blocks where blocker = $1', [ids.han])).length, 0);
assert.equal((await rows('select * from reports where reporter is null')).length, 2);
await db.query('delete from auth.users where id = $1', [ids.eve]);
assert.equal((await rows('select * from reports where reported = $1', [ids.eve])).length, 0);
console.log('ALL DATABASE RULE TESTS PASSED');
