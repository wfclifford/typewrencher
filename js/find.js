// Typewrencher. Dedicated to the public domain under CC0 1.0 (see LICENSE).
(() => {
  'use strict';
  // The matching and replacing behind Find and Replace (the panel is wired up in js/app.js). Plain text only: the Find text is
  // escaped, never read as a pattern, and matching ignores case. Matches never overlap and run left to right.
  const LIMIT = 100000; // counting stops here (the panel shows "100000+"), so a one-letter search in a huge text stays quick

  const pattern = needle => new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  const span = m => ({ start: m.index, end: m.index + m[0].length });

  // The first match that starts at or after `from`, as { start, end }, or null.
  function after(text, needle, from) {
    if (!needle) return null;
    const re = pattern(needle);
    re.lastIndex = Math.max(0, from | 0);
    const m = re.exec(text);
    return m ? span(m) : null;
  }

  // The last match that starts before `limit`, or null.
  function before(text, needle, limit) {
    if (!needle) return null;
    const re = pattern(needle);
    let last = null, m;
    while ((m = re.exec(text)) && m.index < limit) last = span(m);
    return last;
  }

  // How many matches there are, and which one (1 to total) starts at `at`, 0 if none does. `capped` is true when counting stopped at LIMIT.
  function count(text, needle, at) {
    if (!needle) return { total: 0, index: 0, capped: false };
    const re = pattern(needle);
    let total = 0, index = 0, m;
    while ((m = re.exec(text))) {
      total++;
      if (m.index === at) index = total;
      if (total >= LIMIT) return { total, index, capped: Boolean(re.exec(text)) };
    }
    return { total, index, capped: false };
  }

  // Every match swapped for `replacement` as written (a "$" in it means a dollar sign). Returns { text, count }.
  function replaceAll(text, needle, replacement) {
    if (!needle) return { text, count: 0 };
    let n = 0;
    const out = text.replace(pattern(needle), () => { n++; return replacement; });
    return { text: out, count: n };
  }

  globalThis.AppFind = { after, before, count, replaceAll, LIMIT };
})();
