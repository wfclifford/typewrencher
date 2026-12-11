/*
 * mirror.js - the transparent text layer drawn over the editor (#hl).
 * Typewrencher. Dedicated to the public domain under CC0 1.0 (see LICENSE).
 *
 * It copies the editor's text, in the editor's font and wrapping, so two things can be drawn exactly over it:
 *   - a mark on the word the Rhymes panel is checking (setMark), and
 *   - a block cursor in the retro tones (setCaret), drawn at the caret while the editor has focus and nothing is selected, and
 *   - a box around each bracketed note such as [Chorus] or [x2] (setNotes), the same matched pairs on one line that the syllable
 *     counter leaves out (js/syllables.js), and
 *   - the current Find match (setFind): an inverted block, drawn in its own element so it can sit over the rhyme mark.
 * Only <mark>, .fmark, .bnote and .bc elements are visible (css/styles.css); the layer never takes taps. It is rebuilt on every change, so a
 * fresh cursor restarts its blink and stays solid while you type.
 */
(function (root) {
  'use strict';

  // The bracketed notes in `value`: matched [..] pairs on one line, as [start, end) ranges (js/syllables.js leaves the same ones out).
  function noteRanges(value) {
    const out = [], re = /\[[^\[\]\n]*\]/g;
    let m;
    while ((m = re.exec(value))) out.push([m.index, m.index + m[0].length]);
    return out;
  }

  // Fill `el` with `value`, marking [mark.start, mark.end), boxing each note range, putting the cursor cell at `caret`
  // (an index, or null) and drawing the current Find match [find.start, find.end) as an inverted block.
  function paint(doc, el, value, mark, caret, notes, find) {
    el.textContent = '';
    const len = value.length;
    const markOk = mark && mark.end > mark.start && mark.start >= 0 && mark.end <= len;
    const findOk = find && find.end > find.start && find.start >= 0 && find.end <= len;
    notes = notes || [];
    if (!markOk && !findOk && caret === null && !notes.length) return;

    function plain(parent, a, b) { if (b > a) parent.appendChild(doc.createTextNode(value.slice(a, b))); }
    function eol(parent) { const s = doc.createElement('span'); s.className = 'bc eol'; parent.appendChild(s); }
    // value[a, b) with the cursor cell inside it, if the cursor falls in this range.
    function emit(parent, a, b) {
      if (caret === null || caret < a || caret >= b) return plain(parent, a, b);
      plain(parent, a, caret);
      if (value[caret] === '\n') eol(parent);
      else {
        const code = value.charCodeAt(caret), width = code >= 0xd800 && code <= 0xdbff && caret + 1 < b ? 2 : 1; // keep a surrogate pair whole
        const c = doc.createElement('span'); c.className = 'bc'; c.textContent = value.slice(caret, caret + width); parent.appendChild(c);
        return plain(parent, caret + width, b);
      }
      plain(parent, caret, b);
    }
    // value[a, b), with the rhyme mark wherever it falls inside.
    function markRange(parent, a, b) {
      if (b <= a) return;
      if (!markOk || mark.end <= a || mark.start >= b) return emit(parent, a, b);
      const s = Math.max(a, mark.start), e = Math.min(b, mark.end);
      emit(parent, a, s);
      const m = doc.createElement('mark'); emit(m, s, e); parent.appendChild(m);
      emit(parent, e, b);
    }
    // value[a, b), with the Find match wherever it falls inside; the rhyme mark can sit inside it.
    function range(parent, a, b) {
      if (b <= a) return;
      if (!findOk || find.end <= a || find.start >= b) return markRange(parent, a, b);
      const s = Math.max(a, find.start), e = Math.min(b, find.end);
      markRange(parent, a, s);
      const f = doc.createElement('span'); f.className = 'fmark'; markRange(f, s, e); parent.appendChild(f);
      markRange(parent, e, b);
    }

    let pos = 0;
    notes.forEach(function (n) {
      range(el, pos, n[0]);
      const box = doc.createElement('span'); box.className = 'bnote'; range(box, n[0], n[1]); el.appendChild(box);
      pos = n[1];
    });
    range(el, pos, len);
    if (caret !== null && caret >= len) eol(el);
    el.appendChild(doc.createTextNode('\u200b')); // keeps a trailing newline's height, like the editor
  }

  function create(opts) {
    const ta = opts.textarea, el = opts.el, doc = opts.document || document;
    let mark = null, find = null, caretOn = false, notesOn = false, queued = false, empty = true;

    function draw() {
      queued = false;
      const caret = caretOn && doc.activeElement === ta && ta.selectionStart === ta.selectionEnd ? ta.selectionStart : null;
      const notes = notesOn ? noteRanges(ta.value) : [];
      if (!mark && !find && caret === null && !notes.length) { if (!empty) { el.textContent = ''; empty = true; } return; }
      paint(doc, el, ta.value, mark, caret, notes, find); empty = false;
      el.scrollTop = ta.scrollTop; el.scrollLeft = ta.scrollLeft;
    }
    function schedule() {
      if (queued) return; queued = true;
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(draw); else setTimeout(draw, 0);
    }
    function syncScroll() { if (!empty) { el.scrollTop = ta.scrollTop; el.scrollLeft = ta.scrollLeft; } }

    ta.addEventListener('scroll', syncScroll);
    ['input', 'keyup', 'click', 'focus', 'blur'].forEach(function (k) { ta.addEventListener(k, schedule); });
    const onSelection = function () { if (caretOn && doc.activeElement === ta) schedule(); };
    doc.addEventListener('selectionchange', onSelection);
    return {
      setMark: function (m) { mark = m ? { start: m.start, end: m.end } : null; draw(); },
      setFind: function (m) { find = m ? { start: m.start, end: m.end } : null; draw(); },
      setCaret: function (on) { caretOn = !!on; draw(); },
      setNotes: function (on) { notesOn = !!on; draw(); },
      refresh: draw,
      destroy: function () { doc.removeEventListener('selectionchange', onSelection); mark = null; find = null; caretOn = false; draw(); }
    };
  }

  const api = { create: create, paint: paint, noteRanges: noteRanges };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AppMirror = api;
})(typeof self !== 'undefined' ? self : this);
