// Tests supabase/travel.sql: the travel island's list and Notion link on a tree, in an in-memory
// Postgres (PGlite) with the small parts of Supabase it relies on. Members can change them; others can't.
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
const sql = (f) => fs.readFileSync(new URL(`../supabase/${f}`, import.meta.url), 'utf8');
await db.exec(sql('schema.sql'));
await db.exec(sql('travel.sql'));
await db.exec(sql('travel.sql')); // safe to run again

const ids = { cathy: '00000000-0000-0000-0000-00000000000c', eve: '00000000-0000-0000-0000-00000000000e' };
for (const [who, id] of Object.entries(ids)) await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [id, `${who}@gmail.com`, '{}']);
async function as(who, q, params = []) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: ids[who], email: `${who}@gmail.com`, role: 'authenticated' })]);
  await db.exec('set role authenticated');
  try { return await db.query(q, params); } finally { await db.exec('reset role'); }
}
const fails = async (who, q, params) => { let e = null; try { await as(who, q, params); } catch (x) { e = x; } assert(e, `expected refusal: ${q}`); };

const { rows: [{ create_pact: pact }] } = await as('cathy', "select create_pact('Us')");
assert.deepEqual((await as('cathy', 'select trips, notion_url from pacts')).rows[0], { trips: [], notion_url: null }, 'new trees start empty');

const trips = JSON.stringify([{ id: 'a', country: 'Japan', place: 'Kyoto', month: '2027-04', been: false }]);
await as('cathy', 'update pacts set trips = $1, notion_url = $2 where id = $3', [trips, 'https://app.notion.com/p/The-World-is-Our-Oyster-4369fd579b898094b1cbf3c2619eaa15', pact]);
assert.equal((await as('cathy', 'select trips from pacts')).rows[0].trips[0].place, 'Kyoto', 'members save the list');

const before = (await as('cathy', 'select trips from pacts')).rows[0].trips;
await as('eve', 'update pacts set trips = $1 where id = $2', ['[]', pact]); // RLS: matches no rows for strangers
assert.deepEqual((await as('cathy', 'select trips from pacts')).rows[0].trips, before, 'strangers cannot change it');

await fails('cathy', 'update pacts set notion_url = $1 where id = $2', ['https://evil.example.com/x', pact]);
await fails('cathy', 'update pacts set notion_url = $1 where id = $2', ['javascript:alert(1)', pact]);
await fails('cathy', 'update pacts set trips = $1 where id = $2', ['{"not":"a list"}', pact]);
await as('cathy', 'update pacts set notion_url = null where id = $1', [pact]);
console.log('ALL TRAVEL TESTS PASSED');
