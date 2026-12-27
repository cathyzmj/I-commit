// How a course's Moodle items become your week. No dependencies; tested in test/studyplan.test.mjs.
//
// A plan is what you set up on the "Set up your week" page:
//   { week,                    the example week you arranged (a term week)
//     parts: [{ id, name, per, counts, at }],
//        per: how many a week (0 = follow Moodle's own weeks) · counts: does it count towards being behind
//        at: { id, week }: the first item of your example and its week; the rest are counted on from it
//     ex: { itemId: partId },  what you dragged where; look-alikes in other weeks follow ("other" = not in my week)
//     weeks: { itemId: week }, single items you put in a week by hand
//     skip: [6] }              term weeks with no classes (reading week): counting jumps over them
// Weeks inside at/weeks are course weeks (before the "starts in term week" shift).
(function (root) {
  // Sorting an item into a lane uses everything Moodle tells us: the item's title, its type, its file names
  // and types (Stata .do/.dta files are workshop work, slides and recordings are lecture), and then the
  // week's own title or description as a hint for items that say nothing themselves.
  const RE_PRACTICE = /problems?\b|exercises?|quiz|homework|\bhw ?\d|worksheets?|work sheets?|assignments?|formative|summative|past papers?|mock|\bpsets?\b|\bps ?\d|tutorials?|workshops?|\blabs?\b|practicals?|stata|\bpython\b|\br ?studio\b|replication|solutions?|answers?|answer key|example sheets?|question sheets?|\bquestions?\b|problem class|coursework|\bcw ?\d|\bdata ?sets?\b|\bdo[- ]?files?\b/i;
  const RE_LECTURE = /lectures?|\blec\b|\blec ?\d|\bl\d{1,2}\b|slides?|slide deck|recordings?|panopto|echo ?360|videos?|webinar|podcast|presentations?|powerpoint|\bppt|screencast|lecture notes?/i;
  const RE_READING = /\bread|chapters?|\bch\.? ?\d|articles?|\bpapers?\b|textbook|journal|case study|essay|\bbooks?\b|references?|bibliography|extracts?|\bnotes? on\b/i;
  const EXT_PRACTICE = new Set(['do', 'dta', 'ado', 'r', 'rmd', 'py', 'ipynb', 'csv', 'sav', 'xlsx', 'xls', 'sas', 'm']);
  const EXT_LECTURE = new Set(['pptx', 'ppt', 'key', 'mp4', 'm4a', 'mp3', 'mov', 'm4v', 'webm']);
  const fileExts = (i) => (i.files || []).map((f) => ((String(f.name || '').match(/\.([a-z0-9]{1,5})$/i) || [])[1] || '').toLowerCase()).filter(Boolean);
  const fileNames = (i) => (i.files || []).map((f) => f.name || '').join(' ');
  function laneFromText(t) {
    t = String(t || '').replace(/reading[- ]week/gi, ' '); // a break, not reading material
    if (RE_PRACTICE.test(t)) return 'practice';
    if (RE_LECTURE.test(t)) return 'lecture';
    if (RE_READING.test(t)) return 'reading';
    return null;
  }
  function autoLane(i) {
    const name = String(i.name || '').toLowerCase(), exts = fileExts(i), files = fileNames(i).toLowerCase();
    if (['assign', 'quiz', 'workshop'].includes(i.type)) return 'practice';
    if (i.type === 'kalvidres' || i.type === 'panopto') return 'lecture';
    if (i.type === 'lti') return /read|list|leganto|talis|reference|bibliograph/.test(name) ? 'reading' : /lectur|record|panopto|echo|video|capture|replay/.test(name) ? 'lecture' : 'other'; // an external tool: recordings, a reading list, a discussion board…
    const byName = laneFromText(name);              // what the item calls itself wins
    if (byName) return byName;
    if (exts.some((e) => EXT_PRACTICE.has(e))) return 'practice';
    if (exts.some((e) => EXT_LECTURE.has(e))) return 'lecture';
    const byFile = laneFromText(files);             // then what its files are called
    if (byFile) return byFile;
    if (['url', 'book'].includes(i.type)) return 'reading';
    if ((i.files || []).some((f) => /^(video|audio)\//.test(f.type || ''))) return 'lecture';
    return i.hint || 'other';                       // finally, what the week says it is about
  }
  // "Week 2: Stata workshop" / a description that says "problem set": unlabelled items in that week follow it.
  const weekHint = (s) => laneFromText(`${s.name || ''}`.toLowerCase().replace(/^\s*(?:weeks?|lectures?|topics?|sessions?)?\s*\d+\s*[:.)\-–—]?\s*/i, ''));
  // Some courses group Moodle by TYPE ("Lectures", "Problem sets", "Stata Workshops") and put the week in each
  // item's own title ("Lecture 3 2026", "Problem set 2"). Then every item goes to the week its title names.
  const RE_ITEM_WEEK = /\b(?:weeks?|lectures?|lec|class(?:es)?|seminars?|sessions?|workshops?|tutorials?|labs?|problem sets?|problem sheets?|problems?|psets?|ps|assignments?|homework|hw|quiz(?:zes)?|exercises?|topics?|units?)\s*#?\s*(\d{1,2})(?!\d)|\b[LW](\d{1,2})\b(?![\d.])/i;
  const RE_ITEM_LECTURE = /\blectures?\b|\blec\b|\bL\d/i;
  function numberInName(i) {
    for (const t of [i.name, ...(i.files || []).map((f) => String(f.name || '').replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[_-]+/g, ' '))]) {
      const m = RE_ITEM_WEEK.exec(String(t || ''));
      if (m) return { n: +(m[1] || m[2]), lecture: RE_ITEM_LECTURE.test(t), workshop: /workshop/i.test(t), explicitWeek: /\bweeks?\s*#?\s*\d/i.test(t) };
    }
    return null;
  }
  // "Stata Workshops will be on Friday in weeks 1, 2, 4, 6, and 9": workshop 3 is the third of those, week 4.
  function parseWeekList(text) {
    const m = /weeks?\s+(\d{1,2}(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*)\d{1,2})+)/i.exec(String(text || ''));
    return m ? m[1].match(/\d{1,2}/g).map(Number) : null;
  }
  function itemWeeks(data) {
    const found = data.sections.map((s) => ({ s, list: parseWeekList(s.summary), its: s.items.map((i) => ({ i, k: numberInName(i) })) }));
    const maxLecture = Math.max(0, ...found.flatMap((f) => f.its.filter((x) => x.k && x.k.lecture && !x.k.explicitWeek).map((x) => x.k.n)));
    const lpw = Math.max(1, Math.ceil(maxLecture / 10)); // lectures per week until you set it: ~10 teaching weeks
    const out = new Map(), dated = new Set(); // dated: Moodle gives the week itself, so it isn't counted
    for (const f of found) for (const { i, k } of f.its) {
      let w = null;
      if (k) {
        if (k.explicitWeek) { w = k.n; dated.add(i.id); }
        else if (k.lecture) w = Math.ceil(k.n / lpw);
        else if (k.workshop && f.list && f.list[k.n - 1]) { w = f.list[k.n - 1]; dated.add(i.id); }
        else w = k.n;
      }
      out.set(i.id, w && w >= 1 && w <= 52 ? w : null);
    }
    return { weeks: out, dated, lpw, maxLecture };
  }
  // What an item is called, with its numbers taken out, so "Problem set 3" and "Problem set 4" are alike.
  const itemPattern = (name) => String(name || '').toLowerCase().replace(/\b(?:weeks?|wk|w)\s*\d+\b/g, ' ').replace(/\d+/g, '#').replace(/[^a-z#]+/g, ' ').trim();

  // ---- your parts
  const OTHER = 'other', KINDS = ['reading', 'lecture', 'practice'], MAX_PARTS = 8, MAX_PER = 10;
  const PRESET = { reading: 'Reading', lecture: 'Lectures', practice: 'Problem sets' };
  const makePart = (id, name, more = {}) => ({ id, name, per: 0, counts: true, at: null, ...more });
  // Before you set anything up: the usual three parts.
  const defaultPlan = ({ readingCounts = false, lecturesPerWeek = 0 } = {}) => ({ saved: false, week: 0, ex: {}, weeks: {}, skip: [],
    parts: [makePart('reading', PRESET.reading, { counts: readingCounts }), makePart('lecture', PRESET.lecture, { per: lecturesPerWeek }), makePart('practice', PRESET.practice)] });
  const whole = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(+v) || 0));
  // "6, 11" (or a stored list) -> [6, 11]
  const cleanSkip = (v) => [...new Set((Array.isArray(v) ? v.join(' ') : String(v || '')).match(/\d+/g) || [])].map(Number).filter((w) => w >= 1 && w <= 52).sort((a, b) => a - b).slice(0, 20);
  // The term week that is n teaching weeks on from (or back from) a week.
  function teachingWeek(from, n, skip) {
    let w = from;
    for (let left = Math.abs(n), dir = n < 0 ? -1 : 1; left > 0 && w > -60 && w < 120;) { w += dir; if (!skip.includes(w)) left--; }
    return w;
  }
  // A stored plan, checked (it comes from the database); null when there isn't a usable one.
  function cleanPlan(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.parts)) return null;
    const seen = new Set(), parts = [];
    for (const p of raw.parts.slice(0, MAX_PARTS)) {
      const id = String((p && p.id) || '');
      if (!/^[a-z0-9]{1,20}$/.test(id) || id === OTHER || seen.has(id)) continue;
      seen.add(id);
      parts.push(makePart(id, String(p.name || '').trim().slice(0, 40) || 'Untitled', { per: whole(p.per, 0, MAX_PER), counts: p.counts !== false,
        at: p.at && p.at.id != null && Number.isFinite(+p.at.week) ? { id: +p.at.id, week: Math.round(+p.at.week) } : null }));
    }
    if (!parts.length) return null;
    const ex = {}, weeks = {};
    for (const [k, v] of Object.entries(raw.ex || {})) if (seen.has(v) || v === OTHER) ex[k] = v;
    for (const [k, v] of Object.entries(raw.weeks || {})) if (Number.isFinite(+v)) weeks[k] = Math.round(+v);
    return { saved: true, week: whole(raw.week, 0, 60), parts, ex, weeks, skip: cleanSkip(raw.skip) };
  }
  const singular = (w) => w.replace(/zzes$/, 'z').replace(/(ss|x|ch|sh)es$/, '$1').replace(/ies$/, 'y').replace(/([^s])s$/, '$1');
  // "Quizzes & tests" -> ["quiz", "test"]: the words that put an item in the part by name.
  const partWords = (name) => String(name || '').toLowerCase().split(/\s*(?:[/&,+]|\band\b)\s*/).map((t) => singular(t.trim())).filter((t) => t.length >= 3);
  const saysWord = (text, w) => new RegExp(`(?:^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(text);
  const partKind = (p) => laneFromText(p.name) || (KINDS.includes(p.id) ? p.id : null);

  // What makes two items the same sort of thing, strongest first.
  function likeKeys(i, byItem) {
    const pat = itemPattern(i.name), says = laneFromText(i.name) || '', keys = [];
    if (pat.replace(/[^a-z]/g, '').length >= 4) keys.push(`a|${pat}`);                           // "Problem set 3" / "Problem set 4"
    const lead = /(?:^|\s)([a-z]{2,} #)(?=\s|$)/.exec(pat);
    if (lead) keys.push(`b|${lead[1]}|${says}`);                                                // "Lecture 3: Costs" / "Lecture 4: Demand"
    if (byItem && i.secWeek != null) keys.push(`c|${i.sid}|${says}`);                            // the same "Lectures" section
    if (!says && !laneFromText(fileNames(i))) keys.push(`d|${i.type}|${fileExts(i)[0] || ''}`); // titles that say nothing: the same kind of file
    return keys;
  }

  // Puts every item in a part (lane) and a week.
  function arrange(sections, { plan, lanes = {}, offset = 0 }) {
    const skip = plan.skip || [];
    const nth = (n) => teachingWeek(offset, n, skip); // the course's nth teaching week, as a term week
    const guessed = sections.some((s) => s.week != null && s.weekFrom === 'order');
    let byItem = null; // no section says a week, but the items' own titles do
    if (guessed) {
      const probe = itemWeeks({ sections }), known = [...probe.weeks.values()].filter((w) => w != null);
      if (known.length >= 3 && new Set(known).size >= 2) byItem = probe;
    }
    const named = (s) => s.week != null && s.weekFrom === 'name';
    const items = sections.flatMap((s, si) => s.items.map((i, ii) => {
      const num = numberInName(i), titled = num && num.explicitWeek ? num.n : null;
      // Moodle says "Week 4" in so many words: that beats counting
      const sure = titled != null ? titled : named(s) && /\bweeks?\s*\d/i.test(s.name) ? s.week : null;
      return { ...i, section: s.name, sid: s.id, secWeek: s.week, secNamed: named(s), order: si * 1000 + ii, hint: weekHint(s), num, sure };
    }));

    // which part
    const ids = new Set(plan.parts.map((p) => p.id)), votes = new Map();
    for (const i of items) {
      const p = plan.ex[i.id];
      if (p) for (const k of likeKeys(i, byItem)) { const v = votes.get(k) || votes.set(k, {}).get(k); v[p] = (v[p] || 0) + 1; }
    }
    const words = plan.parts.map((p) => [p, partWords(p.name)]);
    const partFor = (i) => {
      const own = lanes[i.id] || plan.ex[i.id];
      if (own && (ids.has(own) || own === OTHER)) return own;
      for (const k of likeKeys(i, byItem)) {
        const v = votes.get(k);
        if (v) return Object.entries(v).sort((a, b) => b[1] - a[1] || (a[0] === OTHER) - (b[0] === OTHER))[0][0];
      }
      const kind = autoLane(i), text = `${i.name || ''}`.toLowerCase();
      const hits = words.flatMap(([p, ws]) => ws.filter((w) => saysWord(text, w)).map((w) => [p, w.length])).sort((a, b) => b[1] - a[1]);
      if (hits.length) return (hits.find(([p]) => partKind(p) === kind) || hits[0])[0].id;
      const p = plan.parts.find((x) => partKind(x) === kind);
      return p ? p.id : OTHER;
    };
    for (const i of items) { i.lane = partFor(i); i.week = null; i.unit = null; }

    // which week: parts with a number a week are counted through in order
    for (const p of plan.parts) {
      const all = items.filter((i) => i.lane === p.id && i.sure == null);
      const inWeeks = all.filter((i) => i.secWeek != null), numbered = all.filter((i) => i.num);
      const useNum = numbered.length > 0 && numbered.length * 2 >= all.length;
      const homes = new Map(); // does the numbering start again in every section ("Lecture 1" in each topic)?
      for (const i of numbered) if (i.secNamed) (homes.get(i.num.n) || homes.set(i.num.n, new Set()).get(i.num.n)).add(i.sid);
      const restarts = [...homes.values()].some((x) => x.size > 1);
      if (useNum && !restarts) for (const i of numbered) i.unit = i.num.n;
      else {
        const seen = new Map();
        for (const i of (inWeeks.length ? inWeeks : all)) {
          const k = i.num ? `${i.sid}:${i.num.n}` : `i${i.id}`;
          if (!seen.has(k)) seen.set(k, seen.size + 1);
          i.unit = seen.get(k);
        }
      }
      if (!p.per) continue;
      const first = p.at ? all.find((i) => i.id === p.at.id && i.unit != null) : null;
      const from = first ? first.unit : 1, start = first ? p.at.week + offset : nth(1);
      for (const i of all) if (i.unit != null) { i.week = teachingWeek(start, Math.floor((i.unit - from) / p.per), skip); i.counted = true; }
    }
    // a section whose items were counted into other weeks takes the rest of its items (and its topic) along
    const secWeeks = new Map();
    for (const s of sections) {
      if (byItem || s.week == null) { secWeeks.set(s.id, null); continue; }
      const moved = items.filter((i) => i.sid === s.id && i.counted).map((i) => i.week);
      secWeeks.set(s.id, moved.length && !/\bweeks?\s*\d/i.test(s.name) ? Math.min(...moved) : s.week + offset);
    }
    for (const i of items) {
      if (!i.counted) {
        const own = byItem ? byItem.weeks.get(i.id) : null;
        i.week = i.sure != null ? i.sure + offset : byItem ? (own == null ? null : byItem.dated.has(i.id) ? own + offset : nth(own)) : secWeeks.get(i.sid);
      }
      if (plan.weeks[i.id] != null) i.week = plan.weeks[i.id] + offset;
      if (i.week != null && (i.week < 1 || i.week > 60)) i.week = null;
    }
    return { items, secWeeks, guessed, byItem: !!byItem };
  }

  // ---- changing the plan (each gives back a new { plan, lanes })
  const copy = ({ plan, lanes }) => ({ plan: { ...plan, parts: plan.parts.map((p) => ({ ...p })), ex: { ...plan.ex }, weeks: { ...plan.weeks } }, lanes: { ...lanes } });
  const unitsOf = (list) => new Set(list.map((i) => i.unit).filter((u) => u != null));
  const lowest = (list) => list.filter((i) => i.unit != null).sort((a, b) => a.unit - b.unit)[0];

  // Drop an item in a part of the example week, or out of it (partId "other").
  function place(sections, draft, offset, itemId, partId) {
    const d = copy(draft), week = d.plan.week, before = arrange(sections, { ...d, offset });
    const it = before.items.find((i) => i.id === itemId);
    if (!it || (partId !== OTHER && !d.plan.parts.some((p) => p.id === partId))) return draft;
    const now = () => arrange(sections, { ...d, offset }).items;
    delete d.plan.weeks[itemId];
    if (partId === OTHER) {
      const p = d.plan.parts.find((x) => x.id === it.lane);
      const rest = before.items.filter((i) => i.lane === it.lane && i.week === week && i.unit != null && i.unit !== it.unit);
      if (p && p.per && it.unit != null && rest.length) { // one fewer a week: it moves on to the next week
        const kept = { per: p.per, at: p.at };
        p.per = unitsOf(rest).size; p.at = { id: lowest(rest).id, week: week - offset };
        const after = now().find((i) => i.id === itemId);
        if (after.week !== week) return d;
        Object.assign(p, kept);
      }
      delete d.lanes[itemId];
      d.plan.ex[itemId] = OTHER;
      return d;
    }
    // your example now decides for its look-alikes, over any earlier choice made item by item
    const keys = new Set(likeKeys(it, before.byItem).filter((k) => /^[ab]/.test(k)));
    for (const i of before.items) if (i.id === itemId || likeKeys(i, before.byItem).some((k) => keys.has(k))) { delete d.lanes[i.id]; if (i.lane !== partId || i.id === itemId) delete d.plan.ex[i.id]; }
    d.plan.ex[itemId] = partId;
    const p = d.plan.parts.find((x) => x.id === partId);
    let items = now(), me = items.find((i) => i.id === itemId);
    if (me.week !== week && me.sure == null && me.unit != null && (me.num || before.guessed)) {
      // it comes from another week and can be counted: the example says how many a week, and where to start
      const shown = [...items.filter((i) => i.lane === partId && i.week === week && i.unit != null), me], kept = { per: p.per, at: p.at };
      p.per = Math.min(MAX_PER, Math.max(p.per, unitsOf(shown).size)); p.at = { id: lowest(shown).id, week: week - offset };
      items = now(); me = items.find((i) => i.id === itemId);
      if (me.week !== week) Object.assign(p, kept);
    }
    if (me.week !== week) d.plan.weeks[itemId] = week - offset;
    return d;
  }
  // "3 a week" (0 = follow Moodle).
  function setPer(sections, draft, offset, partId, per) {
    const d = copy(draft), p = d.plan.parts.find((x) => x.id === partId);
    if (!p) return draft;
    const items = arrange(sections, { ...d, offset }).items;
    p.per = whole(per, 0, MAX_PER);
    for (const i of items) if (i.lane === partId) delete d.plan.weeks[i.id];
    const first = p.at && items.find((i) => i.id === p.at.id);
    if (!p.per || !first || first.unit == null || (first.unit - 1) % p.per) p.at = null; // e.g. week 2 of "3 a week" starts at lecture 4, not 2
    return d;
  }
  function removePart(draft, partId) {
    const d = copy(draft);
    if (d.plan.parts.length < 2) return draft;
    d.plan.parts = d.plan.parts.filter((p) => p.id !== partId);
    for (const m of [d.plan.ex, d.lanes]) for (const k of Object.keys(m)) if (m[k] === partId) delete m[k];
    return d;
  }

  const api = { laneFromText, autoLane, itemPattern, itemWeeks, defaultPlan, cleanPlan, makePart, arrange, place, setPer, removePart, cleanSkip, OTHER, PRESET, MAX_PARTS, MAX_PER };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StudyPlan = api;
})(typeof window !== 'undefined' ? window : globalThis);
