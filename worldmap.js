// Our world map: the places you and your buddy are going together. Country shapes come from world-110m.js
// (Natural Earth). WorldMap.land() gives the coastlines for the globe on the travel island; WorldMap.open()
// fills a sheet with the map, a country search and the list. The caller owns the list and saves it:
//   WorldMap.open(sheetEl, { trips, onChange(trips) })     trip = { id, country, place, month: 'YYYY-MM' | '', been }
// With a Notion page linked, loadNotion() fetches its databases (countries, cities & attractions, special events);
// those rows show on the map too, read-only here: you change them in Notion. They are fetched again
// whenever the map opens and whenever you come back to the app (say, from editing in Notion).
(() => {
'use strict';
const TOPO = window.WORLD_110M;
// ---------------------------------------------------------------- decode the TopoJSON
const arcCache = [];
function arc(i) {
  const k = i < 0 ? ~i : i;
  if (!arcCache[k]) { const { scale: [sx, sy], translate: [tx, ty] } = TOPO.transform; let x = 0, y = 0; arcCache[k] = TOPO.arcs[k].map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; }); }
  return i < 0 ? arcCache[k].slice().reverse() : arcCache[k];
}
const ring = (ids) => ids.reduce((out, id, n) => out.concat(n ? arc(id).slice(1) : arc(id)), []);
const polys = (g) => (g.type === 'Polygon' ? [g.arcs.map(ring)] : g.type === 'MultiPolygon' ? g.arcs.map((p) => p.map(ring)) : []);
// Shapes that cross the 180° line (eastern Russia, Fiji) come with a jump from +180 to -180, which would draw a line
// right across the map. Make the longitudes run on past 180, and add a copy shifted by 360° for the other edge;
// the drawing is clipped to the map, so each piece shows once, on its own side. (Antarctica circles the pole: left alone.)
function wrap(shapes) {
  const out = [];
  for (const p of shapes) {
    const jumps = p[0].reduce((n, q, i) => n + (i && Math.abs(q[0] - p[0][i - 1][0]) > 180 ? 1 : 0), 0);
    if (!jumps || jumps % 2) { out.push(p); continue; }
    const un = p.map((r) => { let off = 0; return r.map((q, i) => { if (i) { const d = q[0] - r[i - 1][0]; if (d > 180) off -= 360; else if (d < -180) off += 360; } return [q[0] + off, q[1]]; }); });
    out.push(un);
    const lo = Math.min(...un[0].map((q) => q[0])), hi = Math.max(...un[0].map((q) => q[0]));
    if (hi > 180) out.push(un.map((r) => r.map(([x, y]) => [x - 360, y])));
    if (lo < -180) out.push(un.map((r) => r.map(([x, y]) => [x + 360, y])));
  }
  return out;
}

// Tidy names, words people search with, and small countries the 1:110m map leaves out (a pin only).
const RENAME = { 'United States of America': 'United States', 'Dem. Rep. Congo': 'DR Congo', 'Central African Rep.': 'Central African Republic', 'Dominican Rep.': 'Dominican Republic',
  'Eq. Guinea': 'Equatorial Guinea', 'S. Sudan': 'South Sudan', 'Bosnia and Herz.': 'Bosnia and Herzegovina', 'Solomon Is.': 'Solomon Islands', 'Falkland Is.': 'Falkland Islands',
  'W. Sahara': 'Western Sahara', eSwatini: 'Eswatini', Macedonia: 'North Macedonia' };
const HIDE = new Set(['Antarctica', 'Fr. S. Antarctic Lands', 'N. Cyprus', 'Somaliland']); // drawn, but not offered in search
const ALIAS = { 'United States': ['usa', 'us', 'america', 'hawaii', 'alaska'], 'United Kingdom': ['uk', 'britain', 'great britain', 'england', 'scotland', 'wales', 'northern ireland'],
  Netherlands: ['holland'], 'South Korea': ['korea'], Czechia: ['czech republic'], "Côte d'Ivoire": ['ivory coast', 'cote divoire'], Myanmar: ['burma'], Eswatini: ['swaziland'],
  Turkey: ['turkiye', 'türkiye'], 'United Arab Emirates': ['uae', 'dubai', 'abu dhabi'], 'DR Congo': ['democratic republic of the congo', 'congo kinshasa'], Congo: ['congo brazzaville'],
  'Timor-Leste': ['east timor'], 'Bosnia and Herzegovina': ['bosnia'], 'New Zealand': ['aotearoa'], 'Cape Verde': ['cabo verde'], 'Vatican City': ['holy see'] };
const EXTRA = [['Singapore', 1.35, 103.82], ['Hong Kong', 22.32, 114.17], ['Macau', 22.2, 113.55], ['Malta', 35.9, 14.45], ['Maldives', 3.2, 73.22], ['Bahrain', 26.07, 50.55],
  ['Andorra', 42.51, 1.52], ['Monaco', 43.74, 7.42], ['Liechtenstein', 47.16, 9.55], ['San Marino', 43.94, 12.46], ['Vatican City', 41.9, 12.45], ['Mauritius', -20.3, 57.58],
  ['Seychelles', -4.68, 55.49], ['Barbados', 13.19, -59.54], ['Saint Lucia', 13.91, -60.98], ['Antigua and Barbuda', 17.07, -61.8], ['Grenada', 12.12, -61.68], ['Dominica', 15.42, -61.35],
  ['Tonga', -21.18, -175.2], ['Samoa', -13.76, -172.1], ['French Polynesia', -17.65, -149.43], ['Cape Verde', 15.12, -23.6], ['Comoros', -11.65, 43.33], ['Bermuda', 32.31, -64.78],
  ['Aruba', 12.52, -69.97], ['Guam', 13.44, 144.79], ['Palau', 7.51, 134.58], ['Faroe Islands', 62.0, -6.9], ['Gibraltar', 36.14, -5.35]];

const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9 ]/gi, '').replace(/\s+/g, ' ').toLowerCase().trim();
let COUNTRIES = null, LAND = null;
function load() {
  if (COUNTRIES || !TOPO) return;
  COUNTRIES = TOPO.objects.countries.geometries.map((g) => {
    const raw = g.properties.name, name = RENAME[raw] || raw, shapes = wrap(polys(g));
    // the pin: the middle of the biggest piece (so France's pin is in France, not French Guiana)
    let best = null, bestA = -1;
    for (const p of shapes) { const r = p[0]; let a = 0, cx = 0, cy = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const f = r[j][0] * r[i][1] - r[i][0] * r[j][1]; a += f; cx += (r[j][0] + r[i][0]) * f; cy += (r[j][1] + r[i][1]) * f; }
      if (Math.abs(a) > bestA) { bestA = Math.abs(a); best = [cx / (3 * a), cy / (3 * a)]; } }
    return { name, shapes, lon: best[0], lat: best[1], hide: HIDE.has(raw) };
  });
  const pinOverride = { 'United States': [-98.5, 39.5], Canada: [-101, 57], Russia: [96, 61], Norway: [9, 61.5], Chile: [-71, -33], Indonesia: [117, -2], Malaysia: [102, 4] };
  for (const c of COUNTRIES) if (pinOverride[c.name]) [c.lon, c.lat] = pinOverride[c.name];
  for (const [name, lat, lon] of EXTRA) COUNTRIES.push({ name, shapes: [], lat, lon, small: true });
  for (const c of COUNTRIES) c.keys = [plain(c.name), ...(ALIAS[c.name] || []).map(plain)];
  COUNTRIES.sort((a, b) => a.name.localeCompare(b.name));
  LAND = COUNTRIES.flatMap((c) => c.shapes.map((p) => ({ rings: p, ice: c.name === 'Antarctica' || c.name === 'Greenland' || c.name === 'Fr. S. Antarctic Lands' })));
}
const find = (name) => { load(); const k = plain(name || ''); return k ? COUNTRIES.find((c) => !c.hide && c.keys.includes(k)) || null : null; };
// A country as people write it in Notion: a two-letter code (JP), its English name, or its name in another
// language (中国, 日本, Allemagne), matched through the browser's own list of country names.
let REGION = null;
const enName = (code) => { try { const n = new Intl.DisplayNames(['en'], { type: 'region' }).of(code); return n && n !== code ? n : ''; } catch { return ''; } };
const byCode = (code) => { const n = enName(String(code).trim().toUpperCase()); return n ? find(n) || find(n.replace(/\s*\(.*\)$/, '').replace(/ SAR China$/, '')) : null; };
function region(name) {
  if (!REGION) {
    REGION = new Map();
    try {
      const names = ['zh-Hans', 'zh-Hant', 'ja', 'ko', 'fr', 'de', 'es', 'it', 'pt'].map((l) => new Intl.DisplayNames([l], { type: 'region' }));
      for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) {
        const code = String.fromCharCode(a, b); if (!enName(code)) continue;
        for (const d of names) { const n = d.of(code); if (n && n !== code) REGION.set(n.toLowerCase(), code); }
      }
    } catch {}
  }
  return REGION.get(String(name || '').trim().toLowerCase()) || '';
}
const country = (name, code) => { load(); return (/^\s*[a-z]{2}\s*$/i.test(code || '') && byCode(code)) || find(name) || (region(name) && byCode(region(name))) || null; };

// Notion rows → trips. A city or event is pinned in its country (an event through its city, if it names no
// country); a country with nothing under it gets a pin of its own. Rows that can't be placed come back in
// `missed`, so the sheet can say which ones need a country.
function fromNotion(data) {
  const trips = [], missed = [];
  if (!data) return { trips, missed };
  const countries = new Map((data.countries || []).map((c) => [c.id, c])), cities = new Map((data.cities || []).map((c) => [c.id, c])), used = new Set();
  const been = (r) => !!r.been || /been|visited/i.test(r.status || ''), month = (d) => (/^\d{4}-\d{2}/.test(d || '') ? d.slice(0, 7) : '');
  const up = (ids) => (ids || []).map((id) => countries.get(id)).find(Boolean);
  const add = (r, c, extra) => trips.push({ id: `n-${r.id}`, src: 'notion', url: r.url, country: c.name, month: month(r.when), been: been(r), status: r.status || '', ...extra });
  for (const ci of data.cities || []) {
    const co = up(ci.country); if (co) used.add(co.id);
    const c = co ? country(co.name, co.code) : country(ci.name);
    if (!c) { missed.push(ci.name); continue; }
    add(ci, c, { place: String(ci.name || '').slice(0, 60), kind: 'city', note: '' });
  }
  for (const ev of data.events || []) {
    const city = (ev.cities || []).map((id) => cities.get(id)).find(Boolean), co = up(ev.countries) || (city && up(city.country));
    if (co) used.add(co.id);
    const c = co ? country(co.name, co.code) : null;
    if (!c) { missed.push(ev.name); continue; }
    add(ev, c, { place: String(ev.name || '').slice(0, 60), kind: 'event', note: city ? city.name : '' });
  }
  for (const co of data.countries || []) {
    if (used.has(co.id)) continue;
    const c = country(co.name, co.code);
    if (!c) { missed.push(co.name); continue; }
    add(co, c, { place: '', kind: 'country', note: '' });
  }
  return { trips, missed: missed.filter(Boolean) };
}
const tripKey = (t) => `${t.country}|${plain(t.place || '')}`;

function search(text) {
  load(); const k = plain(text); if (!k) return [];
  const score = (c) => (c.keys[0].startsWith(k) ? 0 : c.keys.some((x) => x.startsWith(k)) ? 1 : c.keys.some((x) => x.includes(k)) ? 2 : 9);
  return COUNTRIES.filter((c) => !c.hide && score(c) < 9).sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name)).slice(0, 6);
}

// ---------------------------------------------------------------- Equal Earth projection: the whole north up to the pole; the south stops above Antarctica
const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796, M = Math.sqrt(3) / 2;
function project(lon, lat) {
  const l = lon * Math.PI / 180, t = Math.asin(M * Math.sin(lat * Math.PI / 180)), t2 = t * t, t6 = t2 * t2 * t2;
  return [l * Math.cos(t) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))), t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2))];
}
const TOP = project(0, 90)[1], BOTTOM = project(0, -57)[1], XMAX = project(180, 0)[0];

// ---------------------------------------------------------------- the sheet
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (m) => (m ? `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}` : 'Month to decide');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const order = (list) => list.slice().sort((a, b) => (a.been - b.been) || ((a.month || '9999') < (b.month || '9999') ? -1 : (a.month || '9999') > (b.month || '9999') ? 1 : 0) || a.country.localeCompare(b.country));
const PIN = { plan: '#e07a5f', been: '#6f8f55' };

// a link to the couple's travel page in Notion (countries & places, then cities & events); only Notion addresses are kept
const notionUrl = (v) => { try { const u = new URL(String(v).trim()); return u.protocol === 'https:' && /(^|\.)(notion\.so|notion\.site|notion\.com)$/.test(u.hostname) ? u.href : ''; } catch { return ''; } };
// the same page in the Notion app (Mac, iPhone), found by its 32-character page id; '' when the link has none
const notionApp = (href) => { try { const ids = new URL(href).pathname.replace(/-/g, '').match(/[0-9a-f]{32}/gi); return ids ? `notion://www.notion.so/${ids[ids.length - 1].toLowerCase()}` : ''; } catch { return ''; } };

function open(host, { trips = [], onChange = () => {}, onClose = () => {}, notion = '', onNotion = null, template = '', loadNotion = null, notionRows = null, onSynced = () => {} } = {}) {
  load();
  let list = trips.slice(), picked = null, hi = -1, flash = null, link = notionUrl(notion), editing = false;
  // what Notion says: start from the last copy so the map fills at once, then fetch it fresh
  let fromN = fromNotion(notionRows), sync = { state: notionRows ? 'old' : 'idle', at: 0, msg: '' };
  const shown = () => { const keys = new Set(fromN.trips.map(tripKey)); return [...fromN.trips, ...list.filter((t) => !keys.has(tripKey(t)))]; };
  async function resync() {
    if (!loadNotion || !link || sync.state === 'loading') return;
    sync = { ...sync, state: 'loading' }; paintSync();
    try { const rows = await loadNotion(link); if (!host.isConnected || host.hidden) return; fromN = fromNotion(rows); if (!touched) fitted = false; /* frame the places Notion brought, unless you've moved the map */ sync = { state: 'ok', at: Date.now(), msg: '' }; onSynced(rows); paintList(); draw(); }
    catch (e) { sync = { ...sync, state: 'error', msg: (e && e.message) || 'Couldn’t reach Notion.' }; }
    paintSync();
  }
  host.innerHTML = `<div class="backdrop" data-wm-close></div><div class="sheet wm" role="dialog" aria-modal="true" aria-labelledby="wm-title">
    <div class="wm-head"><div><h2 id="wm-title">Our world map</h2><p class="wm-count"></p></div><button class="wm-x" data-wm-close aria-label="Close">✕</button></div>
    ${onNotion ? '<div class="wm-notion"></div>' : ''}
    <div class="wm-map"><canvas tabindex="0" aria-label="Globe with the places on our list. Drag to spin it, pinch or use the buttons to zoom; arrow keys turn it."></canvas>
      <div class="wm-zoom"><button type="button" data-wm-zoom="in" aria-label="Zoom in">+</button><button type="button" data-wm-zoom="out" aria-label="Zoom out">−</button><button type="button" data-wm-zoom="fit" aria-label="Show all our places"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button></div>
      <span class="wm-tip" hidden></span></div>
    <form class="wm-add" autocomplete="off">
      <div class="wm-search"><input name="country" placeholder="Search a country" aria-label="Country" role="combobox" aria-expanded="false" aria-controls="wm-sugg" aria-autocomplete="list"><ul class="wm-sugg" id="wm-sugg" role="listbox" hidden></ul></div>
      <input name="place" maxlength="60" placeholder="Place, e.g. Kyoto (optional)" aria-label="Place (optional)">
      <div class="wm-two"><select name="mm" aria-label="Month"><option value="">Any month</option>${MONTHS.map((m, i) => `<option value="${String(i + 1).padStart(2, '0')}">${m}</option>`).join('')}</select>
        <select name="yy" aria-label="Year">${Array.from({ length: 9 }, (_, i) => new Date().getFullYear() - 3 + i).map((y) => `<option ${y === new Date().getFullYear() ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
      <button class="wm-go" type="submit">Add to our map</button>
      <p class="wm-err" hidden></p>
    </form>
    <ul class="wm-list"></ul></div>`;
  host.hidden = false;
  const $ = (s) => host.querySelector(s), canvas = $('canvas'), form = $('form'), input = form.country, sugg = $('.wm-sugg'), tip = $('.wm-tip'), err = $('.wm-err');
  const zin = $('[data-wm-zoom="in"]'), zout = $('[data-wm-zoom="out"]');
  let paths = [], pins = [];
  const nbox = $('.wm-notion');
  function paintNotion() {
    if (!nbox) return;
    if (link && !editing) {
      const app = notionApp(link); // opens the Notion app, already signed in; the browser link is the fallback
      nbox.innerHTML = `<a class="wm-nl" href="${esc(app || link)}" ${app ? '' : 'target="_blank" rel="noopener"'}><span class="wm-nmark" aria-hidden="true">N</span><span class="wm-ntext"><b>Our travel plans</b><span>${app ? 'Opens in the Notion app' : 'Countries & places · cities & events, in Notion'}</span></span><span class="wm-narrow" aria-hidden="true">↗</span></a>
        <div class="wm-nacts"><span class="wm-nsync" aria-live="polite"></span>${app ? `<a class="wm-nchange" href="${esc(link)}" target="_blank" rel="noopener">Open in browser</a>` : ''}<button class="wm-nchange" type="button" data-wm-nedit>Change link</button></div>`;
      paintSync(); return;
    }
    nbox.innerHTML = `<form class="wm-nform" autocomplete="off"><b>Plan the details in Notion</b>
      <span>Paste the link to your travel page: the countries and places you want to see, then the cities and special events.${template ? ` <a href="${esc(template)}" target="_blank" rel="noopener">Get the template</a>` : ''}</span>
      <div class="wm-nrow"><input name="url" type="url" inputmode="url" placeholder="https://www.notion.so/…" aria-label="Notion page link" value="${esc(link)}"><button class="wm-go" type="submit">Save</button></div>
      ${link ? '<button class="wm-nchange" type="button" data-wm-nremove>Remove link</button>' : ''}<p class="wm-err" hidden></p></form>`;
    const f = nbox.querySelector('form');
    f.addEventListener('submit', (e) => { e.preventDefault(); const v = notionUrl(f.url.value); const er = f.querySelector('.wm-err');
      if (!v) { er.textContent = 'That doesn’t look like a Notion link. Copy it from Share → Copy link in Notion.'; er.hidden = false; f.url.focus(); return; }
      link = v; editing = false; const saved = onNotion(link); fromN = fromNotion(null); paintNotion(); paintList(); draw(); Promise.resolve(saved).then(resync, resync); }); // read Notion once the link is kept
  }
  function paintSync() {
    const el = nbox && nbox.querySelector('.wm-nsync'); if (!el || !loadNotion) return;
    const n = fromN.trips.length, ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : 'earlier'; };
    el.classList.toggle('bad', sync.state === 'error');
    el.textContent = sync.state === 'loading' ? 'Syncing from Notion…' : sync.state === 'error' ? sync.msg
      : sync.state === 'ok' ? `${n} from Notion · updated ${ago(sync.at)}` : n ? `${n} from Notion` : '';
  }
  if (nbox) nbox.addEventListener('click', (e) => {
    if (e.target.closest('[data-wm-nedit]')) { editing = true; paintNotion(); nbox.querySelector('input').focus(); }
    else if (e.target.closest('[data-wm-nremove]')) { link = ''; editing = false; onNotion(''); fromN = fromNotion(null); sync = { state: 'idle', at: 0, msg: '' }; paintNotion(); paintList(); draw(); }
  });

  // The map is a globe: drag to spin it, pinch or use the buttons to come closer. It opens turned towards your places.
  // The country outlines are kept in radians once; each frame only turns and projects them (orthographic).
  const KMAX = 6, still = matchMedia('(prefers-reduced-motion: reduce)').matches, RAD = Math.PI / 180, TAU = Math.PI * 2;
  const clampLat = (v) => Math.max(-70, Math.min(80, v));
  let geo = null, view = { lon: 20, lat: 25, k: 1 }, fitted = false, touched = false, frame = 0, anim = 0;
  function layout() {
    const w = canvas.clientWidth; if (geo && geo.w === w) return geo;
    if (!geo) geo = { lands: COUNTRIES.filter((c) => c.shapes.length && c.name !== 'Antarctica' && c.name !== 'Fr. S. Antarctic Lands')
      .map((c) => [c, c.shapes.flatMap((poly) => poly.map((r) => r.map(([lon, lat]) => [lon * RAD, Math.sin(lat * RAD), Math.cos(lat * RAD)])))]) };
    else fitted = false; // a new width: turn to our places again
    const h = Math.round(Math.min(w, Math.max(260, Math.min(w * (w < 560 ? 0.92 : 0.75), innerHeight * 0.55)))); // nearly square on a phone, so the globe fills the width
    return Object.assign(geo, { w, h, cx: w / 2, cy: h / 2, R0: Math.min(w, h) / 2 - 14 });
  }
  // where a point of the earth lands on screen: [x, y, facing], facing > 0 on our side of the globe
  function projector() {
    const { cx, cy, R0 } = geo, R = R0 * view.k, l0 = view.lon * RAD, s0 = Math.sin(view.lat * RAD), c0 = Math.cos(view.lat * RAD);
    const p = (l, sp, cp) => { const d = l - l0, cd = Math.cos(d); return [cx + R * cp * Math.sin(d), cy - R * (c0 * sp - s0 * cp * cd), s0 * sp + c0 * cp * cd]; };
    return { R, p, at: (lon, lat) => p(lon * RAD, Math.sin(lat * RAD), Math.cos(lat * RAD)) };
  }
  // and back: the longitude and latitude under a point of the box (null off the globe)
  function invert(x, y) {
    const R = geo.R0 * view.k, u = (x - geo.cx) / R, v = (geo.cy - y) / R, rho = Math.hypot(u, v); if (rho > 1) return null;
    const c = Math.asin(rho), sc = Math.sin(c), cc = Math.cos(c), p0 = view.lat * RAD;
    const lat = rho ? Math.asin(cc * Math.sin(p0) + v * sc * Math.cos(p0) / rho) : p0;
    return [view.lon + Math.atan2(u * sc, rho * cc * Math.cos(p0) - v * sc * Math.sin(p0)) / RAD, lat / RAD];
  }
  // turn to the middle of our places, as close as still shows them all
  function fitView() {
    layout(); const cs = shown().map((t) => find(t.country)).filter(Boolean);
    let X = 0, Y = 0, Z = 0; const v3 = (c) => [Math.cos(c.lat * RAD) * Math.cos(c.lon * RAD), Math.cos(c.lat * RAD) * Math.sin(c.lon * RAD), Math.sin(c.lat * RAD)];
    for (const c of cs) { const [a, b, d] = v3(c); X += a; Y += b; Z += d; }
    const m = Math.hypot(X, Y, Z); if (!cs.length || m < 1e-6) return { lon: 20, lat: 25, k: 1 };
    const far = Math.max(...cs.map((c) => { const [a, b, d] = v3(c); return Math.acos(Math.max(-1, Math.min(1, (a * X + b * Y + d * Z) / m))); }));
    return { lon: Math.atan2(Y, X) / RAD, lat: clampLat(Math.atan2(Z, Math.hypot(X, Y)) / RAD), k: far > 1.2 ? 1 : Math.min(4, Math.max(1, 0.72 / Math.sin(Math.max(far, 0.05)))) };
  }
  const redraw = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); }); };
  // glide to a view (buttons, double-tap, "show all"); fingers and trackpads move it at once
  function glideTo(to, glide = true) {
    cancelAnimationFrame(anim); tip.hidden = true;
    to = { lon: to.lon, lat: clampLat(to.lat), k: Math.min(KMAX, Math.max(1, to.k)) };
    if (!glide || still) { view = to; redraw(); return; }
    const from = { ...view }, dl = ((to.lon - from.lon) % 360 + 540) % 360 - 180, t0 = performance.now(); // the short way round
    const step = (now) => { const t = Math.min(1, (now - t0) / 420), e = 1 - (1 - t) ** 3;
      view = { lon: from.lon + dl * e, lat: from.lat + (to.lat - from.lat) * e, k: from.k * (to.k / from.k) ** e }; draw();
      if (t < 1) anim = requestAnimationFrame(step); };
    anim = requestAnimationFrame(step);
  }
  const zoomTo = (k, glide = true) => glideTo({ ...view, k }, glide);
  // come closer to k while the place under the fingers (lon, lat) stays roughly under them
  const toward = (v, ll, k) => { if (!ll) return { ...v, k }; const f = v.k / k, dl = ((v.lon - ll[0]) % 360 + 540) % 360 - 180; return { k, lon: ll[0] + dl * f, lat: clampLat(ll[1] + (v.lat - ll[1]) * f) }; };

  function draw() {
    const g = layout(), { w, h, cx, cy } = g, dpr = Math.min(2, devicePixelRatio || 1);
    if (!fitted) { view = fitView(); fitted = true; }
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.style.height = `${h}px`; canvas.width = W; canvas.height = H; }
    const { R, p, at } = projector(), k = view.k, ctx = canvas.getContext('2d');
    zin.disabled = k >= KMAX - 0.01; zout.disabled = k <= 1.01;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    if (k < 1.1) { ctx.fillStyle = 'rgba(46,61,47,.09)'; ctx.beginPath(); ctx.ellipse(cx, cy + R + 6, R * 0.6, 5, 0, 0, TAU); ctx.fill(); } // its shadow on the paper
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fillStyle = '#dcebee'; ctx.fill(); ctx.clip(); // the sea
    // a faint grid, like a printed globe
    ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 1; ctx.beginPath();
    const line = (pts) => { let on = false; for (const [lon, lat] of pts) { const [x, y, f] = at(lon, lat); if (f > 0) { on ? ctx.lineTo(x, y) : ctx.moveTo(x, y); on = true; } else on = false; } };
    for (let lon = -180; lon < 180; lon += 30) line(Array.from({ length: 41 }, (_, i) => [lon, -80 + i * 4]));
    for (let lat = -60; lat <= 60; lat += 30) line(Array.from({ length: 91 }, (_, i) => [-180 + i * 4, lat]));
    ctx.stroke();
    // the countries; the part of a country round the back is folded onto the edge, where the clip hides it
    const status = {}; for (const t of shown()) status[t.country] = status[t.country] === 'plan' || !t.been ? 'plan' : 'been';
    paths = []; ctx.strokeStyle = '#fbf9f0'; ctx.lineWidth = 0.7 * Math.min(k, 2.2);
    for (const [c, rings] of g.lands) {
      const path = new Path2D(); let any = false;
      for (const r of rings) {
        const pts = r.map(([l, sp, cp]) => p(l, sp, cp)); if (!pts.some((q) => q[2] > 0)) continue; any = true;
        pts.forEach(([x, y, f], i) => { if (f <= 0) { const dx = x - cx, dy = y - cy, m = Math.hypot(dx, dy) || 1; x = cx + dx / m * R; y = cy + dy / m * R; } i ? path.lineTo(x, y) : path.moveTo(x, y); });
        path.closePath();
      }
      if (!any) continue;
      const s = status[c.name];
      ctx.fillStyle = s === 'plan' ? '#f0b49d' : s === 'been' ? '#a9cb88' : flash === c.name ? '#ecdfae' : '#e9e6d2';
      ctx.fill(path); ctx.stroke(path);
      if (!c.hide) paths.push([path, c]);
    }
    // light from the upper left, so it reads as a ball
    const sh = ctx.createRadialGradient(cx - R * 0.38, cy - R * 0.42, R * 0.05, cx, cy, R);
    sh.addColorStop(0, 'rgba(255,255,255,.16)'); sh.addColorStop(0.45, 'rgba(255,255,255,0)'); sh.addColorStop(0.85, 'rgba(46,61,47,0)'); sh.addColorStop(1, 'rgba(46,61,47,.09)');
    ctx.fillStyle = sh; ctx.fillRect(0, 0, w, h);
    ctx.restore();
    ctx.strokeStyle = 'rgba(46,61,47,.16)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
    // pins: one per trip, gathered round the country's middle when several share it; they fade as they turn away
    pins = []; const seen = {}, spread = Math.sqrt(Math.min(k, 4));
    for (const t of order(shown())) {
      const c = find(t.country); if (!c) continue;
      const n = seen[c.name] = (seen[c.name] || 0) + 1, [bx, by, f] = at(c.lon, c.lat); if (f < 0.06) continue; // round the back
      const r = 4.2 * spread * Math.sqrt(n - 1), ang = (n - 1) * 2.4, x = bx + r * Math.cos(ang), y = by + r * Math.sin(ang) * 0.7;
      if (x < -12 || x > w + 12 || y < -4 || y > h + 20) continue; // off the edge of the view
      ctx.globalAlpha = Math.min(1, f * 4);
      const col = t.been ? PIN.been : PIN.plan;
      ctx.fillStyle = 'rgba(46,61,47,.18)'; ctx.beginPath(); ctx.ellipse(x, y + 1, 4, 1.6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = col; ctx.strokeStyle = '#fffdf7'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y - 9, 6, Math.PI * 0.85, Math.PI * 0.15); ctx.lineTo(x, y); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fffdf7'; ctx.beginPath(); ctx.arc(x, y - 9, 2.2, 0, Math.PI * 2); ctx.fill();
      pins.push({ x, y: y - 9, t });
    }
    ctx.globalAlpha = 1;
  }
  const subline = (t) => (t.src === 'notion'
    ? [t.kind === 'event' ? 'Event' : '', t.note, t.been ? 'Been' : t.status && !/been/i.test(t.status) ? t.status : '', t.month ? monthName(t.month) : ''].filter(Boolean).join(' · ') || 'To visit'
    : t.been ? `Been · ${monthName(t.month)}` : monthName(t.month));
  function paintList() {
    const all = shown(), been = all.filter((t) => t.been).length;
    $('.wm-count').textContent = all.length ? `${all.length} place${all.length === 1 ? '' : 's'} on our list${been ? ` · ${been} been` : ''}` : 'Where shall we go together?';
    const missed = fromN.missed.length ? `<li class="wm-empty wm-missed">Not on the map yet: ${esc(fromN.missed.join(', '))}. In Notion, link ${fromN.missed.length === 1 ? 'it' : 'them'} to a country or a city.</li>` : '';
    $('.wm-list').innerHTML = missed + order(all).map((t) => t.src === 'notion' ? `<li class="${t.been ? 'been' : ''} wm-fromn" data-id="${t.id}">
      <a class="wm-chk wm-nmini" href="${esc(notionApp(t.url) || t.url)}" ${notionApp(t.url) ? '' : 'target="_blank" rel="noopener"'} aria-label="Open ${esc(t.place || t.country)} in Notion">N</a>
      <div class="wm-what"><b>${esc(t.place ? `${t.place}, ${t.country}` : t.country)}</b><span>${esc(subline(t))}</span></div></li>` : `<li class="${t.been ? 'been' : ''}" data-id="${t.id}">
      <button class="wm-chk ${t.been ? 'on' : ''}" data-wm-been aria-pressed="${t.been}" aria-label="Been to ${esc(t.place || t.country)}">${t.been ? '<svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>' : ''}</button>
      <div class="wm-what"><b>${esc(t.place ? `${t.place}, ${t.country}` : t.country)}</b><span>${esc(subline(t))}</span></div>
      <button class="wm-del" data-wm-del aria-label="Remove ${esc(t.place || t.country)}">×</button></li>`).join('') || '<li class="wm-empty">Search a country above to add the first place.</li>';
  }
  const commit = () => { onChange(list.slice()); paintList(); draw(); };
  function showSugg() {
    const found = search(input.value); hi = found.length ? 0 : -1;
    sugg.innerHTML = found.map((c, i) => `<li role="option" data-name="${esc(c.name)}" class="${i === hi ? 'on' : ''}" aria-selected="${i === hi}">${esc(c.name)}</li>`).join('');
    sugg.hidden = !found.length || (picked && picked.name === input.value); input.setAttribute('aria-expanded', String(!sugg.hidden));
  }
  function pick(name) { picked = find(name); input.value = picked ? picked.name : name; sugg.hidden = true; input.setAttribute('aria-expanded', 'false'); err.hidden = true; form.place.focus(); }
  input.addEventListener('input', () => { picked = null; showSugg(); });
  // a month that's already gone this year means next year, until you pick a year yourself
  let yearSet = false;
  form.yy.addEventListener('change', () => { yearSet = true; });
  form.mm.addEventListener('change', () => { if (yearSet || !form.mm.value) return; const now = new Date(); form.yy.value = String(now.getFullYear() + (Number(form.mm.value) < now.getMonth() + 1 ? 1 : 0)); });
  input.addEventListener('keydown', (e) => {
    const items = [...sugg.children]; if (sugg.hidden || !items.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); hi = (hi + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; items.forEach((li, i) => { li.classList.toggle('on', i === hi); li.setAttribute('aria-selected', String(i === hi)); }); }
    else if (e.key === 'Enter' && hi >= 0) { e.preventDefault(); pick(items[hi].dataset.name); }
    else if (e.key === 'Escape') { e.stopPropagation(); sugg.hidden = true; }
  });
  sugg.addEventListener('pointerdown', (e) => { const li = e.target.closest('li'); if (li) { e.preventDefault(); pick(li.dataset.name); } });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const c = picked || find(input.value);
    if (!c) { err.textContent = input.value.trim() ? `We couldn’t find “${input.value.trim()}”. Pick a country from the list.` : 'Search a country first.'; err.hidden = false; input.focus(); return; }
    list.push({ id: uid(), country: c.name, place: form.place.value.trim().slice(0, 60), month: form.mm.value ? `${form.yy.value}-${form.mm.value}` : '', been: false });
    form.reset(); yearSet = false; picked = null; err.hidden = true; commit();
  });
  host.addEventListener('click', (e) => {
    if (e.target.closest('[data-wm-close]')) { close(); return; }
    const li = e.target.closest('.wm-list li[data-id]'); if (!li) return;
    const t = list.find((x) => x.id === li.dataset.id); if (!t) return; // a Notion row: changed in Notion
    if (e.target.closest('[data-wm-been]')) { t.been = !t.been; commit(); }
    else if (e.target.closest('[data-wm-del]')) { list = list.filter((x) => x !== t); commit(); }
  });
  // spin and zoom: drag with one finger or the mouse, pinch with two (or on a trackpad), double-tap to come closer there
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const ptrs = new Map(); let grab = null, dragged = false, lastTap = null, vel = null;
  const mid = () => { const p = [...ptrs.values()]; return [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length]; };
  const spanOf = () => { const p = [...ptrs.values()]; return p.length > 1 ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0; };
  const startGrab = () => { grab = { view: { ...view }, c: mid(), d: spanOf(), ll: ptrs.size > 1 ? invert(...mid()) : null }; vel = null; };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    ptrs.set(e.pointerId, local(e)); cancelAnimationFrame(anim); startGrab(); if (ptrs.size === 1) dragged = false;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, local(e));
    const c = mid(), g = grab, d = spanOf();
    if (!dragged && ptrs.size < 2 && Math.hypot(c[0] - g.c[0], c[1] - g.c[1]) < 6) return; // still a tap
    if (!dragged) { dragged = true; try { canvas.setPointerCapture(e.pointerId); } catch {} canvas.classList.add('grabbing'); }
    const k = Math.min(KMAX, Math.max(1, d && g.d ? g.view.k * d / g.d : g.view.k)), R = geo.R0 * k; // the globe follows the finger
    const before = view;
    const base = toward(g.view, g.ll, k);
    view = { k, lon: base.lon - (c[0] - g.c[0]) / R / RAD, lat: clampLat(base.lat + (c[1] - g.c[1]) / R / RAD) };
    const now = e.timeStamp; if (vel && now > vel.t) vel = { t: now, lon: (view.lon - before.lon) / (now - vel.t) * 0.6 + vel.lon * 0.4, lat: (view.lat - before.lat) / (now - vel.t) * 0.6 + vel.lat * 0.4 }; else vel = { t: now, lon: 0, lat: 0 };
    touched = true; tip.hidden = true; redraw();
  });
  // let go mid-spin and it keeps turning a little, then slows to a stop
  function coast() {
    if (still || !vel || performance.now() - vel.t > 80 || Math.hypot(vel.lon, vel.lat) < 0.004) return;
    const top = 0.12 / view.k, sp = Math.hypot(vel.lon, vel.lat), cap = sp > top ? top / sp : 1; // a flick turns it a third of the way round at most
    let vl = vel.lon * cap, vb = vel.lat * cap * 0.5, t0 = performance.now();
    const step = (now) => { const dt = Math.min(40, now - t0); t0 = now; view = { ...view, lon: view.lon + vl * dt, lat: clampLat(view.lat + vb * dt) };
      const f = Math.exp(-dt / 320); vl *= f; vb *= f; draw(); if (Math.hypot(vl, vb) > 0.002) anim = requestAnimationFrame(step); };
    anim = requestAnimationFrame(step);
  }
  const lift = (e) => { if (!ptrs.delete(e.pointerId)) return; if (ptrs.size) startGrab(); else { canvas.classList.remove('grabbing'); if (dragged) coast(); } };
  canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('gesturestart', (e) => e.preventDefault()); // Safari: the pinch is the globe's, not the page's
  // a trackpad pinch (it arrives as ctrl + wheel) zooms; a plain scroll still scrolls the sheet
  canvas.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); touched = true; const k = Math.min(KMAX, Math.max(1, view.k * Math.exp(-e.deltaY * 0.012))); glideTo(toward(view, invert(...local(e)), k), false); }, { passive: false });
  // the keyboard: arrows turn it, + and − zoom, 0 shows all our places
  canvas.addEventListener('keydown', (e) => {
    const step = 12 / view.k, turn = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (turn) { e.preventDefault(); touched = true; glideTo({ ...view, lon: view.lon + turn[0], lat: view.lat + turn[1] }); }
    else if (e.key === '+' || e.key === '=') { touched = true; zoomTo(view.k * 2); } else if (e.key === '-') { touched = true; zoomTo(view.k / 2); } else if (e.key === '0') glideTo(fitView());
  });
  host.querySelector('.wm-zoom').addEventListener('click', (e) => {
    const b = e.target.closest('[data-wm-zoom]'); if (!b) return; touched = true;
    const z = b.dataset.wmZoom; z === 'fit' ? glideTo(fitView()) : zoomTo(view.k * (z === 'in' ? 2 : 0.5));
  });
  // tap the globe: a pin shows its name; a country goes into the search box; a second tap close by turns there and comes closer
  canvas.addEventListener('click', (e) => {
    if (dragged) { dragged = false; return; } // that was a spin, not a tap
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (lastTap && e.timeStamp - lastTap.t < 320 && Math.hypot(lastTap.x - x, lastTap.y - y) < 30) { lastTap = null; const ll = invert(x, y); if (ll) { touched = true; glideTo({ lon: ll[0], lat: ll[1], k: view.k * 2 }); } return; }
    lastTap = { t: e.timeStamp, x, y };
    const pin = pins.find((q) => Math.hypot(q.x - x, q.y - y) < 12);
    if (pin) { tip.textContent = `${pin.t.place ? `${pin.t.place}, ` : ''}${pin.t.country} · ${pin.t.been ? 'been' : pin.t.src === 'notion' && !pin.t.month ? 'to visit' : monthName(pin.t.month)}`; tip.hidden = false; const half = tip.offsetWidth / 2 + 4, box = tip.parentElement.clientWidth; // kept inside the box near the edges
      tip.style.left = `${Math.max(half, Math.min(box - half, pin.x + canvas.offsetLeft))}px`; tip.style.top = `${pin.y + canvas.offsetTop - 12}px`; return; }
    tip.hidden = true; if (!invert(x, y)) return; // the paper round the globe
    const ctx = canvas.getContext('2d'), dpr = canvas.width / r.width; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const hit = paths.find(([q]) => ctx.isPointInPath(q, x * dpr, y * dpr));
    if (hit) { flash = hit[1].name; draw(); pick(hit[1].name); }
  });
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const onResize = () => draw();
  const onBack = () => { if (document.visibilityState === 'visible' && Date.now() - sync.at > 5000) resync(); }; // back from editing in Notion
  document.addEventListener('keydown', onKey); window.addEventListener('resize', onResize); document.addEventListener('visibilitychange', onBack); window.addEventListener('focus', onBack);
  function close() { document.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize); document.removeEventListener('visibilitychange', onBack); window.removeEventListener('focus', onBack); host.hidden = true; host.innerHTML = ''; onClose(); }
  paintNotion(); paintList(); draw(); resync();
  return { close, update(next) { list = next.slice(); paintList(); draw(); } };
}

window.WorldMap = { open, notionUrl, notionApp, fromNotion, country, find, search, land: () => { load(); return LAND || []; }, countries: () => { load(); return COUNTRIES || []; }, monthName };
})();
