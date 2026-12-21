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
    try { const rows = await loadNotion(link); if (!host.isConnected || host.hidden) return; fromN = fromNotion(rows); sync = { state: 'ok', at: Date.now(), msg: '' }; onSynced(rows); paintList(); draw(); }
    catch (e) { sync = { ...sync, state: 'error', msg: (e && e.message) || 'Couldn’t reach Notion.' }; }
    paintSync();
  }
  host.innerHTML = `<div class="backdrop" data-wm-close></div><div class="sheet wm" role="dialog" aria-modal="true" aria-labelledby="wm-title">
    <div class="wm-head"><div><h2 id="wm-title">Our world map</h2><p class="wm-count"></p></div><button class="wm-x" data-wm-close aria-label="Close">✕</button></div>
    ${onNotion ? '<div class="wm-notion"></div>' : ''}
    <div class="wm-map"><canvas aria-label="World map with the places on our list"></canvas><span class="wm-tip" hidden></span></div>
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

  function draw() {
    const w = canvas.clientWidth, pad = 8, h = Math.round(w * (TOP - BOTTOM) / (2 * XMAX)) + pad, dpr = Math.min(2, devicePixelRatio || 1); // pad: room for a pin right at the top
    canvas.style.height = `${h}px`; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d'), sx = w / (2 * XMAX), at = (lon, lat) => { const [x, y] = project(lon, lat); return [(x + XMAX) * sx, pad + (TOP - y) * sx]; };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    // the sea: the projection's rounded outline, clipped to the crop
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip(); ctx.beginPath();
    for (let lat = -90; lat <= 90; lat += 3) { const [x, y] = at(-180, lat); lat === -90 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
    for (let lat = 90; lat >= -90; lat -= 3) { const [x, y] = at(180, lat); ctx.lineTo(x, y); }
    ctx.closePath(); ctx.fillStyle = '#dcebee'; ctx.fill(); ctx.clip(); // land stays inside the map's outline
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1; // a faint grid, like a printed map
    for (let lon = -150; lon <= 150; lon += 30) { ctx.beginPath(); for (let lat = -90; lat <= 90; lat += 5) { const [x, y] = at(lon, lat); lat === -90 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.stroke(); }
    for (let lat = -30; lat <= 60; lat += 30) { ctx.beginPath(); for (let lon = -180; lon <= 180; lon += 5) { const [x, y] = at(lon, lat); lon === -180 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.stroke(); }
    const status = {}; for (const t of shown()) status[t.country] = status[t.country] === 'plan' || !t.been ? 'plan' : 'been';
    paths = [];
    for (const c of COUNTRIES) {
      if (!c.shapes.length || c.name === 'Antarctica' || c.name === 'Fr. S. Antarctic Lands') continue;
      const p = new Path2D();
      for (const poly of c.shapes) for (const r of poly) r.forEach(([lon, lat], i) => { const [x, y] = at(lon, lat); i ? p.lineTo(x, y) : p.moveTo(x, y); });
      const s = status[c.name];
      ctx.fillStyle = s === 'plan' ? '#f0b49d' : s === 'been' ? '#a9cb88' : flash === c.name ? '#ecdfae' : '#e9e6d2';
      ctx.fill(p, 'evenodd'); ctx.strokeStyle = '#fbf9f0'; ctx.lineWidth = 0.7; ctx.stroke(p);
      if (!c.hide) paths.push([p, c]);
    }
    ctx.restore();
    // pins: one per trip, gathered round the country's middle when several share it
    pins = []; const seen = {};
    for (const t of order(shown())) {
      const c = find(t.country); if (!c) continue;
      const n = seen[c.name] = (seen[c.name] || 0) + 1; let [x, y] = at(c.lon, c.lat); const r = 4.2 * Math.sqrt(n - 1), ang = (n - 1) * 2.4; x += r * Math.cos(ang); y += r * Math.sin(ang) * 0.7; // a small cluster around the country
      const col = t.been ? PIN.been : PIN.plan;
      ctx.fillStyle = 'rgba(46,61,47,.18)'; ctx.beginPath(); ctx.ellipse(x, y + 1, 4, 1.6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = col; ctx.strokeStyle = '#fffdf7'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y - 9, 6, Math.PI * 0.85, Math.PI * 0.15); ctx.lineTo(x, y); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fffdf7'; ctx.beginPath(); ctx.arc(x, y - 9, 2.2, 0, Math.PI * 2); ctx.fill();
      pins.push({ x, y: y - 9, t });
    }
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
  // tap the map: a pin shows its name; a country goes into the search box
  canvas.addEventListener('click', (e) => {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const pin = pins.find((p) => Math.hypot(p.x - x, p.y - y) < 11);
    if (pin) { tip.textContent = `${pin.t.place ? `${pin.t.place}, ` : ''}${pin.t.country} · ${pin.t.been ? 'been' : pin.t.src === 'notion' && !pin.t.month ? 'to visit' : monthName(pin.t.month)}`; tip.style.left = `${pin.x}px`; tip.style.top = `${pin.y - 12}px`; tip.hidden = false; return; }
    tip.hidden = true;
    const ctx = canvas.getContext('2d'); ctx.setTransform(1, 0, 0, 1, 0, 0); const dpr = canvas.width / r.width;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const hit = paths.find(([p]) => ctx.isPointInPath(p, x * dpr, y * dpr, 'evenodd'));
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
