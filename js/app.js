// Typewrencher. Dedicated to the public domain under CC0 1.0 (see LICENSE).
(function () {
  'use strict';
  const counter = SyllableCounter.create();
  // Last line of About: the release number (set when the site is built) and the build id (changes with every code change).
  var versionLine = document.getElementById("versionLine");
  if (versionLine && typeof AppVersion !== "undefined") versionLine.textContent = "Version " + AppVersion.release + " \u00b7 build " + AppVersion.build;
  const lineSyl = text => counter.line(text);
  let preferenceStorage = null;
  try { preferenceStorage = localStorage; } catch (_) {}
  const preferences = AppPreferences.create(preferenceStorage);
  var ed = document.getElementById("ed");
  var gutter = document.getElementById("gutter");
  var counts = document.getElementById("counts");
  var sLines = document.getElementById("sLines");
  var sWords = document.getElementById("sWords");
  var sSyl = document.getElementById("sSyl");
  var statusEl = document.getElementById("status");
  var statusTimer = null;
  function say(msg) {
    clearTimeout(statusTimer);
    statusEl.textContent = "";
    statusTimer = setTimeout(function () { statusEl.textContent = msg; }, 60);
  }

  var wrapOn = true;
  var dictActive = false; // gutter markers only mean something once CMUdict is in use
  var mz = document.getElementById("measure");

  // Copy everything that affects wrapping from the real text box, so the hidden copy breaks lines
  // exactly where the text box does (not just at the same width).
  var COPY = ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontVariant", "fontStretch", "letterSpacing",
    "wordSpacing", "textTransform", "textIndent", "tabSize", "lineHeight", "whiteSpace", "overflowWrap", "wordBreak", "textRendering"];
  function lineHeights(lines) {
    var cs = typeof getComputedStyle === "function" ? getComputedStyle(ed) : null, lh = 0;
    if (cs) {
      COPY.forEach(function (k) { if (cs[k]) mz.style[k] = cs[k]; });
      mz.style.paddingLeft = cs.paddingLeft; mz.style.paddingRight = cs.paddingRight;
      lh = parseFloat(cs.lineHeight) || 0;
    }
    mz.style.width = ed.clientWidth + "px";
    // Heights depend only on the line's text and on the box and font, so they are remembered per line
    // and thrown away whenever the width, font, size or spacing changes.
    var sig = ed.clientWidth + "|" + COPY.map(function (k) { return cs ? cs[k] : ""; }).join("|");
    if (sig !== heightSig) { heightCache.clear(); heightSig = sig; }
    var out = new Array(lines.length), need = [], seen = Object.create(null), i;
    for (i = 0; i < lines.length; i++) {
      var known = heightCache.get(lines[i]);
      if (known !== undefined) out[i] = known;
      else if (!seen[lines[i]]) { seen[lines[i]] = true; need.push(lines[i]); }
    }
    if (need.length) {
      var frag = document.createDocumentFragment();
      for (i = 0; i < need.length; i++) {
        var d = document.createElement("div");
        d.textContent = need[i];
        frag.appendChild(d);
      }
      mz.textContent = "";
      mz.appendChild(frag);
      if (heightCache.size > 20000) heightCache.clear();
      for (var j = 0; j < need.length; j++) {
        var h = mz.children[j].getBoundingClientRect().height;
        // A wrapped line is a whole number of text lines. Snap to it so tiny measuring differences
        // (fractional pixels) cannot add up down the page.
        var rows = lh ? Math.max(1, Math.round(h / lh)) : 0;
        heightCache.set(need[j], lh && Math.abs(h - rows * lh) < 1 ? rows * lh : h);
      }
      mz.textContent = "";
      for (i = 0; i < lines.length; i++) if (out[i] === undefined) out[i] = heightCache.get(lines[i]);
    }
    return out;
  }
  var heightCache = new Map(), heightSig = "";

  function render() {
    if (findOpen) queueFind();
    var lines = ed.value.split("\n"), html = "", total = 0, words = 0, filled = 0, estimated = 0, variable = 0;
    var hs = wrapOn ? lineHeights(lines) : null;
    for (var i = 0; i < lines.length; i++) {
      var r = lineSyl(lines[i]);
      estimated += r.estimated; variable += r.variable;
      var st = hs ? ' style="height:' + hs[i] + 'px"' : "";
      if (r.n) {
        var flags = "", why = "";
        if (dictActive && r.estimated) { flags += '<i class="flag">~</i>'; why += ", " + r.estimated + " estimated"; }
        if (dictActive && r.variable) { flags += '<i class="flag">\u00b1</i>'; why += ", " + r.variable + " variable"; }
        html += "<div role=\"listitem\"" + st + "><b>" + (flags ? '<span class="flags" aria-hidden="true">' + flags + "</span>" : "") + "<span class=\"sr\">Line " + (i + 1) + ", </span>" + r.n + "<span class=\"sr\"> syllable" + (r.n === 1 ? "" : "s") + why + "</span></b></div>";
        total += r.n; words += r.words; filled++;
      }
      else html += "<div aria-hidden=\"true\"" + st + "></div>";
    }
    counts.innerHTML = html;
    Array.from(counts.children).forEach((node, i) => {
      const result = lineSyl(lines[i]); // cached: no recount
      node.title = result.estimated + ' estimated word(s); ' + result.variable + ' word(s) with alternate counts';
    });
    document.getElementById('estCount').textContent = estimated;
    document.getElementById('varCount').textContent = variable;
    sLines.textContent = filled;
    sWords.textContent = words;
    sSyl.textContent = total;
    gutter.scrollTop = ed.scrollTop;
  }

  var saveBtn = document.getElementById("save");
  var saveLabel = document.getElementById("saveLabel");
  var clearBtn = document.getElementById("clearBtn");
  var fname = document.getElementById("fname");
  var savebox = document.getElementById("savebox");
  // Inside the Mac app's web view (see js/host.js) the native side owns files and saving; in a browser host is null.
  var host = typeof AppHost !== "undefined" ? AppHost.create(window, { setTimeout: setTimeout, clearTimeout: clearTimeout }) : null;
  var downloads = host ? host.downloads : null, resetTimer = null;
  // In the Mac app the document saves itself, so this button only exports a copy and is labeled that way.
  var saveIdleLabel = "Export", saveIdleName = host ? "Export a copy as .txt" : "Export .txt";
  if (host) { saveLabel.textContent = saveIdleLabel; saveBtn.setAttribute("aria-label", saveIdleName); }

  // The button shows the short label; the status line and the button's accessible name carry the detail, such as "Done title.txt".
  // Very narrow screens (css/styles.css, under 360px) hide the idle label: "Done" then shows on the button
  // (class flashing); a failure shows in the Name row instead (class flash-error, text in fnameNote), so the
  // buttons row does not wrap. Wider screens always show the label on the button.
  var fnameNote = document.getElementById("fnameNote");
  function flash(label, detail, failed) {
    saveLabel.textContent = label;
    saveBtn.classList.toggle("flashing", !failed);
    savebox.classList.toggle("flash-error", !!failed);
    fnameNote.textContent = failed ? label : "";
    say(detail || label);
    saveBtn.setAttribute("aria-label", detail || label);
    clearTimeout(resetTimer);
    resetTimer = setTimeout(function () { saveLabel.textContent = saveIdleLabel; saveBtn.classList.remove("flashing"); savebox.classList.remove("flash-error"); fnameNote.textContent = ""; saveBtn.setAttribute("aria-label", saveName()); }, 2500);
  }
  function saveName() { return saveIdleName + (saveBtn.classList.contains("unsaved") ? ", not exported yet" : ""); }
  function fileName() {
    var n = fname.value.replace(/[\u0000-\u001f\\\/:*?"<>|]/g, "").replace(/\.txt$/i, "").replace(/^[\s.]+|[\s.]+$/g, "");
    return (n || "title") + ".txt";
  }
  fname.addEventListener("keydown", function (e) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (host) commitName(); else saveBtn.click();
  });
  // Mac app only: the filename field names the document's file. Finishing an edit (Return, leaving the
  // field, or about a second without typing) asks the native side to rename it. hostName is the name the
  // native side last set (setDocument), so showing a document never sends a rename back.
  var hostName = "", renameTimer = null;
  function commitName() {
    clearTimeout(renameTimer);
    if (!host || fname.value === hostName) return;
    hostName = fname.value;
    host.post({ type: "rename", name: fname.value });
  }
  if (host) {
    fname.addEventListener("input", function () { clearTimeout(renameTimer); renameTimer = setTimeout(commitName, 1000); });
    fname.addEventListener("blur", commitName);
    // A new document is named "untitled" (or "untitled 2", ...). That is real text, not a placeholder, so selecting
    // it on focus lets the first keystroke replace it. A click that gives the field focus must not undo the selection.
    var untitledName = /^untitled( \d+)?$/i, freshClick = false;
    fname.addEventListener("mousedown", function () { freshClick = document.activeElement !== fname; });
    fname.addEventListener("focus", function () { if (untitledName.test(fname.value)) fname.select(); });
    fname.addEventListener("mouseup", function (e) { if (freshClick && untitledName.test(fname.value)) e.preventDefault(); freshClick = false; });
  }
  function syncSave() {
    var empty = ed.value.length === 0;
    saveBtn.setAttribute("aria-disabled", String(empty));
    clearBtn.setAttribute("aria-disabled", String(!host && empty && !fname.value)); // in the Mac app any document can be closed
  }

  fname.addEventListener("input", syncSave);

  // Browser only (the Mac, iPhone and iPad apps save to real files, so none of this runs there). Three safety nets for
  // text that has not been exported yet: a draft kept in this browser and put back next visit, a quiet dot on the
  // .txt button, and the browser's own leave-site prompt, which is attached only while such text exists.
  var DRAFT_KEY = "syl-draft", exportedText = "", draftTimer = null, leaveOn = false;
  function draftEnabled() { return !host && Boolean(preferenceStorage) && load("syl-keepdraft") !== "off"; }
  function unexported() { return !host && ed.value !== "" && ed.value !== exportedText; }
  function onLeave(e) { if (!unexported()) return; e.preventDefault(); e.returnValue = ""; return ""; }
  function syncUnexported() {
    if (host) return;
    var dirty = unexported();
    saveBtn.classList.toggle("unsaved", dirty);
    if (!saveBtn.classList.contains("flashing")) saveBtn.setAttribute("aria-label", saveName());
    if (dirty !== leaveOn && typeof window.addEventListener === "function" && typeof window.removeEventListener === "function") {
      leaveOn = dirty;
      if (dirty) window.addEventListener("beforeunload", onLeave); else window.removeEventListener("beforeunload", onLeave);
    }
  }
  function saveDraft() {
    clearTimeout(draftTimer);
    if (!draftEnabled()) return;
    try {
      if (!ed.value && !fname.value) preferenceStorage.removeItem(DRAFT_KEY);
      else preferenceStorage.setItem(DRAFT_KEY, JSON.stringify({ text: ed.value, name: fname.value, clean: !unexported() }));
    } catch (_) {} // storage full or blocked: the other two safety nets still work
  }
  function dropDraft() { clearTimeout(draftTimer); try { if (preferenceStorage) preferenceStorage.removeItem(DRAFT_KEY); } catch (_) {} }
  function draftChanged() {
    if (host) return;
    syncUnexported();
    if (!draftEnabled()) return;
    clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 400);
  }
  function markExported(text) { exportedText = text; syncUnexported(); saveDraft(); }
  fname.addEventListener("input", draftChanged);
  if (!host) {
    window.addEventListener("pagehide", saveDraft);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") saveDraft(); });
  }

  function localSave() {
    var blob = new Blob([exportText()], { type: "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = fileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    markExported(ed.value);
    flash("Done", "Done " + fileName());
  }

  // iPhone and iPad: the share sheet offers Save to Files (including iCloud Drive) in one tap.
  // Everywhere else the file is downloaded, which is what desktop browsers expect.
  function isIOS() {
    var nav = typeof navigator === "undefined" ? null : navigator;
    return Boolean(nav) && (/iPad|iPhone|iPod/.test(nav.userAgent || "") || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1));
  }
  function shareFile() {
    if (typeof File !== "function" || !isIOS() || typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return null;
    var file;
    try { file = new File([exportText()], fileName(), { type: "text/plain" }); } catch (_) { return null; }
    var data = { files: [file] };
    try { if (!navigator.canShare(data)) return null; } catch (_) { return null; }
    return navigator.share(data);
  }

  saveBtn.addEventListener("click", function () {
    if (!ed.value) { say("Nothing to save yet."); return; }
    var snap = ed.value; // the text this export carries, even if typing goes on while a share sheet is open
    var sharing = downloads ? null : shareFile();
    if (sharing) {
      sharing.then(function () { markExported(snap); flash("Done", "Done " + fileName()); }).catch(function (e) {
        if (e && e.name === "AbortError") return; // the sheet was dismissed
        localSave();
      });
      return;
    }
    if (!downloads) { localSave(); return; }
    downloads.save({ filename: fileName(), data: exportText() }).then(function () {
      markExported(snap); flash("Done", "Done " + fileName());
    }).catch(function (e) {
      if (e && e.code === "declined") return;
      flash("Couldn\u2019t save", undefined, true);
    });
  });

  // Opened text that looks like an export with syllable counts: offer to remove them, in a bar under the header.
  var stripBar = document.getElementById("stripBar"), stripMsg = document.getElementById("stripMsg");
  var stripYes = document.getElementById("stripYes"), stripNo = document.getElementById("stripNo");
  var stripFor = null; // { before, after } while the offer is showing
  function countable(line) { return lineSyl(line).n > 0; }
  function hideStrip() { stripFor = null; stripBar.hidden = true; }
  function offerStrip(found) {
    if (!found) { hideStrip(); return; }
    stripFor = { before: ed.value, after: found.text };
    stripMsg.textContent = found.marked ? "This file was exported from Typewrencher with syllable counts." : "This looks like an export with syllable counts.";
    stripBar.hidden = false;
    say(stripMsg.textContent + " Remove counts or keep them.");
  }
  stripYes.addEventListener("click", function () {
    var job = stripFor;
    hideStrip();
    if (!job || ed.value !== job.before) return; // the text changed since the offer
    AppEditor.replace(ed, job.after, document);
    ed.scrollTop = 0;
    render(); syncSave();
    if (rhymeCtl) rhymeCtl.refresh();
    if (host) host.textChanged(ed.value); else draftChanged();
    say("Syllable counts removed.");
  });
  stripNo.addEventListener("click", function () { hideStrip(); ed.focus(); });

  // Import a .txt file (called Open in the apps): from the Import button or by dropping a file on the editor.
  var openBtn = document.getElementById("openBtn"), openFile = document.getElementById("openFile");
  var MAX_OPEN = 5 * 1024 * 1024;
  function decodeText(buffer) {
    var text;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
    catch (_) { text = new TextDecoder("windows-1252").decode(buffer); } // older Windows files
    return text.replace(/^\uFEFF/, "");
  }
  function openText(file) {
    if (!file) return;
    exitPerf(); // new text replaces the old: leave Performance view
    if (file.size > MAX_OPEN) { say("That file is too large to open (5 MB limit)."); return; }
    if (!/\.txt$/i.test(file.name || "") && file.type && file.type !== "text/plain") { say("Only .txt files can be opened."); return; }
    if (ed.value && typeof confirm === "function" && !confirm("Replace the current text with " + (file.name || "this file") + "?")) return;
    file.arrayBuffer().then(function (buffer) {
      var text = decodeText(buffer).replace(/\r\n?/g, "\n"), found = AppEditor.strip(text, countable);
      // A file this app exported is cleaned as it opens; one that only looks like an export is left alone and the offer below appears.
      var cleaned = found.looks && found.marked;
      ed.value = cleaned ? found.text : text;
      fname.value = (file.name || "").replace(/\.txt$/i, "");
      ed.scrollTop = 0;
      render(); syncSave(); dismissDraftNote(); // "The skull erases it" no longer applies
      if (!host) { exportedText = ed.value; draftChanged(); } // an opened file is already on disk
      if (rhymeCtl) rhymeCtl.refresh(); // the rhymed-word mark follows the new text
      say("Opened " + (file.name || "file") + (cleaned ? ". Syllable counts removed." : "."));
      offerStrip(found.looks && !cleaned ? found : null);
    }).catch(function () { say("Couldn\u2019t read that file."); });
  }
  // In the Mac app the button shows the native Open panel; the document opens through the native side.
  if (host) {
    openBtn.setAttribute("aria-label", "Open a document");
    // In the Mac app Open sits in the header between the files drawer button and New (the skull button, shown as "+"):
    // files drawer, Open, +, name, Export, Settings. In a browser it stays in the save box beside the name field.
    clearBtn.before(openBtn);
  }
  openBtn.addEventListener("click", function () {
    if (host) { host.post({ type: "open" }); return; }
    openFile.click();
  });
  openFile.addEventListener("change", function () {
    var file = openFile.files && openFile.files[0];
    openFile.value = "";
    openText(file);
  });
  ed.addEventListener("dragover", function (e) {
    if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") !== -1) e.preventDefault();
  });
  ed.addEventListener("drop", function (e) {
    var files = e.dataTransfer && e.dataTransfer.files;
    if (!files || !files.length) return; // plain text drops keep their normal behavior
    e.preventDefault();
    if (host) { say("Use File > Open to open a file."); return; } // the native side opens files
    openText(files[0]);
  });

  savebox.hidden = false; // the filename field and .txt export work in a browser and in the Mac app
  syncSave();

  ed.addEventListener("input", function () { if (stripFor && ed.value !== stripFor.before) hideStrip(); render(); syncSave(); if (host) host.textChanged(ed.value); else draftChanged(); });
  ed.addEventListener("scroll", function () { gutter.scrollTop = ed.scrollTop; });
  var root = document.documentElement;
  var sysTheme = root.getAttribute("data-theme");
  var fontBtns = document.querySelectorAll("[data-font-choice]");
  var themeBtns = document.querySelectorAll("[data-theme-choice]");

  function store(k, v) { preferences.set(k, v); }
  function load(k) { return preferences.get(k); }

  function setFont(f) {
    if (f === "sans" || f === "mono") {
      root.setAttribute("data-font", f);
    } else {
      f = "serif";
      root.removeAttribute("data-font");
    }
    fontBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-font-choice") === f ? "true" : "false");
    });
  }
  function setTheme(t) {
    if (t === "light" || t === "dark") {
      root.setAttribute("data-theme", t);
    } else {
      t = "system";
      if (sysTheme) root.setAttribute("data-theme", sysTheme); else root.removeAttribute("data-theme");
    }
    themeBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-theme-choice") === t ? "true" : "false");
    });
  }

  fontBtns.forEach(function (b) {
    b.addEventListener("click", function () {
      var choice = b.getAttribute("data-font-choice");
      setFont(choice);
      store("syl-font", choice);
      render();
    });
  });
  themeBtns.forEach(function (b) {
    b.addEventListener("click", function () {
      var choice = b.getAttribute("data-theme-choice");
      setTheme(choice);
      store("syl-theme", choice);
    });
  });

  var wrapBtn = document.getElementById("wrapToggle");
  function setWrap(on) {
    wrapOn = on;
    ed.classList.toggle("wrap", on);
    ed.setAttribute("wrap", on ? "soft" : "off");
    wrapBtn.checked = on;
  }
  wrapBtn.addEventListener("change", function () {
    setWrap(wrapBtn.checked);
    store("syl-wrap", wrapBtn.checked ? "on" : "off");
    render();
  });
  window.addEventListener("resize", function () { if (wrapOn) render(); });
  setWrap(load("syl-wrap") !== "off");

  // Tab key (Settings, Display Options). "focus" leaves Tab alone, so it moves to the next control as on any page; "tab" types a tab
  // character; "spaces" types as many spaces as the tab width. The one width (1 to 8) is also how wide a tab character looks (--tab in
  // css/styles.css, shared by the editor, its measuring copy and the mirror layer so the highlights stay aligned). With text selected,
  // Tab indents the lines the selection touches and never replaces the selected text; Shift+Tab takes one level off. Escape, then Tab,
  // moves on, so a keyboard user is never trapped in the editor.
  var tabMode = "focus", tabWidth = 4, tabReleased = false;
  var tabChoices = document.querySelectorAll("[data-tab-choice]");
  var tabDown = document.getElementById("tabDown"), tabUp = document.getElementById("tabUp"), tabOut = document.getElementById("tabWidthOut");
  function setTabMode(m) {
    tabMode = m === "tab" || m === "spaces" ? m : "focus";
    tabReleased = false;
    tabChoices.forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-tab-choice") === tabMode ? "true" : "false"); });
  }
  function setTabWidth(n) {
    var w = Math.round(n);
    if (isNaN(w)) w = 4;
    tabWidth = Math.max(1, Math.min(8, w));
    root.style.setProperty("--tab", String(tabWidth));
    tabOut.textContent = tabWidth + (tabWidth === 1 ? " character" : " characters");
    tabDown.disabled = tabWidth === 1;
    tabUp.disabled = tabWidth === 8;
  }
  tabChoices.forEach(function (b) {
    b.addEventListener("click", function () {
      setTabMode(b.getAttribute("data-tab-choice"));
      store("syl-tab", tabMode);
      var how = tabMode === "tab" ? "types a tab" : "types " + tabWidth + (tabWidth === 1 ? " space" : " spaces");
      say(tabMode === "focus" ? "The Tab key moves to the next control." : "The Tab key now " + how + ". Press Escape, then Tab, to move on.");
    });
  });
  function stepTab(d) {
    setTabWidth(tabWidth + d);
    store("syl-tabwidth", String(tabWidth));
    if (tabDown.disabled && d < 0) tabUp.focus();
    if (tabUp.disabled && d > 0) tabDown.focus();
    render(); // a different width wraps lines differently
    say("Tab width " + tabWidth + (tabWidth === 1 ? " character." : " characters."));
  }
  tabDown.addEventListener("click", function () { stepTab(-1); });
  tabUp.addEventListener("click", function () { stepTab(1); });
  setTabMode(load("syl-tab"));
  setTabWidth(parseInt(load("syl-tabwidth"), 10));

  // Replaces [start, end) the way typing would, so Undo keeps working, and leaves the selection at [selStart, selEnd].
  function typeOver(start, end, text, selStart, selEnd) {
    ed.focus();
    ed.setSelectionRange(start, end);
    var ok = false;
    try { ok = typeof document.execCommand === "function" && document.execCommand("insertText", false, text); } catch (_) {}
    if (!ok) {
      ed.value = ed.value.slice(0, start) + text + ed.value.slice(end);
      ed.dispatchEvent(new Event("input", { bubbles: true })); // the app recounts, updates Export and tells the native side
    }
    ed.setSelectionRange(selStart, selEnd);
  }
  // Where a position in the old text lands after the edits [{ at, del, ins }]: text taken out before it pulls it back, text put in
  // before it pushes it on. A selection's start stays at the start of a line that was indented, so the new indent is inside it.
  function afterEdits(p, edits, isStart) {
    var shift = 0;
    edits.forEach(function (e) {
      if (e.del) { if (p >= e.at + e.del) shift -= e.del; else if (p > e.at) shift -= p - e.at; }
      else if (p > e.at || (p === e.at && !isStart)) shift += e.ins;
    });
    return p + shift;
  }
  function tabEdit(back) {
    var v = ed.value, a = ed.selectionStart, b = ed.selectionEnd;
    var unit = tabMode === "spaces" ? new Array(tabWidth + 1).join(" ") : "\t";
    if (!back && a === b) { typeOver(a, a, unit, a + unit.length, a + unit.length); return; } // nothing selected: type it at the caret
    var first = a === 0 ? 0 : v.lastIndexOf("\n", a - 1) + 1;
    var last = v.indexOf("\n", b > a && v.charAt(b - 1) === "\n" ? b - 1 : b); // a selection ending just after a line break leaves the next line alone
    if (last < 0) last = v.length;
    var lines = v.slice(first, last).split("\n"), edits = [], at = first;
    var changed = lines.map(function (line) {
      var start = at, out = line;
      at += line.length + 1;
      if (!back) {
        if (line || lines.length === 1) { out = unit + line; edits.push({ at: start, del: 0, ins: unit.length }); } // blank lines in a block stay blank
      } else {
        var n = line.charAt(0) === "\t" ? 1 : 0;
        if (!n) while (n < tabWidth && line.charAt(n) === " ") n++;
        if (n) { out = line.slice(n); edits.push({ at: start, del: n, ins: 0 }); }
      }
      return out;
    }).join("\n");
    if (!edits.length) return; // nothing to indent, or no indent to take off
    typeOver(first, last, changed, afterEdits(a, edits, true), afterEdits(b, edits, false));
  }
  ed.addEventListener("keydown", function (e) {
    if (tabMode === "focus" || e.isComposing || ed.readOnly) return;
    if (e.key === "Escape") { tabReleased = true; return; } // Escape, then Tab (or Shift+Tab) moves on
    if (e.key === "Shift") return;
    if (e.key !== "Tab" || e.ctrlKey || e.altKey || e.metaKey) { tabReleased = false; return; }
    if (tabReleased) { tabReleased = false; return; }
    e.preventDefault();
    tabEdit(e.shiftKey);
  });
  ed.addEventListener("blur", function () { tabReleased = false; });

  // Find and Replace (the magnifier left of the Performance view button; js/find.js does the matching). Single-line fields, plain text,
  // case ignored. A search always starts at the top: typing in Find makes the first match current, Next (or Return) goes on and wraps,
  // Shift+Return goes back. Only the current match is drawn, in the mirror layer, because a text area does not show its selection while
  // another field has focus and focusing it would raise the keyboard on a phone. Replace and Replace All edit through typeOver, so each
  // is one Undo step. Closing puts the selection on the current match.
  var findBtn = document.getElementById("findBtn"), findPanel = document.getElementById("findPanel");
  var findInput = document.getElementById("findInput"), replaceInput = document.getElementById("replaceInput"), findCount = document.getElementById("findCount");
  var findNext = document.getElementById("findNext"), findClose = document.getElementById("findClose");
  var replaceOne = document.getElementById("replaceOne"), replaceEvery = document.getElementById("replaceAll");
  var findOpen = false, findCur = null, findTimer = null, findStale = false;

  function matchWord(n) { return n + (n === 1 ? " match" : " matches"); }
  function findButtons() {
    var on = findInput.value !== "";
    [findNext, replaceOne, replaceEvery].forEach(function (b) { b.setAttribute("aria-disabled", on ? "false" : "true"); });
  }
  function drawFind() { if (mirror) mirror.setFind(findOpen ? findCur : null); }
  // Scrolls the editor so the current match is in view, above the keyboard on a phone. The match is an element in the mirror layer,
  // which lays text out exactly as the editor does, so its position there is its position in the editor.
  function revealFind() {
    var hl = document.getElementById("hl"), el = hl && typeof hl.querySelector === "function" ? hl.querySelector(".fmark") : null;
    if (!el || typeof el.getBoundingClientRect !== "function") return;
    var box = el.getBoundingClientRect(), base = hl.getBoundingClientRect();
    if (typeof box.top !== "number" || typeof base.top !== "number") return;
    var top = box.top - base.top + hl.scrollTop, left = box.left - base.left + hl.scrollLeft, height = box.height || 0, view = ed.clientHeight;
    var pad = Math.min(view / 4, 3 * height);
    if (top < ed.scrollTop + pad || top + height > ed.scrollTop + view - pad) ed.scrollTop = Math.max(0, top - view / 3);
    if (!wrapOn && (left < ed.scrollLeft || left > ed.scrollLeft + ed.clientWidth - 40)) ed.scrollLeft = Math.max(0, left - ed.clientWidth / 3);
  }
  // Recounts and redraws. jump: make the first match in the document current (what typing in Find does); otherwise the current match
  // stays if it is still one.
  function refreshFind(jump) {
    var needle = findInput.value, text = ed.value;
    findStale = false;
    findButtons();
    if (!needle) { findCur = null; findCount.textContent = ""; drawFind(); return; }
    if (jump) findCur = AppFind.after(text, needle, 0);
    else if (findCur) {
      var again = AppFind.after(text, needle, findCur.start);
      findCur = again && again.start === findCur.start ? again : null;
    }
    var c = AppFind.count(text, needle, findCur ? findCur.start : -1), total = c.total + (c.capped ? "+" : "");
    findCount.textContent = !c.total ? "none" : c.index ? c.index + " of " + total : c.total === 1 && !c.capped ? "1 match" : total + " matches";
    drawFind();
    if (jump && findCur) revealFind();
  }
  function queueFind() { clearTimeout(findTimer); findTimer = setTimeout(function () { if (findOpen) refreshFind(false); }, 150); }
  function stepFind(dir) {
    var needle = findInput.value, text = ed.value, m, said = "";
    if (!needle) { findInput.focus(); say("Type what to find."); return; }
    if (dir > 0) {
      m = AppFind.after(text, needle, findCur ? findCur.end : 0);
      if (!m && findCur) { m = AppFind.after(text, needle, 0); if (m) said = "Back at the top. "; }
    } else {
      m = AppFind.before(text, needle, findCur ? findCur.start : text.length + 1);
      if (!m && findCur) { m = AppFind.before(text, needle, text.length + 1); if (m) said = "Back at the bottom. "; }
    }
    if (!m) { findCur = null; refreshFind(false); say("No matches."); return; }
    findCur = m;
    refreshFind(false);
    revealFind();
    say(said + findCount.textContent + ".");
  }
  // Next, or Return in Find. Just after the Find text changed, the first match is not current yet: this is what makes it current.
  function findForward() {
    if (findStale) { clearTimeout(findTimer); refreshFind(true); say(findCount.textContent + "."); return; }
    stepFind(1);
  }
  function replaceHere() {
    var needle = findInput.value, repl = replaceInput.value;
    if (!needle) { findInput.focus(); say("Type what to find."); return; }
    if (findStale) { clearTimeout(findTimer); refreshFind(true); }
    if (!findCur) { stepFind(1); return; }
    var still = AppFind.after(ed.value, needle, findCur.start);
    if (!still || still.start !== findCur.start) { findCur = null; stepFind(1); return; }
    var from = document.activeElement, at = findCur.start;
    typeOver(at, findCur.end, repl, at + repl.length, at + repl.length);
    if (from && from !== ed && typeof from.focus === "function") from.focus({ preventScroll: true }); // stay on the button, so it can be pressed again
    findCur = AppFind.after(ed.value, needle, at + repl.length);
    refreshFind(false);
    revealFind();
    say("Replaced. " + (findCur ? findCount.textContent + "." : "No more matches."));
  }
  function replaceEverything() {
    var needle = findInput.value, repl = replaceInput.value, text = ed.value;
    if (!needle) { findInput.focus(); say("Type what to find."); return; }
    var r = AppFind.replaceAll(text, needle, repl);
    if (!r.count) { say("No matches."); return; }
    var top = ed.scrollTop, first = AppFind.after(text, needle, 0).start;
    typeOver(0, text.length, r.text, first + repl.length, first + repl.length); // one edit, so one Undo; the focus is in the editor, so Undo works at once
    ed.scrollTop = top;
    findCur = null;
    refreshFind(false);
    notify((repl ? "Replaced " + matchWord(r.count) + " with “" + repl + "”." : "Removed " + matchWord(r.count) + ".") + " Undo brings them back.");
  }
  function openFind() {
    if (perfOn) return;
    findOpen = true;
    findPanel.hidden = false;
    findBtn.setAttribute("aria-pressed", "true");
    findInput.focus();
    if (typeof findInput.select === "function") findInput.select();
    refreshFind(true);
  }
  // toEditor: put the selection on the current match, in the editor (Escape and the close button); the header button and Performance view just close.
  function closeFind(toEditor) {
    if (!findOpen) return;
    var cur = findCur;
    findOpen = false;
    findPanel.hidden = true;
    findBtn.setAttribute("aria-pressed", "false");
    clearTimeout(findTimer);
    findCur = null;
    drawFind();
    if (toEditor) { ed.focus(); if (cur) ed.setSelectionRange(cur.start, cur.end); }
  }
  findBtn.addEventListener("click", function () { if (findOpen) closeFind(false); else openFind(); });
  findClose.addEventListener("click", function () { closeFind(true); });
  findNext.addEventListener("click", findForward);
  replaceOne.addEventListener("click", replaceHere);
  replaceEvery.addEventListener("click", replaceEverything);
  findInput.addEventListener("input", function () {
    findStale = true;
    findButtons();
    clearTimeout(findTimer);
    findTimer = setTimeout(function () { refreshFind(true); }, 120);
  });
  findInput.addEventListener("keydown", function (e) {
    if (e.isComposing) return;
    if (e.key === "Enter") { e.preventDefault(); if (e.shiftKey && !findStale) stepFind(-1); else findForward(); }
    else if (e.key === "Escape") { e.preventDefault(); closeFind(true); }
  });
  replaceInput.addEventListener("keydown", function (e) {
    if (e.isComposing) return;
    if (e.key === "Enter") { e.preventDefault(); replaceHere(); }
    else if (e.key === "Escape") { e.preventDefault(); closeFind(true); }
  });
  // In the apps there is no browser find to replace, so Cmd/Ctrl-F opens this one. In a browser the button is the way in: the
  // browser's own find is left alone.
  document.addEventListener("keydown", function (e) {
    if (host && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === "f" || e.key === "F")) { e.preventDefault(); openFind(); }
  });
  // Bracketed notes ([Chorus], [x2]) get a box in the mirror layer; the same matched pairs are left out of the counts.
  var notesBox = document.getElementById("notesToggle");
  function setNotes(on) { notesBox.checked = on; if (mirror) mirror.setNotes(on); }
  notesBox.addEventListener("change", function () { store("syl-notes", notesBox.checked ? "on" : "off"); setNotes(notesBox.checked); say(notesBox.checked ? "Bracketed notes are marked." : "Bracketed notes are not marked."); });
  var widthBtns = document.querySelectorAll("[data-width-choice]");
  function setWidth(w) {
    if (w === "narrow" || w === "wide") root.setAttribute("data-width", w); else { w = "standard"; root.removeAttribute("data-width"); }
    widthBtns.forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-width-choice") === w ? "true" : "false"); });
  }
  widthBtns.forEach(function (b) {
    b.addEventListener("click", function () {
      var choice = b.getAttribute("data-width-choice");
      setWidth(choice); store("syl-width", choice); render();
    });
  });
  setWidth(load("syl-width"));
  setFont(load("syl-font"));
  setTheme(load("syl-theme"));

  // The mirror layer over the editor draws the rhymed-word mark and, in the retro tones, the block cursor.
  var mirror = (typeof AppMirror !== "undefined" && document.getElementById("hl")) ? AppMirror.create({ textarea: ed, el: document.getElementById("hl") }) : null;
  setNotes(load("syl-notes") !== "off");
  var toneBtns = document.querySelectorAll("[data-tone-choice]");
  function setTone(t) {
    if (t === "warm" || t === "grey" || t === "terminal" || t === "amber" || t === "hc-bw" || t === "hc-yellow" || t === "eink") {
      root.setAttribute("data-tone", t);
    } else {
      t = "cool";
      root.removeAttribute("data-tone");
    }
    toneBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-tone-choice") === t ? "true" : "false");
    });
    if (mirror) mirror.setCaret(t === "terminal" || t === "amber"); // block cursor: retro tones only
  }
  toneBtns.forEach(function (b) {
    b.addEventListener("click", function () {
      var choice = b.getAttribute("data-tone-choice");
      setTone(choice);
      store("syl-tone", choice);
    });
  });
  setTone(load("syl-tone"));

  var SIZES = [0.7, 0.85, 1, 1.15, 1.3, 1.5, 1.75];
  var sizeIdx = 2; // scale 1, the default
  var sizeDown = document.getElementById("sizeDown");
  var sizeUp = document.getElementById("sizeUp");
  var sizeLevel = document.getElementById("sizeLevel");
  var sizeDots = document.getElementById("sizeDots");
  // One whole-pixel line height for the text box, the measuring copy and the count rows. A fractional
  // value is rounded differently by each (notably in iPadOS Safari) and the error grows with every line.
  var wideMq = typeof matchMedia === "function" ? matchMedia("(min-width: 800px)") : null;
  function syncLineHeight() {
    if (typeof getComputedStyle !== "function") return;
    var rem = parseFloat(getComputedStyle(root).fontSize) || 16;
    var px = Math.max(1, Math.round((wideMq && wideMq.matches ? 2.3 : 2) * rem * SIZES[sizeIdx]));
    root.style.setProperty("--lh", px + "px");
  }
  function setSize(i) {
    sizeIdx = Math.max(0, Math.min(SIZES.length - 1, i));
    root.style.setProperty("--scale", SIZES[sizeIdx]);
    syncLineHeight();
    sizeDown.disabled = sizeIdx === 0;
    sizeUp.disabled = sizeIdx === SIZES.length - 1;
    sizeLevel.textContent = (sizeIdx + 1) + " of " + SIZES.length;
    sizeDots.setAttribute("data-level", String(sizeIdx + 1));
  }
  function stepSize(d) {
    setSize(sizeIdx + d);
    store("syl-textsize", String(sizeIdx));
    if (sizeDown.disabled && d < 0) sizeUp.focus();
    if (sizeUp.disabled && d > 0) sizeDown.focus();
    render();
  }
  sizeDown.addEventListener("click", function () { stepSize(-1); });
  sizeUp.addEventListener("click", function () { stepSize(1); });
  var savedSize = parseInt(load("syl-textsize"), 10);
  setSize(isNaN(savedSize) ? 2 : savedSize);

  var lastLine = 0;
  document.addEventListener("selectionchange", function () {
    if (document.activeElement !== ed) return;
    var line = ed.value.slice(0, ed.selectionStart).split("\n").length - 1;
    if (line === lastLine) return;
    lastLine = line;
    var n = lineSyl(ed.value.split("\n")[line] || "").n;
    say("Line " + (line + 1) + ": " + n + (n === 1 ? " syllable" : " syllables"));
  });
  ed.addEventListener("blur", function () { lastLine = -1; });

  var countsBtn = document.getElementById("exportCounts");
  var countsOn = load("syl-counts") === "on";
  function setCounts(on) {
    countsOn = on;
    countsBtn.checked = on;
  }
  countsBtn.addEventListener("change", function () {
    setCounts(countsBtn.checked);
    store("syl-counts", countsOn ? "on" : "off");
  });
  setCounts(countsOn);
  var totalsBtn = document.getElementById("exportTotals");
  var totalsOn = load("syl-totals") === "on";
  function setTotals(on) {
    totalsOn = on;
    totalsBtn.checked = on;
  }
  totalsBtn.addEventListener("change", function () {
    setTotals(totalsBtn.checked);
    store("syl-totals", totalsOn ? "on" : "off");
  });
  setTotals(totalsOn);
  function exportText() {
    var lines = ed.value.split("\n"), nLines = 0, nWords = 0, nSyl = 0;
    var out = lines.map(function (l) {
      var r = lineSyl(l);
      if (r.n) { nLines++; nWords += r.words; nSyl += r.n; }
      return countsOn && r.n ? l + "  (" + r.n + ")" : l;
    }).join("\n");
    if (!totalsOn && !countsOn) return out;
    // Exports with counts or totals start with a marker line, so the app can recognise them when opened.
    var head = AppEditor.exportHeader(fileName().replace(/\.txt$/i, "")) + "\n";
    if (totalsOn) head += "Lines: " + nLines + " | Words: " + nWords + " | Syllables: " + nSyl + "\n";
    return head + "\n" + out;
  }

  var clearLabel = document.getElementById("clearLabel");
  var clearTimer = null;
  var clearName = host ? "New document" : "Erase text and filename";
  function disarm() {
    clearTimeout(clearTimer);
    clearBtn.classList.remove("armed");
    clearLabel.textContent = "";
    clearBtn.setAttribute("aria-label", clearName);
  }
  if (host) clearBtn.setAttribute("aria-label", clearName);
  function clearAll() {
    exitPerf();
    hideStrip();
    AppEditor.clear(ed, fname, document);
    render();
    syncSave();
    if (rhymeCtl) rhymeCtl.refresh();
    if (host) host.textChanged(ed.value); // the fallback clear sets the value without an input event
    else { exportedText = ""; syncUnexported(); dropDraft(); dismissDraftNote(); } // erasing also erases the kept draft, and the note about it
  }
  clearBtn.addEventListener("click", function () {
    // In the Mac app the button (a "+") starts a new document, like File > New; nothing is erased.
    // Unsent text goes first so the native side saves the newest version of the current file.
    if (host) { host.flush(); host.post({ type: "new" }); return; }
    if (!ed.value && !fname.value) { say("Nothing to erase."); return; }
    if (!clearBtn.classList.contains("armed")) {
      clearBtn.classList.add("armed");
      clearLabel.textContent = "Erase text and filename?";
      clearBtn.setAttribute("aria-label", "Press again to erase text and filename");
      clearTimer = setTimeout(disarm, 3000);
      say("Press again to erase text and filename.");
      return;
    }
    disarm();
    clearAll();
    lastLine = 0;
    say("Text and filename erased.");
  });
  clearBtn.addEventListener("blur", disarm);
  syncSave();

  render();
  ed.focus();

  // Mac app only: the files drawer lists the .txt files in the open document's folder. The native side
  // reads the folder (after asking the person for access, the first time) and sends the list with setFiles.
  var filesBtn = document.getElementById("filesBtn"), filesPanel = document.getElementById("filesPanel");
  var filesFolder = document.getElementById("filesFolder"), filesCount = document.getElementById("filesCount");
  var filesNote = document.getElementById("filesNote"), filesGrant = document.getElementById("filesGrant"), filesChoose = document.getElementById("filesChoose");
  var filesList = document.getElementById("filesList"), filesPath = document.getElementById("filesPath");
  var filesOpen = false;
  var filesClose = document.getElementById("filesClose"), sheetEl = document.getElementById("sheet"), workEl = document.getElementById("work");
  // On a narrow row (a phone, a small window, Settings docked beside the text) the CSS makes the drawer fill the row. The page asks
  // the stylesheet, not a number, so the breakpoint lives in one place (the @container rule in css/styles.css).
  function filesFull() {
    if (typeof getComputedStyle !== "function") return false;
    try { var position = getComputedStyle(filesPanel).position; return position === "absolute" || position === "fixed"; } catch (_) { return false; }
  }
  // The iPhone and iPad app: the drawer is a sheet over the page, as wide as Settings, with a dimmed backdrop that a tap closes
  // (the CSS under data-files="sheet"). A fixed panel inside .work would be confined to the text row (.work contains layout), so
  // the panel moves out to <body>. The page learns it is in that app from the first setFiles (chooseFolder: true). If the drawer
  // was only reopened from the remembered setting at launch, it closes again, since a sheet over the text is not wanted at launch.
  var filesSheet = false, filesRestored = false, filesScrim = null;
  function enterFilesSheet() {
    if (filesSheet) return;
    filesSheet = true;
    document.body.appendChild(filesPanel);
    filesScrim = document.createElement("div");
    filesScrim.className = "files-scrim";
    filesScrim.hidden = !filesOpen;
    // Like a tap on Settings' backdrop: the same as the close button, caret back in the text.
    filesScrim.addEventListener("click", function (e) {
      setFilesOpen(false, true);
      if (e && e.detail > 0) ed.focus();
    });
    document.body.appendChild(filesScrim);
    root.setAttribute("data-files", "sheet");
    if (filesOpen && filesRestored) setFilesOpen(false, false);
  }
  // While the drawer covers the text, the text is out of the Tab order and hidden from screen readers.
  function syncFilesFull() {
    if (filesOpen && filesFull()) sheetEl.setAttribute("inert", ""); else sheetEl.removeAttribute("inert");
  }
  function setFilesOpen(open, persist) {
    filesOpen = open;
    filesPanel.hidden = !open;
    if (filesScrim) filesScrim.hidden = !open;
    filesBtn.setAttribute("aria-pressed", String(open));
    if (persist) store("syl-files", open ? "on" : "off");
    syncFilesFull();
    if (open && filesFull()) filesClose.focus({ preventScroll: true });
    host.post({ type: "files", open: open });
  }
  // Choosing a file in a full-size drawer closes it, so the text is back in view. This does not change the remembered
  // open or closed choice, which belongs to the wide layout. A keyboard user's focus goes back to the Files button.
  function closeFilesFull(e) {
    setFilesOpen(false, false);
    if (e && e.detail === 0) filesBtn.focus();
  }
  // "9:39 PM" today, "Yesterday", "Nov 18" this year, "Nov 18, 2025" before that.
  function fileWhen(ms, now) {
    var d = new Date(ms);
    var days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    if (days === 0) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    if (days === 1) return "Yesterday";
    var opts = { month: "short", day: "numeric" };
    if (d.getFullYear() !== now.getFullYear()) opts.year = "numeric";
    return d.toLocaleDateString([], opts);
  }
  // Moving a file to the Trash: the first click on a row's trash button arms it ("Delete?", 4 seconds), the
  // second click sends { type: 'trash', name }. The bar under the header then says it was moved and that it cannot be
  // undone here (the app cannot take files back out of the Trash), and points to the Trash in Finder.
  var trashBar = document.getElementById("trashBar"), trashMsg = document.getElementById("trashMsg");
  var trashDismiss = document.getElementById("trashDismiss");
  var armedRow = null, armedKept = false, armTimer = null; // the row whose trash button says "Delete?": { name, title, item, btn, label }
  var trashTimer = null;
  function paintTrash(row, on) {
    row.item.classList.toggle("armed", on);
    row.label.textContent = on ? "Delete?" : "";
    row.btn.setAttribute("aria-label", on ? "Delete? Click again to move " + row.title + " to the Trash. This cannot be undone here" : "Move " + row.title + " to the Trash");
  }
  function disarmTrash() {
    clearTimeout(armTimer); armTimer = null;
    if (armedRow) paintTrash(armedRow, false);
    armedRow = null;
  }
  function hideTrashBar() { clearTimeout(trashTimer); trashTimer = null; trashBar.hidden = true; }
  function showTrashBar(message) {
    clearTimeout(trashTimer);
    trashMsg.textContent = message;
    trashBar.hidden = false;
    say(message);
    trashTimer = setTimeout(hideTrashBar, 12000);
  }
  function whyNot(error) { return String((error && error.message) || error || "unknown error").replace(/\.$/, ""); }
  // The native side replies { ok: true } or an error string (the promise rejects with it).
  function sendTrash(message, then, failed) {
    Promise.resolve(host.post(message)).then(function (reply) {
      if (!reply || reply.ok !== true) throw new Error("no answer from the app");
      then(reply);
    }).catch(function (e) { failed(whyNot(e)); });
  }
  function moveToTrash(row) {
    host.flush(); // the newest text is on disk before the file goes
    sendTrash({ type: "trash", name: row.name }, function (reply) {
      showTrashBar("Moved \u201c" + row.title + "\u201d to the Trash. This can\u2019t be undone here; to get it back, open the Trash in Finder.");
      ed.focus();
    }, function (reason) { showTrashBar("Couldn\u2019t move \u201c" + row.title + "\u201d to the Trash: " + reason + ".", null); });
  }
  function trashButton(name, item) {
    var title = name.replace(/\.txt$/i, ""), btn = document.createElement("button"), label = document.createElement("span");
    btn.type = "button"; btn.className = "file-trash"; label.className = "trash-label"; btn.appendChild(label);
    var row = { name: name, title: title, item: item, btn: btn, label: label };
    paintTrash(row, false);
    if (armedRow && armedRow.name === name) { armedRow = row; armedKept = true; paintTrash(row, true); } // the list was refreshed while armed
    btn.addEventListener("click", function () {
      if (armedRow && armedRow.name === name) { var chosen = armedRow; disarmTrash(); moveToTrash(chosen); return; }
      disarmTrash();
      armedRow = row; paintTrash(row, true);
      say("Click again to move " + title + " to the Trash. This cannot be undone here.");
      armTimer = setTimeout(disarmTrash, 4000);
    });
    return btn;
  }
  trashDismiss.addEventListener("click", function () { hideTrashBar(); ed.focus(); });

  // state: { access: 'granted' | 'needed' | 'none', folder, path, current, files: [{ name, modified }] }
  function showFiles(state) {
    state = state || {};
    var files = state.access === "granted" && Array.isArray(state.files) ? state.files : [];
    filesFolder.textContent = state.folder || "Files";
    filesCount.textContent = state.access === "granted" ? files.length + (files.length === 1 ? " file" : " files") : "";
    filesPath.textContent = state.path || "";
    filesNote.textContent = state.access === "needed" ? "Typewrencher needs your permission to list the files in this folder."
      : state.access === "granted" ? "" : "Save this document to see the other files in its folder.";
    filesNote.hidden = state.access === "granted";
    filesGrant.hidden = state.access !== "needed";
    filesChoose.hidden = state.chooseFolder !== true; // only a host that can show a folder picker (the iPhone and iPad app) asks for the button
    if (state.chooseFolder === true) enterFilesSheet();
    filesList.textContent = "";
    armedKept = false;
    var now = new Date();
    // A host that cannot move files to a Trash (the iPhone and iPad app) says trash: false, and no row gets the button.
    files.forEach(function (f) {
      var name = String(f.name), item = document.createElement("li"), btn = document.createElement("button");
      var label = document.createElement("span"), when = document.createElement("span");
      btn.type = "button"; btn.className = "file";
      label.className = "file-name"; label.textContent = name.replace(/\.txt$/i, "");
      when.className = "file-when"; when.textContent = typeof f.modified === "number" ? fileWhen(f.modified, now) : "";
      if (name === state.current) btn.setAttribute("aria-current", "true");
      btn.addEventListener("click", function (e) {
        if (name === state.current) { if (filesFull()) closeFilesFull(e); return; }
        host.flush(); // the document being left is saved with its newest text
        host.post({ type: "openFile", name: name });
        if (filesFull()) closeFilesFull(e);
      });
      btn.appendChild(label); btn.appendChild(when); item.appendChild(btn); if (state.trash !== false) item.appendChild(trashButton(name, item)); filesList.appendChild(item);
    });
    if (armedRow && !armedKept) disarmTrash(); // the armed file is gone from the list
  }
  if (host) {
    root.setAttribute("data-host", "mac"); // CSS shows the app's icons on Open and .txt
    // In the Mac app the field names (and renames) the document's file; exporting is the Export button.
    document.getElementById("fnameText").textContent = "Name";
    // About: in the Mac app the document is a file that saves itself, and the "+" starts a new one.
    document.getElementById("aboutSkull").textContent = "The plus button starts a new document. Your text is saved to its file as you type.";
    filesBtn.hidden = false;
    filesBtn.addEventListener("click", function (e) {
      filesRestored = false;
      var open = !filesOpen;
      setFilesOpen(open, true);
      // Closing the drawer with a finger or the mouse puts the caret back in the text (and brings the keyboard back
      // on an iPhone or iPad). A keyboard user (click detail 0) keeps focus on the button they pressed.
      if (!open && e && e.detail > 0) ed.focus();
    });
    filesClose.addEventListener("click", function (e) {
      setFilesOpen(false, true);
      if (e && e.detail > 0) ed.focus(); else filesBtn.focus();
    });
    filesPanel.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && filesFull()) { e.preventDefault(); setFilesOpen(false, true); filesBtn.focus(); }
    });
    window.addEventListener("resize", syncFilesFull);
    if (typeof ResizeObserver === "function") new ResizeObserver(syncFilesFull).observe(workEl); // Settings docking narrows the row without resizing the window
    filesGrant.addEventListener("click", function () { host.post({ type: "grantFolder" }); });
    filesChoose.addEventListener("click", function () { host.post({ type: "chooseFolder" }); });
  }

  // Notices (the native side's messages in the apps: a failed save, a refused rename, ...; in a browser, the restored draft) show
  // in a banner at the top of the page, with an info icon, and are announced through the status region instead of in an alert.
  // A message clears after 12 seconds or when the person dismisses it; a sticky one ({ sticky: true }, used while saving keeps
  // failing) stays until dismissed, replaced by the next message, or cleared by notify("").
  var hostNote = document.getElementById("hostNote"), hostNoteText = document.getElementById("hostNoteText"), hostNoteClose = document.getElementById("hostNoteClose"), noteTimer = null;
  var noteIsDraft = false; // the banner holds the "Brought back your text" message: erasing or importing text takes it down
  function hideNote() { clearTimeout(noteTimer); noteIsDraft = false; hostNote.hidden = true; hostNoteText.textContent = ""; }
  function dismissDraftNote() { if (noteIsDraft) hideNote(); }
  function notify(message, options) {
    var text = String(message || "");
    noteIsDraft = false;
    clearTimeout(noteTimer);
    hostNoteText.textContent = text;
    hostNote.hidden = !text;
    if (text) say(text);
    if (text && !(options && options.sticky)) noteTimer = setTimeout(hideNote, 12000);
  }
  hostNoteClose.addEventListener("click", function (e) {
    hideNote();
    if (e && e.detail === 0) ed.focus(); // from the keyboard, back to the writing; a tap does not raise the on-screen keyboard
  });

  // Browser only: put back the draft kept from the last visit, and say so in the top banner (erasing with the skull discards it).
  var draftToggle = document.getElementById("draftToggle"), draftOpt = document.getElementById("draftOpt");
  if (!host) {
    draftOpt.hidden = false;
    draftToggle.checked = load("syl-keepdraft") !== "off";
    draftToggle.addEventListener("change", function () {
      store("syl-keepdraft", draftToggle.checked ? "on" : "off");
      if (draftToggle.checked) saveDraft(); else dropDraft();
      say(draftToggle.checked ? "Draft kept on this device." : "Draft turned off. The saved copy was removed.");
    });
    if (draftEnabled() && !ed.value) {
      var kept = null;
      try { kept = JSON.parse(preferenceStorage.getItem(DRAFT_KEY) || "null"); } catch (_) {}
      if (kept && typeof kept.text === "string" && (kept.text || kept.name)) {
        ed.value = kept.text;
        fname.value = typeof kept.name === "string" ? kept.name : "";
        exportedText = kept.clean ? kept.text : "";
        try { ed.setSelectionRange(kept.text.length, kept.text.length); } catch (_) {}
        render(); syncSave(); syncUnexported(); // the rhyme panel starts later and reads the restored text then
        notify(kept.clean ? "Brought back your text from last time. The skull erases it." : "Brought back your text from last time. It has not been exported yet. The skull erases it.");
        noteIsDraft = true;
      }
    }
  }

  // Performance view (every platform): the text only, read-only and scrollable, with a corner button (or Escape) back to the
  // editor. Display options carry over because the page keeps its settings; the CSS hides the counts, rhymes, header, footer
  // and files drawer. The screen is kept awake while it is on, where the browser allows it. Nothing here needs the native side.
  var perfBtn = document.getElementById("perfBtn"), perfExit = document.getElementById("perfExit"), perfOn = false, perfFiles = false, perfHeld = null, wakeLock = null;
  if (host) { clearBtn.after(perfBtn); perfBtn.before(findBtn); } // in the apps, Performance view sits right of the "+" and Find left of it
  function perfWake(on) {
    try {
      if (!on) { if (wakeLock) { var l = wakeLock; wakeLock = null; l.release().catch(function () {}); } return; }
      if (wakeLock || typeof navigator === "undefined" || !navigator.wakeLock) return;
      navigator.wakeLock.request("screen").then(function (lock) {
        if (!perfOn) { lock.release().catch(function () {}); return; }
        wakeLock = lock;
        lock.addEventListener("release", function () { if (wakeLock === lock) wakeLock = null; });
      }, function () {});
    } catch (_) {}
  }
  function setPerf(on, how) {
    if (on === perfOn) return;
    perfOn = on;
    if (on) root.setAttribute("data-perf", "on"); else root.removeAttribute("data-perf");
    ed.readOnly = on;
    perfExit.hidden = !on;
    if (on) {
      closeFind(false);
      perfFiles = Boolean(host && filesOpen); // a files drawer would cover the text (or make it inert) on a narrow window
      if (perfFiles) setFilesOpen(false, false);
      ed.blur(); // no keyboard on a phone or tablet
      perfExit.focus();
      say("Performance view. Press Escape or Back to the editor to return.");
    } else {
      if (perfFiles) { perfFiles = false; setFilesOpen(true, false); }
      if (how === "pointer") ed.focus(); else perfBtn.focus();
      // A change another app made to the file while the text was on show waited here (see setDocument); it is shown now.
      var held = perfHeld; perfHeld = null;
      if (held) window.TypewrencherHost.setDocument(held);
      say(held ? "Editor view. The text was updated because the file was changed elsewhere." : "Editor view.");
    }
    perfWake(on);
  }
  // Leaving because the text was replaced (erase, Open, another file): whatever was held is out of date.
  function exitPerf() { perfHeld = null; setPerf(false, "other"); }
  perfBtn.addEventListener("click", function () { setPerf(true); });
  perfExit.addEventListener("click", function (e) { setPerf(false, e && e.detail > 0 ? "pointer" : "keyboard"); });
  document.addEventListener("keydown", function (e) { if (perfOn && e.key === "Escape") { e.preventDefault(); setPerf(false, "keyboard"); } });
  document.addEventListener("visibilitychange", function () { if (perfOn && document.visibilityState === "visible") perfWake(true); });

  // The native side drives the page through this object (protocol in js/host.js).
  if (host) {
    window.TypewrencherHost = {
      protocol: host.protocol,
      getText: function () { return ed.value; },
      exportText: exportText,
      setDocument: function (doc) {
        // keepView: another app changed the file. While the text is on show full screen it must not change under the person
        // (or be left): hold the newest change and show it when they leave.
        if (perfOn && doc && doc.keepView === true) { perfHeld = doc; return; }
        perfHeld = null; // anything else the native side sets is newer than what was held
        var text = String((doc && doc.text) || "").replace(/\r\n?/g, "\n"); // same line endings as Open
        host.cancel(); // text the native side is replacing must not be sent back
        fname.value = String((doc && doc.name) || "").replace(/\.txt$/i, "");
        clearTimeout(renameTimer); hostName = fname.value; // showing a name is not a rename
        var shown = text !== ed.value, found = shown ? AppEditor.strip(text, countable) : null;
        if (shown) {
          exitPerf(); // the native side replaced the text (New, Open, another file): leave Performance view
          findCur = null;
          var start = ed.selectionStart, end = ed.selectionEnd, top = ed.scrollTop;
          ed.value = text;
          if (typeof start === "number" && typeof ed.setSelectionRange === "function") {
            try { ed.setSelectionRange(Math.min(start, text.length), Math.min(end, text.length)); } catch (_) {}
          }
          ed.scrollTop = top;
          render();
          if (rhymeCtl) rhymeCtl.refresh();
        }
        // The file saves itself here, so it is never changed without a click: the offer shows for any export.
        if (shown) offerStrip(found.looks ? found : null);
        syncSave();
      },
      setFiles: showFiles,
      notify: notify,
      // File > Export: exactly what the Export button does, including its "Done" label.
      exportNow: function () { saveBtn.click(); }
    };
    ed.addEventListener("blur", host.flush);
    window.addEventListener("pagehide", host.flush);
    host.post({ type: "ready", protocol: host.protocol });
    if (load("syl-files") === "on" && !filesFull()) { filesRestored = true; setFilesOpen(true, false); } // a full-size drawer would cover the text at launch
  }

  const useDictionary = document.getElementById('useCMUdict');
  const useSupplement = document.getElementById('useSupplement');
  const dictionaryStatus = document.getElementById('dictionaryStatus');
  const dictionaryDetails = document.getElementById('dictionaryDetails');
  const update = document.getElementById('retryDictionary');
  const dictChip = document.getElementById('dictChip');
  const moreBadge = document.getElementById('moreBadge');
  const moreBtn = document.getElementById('moreBtn');
  let loaded = null, supplement = null, busy = false, lastError = '', lastKind = '', updateReady = false;
  const dictNoticeMsg = document.getElementById('dictNoticeMsg');
  const dictNoticeAction = document.getElementById('dictNoticeAction');
  const dictChipShort = document.getElementById('dictChipShort');
  // What to tell the visitor, by what went wrong. The cause cannot always be told apart from the
  // browser, so each wording stays true for either explanation.
  const NOTICES = {
    network: ['Couldn\'t download the dictionary, so counts are estimates.', 'Retry in settings'],
    http: ['The dictionary download was refused, so counts are estimates.', 'Details in settings'],
    missing: ['The dictionary file wasn\'t found on this site, so counts are estimates.', 'Details in settings'],
    invalid: ['The dictionary file is incomplete or damaged, so counts are estimates.', 'Details in settings'],
    license: ['The dictionary\'s license changed, so counts are estimates.', 'Details in settings']
  };

  // Surface dictionary trouble outside the collapsed Dictionary Options section: a footer notice
  // and a badge on the gear (a "!" glyph, so it does not rely on color).
  function syncNotice() {
    const on = useDictionary.checked;
    const failed = on && !busy && !loaded && Boolean(lastError);
    let state, msg, action = '';
    if (!on) { state = 'off'; msg = 'CMUdict off'; }
    else if (busy) { state = 'loading'; msg = loaded ? 'Updating dictionary…' : 'Loading dictionary…'; }
    else if (failed) { state = 'failed'; [msg, action] = NOTICES[lastKind] || ['Dictionary unavailable, so counts are estimates.', 'Fix in settings']; }
    else if (!loaded) { state = 'off'; msg = 'Dictionary not loaded'; }
    else if (lastError) { state = 'warn'; msg = 'Using saved dictionary; update failed'; }
    else { state = 'ready'; msg = 'CMUdict ready'; }
    dictChip.setAttribute('data-state', state);
    dictNoticeMsg.textContent = msg; dictNoticeAction.textContent = action;
    // Short label for one-line phone layouts; the full wording stays in the accessible name and tooltip.
    const short = { loading: 'Loading…', ready: 'Ready', off: 'Off', warn: 'Saved copy', failed: (action || 'Details').split(' ')[0] }[state];
    dictChipShort.textContent = short;
    dictChip.title = msg + (action ? ' ' + action : '');
    dictChip.setAttribute('aria-label', 'Dictionary status: ' + msg + (action ? ' ' + action : '') + '. Open dictionary options.');
    moreBadge.hidden = !failed;
    moreBtn.setAttribute('aria-label', failed ? 'Settings, dictionary unavailable' : 'Settings');
  }
  // Land on a control that is enabled in the current state: Update is disabled while loading or off.
  dictChip.addEventListener('click', () => AppDialogs.drawer.open({ advanced: true, focus: busy || !useDictionary.checked ? 'useCMUdict' : 'retryDictionary' }));
  useDictionary.checked = load('syl-cmudict-enabled') !== 'off';
  useSupplement.checked = load('syl-supplement') !== 'off';

  function applyDictionary() {
    dictActive = Boolean(useDictionary.checked && loaded);
    counter.setDictionary(useDictionary.checked && loaded ? loaded.entries : null, useSupplement.checked ? supplement : null);
    render();
  }

  function showDictionaryState() {
    syncNotice();
    update.disabled = busy || !useDictionary.checked;
    if (!useDictionary.checked) {
      dictionaryStatus.textContent = 'CMUdict is off — all words use estimates.';
      dictionaryDetails.textContent = loaded ? 'Dictionary retained for when you turn it back on.' : 'Turn on to load pronunciation-based counts.';
      return;
    }
    if (busy) return;
    if (loaded) {
      dictionaryStatus.textContent = lastError ? 'Update failed — the saved dictionary remains active.' : 'CMUdict ready' + (loaded.local ? ' · local file' : loaded.cached ? ' · cached' : loaded.persisted ? '' : ' · session only');
      const stamp = [Object.keys(loaded.entries).length.toLocaleString() + ' entries'];
      if (supplement) stamp.push(useSupplement.checked ? '+' + Object.keys(supplement).length.toLocaleString() + ' supplemental words' : 'supplemental words off');
      if (loaded.revision && loaded.revision !== 'local') stamp.push('revision ' + loaded.revision.slice(0, 12));
      const when = loaded.fetchedAt ? new Date(loaded.fetchedAt) : null;
      if (when && !isNaN(when)) stamp.push('updated ' + when.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }));
      if (loaded.sourceSHA256) stamp.push('SHA-256 ' + loaded.sourceSHA256.slice(0, 8));
      if (updateReady) stamp.push('newer version downloaded; it applies on your next visit');
      if (lastError) stamp.push(lastError);
      dictionaryDetails.textContent = stamp.join(' · ');
      dictionaryDetails.title = 'Revision: ' + loaded.revision + '\nSource SHA-256: ' + (loaded.sourceSHA256 || 'unavailable');
    } else {
      dictionaryStatus.textContent = lastError ? 'CMUdict unavailable — all counts are estimates.' : 'Ready to load CMUdict.';
      dictionaryDetails.textContent = lastError || 'No local dictionary file found; the first download requires internet access.';
    }
    update.textContent = loaded ? 'Re-download dictionary' : 'Retry dictionary';
  }

  // Welcome dialog: shown only while the dictionary loads at startup. A load that finishes
  // within WELCOME_DELAY never shows it, and once shown it stays at least WELCOME_MIN so it
  // cannot flash. It closes itself when the load finishes (or fails; the footer notice and
  // the status message then take over) and can be closed by hand at any time.
  const WELCOME_DELAY = 350, WELCOME_MIN = 800;
  const welcomeDlg = document.getElementById('welcomeDlg');
  const welcomeProgress = document.getElementById('welcomeProgress');
  const welcomeBar = document.getElementById('welcomeBar');
  let welcomeTimer = null, welcomeShownAt = 0, welcomeActive = false;
  const welcomeIsOpen = () => welcomeDlg.getAttribute('open') !== null;
  function welcomeShow() {
    welcomeTimer = null;
    if (!welcomeActive || welcomeIsOpen()) return;
    if (typeof welcomeDlg.showModal === 'function') welcomeDlg.showModal(); else welcomeDlg.setAttribute('open', '');
    welcomeShownAt = Date.now();
  }
  function welcomeBegin() {
    welcomeActive = true;
    welcomeTimer = setTimeout(welcomeShow, WELCOME_DELAY);
  }
  function welcomeClose() {
    if (!welcomeIsOpen()) return;
    if (typeof welcomeDlg.close === 'function') welcomeDlg.close(); else welcomeDlg.removeAttribute('open');
    ed.focus({ preventScroll: true });
  }
  function welcomeEnd() {
    if (!welcomeActive) return; // only the first load at startup uses the welcome dialog
    welcomeActive = false;
    clearTimeout(welcomeTimer); welcomeTimer = null;
    if (!welcomeIsOpen()) return;
    const wait = Math.max(0, WELCOME_MIN - (Date.now() - welcomeShownAt));
    if (wait) setTimeout(welcomeClose, wait); else welcomeClose();
  }
  document.getElementById('welcomeClose').addEventListener('click', () => { welcomeActive = false; welcomeClose(); });
  welcomeDlg.addEventListener('click', e => { if (e.target === welcomeDlg) { welcomeActive = false; welcomeClose(); } });
  welcomeDlg.addEventListener('close', () => { welcomeActive = false; ed.focus({ preventScroll: true }); });

  async function loadDictionary(force = false) {
    if (busy || !useDictionary.checked) return;
    busy = true; lastError = ''; lastKind = ''; updateReady = false; update.disabled = true; syncNotice();
    dictionaryStatus.textContent = 'Loading CMUdict…'; dictionaryDetails.textContent = '';
    try {
      loaded = await CMUDictionary.load((message, fraction, tick) => {
        // Byte-count ticks only go to the dialog; the polite status region hears stage changes only.
        if (!tick && useDictionary.checked) dictionaryStatus.textContent = message;
        welcomeProgress.textContent = message;
        if (typeof fraction === 'number') welcomeBar.setAttribute('value', String(Math.round(fraction * 100)));
        else welcomeBar.removeAttribute('value');
      }, force);
      try {
        const res = await fetch('data/variable-words.txt', { cache: 'no-cache' });
        const text = res.ok ? await res.text() : '';
        supplement = /^\s*</.test(text) ? null : SyllableCounter.parseSupplement(text);
        if (supplement && !Object.keys(supplement).length) supplement = null;
      } catch (_) { supplement = null; }
      if (loaded.refreshError) lastError = loaded.refreshError;
      if (loaded.refresh) loaded.refresh.then(ok => { if (ok) { updateReady = true; showDictionaryState(); } });
      if (useDictionary.checked) say(loaded.refreshError ? 'Using the saved dictionary. The update failed.' : 'CMUdict ready. Counts updated.');
    } catch(error) {
      lastError = error.message; lastKind = error.kind || '';
      if (useDictionary.checked) say((NOTICES[lastKind] || ['Dictionary unavailable. Counts are estimates.'])[0] + ' Open Settings, then Dictionary Options, for details.');
    } finally { busy = false; applyDictionary(); showDictionaryState(); welcomeEnd(); }
  }

  // ---- Rhymes: a dock under the editor. The pronunciation data is only fetched when it is first opened.
  const rhymeToggle = document.getElementById('rhymeToggle'), rhymePanel = document.getElementById('rhymePanel');
  let rhymeCtl = null, rhymeBusy = false;
  function rhymeMessage(text, retry) {
    rhymePanel.textContent = '';
    const p = document.createElement('p'); p.className = 'rhyme-empty'; p.textContent = text; rhymePanel.appendChild(p);
    if (retry) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tog'; b.textContent = 'Try again';
      b.addEventListener('click', loadRhymes); rhymePanel.appendChild(b);
    }
    return p;
  }
  async function loadRhymes() {
    if (rhymeCtl) { rhymeCtl.refresh(); return; }
    if (rhymeBusy) return;
    rhymeBusy = true; const status = rhymeMessage('Loading rhyme data\u2026');
    try {
      const text = await CMUDictionary.pronunciations(message => { status.textContent = message; });
      status.textContent = 'Preparing rhymes\u2026';
      const rhymeDict = await Rhymes.parseAsync(text, fraction => { status.textContent = 'Preparing rhymes\u2026 ' + Math.round(fraction * 100) + '%'; });
      if (!rhymeDict.pron || rhymeDict.pron.size < 100000) throw new Error('The rhyme data is not a full CMUdict.');
      // Optional: common words first. Without the file the lists are simply alphabetical.
      try {
        const freq = await CMUDictionary.fetchText('data/wordfreq-en.txt');
        if (freq && !/^\s*</.test(freq)) rhymeDict.setFrequency(Rhymes.parseFrequency(freq));
      } catch (_) {}
      rhymeCtl = RhymePanel.attach(Object.assign({ textarea: ed, container: rhymePanel, dict: rhymeDict, say, mirror: mirror, highlightOn: rhymesShown(), onTitle: setRhymeTitle }, rhymeSettings()));
    } catch (error) {
      rhymeMessage((error && error.message) || 'Couldn\u2019t load rhyme data.', true);
    } finally { rhymeBusy = false; }
  }
  const rhymeDock = document.getElementById('rhymeDock'), rhymesEnabled = document.getElementById('rhymesEnabled');
  const rhymeOptions = document.getElementById('rhymeOptions');
  const rhymeNear = document.getElementById('rhymeNear'), rhymeRich = document.getElementById('rhymeRich');
  let rhymeType = 'perfect';
  // The dock's one-line label names the word being checked, so the panel can stay collapsed.
  const rhymeLabel = document.getElementById('rhymeLabel');
  function setRhymeTitle(info) {
    if (!rhymeLabel) return;
    rhymeLabel.textContent = info ? 'Rhymes \u00b7 ' + info.word + (info.detail ? ' \u00b7 ' + info.count : '') : 'Rhymes';
    if (info && info.detail) rhymeToggle.setAttribute('title', info.detail); else rhymeToggle.removeAttribute('title');
  }
  // With the keyboard open the header line also names the syllable group at the left (or top) edge of the chips; it is a
  // decorative copy (aria-hidden), the groups themselves stay labelled for screen readers.
  const rhymeGroupNow = document.getElementById('rhymeGroup'), rhymePanelEl = document.getElementById('rhymePanel');
  function syncRhymeGroup() {
    if (!rhymeGroupNow || !rhymePanelEl) return;
    const groups = rhymePanelEl.querySelectorAll ? rhymePanelEl.querySelectorAll('.rhyme-group') : [];
    if (!groups.length) { rhymeGroupNow.textContent = ''; return; }
    const tall = document.documentElement.classList.contains('kb-tall'), edge = rhymePanelEl.getBoundingClientRect();
    let current = groups[0];
    groups.forEach(function (g) {
      const pill = g.querySelector('.rhyme-pill'); if (!pill) return;
      const r = pill.getBoundingClientRect();
      if (tall ? r.top <= edge.top + 4 : r.left <= edge.left + 4) current = g;
    });
    const label = current.querySelector('.rhyme-group-label');
    rhymeGroupNow.textContent = label ? label.textContent : '';
  }
  if (rhymePanelEl) {
    rhymePanelEl.addEventListener('scroll', syncRhymeGroup);
    if (typeof MutationObserver === 'function') new MutationObserver(syncRhymeGroup).observe(rhymePanelEl, { childList: true });
  }
  // The word is marked in the text only while the Rhymes panel is on and open.
  function rhymesShown() { return rhymesEnabled.checked && rhymeToggle.getAttribute('aria-expanded') === 'true'; }
  function syncRhymeHighlight() { if (rhymeCtl && rhymeCtl.setHighlight) rhymeCtl.setHighlight(rhymesShown()); }
  function rhymeSettings() { return { mode: rhymeType, strict: !rhymeRich.checked }; }
  function setRhymeType(t, persist) {
    rhymeType = t === 'near' ? 'near' : 'perfect';
    rhymeNear.checked = rhymeType === 'near'; // the switch reads "Include near rhymes"
    if (persist) store('syl-rhymes-type', rhymeType);
    if (rhymeCtl) rhymeCtl.setOptions(rhymeSettings());
  }
  function setRhymeOpen(open, persist) {
    rhymeToggle.setAttribute('aria-expanded', String(open));
    rhymePanel.hidden = !open;
    syncRhymeHighlight();
    if (persist) store('syl-rhymes-open', open ? 'on' : 'off');
  }
  function setRhymes(enabled, persist) {
    rhymesEnabled.checked = enabled;
    rhymeOptions.hidden = !enabled;
    rhymeDock.hidden = !enabled;
    syncRhymeHighlight();
    if (persist) store('syl-rhymes', enabled ? 'on' : 'off');
    if (enabled) loadRhymes(); // the dictionary loads when Rhymes is enabled, even if the panel is collapsed
  }
  rhymeToggle.addEventListener('click', () => setRhymeOpen(rhymeToggle.getAttribute('aria-expanded') !== 'true', true));
  rhymesEnabled.addEventListener('change', () => setRhymes(rhymesEnabled.checked, true));
  rhymeNear.addEventListener('change', () => setRhymeType(rhymeNear.checked ? 'near' : 'perfect', true));
  rhymeRich.addEventListener('change', () => { store('syl-rhymes-include-rich', rhymeRich.checked ? 'on' : 'off'); if (rhymeCtl) rhymeCtl.setOptions(rhymeSettings()); });
  const rhymeLock = document.getElementById('rhymeLock');
  function setRhymeLock(on, persist) {
    rhymeLock.checked = on;
    if (on) root.setAttribute('data-rhymes-lock', 'on'); else root.removeAttribute('data-rhymes-lock');
    if (persist) store('syl-rhymes-lock', on ? 'on' : 'off');
  }
  rhymeLock.addEventListener('change', () => setRhymeLock(rhymeLock.checked, true));
  function applyRhymePrefs(get) {
    setRhymeLock(get('syl-rhymes-lock') === 'on', false);
    rhymeRich.checked = get('syl-rhymes-include-rich') === 'on';
    setRhymeType(get('syl-rhymes-type'), false);
    setRhymeOpen(get('syl-rhymes-open') !== 'off', false);
    setRhymes(get('syl-rhymes') === 'on', false);
  }
  applyRhymePrefs(load);

  useSupplement.addEventListener('change', () => {
    store('syl-supplement', useSupplement.checked ? 'on' : 'off');
    applyDictionary(); showDictionaryState();
    say(useSupplement.checked ? 'Supplemental words on.' : 'Supplemental words off.');
  });
  useDictionary.addEventListener('change', () => {
    store('syl-cmudict-enabled', useDictionary.checked ? 'on' : 'off');
    applyDictionary();
    if (useDictionary.checked && !loaded && !busy) loadDictionary();
    else {
      if (useDictionary.checked && busy) { dictionaryStatus.textContent = 'Loading CMUdict…'; dictionaryDetails.textContent = ''; }
      showDictionaryState();
      syncNotice();
    }
  });
  update.addEventListener('click', () => loadDictionary(true));
  // Word lists behind the footer's "estimated" and "variable" counts.
  const wordsDlg = document.getElementById('wordsDlg');
  const wordsList = document.getElementById('wordsList');
  let wordsOpener = null;
  const esc = t => t.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

  // Same tokenizing as the counter, so the totals here match the footer counts.
  function wordReport(kind) {
    const found = new Map();
    ed.value.split('\n').forEach((text, i) => {
      const tokens = counter.visible(text).match(/\p{L}+(?:'\p{L}+)*/gu) || [];
      tokens.forEach(token => {
        const r = counter.word(token);
        if (!(kind === 'estimated' ? r.estimated : r.variable)) return;
        const key = token.toLowerCase();
        const entry = found.get(key) || { word: key, r, line: i + 1, times: 0 };
        entry.times++;
        found.set(key, entry);
      });
    });
    return Array.from(found.values());
  }

  function wordNote(e, kind) {
    let note = 'Counted as ' + plural(e.r.n, 'syllable', 'syllables');
    if (kind === 'estimated') note += ' (estimate)';
    else note += ' · also ' + e.r.counts.filter(c => c !== e.r.n).join(' or ');
    return note + ' · first on line ' + e.line + ' · ' + plural(e.times, 'use', 'uses');
  }

  function openWords(kind, opener) {
    const list = wordReport(kind), estimated = kind === 'estimated';
    wordsOpener = opener;
    document.getElementById('wordsTitle').textContent = estimated ? 'Estimated words' : 'Variable words';
    document.getElementById('wordsIntro').textContent = estimated
      ? (useDictionary.checked && loaded
        ? 'These words are not in CMUdict, so each count is a guess based on spelling.'
        : 'CMUdict is off or not loaded, so every word is estimated from its spelling.')
      : 'CMUdict lists more than one pronunciation for these words, with different syllable counts. The first listed count is used.';
    const uses = list.reduce((sum, e) => sum + e.times, 0);
    document.getElementById('wordsSummary').textContent = list.length
      ? plural(list.length, 'word', 'words') + ' · ' + plural(uses, 'use', 'uses') + ' in this document'
      : 'No ' + kind + ' words in this document.';
    wordsList.innerHTML = list.map(e => '<li><span class="w-word">' + esc(e.word) + '</span><span class="w-note">' + esc(wordNote(e, kind)) + '</span></li>').join('');
    if (typeof wordsDlg.showModal === 'function') wordsDlg.showModal(); else wordsDlg.setAttribute('open', '');
    wordsDlg.scrollTop = 0;
  }
  function closeWords() {
    if (typeof wordsDlg.close === 'function') wordsDlg.close(); else wordsDlg.removeAttribute('open');
    if (wordsOpener) wordsOpener.focus();
  }
  document.getElementById('estBtn').addEventListener('click', e => openWords('estimated', e.currentTarget || document.getElementById('estBtn')));
  document.getElementById('varBtn').addEventListener('click', e => openWords('variable', e.currentTarget || document.getElementById('varBtn')));
  document.getElementById('wordsClose').addEventListener('click', closeWords);
  // A click on the dialog element itself is a click on the backdrop.
  wordsDlg.addEventListener('click', e => { if (e.target === wordsDlg) closeWords(); });
  wordsDlg.addEventListener('close', () => { if (wordsOpener) wordsOpener.focus(); });
  document.getElementById('resetPrefs').addEventListener('click', () => {
    const d = AppPreferences.defaults;
    Object.keys(d).forEach(k => store(k, d[k]));
    setWrap(d['syl-wrap'] !== 'off'); setNotes(d['syl-notes'] !== 'off'); setWidth(d['syl-width']); setFont(d['syl-font']); setTheme(d['syl-theme']); setTone(d['syl-tone']);
    setSize(parseInt(d['syl-textsize'], 10));
    setTabMode(d['syl-tab']); setTabWidth(parseInt(d['syl-tabwidth'], 10));
    setCounts(d['syl-counts'] === 'on'); setTotals(d['syl-totals'] === 'on');
    useDictionary.checked = d['syl-cmudict-enabled'] !== 'off';
    useSupplement.checked = d['syl-supplement'] !== 'off';
    applyRhymePrefs(k => d[k]);
    applyDictionary();
    if (useDictionary.checked && !loaded && !busy) loadDictionary(); else showDictionaryState();
    if (host && filesOpen) setFilesOpen(false, false);
    if (!host) { draftToggle.checked = true; saveDraft(); }
    render();
    say('Settings reset to defaults.');
  });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (wrapOn) render(); }).observe(ed);
  // Anything that changes how lines wrap or how tall they are: re-measure.
  const remeasure = () => { syncLineHeight(); render(); };
  if (wideMq && typeof wideMq.addEventListener === 'function') wideMq.addEventListener('change', remeasure);
  if (typeof window.addEventListener === 'function') window.addEventListener('orientationchange', remeasure);
  if (typeof visualViewport !== 'undefined' && visualViewport && visualViewport.addEventListener) visualViewport.addEventListener('resize', () => { if (wrapOn) render(); });
  // On-screen keyboard: when little height is left, pin the app to the visible area (html.kb) so the editor
  // keeps a few lines and the Rhymes panel becomes one row of chips just above the keyboard.
  function syncKeyboard() {
    const vv = typeof visualViewport !== 'undefined' ? visualViewport : null, root = document.documentElement;
    if (!vv || !root) return;
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const covered = (typeof innerHeight === 'number' ? innerHeight : vv.height) - vv.height;
    const on = !!touch && (vv.scale || 1) < 1.05 && (vv.height < 520 || covered > 120);
    root.classList.toggle('kb', on);
    root.classList.toggle('kb-tall', on && vv.height >= 420); // room for two rows of chips
    if (typeof syncRhymeGroup === 'function') syncRhymeGroup();
    if (on) { root.style.setProperty('--vvh', Math.round(vv.height) + 'px'); root.style.setProperty('--vvt', Math.round(vv.offsetTop || 0) + 'px'); }
    else { root.style.removeProperty('--vvh'); root.style.removeProperty('--vvt'); }
  }
  if (typeof visualViewport !== 'undefined' && visualViewport && visualViewport.addEventListener) {
    visualViewport.addEventListener('resize', syncKeyboard); visualViewport.addEventListener('scroll', syncKeyboard);
    syncKeyboard();
  }
  if (typeof document.fonts !== 'undefined' && document.fonts) {
    if (document.fonts.ready) document.fonts.ready.then(remeasure);
    if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', remeasure);
  }
  // First run only: open Settings once with About expanded (and Display collapsed so About is in view). "First run" means
  // nothing of ours is saved yet; the flag is saved at once, even for a returning visitor, so this never repeats. It is
  // not part of the preferences, so Reset to defaults leaves it alone. If storage cannot be written, nothing opens.
  function firstRun() {
    try {
      var s = preferenceStorage;
      if (!s || typeof s.key !== "function" || s.getItem("syl-welcomed") !== null) return false;
      var saved = false;
      for (var i = 0; i < s.length; i++) { var k = s.key(i); if (k && k.indexOf("syl-") === 0) saved = true; }
      s.setItem("syl-welcomed", "1");
      return !saved && s.getItem("syl-welcomed") === "1";
    } catch (_) { return false; }
  }
  var welcomed = firstRun();
  if (welcomed) {
    document.getElementById('displayAcc').removeAttribute('open');
    document.getElementById('aboutAcc').setAttribute('open', '');
    AppDialogs.drawer.open();
  }
  if (useDictionary.checked) { if (!welcomed) welcomeBegin(); loadDictionary(); } else showDictionaryState();
  root.setAttribute("data-ready", "1"); // js/startup.js shows its notice if this was never reached
  // Offline support: the worker saves the app's files so it opens with no connection after one visit.
  if (!host && typeof navigator !== 'undefined' && navigator.serviceWorker && typeof location !== 'undefined' &&
      (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
  }
})();
