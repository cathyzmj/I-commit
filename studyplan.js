// How a course's Moodle items become your week. No dependencies; tested in test/studyplan.test.mjs.
//
// On "Set up your week" you put items, one by one, in the parts of one example week. Nothing is sorted for
// you there. The other weeks are then worked out from that example alone:
//   - courses with a section per week: each item is compared with the example week's items, both the ones you
//     placed and the ones you left out, and goes where the most similar one went;
//   - courses grouped by type ("Lectures", "Problem sets"): the series is followed on by its numbers
//     (lectures 1-3 placed: 4-6 come next week).
// What resembles nothing in the example is marked unsure instead of guessed.
// Plan: { v: 2, week (the example, a term week), parts: [{ id, name, per (0 = as many as in the example), counts }],
//   ex: { itemId: partId }, weeks: { itemId: term week } (single corrections), skip: [6] (weeks with no classes) }
// Without an example the course is sorted automatically, by what Moodle calls things.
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
  function itemWeeks(data, setting) {
    const found = data.sections.map((s) => ({ s, list: parseWeekList(s.summary), its: s.items.map((i) => ({ i, k: numberInName(i) })) }));
    const maxLecture = Math.max(0, ...found.flatMap((f) => f.its.filter((x) => x.k && x.k.lecture && !x.k.explicitWeek).map((x) => x.k.n)));
    const lpw = setting || Math.max(1, Math.ceil(maxLecture / 10)); // lectures per week until you set it: ~10 teaching weeks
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
  const makePart = (id, name, more = {}) => ({ id, name, per: 0, counts: true, ...more });
  const defaultPlan = ({ readingCounts = false, lecturesPerWeek = 0 } = {}) => ({ v: 2, saved: false, week: 0, ex: {}, weeks: {}, skip: [], autoLectures: lecturesPerWeek,
    parts: [makePart('reading', PRESET.reading, { counts: readingCounts }), makePart('lecture', PRESET.lecture), makePart('practice', PRESET.practice)] });
  const whole = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(+v) || 0));
  const hasExample = (plan) => Object.keys(plan.ex).length > 0;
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
      parts.push(makePart(id, String(p.name || '').trim().slice(0, 40) || 'Untitled', { per: raw.v === 2 ? whole(p.per, 0, MAX_PER) : 0, counts: p.counts !== false }));
    }
    if (!parts.length) return null;
    const ex = {}, weeks = {};
    if (raw.v === 2) { // the first version filled weeks in by itself, so its choices aren't an example
      for (const [k, v] of Object.entries(raw.ex || {})) if (seen.has(v)) ex[k] = v;
      for (const [k, v] of Object.entries(raw.weeks || {})) if (Number.isFinite(+v)) weeks[k] = whole(v, 1, 60);
    }
    return { v: 2, saved: true, week: whole(raw.week, 0, 52), parts, ex, weeks, skip: cleanSkip(raw.skip), autoLectures: 0 };
  }

  // ---- what an item is, apart from its number and its week's topic
  const singular = (w) => w.replace(/zzes$/, 'z').replace(/(ss|x|ch|sh)es$/, '$1').replace(/ies$/, 'y').replace(/([^s])s$/, '$1');
  const STOP = new Set(['the', 'of', 'a', 'an', 'and', 'for', 'to', 'in', 'on', 'at', 'with', 'by', 'week', 'wk', 'i', 'ii', 'iii', 'iv', 'v', 'amp']);
  const RE_CODE = /\b[a-z]{1,4}\d[a-z0-9]{2,}\b/gi; // EC2C3, GV100
  const wordsOf = (t) => (String(t || '').toLowerCase().replace(RE_CODE, ' ').match(/\p{L}+/gu) || []).map(singular).filter((w) => !STOP.has(w));
  const topicWords = (name) => wordsOf(String(name || '').replace(/^\s*(?:weeks?|lectures?|topics?|sessions?|units?|modules?|chapters?|parts?|seminars?|classes|class)?\s*\d+/i, ' '));
  // The words that say what sort of thing it is. The week's own topic counts as one word, so "3. Social Welfare -
  // Handout format" and "4. Markets and inequality - Handout format" are alike; so does "Author (2007) - Title".
  function shapeOf(i, sectionName) {
    if (/\((?:19|20)\d\d\)/.test(i.name)) return new Map([['~paper', 2]]);
    let words = wordsOf(i.name);
    const topic = new Set(sectionName ? topicWords(sectionName) : []), out = new Map();
    if (topic.size && [...topic].filter((w) => words.includes(w)).length >= topic.size * 0.6) { words = words.filter((w) => !topic.has(w)); out.set('~topic', 2); }
    for (const w of words) out.set(w, 1);
    if (!out.size) out.set(`~${i.type}`, 1);
    return out;
  }
  const weight = (m) => [...m.values()].reduce((a, b) => a + b, 0);
  function alike(a, b) { // 0 to 1
    let both = 0;
    for (const [w, n] of a) if (b.has(w)) both += n;
    return (2 * both) / (weight(a) + weight(b));
  }
  const ALIKE = 0.5;
  function numberOf(i) { // "Lecture 12", or else the first number that isn't a year, "26/27" or part of a course code
    const k = numberInName(i);
    if (k) return k.n;
    const m = /(?:^|[^\d/.])(\d{1,2})(?![\d/]|\.\d)/.exec(String(i.name || '').replace(RE_CODE, ' '));
    return m && +m[1] ? +m[1] : null;
  }
  const datedWeek = (i) => { const m = /\bweeks?\s*#?\s*(\d{1,2})(?!\d)/i.exec(String(i.name || '').replace(/_/g, ' ')); return m ? +m[1] : null; };

  // ---- without an example: sorted by what Moodle calls things
  // "Quizzes & tests" -> ["quiz", "test"]: the words that put an item in the part by name.
  const partWords = (name) => String(name || '').toLowerCase().split(/\s*(?:[/&,+]|\band\b)\s*/).map((t) => singular(t.trim())).filter((t) => t.length >= 3);
  const saysWord = (text, w) => new RegExp(`(?:^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(text);
  const partKind = (p) => laneFromText(p.name) || (KINDS.includes(p.id) ? p.id : null);
  function autoPart(i, plan) {
    const kind = autoLane(i);
    const hits = plan.parts.flatMap((p) => partWords(p.name).filter((w) => saysWord(i.name || '', w)).map((w) => [p, w.length])).sort((a, b) => b[1] - a[1]);
    const p = hits.length ? (hits.find(([x]) => partKind(x) === kind) || hits[0])[0] : plan.parts.find((x) => partKind(x) === kind);
    return p ? p.id : OTHER;
  }

  // Puts every item in a part (lane) and a week. Sections come back with the week their topic belongs to.
  function arrange(sections, { plan, lanes = {}, offset = 0 }) {
    const skip = plan.skip || [], guessed = sections.some((s) => s.week != null && s.weekFrom === 'order');
    let byItem = null; // no section says a week, but the items' own titles do: the sections are types, not weeks
    if (guessed) {
      const probe = itemWeeks({ sections }, plan.autoLectures), known = [...probe.weeks.values()].filter((w) => w != null);
      if (known.length >= 3 && new Set(known).size >= 2) byItem = probe;
    }
    const weekly = (s) => !byItem && s.week != null, says = (s) => /\bweeks?\s*\d/i.test(s.name);
    const items = sections.flatMap((s, si) => s.items.map((i, ii) => ({ ...i, section: s.name, sid: s.id, order: si * 1000 + ii, hint: weekHint(s), lane: OTHER, week: null })));
    const secOf = new Map(sections.map((s) => [s.id, s])), secWeeks = new Map(), series = {};

    if (!hasExample(plan)) {
      for (const s of sections) secWeeks.set(s.id, weekly(s) ? s.week + offset : null);
      for (const i of items) {
        i.lane = autoPart(i, plan);
        const own = byItem && byItem.weeks.get(i.id);
        i.week = !byItem ? secWeeks.get(i.sid) : own == null ? null : byItem.dated.has(i.id) ? own + offset : teachingWeek(offset, own, skip);
      }
    } else {
      const W = plan.week, placed = items.filter((i) => plan.ex[i.id]);
      for (const i of items) i.shape = shapeOf(i, weekly(secOf.get(i.sid)) ? i.section : '');
      // --- a section per week
      const mine = [...new Set(placed.filter((i) => weekly(secOf.get(i.sid))).map((i) => i.sid))], from = mine.map((id) => secOf.get(id).week);
      const first = from.length ? Math.min(...from) : null, each = Math.max(1, new Set(from).size); // e.g. three "Lecture n" sections made up your week
      for (const s of sections) {
        if (!weekly(s)) secWeeks.set(s.id, null);
        else if (first == null) secWeeks.set(s.id, says(s) ? s.week + offset : teachingWeek(offset, s.week, skip));
        else if (mine.includes(s.id)) secWeeks.set(s.id, W);
        else secWeeks.set(s.id, each === 1 && says(s) ? s.week + W - first : teachingWeek(W, Math.floor((s.week - first) / each), skip));
      }
      const known = items.filter((i) => mine.includes(i.sid));
      for (const i of items) {
        if (!weekly(secOf.get(i.sid))) continue;
        i.week = secWeeks.get(i.sid);
        if (known.includes(i)) { i.leftOut = true; continue; } // yours: placed below, or left out on purpose
        let best = null;
        for (const k of known) {
          let n = alike(i.shape, k.shape);
          if (n < ALIKE) continue;
          n += (k.type === i.type ? 0.03 : 0) + (plan.ex[k.id] ? 0.01 : 0);
          if (!best || n > best.n) best = { n, k };
        }
        if (!best) i.unsure = true;
        else if (plan.ex[best.k.id]) i.lane = plan.ex[best.k.id];
        else i.leftOut = true;
      }
      // --- sections by type: follow each series you placed something from
      const groups = [];
      for (const e of placed.filter((i) => !weekly(secOf.get(i.sid))).sort((a, b) => a.order - b.order)) {
        const g = groups.find((x) => x.sid === e.sid && x.part === plan.ex[e.id] && alike(x.shape, e.shape) >= 0.99);
        if (g) g.eg.push(e); else groups.push({ sid: e.sid, part: plan.ex[e.id], shape: e.shape, eg: [e] });
      }
      for (const g of groups) {
        const others = items.filter((i) => i.sid === g.sid && !plan.ex[i.id] && i.lane === OTHER), per = plan.parts.find((p) => p.id === g.part).per;
        const near = (i) => alike(i.shape, g.shape), put = (i, week) => { i.lane = g.part; i.week = week; };
        const closer = (i) => !groups.some((x) => x !== g && x.sid === g.sid && alike(i.shape, x.shape) > near(i)); // another series you placed fits better
        const dates = g.eg.map(datedWeek);
        if (dates.every((w) => w != null)) { // "Lecture slides week 3": the title says it
          const shift = W - Math.min(...dates), taken = new Set(g.eg.map(() => W));
          const fits = others.filter((i) => near(i) >= ALIKE && closer(i)), dated = fits.filter((i) => datedWeek(i) != null);
          for (const i of dated) { put(i, datedWeek(i) + shift); taken.add(i.week); }
          for (const i of fits) { // one that forgot to say its week follows the one before it
            if (datedWeek(i) != null) continue;
            const before = [...dated, ...g.eg].filter((x) => x.order < i.order).sort((a, b) => b.order - a.order)[0];
            const wk = before ? teachingWeek(before.week == null ? W : before.week, 1, skip) : null;
            if (wk != null && !taken.has(wk)) { put(i, wk); taken.add(wk); }
          }
          continue;
        }
        const nums = g.eg.map(numberOf);
        if (nums.every((n) => n != null)) { // "Lecture 4", counted on from yours
          const start = Math.min(...nums), k = per || new Set(nums).size, have = new Set(nums), list = parseWeekList(secOf.get(g.sid).summary);
          const weekFor = (n) => (list && list[n - 1] != null && list[start - 1] != null && new Set(nums).size === 1 && !per ? list[n - 1] + W - list[start - 1] : teachingWeek(W, Math.floor((n - start) / k), skip));
          const same = others.filter((i) => numberOf(i) != null && closer(i) && near(i) >= 0.99);
          for (const i of same) { put(i, weekFor(numberOf(i))); have.add(numberOf(i)); }
          // a slightly different title ("Interactive Seession 2 - Workshop") joins only where a number is missing
          const lead = [...g.shape.keys()][0];
          for (const i of others) {
            const n = numberOf(i);
            if (i.lane === OTHER && n != null && !have.has(n) && closer(i) && n < Math.max(...have) + 2 && (near(i) >= 0.6 || i.shape.has(lead))) { put(i, weekFor(n)); have.add(n); }
          }
          series[g.part] = Math.max(series[g.part] || 0, k);
          continue;
        }
        // no numbers: a list of the same sort of thing, taken in Moodle's order
        const list = laneFromText(g.shape.has('~paper') ? 'reading' : secOf.get(g.sid).name) ? others.filter((i) => i.type === g.eg[0].type) : others.filter((i) => near(i) >= ALIKE);
        const row = [...g.eg, ...list.filter((i) => numberOf(i) == null && closer(i))].sort((a, b) => a.order - b.order);
        if (row.length < g.eg.length + 2) continue; // too few to call a pattern
        const k = per || g.eg.length, start = row.indexOf(g.eg[0]);
        for (const i of row) if (!plan.ex[i.id]) put(i, teachingWeek(W, Math.floor((row.indexOf(i) - start) / k), skip));
        series[g.part] = Math.max(series[g.part] || 0, k);
      }
      for (const i of placed) Object.assign(i, { lane: plan.ex[i.id], week: W, placed: true, leftOut: false });
    }
    // single corrections win
    const ids = new Set(plan.parts.map((p) => p.id));
    for (const i of items) {
      if (!i.placed && lanes[i.id] && (ids.has(lanes[i.id]) || lanes[i.id] === OTHER)) { i.lane = lanes[i.id]; i.unsure = false; i.leftOut = i.lane === OTHER; }
      if (!i.placed && plan.weeks[i.id] != null) i.week = plan.weeks[i.id];
      if (i.week != null && (i.week < 1 || i.week > 60)) i.week = null;
    }
    return { items, secWeeks, guessed, byItem: !!byItem, series };
  }

  // ---- changing the plan (each gives back a new { plan, lanes })
  const copy = ({ plan, lanes }) => ({ plan: { ...plan, parts: plan.parts.map((p) => ({ ...p })), ex: { ...plan.ex }, weeks: { ...plan.weeks } }, lanes: { ...lanes } });
  // Put one item in a part of the example week, or take it out (partId "other"). Only that item moves.
  function place(draft, itemId, partId) {
    const d = copy(draft);
    delete d.lanes[itemId]; delete d.plan.weeks[itemId]; delete d.plan.ex[itemId];
    const p = d.plan.parts.find((x) => x.id === partId);
    if (p) {
      d.plan.ex[itemId] = partId;
      if (p.per && Object.values(d.plan.ex).filter((x) => x === partId).length > p.per) p.per = 0; // you've placed more than the number set: go by the example
    }
    return d;
  }
  // Correct one item in another week; an empty part or week goes back to the pattern.
  function correct(draft, itemId, partId, week) {
    const d = copy(draft);
    if (partId) d.lanes[itemId] = partId; else delete d.lanes[itemId];
    if (week) d.plan.weeks[itemId] = whole(week, 1, 60); else delete d.plan.weeks[itemId];
    return d;
  }
  function removePart(draft, partId) {
    const d = copy(draft);
    if (d.plan.parts.length < 2) return draft;
    d.plan.parts = d.plan.parts.filter((p) => p.id !== partId);
    for (const m of [d.plan.ex, d.lanes]) for (const k of Object.keys(m)) if (m[k] === partId) delete m[k];
    return d;
  }

  const api = { laneFromText, autoLane, itemPattern, itemWeeks, defaultPlan, cleanPlan, hasExample, makePart, arrange, place, correct, removePart, cleanSkip, OTHER, PRESET, MAX_PARTS, MAX_PER };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StudyPlan = api;
})(typeof window !== 'undefined' ? window : globalThis);
