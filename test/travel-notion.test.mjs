// Tests /api/travel with a fake Supabase (row-level security stands in as "only this token sees the tree")
// and a fake Notion API shaped like the template: Countries, "Cities, attractions" and Special Events on one page.
import assert from 'node:assert';
import { handle, pageId, readRows } from '../server/travel.mjs';

const PACT = '11111111-2222-4333-8444-555555555555';
const PAGE = '4369fd579b8980519393c90ff233f8a1', CDB = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', TDB = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', EDB = 'cccccccccccccccccccccccccccccccc';
const UK = '79f9fd57-9b89-826d-ac75-81c39c65cc89', CN = '0329fd57-9b89-82ce-8acb-0181894fb704';
const rt = (s) => (s ? [{ plain_text: s }] : []);
const country = (id, name) => ({ object: 'page', id, url: `https://www.notion.so/${id.replace(/-/g, '')}`, archived: false, in_trash: false, properties: {
  Country: { type: 'title', title: rt(name) }, Continent: { type: 'select', select: null }, Place: { type: 'place', place: null },
  Cities: { type: 'relation', relation: [] }, 'Special Events': { type: 'relation', relation: [] } } });
const city = (id, name, of, been, when) => ({ object: 'page', id, url: `https://www.notion.so/${id}`, archived: false, in_trash: false, properties: {
  City: { type: 'title', title: rt(name) }, Country: { type: 'relation', relation: of ? [{ id: of }] : [] }, 'Been?': { type: 'checkbox', checkbox: been },
  Date: { type: 'date', date: when ? { start: when, end: null } : null }, 'Special Events': { type: 'relation', relation: [] } } });
const event = (id, name, { countries = [], cities = [], been = false, when = '' } = {}) => ({ object: 'page', id, url: `https://www.notion.so/${id}`, archived: false, in_trash: false, properties: {
  Name: { type: 'title', title: rt(name) }, 'Countries ': { type: 'relation', relation: countries.map((x) => ({ id: x })) }, 'Cities, attractions': { type: 'relation', relation: cities.map((x) => ({ id: x })) },
  'Been?': { type: 'checkbox', checkbox: been }, Date: { type: 'date', date: when ? { start: when, end: null } : null }, Place: { type: 'place', place: null } } });

let notionSees = true, calls = [];
const fakeFetch = async (url, init = {}) => {
  calls.push(url);
  if (url.includes('/rest/v1/pacts')) {
    if (init.headers.authorization !== 'Bearer member') return Response.json([]); // RLS: not a member, no row
    return Response.json([{ notion_url: `https://app.notion.com/p/The-World-is-Our-Oyster-${PAGE}?source=copy_link` }]);
  }
  assert.ok(url.startsWith('https://api.notion.com/v1/'), url);
  assert.equal(init.headers.authorization, 'Bearer secret');
  if (!notionSees) return Response.json({ message: 'Could not find block' }, { status: 404 });
  if (url.includes(`blocks/${PAGE}/children`)) return Response.json({ results: [
    { type: 'child_database', id: CDB, has_children: false, child_database: { title: 'Countries ' } },
    { type: 'paragraph', id: 'p1', has_children: false }, { type: 'child_database', id: TDB, has_children: false, child_database: { title: 'Cities, attractions' } },
    { type: 'child_database', id: EDB, has_children: false, child_database: { title: 'Special Events' } }], has_more: false });
  if (url.includes(`databases/${CDB}/query`)) return Response.json({ results: [country(UK, 'United Kingdom'), country(CN, '中国'), { ...country('c3', 'Gone'), in_trash: true }], has_more: false });
  if (url.includes(`databases/${TDB}/query`)) return Response.json({ results: [city('t1', 'London', UK, true), city('t2', 'Harbin', CN, false, '2027-01-05')], has_more: false });
  if (url.includes(`databases/${EDB}/query`)) return Response.json({ results: [event('e1', 'Ice festival', { cities: ['t2'], when: '2027-01-05' }), event('e2', 'Pints of Knowledge', { when: '2027-01-17' })], has_more: false });
  return Response.json({ message: 'unexpected' }, { status: 500 });
};
const env = { SUPABASE_URL: 'https://sb.example', SUPABASE_KEY: 'anon', NOTION_TOKEN: 'secret' };
const get = (auth, pact = PACT) => handle(new Request(`https://x/api/travel?pact=${pact}`, { headers: auth ? { authorization: auth } : {} }), { env, fetchImpl: fakeFetch });

assert.equal(pageId(`https://app.notion.com/p/The-World-is-Our-Oyster-${PAGE}?source=copy_link`), PAGE);
assert.equal(pageId('https://www.notion.so/x'), null);

// a member gets both databases, sorted into countries and cities
const ok = await get('Bearer member');
assert.equal(ok.status, 200);
const body = await ok.json();
assert.deepEqual(body.countries.map((c) => c.name), ['United Kingdom', '中国'], 'trashed rows are left out');
assert.deepEqual(body.cities.map((c) => [c.name, c.country, c.been, c.when]),
  [['London', [UK.replace(/-/g, '')], true, ''], ['Harbin', [CN.replace(/-/g, '')], false, '2027-01-05']], 'the Been? tick is read');
assert.deepEqual(body.events.map((e) => [e.name, e.cities, e.countries, e.when, e.been]),
  [['Ice festival', ['t2'], [], '2027-01-05', false], ['Pints of Knowledge', [], [], '2027-01-17', false]]);
assert.equal(body.countries[0].id, UK.replace(/-/g, ''), 'ids match the relation ids');

// anyone who isn't on the tree, or not signed in, gets nothing from Notion
calls = [];
assert.equal((await get('Bearer stranger')).status, 404);
assert.ok(!calls.some((u) => u.includes('notion.com')), 'Notion is never asked for a stranger');
assert.equal((await get('')).status, 401);
assert.equal((await get('Bearer member', 'not-a-uuid')).status, 400);

// the page not yet connected to the integration says how to fix it
notionSees = false;
const blind = await get('Bearer member');
assert.equal(blind.status, 404);
assert.match((await blind.json()).error, /Connections/);
notionSees = true;

// an empty database is skipped; a database with a City title counts as cities whatever its order
assert.equal(readRows([]), null);
assert.equal(readRows([city('t9', 'Kyoto', null, false)]).kind, 'cities', 'told apart by columns when the database has no name');
assert.equal(readRows([country('c9', 'Japan')]).kind, 'countries');
assert.equal(readRows([event('e9', 'Gion Matsuri')]).kind, 'events');
assert.equal(readRows([city('t9', 'Kyoto', null, false)], 'Where we stay').kind, 'cities');
const old = { object: 'page', id: 'o1', url: '', properties: { City: { type: 'title', title: rt('Rome') }, Status: { type: 'status', status: { name: 'Been there' } } } };
assert.equal(readRows([old]).rows[0].been, true, 'the first template\'s Status column still works');

console.log('ALL TRAVEL NOTION TESTS PASSED');
