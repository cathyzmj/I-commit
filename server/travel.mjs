// GET /api/travel?pact=<tree id> — the travel page in Notion linked to that tree (its notion_url), read live:
//   { fetchedAt, countries: [{ id, url, name, code, status, been }],
//     cities: [{ id, url, name, country: [ids], status, when, been }],
//     events: [{ id, url, name, countries: [ids], cities: [ids], when, been }] }
// The world map turns these rows into pins (worldmap.js fromNotion), so writing in Notion updates the map.
//
// Who may read: the request carries the person's Supabase session ("Authorization: Bearer <access token>").
// The tree's row is fetched from Supabase with that session, so row-level security only returns it to the
// tree's own members; the Notion page read is the one saved on that row, nothing else.
// Notion is read with the server secret NOTION_TOKEN (the "Commitments" integration), so the page has to be
// connected to that integration in Notion: ••• → Connections → Commitments. Needs supabase/travel.sql.
const NOTION_VERSION = '2022-06-28';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const fail = (status, error) => Object.assign(new Error(error), { status });

export const pageId = (url) => { const m = String(url || '').replace(/-/g, '').match(/[0-9a-f]{32}/gi); return m ? m[m.length - 1].toLowerCase() : null; };
const bare = (id) => String(id || '').replace(/-/g, '').toLowerCase();
const text = (rich) => (Array.isArray(rich) ? rich.map((t) => t.plain_text || '').join('').trim() : '');
function value(p) {
  if (!p) return '';
  switch (p.type) {
    case 'title': return text(p.title);
    case 'rich_text': return text(p.rich_text);
    case 'select': return p.select ? p.select.name : '';
    case 'status': return p.status ? p.status.name : '';
    case 'date': return p.date && p.date.start ? p.date.start.slice(0, 10) : '';
    case 'relation': return (p.relation || []).map((r) => bare(r.id));
    case 'checkbox': return !!p.checkbox;
    default: return '';
  }
}
// a property by name (any case), else the first one of that type whose name fits the pattern
function prop(props, type, pattern) {
  const all = Object.entries(props).filter(([, p]) => p.type === type);
  return (all.find(([n]) => pattern.test(n)) || [])[1] || null;
}

async function notion(fetchImpl, token, path, body) {
  const res = await fetchImpl(`https://api.notion.com/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${token}`, 'notion-version': NOTION_VERSION, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const out = await res.json().catch(() => ({}));
  if (res.status === 401) throw fail(502, 'Notion rejected the connection. Check the NOTION_TOKEN secret.');
  if (res.status === 404 || res.status === 403) throw fail(404, 'Notion can’t see this page yet. In Notion: ••• → Connections → add Commitments.');
  if (!res.ok) throw fail(502, out.message || `Notion returned an error (${res.status}).`);
  return out;
}
async function all(fetchImpl, token, path, post) {
  const rows = []; let cursor;
  for (let i = 0; i < 5; i++) { // up to 500 rows per database
    const q = post ? `${path}` : `${path}?page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`;
    const body = await notion(fetchImpl, token, q, post ? { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) } : undefined);
    rows.push(...(body.results || []));
    if (!body.has_more) break; cursor = body.next_cursor;
  }
  return rows;
}

// The page's databases, wherever they sit on it (top level, or one level down inside columns or toggles).
async function databases(fetchImpl, token, page) {
  const top = await all(fetchImpl, token, `blocks/${page}/children`);
  const found = top.filter((b) => b.type === 'child_database');
  for (const b of top.filter((x) => x.has_children && x.type !== 'child_database' && x.type !== 'child_page').slice(0, 10)) {
    const inner = await all(fetchImpl, token, `blocks/${b.id}/children`);
    for (const c of inner) {
      if (c.type === 'child_database') found.push(c);
      else if (c.type === 'column' && c.has_children) found.push(...(await all(fetchImpl, token, `blocks/${c.id}/children`)).filter((d) => d.type === 'child_database'));
    }
  }
  return found.map((b) => ({ id: bare(b.id), title: (b.child_database && b.child_database.title) || '' }));
}

// Which database is which, by its name on the page, else by its columns: Countries, Cities (attractions),
// Special events (whose rows link to cities). "Been?" may be a checkbox, or a Status like "Been there".
const CIT = /cit|town|attraction/i, CTRY = /countr/i;
function kindOf(title, props) {
  const col = (Object.entries(props).find(([, p]) => p.type === 'title') || [''])[0];
  if (/event/i.test(title)) return 'events';
  if (CIT.test(title)) return 'cities';
  if (CTRY.test(title)) return 'countries';
  if (CTRY.test(col)) return 'countries';
  if (CIT.test(col)) return 'cities';
  if (prop(props, 'relation', CIT)) return 'events';
  return prop(props, 'relation', CTRY) ? 'cities' : 'countries';
}
export function readRows(pages, title = '') {
  const live = pages.filter((p) => !p.archived && !p.in_trash);
  if (!live.length) return null;
  const kind = kindOf(title, live[0].properties || {});
  return {
    kind,
    rows: live.map((pg) => {
      const p = pg.properties || {}, name = value(Object.values(p).find((x) => x.type === 'title'));
      const status = value(prop(p, 'status', /status/i)) || value(prop(p, 'select', /status/i));
      const base = { id: bare(pg.id), url: pg.url || '', name: name.slice(0, 80), status, been: !!value(prop(p, 'checkbox', /been|visited|done/i)) || /been|visited/i.test(status) };
      if (kind === 'countries') return { ...base, code: value(prop(p, 'rich_text', /code|iso/i)).slice(0, 3) };
      const when = value(prop(p, 'date', /when|date/i));
      if (kind === 'cities') return { ...base, country: value(prop(p, 'relation', CTRY)) || [], when };
      return { ...base, countries: value(prop(p, 'relation', CTRY)) || [], cities: value(prop(p, 'relation', CIT)) || [], when };
    }).filter((r) => r.name),
  };
}

export async function handle(req, { env, fetchImpl = fetch }) {
  if (req.method !== 'GET') return json(405, { error: 'Use GET' });
  const auth = req.headers.get('authorization') || '', pact = new URL(req.url).searchParams.get('pact') || '';
  if (!/^bearer\s+\S+/i.test(auth)) return json(401, { error: 'Sign in to sync your travel page.' });
  if (!UUID.test(pact)) return json(400, { error: 'Which tree?' });
  if (!env.SUPABASE_URL || !env.SUPABASE_KEY) return json(503, { error: 'Sync isn’t set up on the server.' });
  if (!env.NOTION_TOKEN) return json(503, { error: 'Notion isn’t connected on the server yet.' });
  try {
    const r = await fetchImpl(`${env.SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/pacts?id=eq.${pact}&select=notion_url`, {
      headers: { apikey: env.SUPABASE_KEY, authorization: auth }, signal: AbortSignal.timeout(10000),
    });
    if (r.status === 401) return json(401, { error: 'Sign in again to sync your travel page.' });
    if (r.status === 400) return json(409, { error: 'The tree can’t keep a Notion link yet (run supabase/travel.sql).' });
    if (!r.ok) return json(502, { error: 'Couldn’t reach the tree. Try again shortly.' });
    const [row] = await r.json().catch(() => []);
    if (!row) return json(404, { error: 'That isn’t one of your trees.' });
    const page = pageId(row.notion_url);
    if (!page) return json(404, { error: 'Link a Notion page first.' });
    const out = { fetchedAt: new Date().toISOString(), countries: [], cities: [], events: [] };
    for (const db of (await databases(fetchImpl, env.NOTION_TOKEN, page)).slice(0, 5)) {
      const got = readRows(await all(fetchImpl, env.NOTION_TOKEN, `databases/${db.id}/query`, true), db.title);
      if (got) out[got.kind].push(...got.rows);
    }
    return json(200, out);
  } catch (e) {
    return json(e.status || 502, { error: e.message || 'Couldn’t reach Notion.' });
  }
}
