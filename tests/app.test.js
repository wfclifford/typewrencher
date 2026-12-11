// Typewrencher. Dedicated to the public domain under CC0 1.0 (see LICENSE).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const base = path.resolve(__dirname, '..');
require('../js/preferences.js');
require('../js/syllables.js');
require('../js/editor.js');
require('../js/find.js');
require('../js/host.js');
require('../js/license.js');
require('../js/version.js');
const read = file => fs.readFileSync(path.join(base, file), 'utf8');

function boot(saved = {}, native = true, opts = {}) {
  if (!opts.firstRun) saved['syl-welcomed'] = '1'; // most tests are not a first run
  const nodes = {}, elements = [];
  let active = null, download = null, loads = 0;
  const timers = [];
  class Element {
    constructor(tag, attrs = {}) {
      Object.assign(this, {tag, attrs, events: {}, children: [], value: '', disabled: false, clientWidth: 500, scrollTop: 0});
      this.checked = Object.hasOwn(attrs, 'checked');
      this.style = {setProperty(k, v) { this[k] = String(v); }, removeProperty(k) { delete this[k]; }};
      const classes = new Set((attrs.class || '').split(' '));
      this.classList = {contains: k => classes.has(k), add: k => classes.add(k), remove: k => classes.delete(k), toggle(k, on) { if (on) classes.add(k); else classes.delete(k); }};
    }
    get textContent() { return this.text || ''; }
    set textContent(v) { this.text = String(v); this.children = []; }
    set innerHTML(v) { this.html = v; this.children = []; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(k, f) { (this.events[k] ??= []).push(f); }
    emit(k, event = {}) { for (const f of this.events[k] || []) f({target: this, ...event}); }
    click() { this.emit('click'); }
    after(node) { (this.movedAfter ??= []).push(node); } // the page moves a button behind this one
    blur() { if (active === this) active = null; }
    before(node) { (this.movedBefore ??= []).push(node); } // the page moves a button in front of this one
    focus() { active = this; }
    select() {}
    remove() {}
    appendChild(child) { if (child.tag === 'fragment') this.children.push(...child.children); else this.children.push(child); return child; }
    getBoundingClientRect() { return {height: 32}; }
  }
  for (const match of read('index.html').matchAll(/<([a-z][a-z0-9]*)\b([^>]*?)(?:\s*\/?)>/gi)) {
    const attrs = {};
    for (const a of match[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g)) attrs[a[1]] = a[2] ?? '';
    const el = new Element(match[1], attrs);
    elements.push(el);
    if (attrs.id) nodes[attrs.id] = el;
  }
  const document = {
    documentElement: elements.find(e => e.tag === 'html'), body: new Element('body'),
    getElementById: id => nodes[id],
    querySelectorAll(selector) {
      if (selector === 'button') return elements.filter(e => e.tag === 'button');
      const attr = /^\[([^\]]+)\]$/.exec(selector)?.[1];
      return elements.filter(e => Object.hasOwn(e.attrs, attr));
    },
    listeners: {}, addEventListener(k, f) { (this.listeners[k] ??= []).push(f); }, emit(k, event = {}) { for (const f of this.listeners[k] || []) f(event); },
    createElement: tag => new Element(tag),
    createDocumentFragment: () => new Element('fragment'), execCommand: () => false,
    get activeElement() { return active; }
  };
  const mediaListeners = [], mq = {matches: Boolean(opts.wide), addEventListener: (type, f) => mediaListeners.push(f)};
  for (const id of ['morePanel', 'wordsDlg', 'welcomeDlg']) if (native) {
    nodes[id].showModal = () => nodes[id].setAttribute('open', '');
    nodes[id].show = () => nodes[id].setAttribute('open', '');
    nodes[id].close = () => { nodes[id].removeAttribute('open'); nodes[id].emit('close'); };
  }
  const context = {
    document, console, AppPreferences, SyllableCounter, AppEditor, AppHost, AppVersion: globalThis.AppVersion, CMU_LICENSE: globalThis.CMU_LICENSE,
    AppFind, CMUDictionary: {load(progress) { loads++; return opts.dictLoad ? opts.dictLoad(progress) : new Promise(() => {}); }},
    matchMedia: query => query.includes('900px') ? mq : {matches: false, addEventListener() {}},
    localStorage: {getItem: k => saved[k] ?? null, removeItem: k => { delete saved[k]; }, setItem: (k, v) => { if (!opts.readOnlyStorage) saved[k] = v; }, get length() { return Object.keys(saved).length; }, key: i => Object.keys(saved)[i] ?? null},
    setTimeout: (f, ms) => { timers.push({f, ms, done: false}); return timers.length; }, clearTimeout(id) { if (timers[id - 1]) timers[id - 1].done = true; },
    Blob: class {constructor(parts) { download = parts.join(''); }},
    URL: {createObjectURL: () => 'blob:test', revokeObjectURL() {}},
    window: {addEventListener() {}}, TextDecoder, ...(opts.globals || {})
  };
  vm.createContext(context);
  vm.runInContext(read('js/dialogs.js'), context);
  vm.runInContext(read('js/app.js'), context);
  const flush = ms => { for (let i = 0; i < timers.length; i++) { const t = timers[i]; if (!t.done && (ms === undefined || t.ms === ms)) { t.done = true; t.f(); } } };
  return {nodes, saved, document, mediaListeners, mq, flush, timers, get active() {return active;}, get download() {return download;}, get loads() {return loads;}};
}

test('requested first-run defaults', () => {
  const b = boot(), n = b.nodes, root = b.document.documentElement;
  assert.equal(root.getAttribute('data-tone'), 'terminal');
  assert.equal(root.getAttribute('data-theme'), 'dark');
  assert.equal(root.getAttribute('data-font'), 'mono');
  assert.equal(root.style['--scale'], '1');
  assert.equal(n.wrapToggle.checked, true);
  for (const id of ['exportCounts', 'exportTotals']) assert.equal(n[id].checked, false, id + ' is off by default');
  assert.equal(n.useCMUdict.checked, true); assert.equal(b.loads, 1);
});
test('saved preferences override defaults', () => {
  const b = boot({'syl-tone':'warm','syl-textsize':'4','syl-counts':'off','syl-totals':'off','syl-cmudict-enabled':'off'});
  assert.equal(b.document.documentElement.getAttribute('data-tone'), 'warm');
  assert.equal(b.document.documentElement.style['--scale'], '1.3');
  assert.equal(b.nodes.exportCounts.checked, false);
  assert.equal(b.nodes.exportTotals.checked, false);
  assert.equal(b.loads, 0);
});
test('invalid settings use defaults', () => {
  const b = boot({'syl-tone':'invalid','syl-textsize':'99'});
  assert.equal(b.document.documentElement.getAttribute('data-tone'), 'terminal');
  assert.equal(b.document.documentElement.style['--scale'], '1');
});
test('default text size is still scale 1, now the third of seven sizes', () => {
  const b = boot(), root = b.document.documentElement;
  assert.equal(root.style['--scale'], '1');
  assert.equal(b.nodes.sizeDown.disabled, false); assert.equal(b.nodes.sizeUp.disabled, false);
  b.nodes.sizeDown.click(); assert.equal(root.style['--scale'], '0.85'); assert.equal(b.nodes.sizeDown.disabled, false);
  b.nodes.sizeDown.click(); assert.equal(root.style['--scale'], '0.7'); assert.equal(b.nodes.sizeDown.disabled, true);
  for (let i = 0; i < 6; i++) b.nodes.sizeUp.click(); assert.equal(root.style['--scale'], '1.75'); assert.equal(b.nodes.sizeUp.disabled, true);
});
test('a text size saved under the old six-size list keeps its scale after the smaller size was added', () => {
  const OLD = [0.85, 1, 1.15, 1.3, 1.5, 1.75];
  for (let i = 0; i < 6; i++) {
    const b = boot({'syl-size': String(i)});
    assert.equal(b.document.documentElement.style['--scale'], String(OLD[i]), 'old index ' + i);
  }
  const store = {'syl-size': '3', 'syl-textsize': '1'}, prefs = AppPreferences.create({getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }});
  assert.equal(prefs.get('syl-textsize'), '1', 'an existing new-format value is never overwritten');
  const fresh = {}; AppPreferences.create({getItem: k => fresh[k] ?? null, setItem: (k, v) => { fresh[k] = v; }}); assert.deepEqual(fresh, {}, 'nothing saved: nothing migrated');
  const junk = {'syl-size': '9'}; AppPreferences.create({getItem: k => junk[k] ?? null, setItem: (k, v) => { junk[k] = v; }}); assert.equal(junk['syl-textsize'], undefined);
});
test('default export is the plain text; counts and totals can still be switched on', () => {
  const b = boot(); b.nodes.ed.value = 'cat'; b.nodes.fname.value = 'Poem'; b.nodes.ed.emit('input'); b.nodes.save.click();
  assert.equal(b.download, 'cat');
  const c = boot(), n = c.nodes;
  n.exportCounts.checked = true; n.exportCounts.emit('change'); n.exportTotals.checked = true; n.exportTotals.emit('change');
  n.ed.value = 'cat'; n.fname.value = 'Poem'; n.ed.emit('input'); n.save.click();
  assert.equal(c.download, 'Typewrencher Export: Poem\nLines: 1 | Words: 1 | Syllables: 1\n\ncat  (1)');
  assert.equal(AppPreferences.create({getItem: k => (k === 'syl-counts' ? 'on' : null)}).get('syl-counts'), 'on', 'a saved choice still wins');
});
test('confirmed erase clears text and filename', () => {
  const n = boot().nodes; n.ed.value = 'a poem'; n.fname.value = 'Poem'; n.ed.emit('input');
  n.clearBtn.click(); assert.equal(n.ed.value, 'a poem'); assert.equal(n.fname.value, 'Poem');
  n.clearBtn.click(); assert.equal(n.ed.value, ''); assert.equal(n.fname.value, '');
  assert.equal(n.clearBtn.getAttribute('aria-disabled'), 'true');
});
test('filename-only state can be erased', () => {
  const n = boot().nodes; n.fname.value = 'Name'; n.fname.emit('input');
  assert.equal(n.clearBtn.getAttribute('aria-disabled'), 'false');
  n.clearBtn.click(); n.clearBtn.click(); assert.equal(n.fname.value, '');
});
test('cancelled erase preserves fields', () => {
  const n = boot().nodes; n.ed.value = 'cat'; n.fname.value = 'Name'; n.clearBtn.click(); n.clearBtn.emit('blur');
  assert.equal(n.ed.value, 'cat'); assert.equal(n.fname.value, 'Name'); assert.equal(n.clearBtn.classList.contains('armed'), false);
});
const dialogs = {settings: ['moreBtn', 'morePanel', 'moreClose']};
for (const native of [true, false]) for (const [type, [triggerId, dialogId, closeId]] of Object.entries(dialogs)) {
  test(`${type} shared ${native ? 'native' : 'fallback'} dialog lifecycle`, () => {
    const b = boot({}, native), n = b.nodes, trigger = n[triggerId], dialog = n[dialogId];
    trigger.click(); assert.equal(dialog.getAttribute('open'), '');
    dialog.emit('click', {target: n[closeId]}); assert.equal(dialog.getAttribute('open'), '');
    n[closeId].click(); assert.equal(dialog.getAttribute('open'), null); assert.equal(b.active, trigger);
    trigger.click(); dialog.emit('click'); assert.equal(dialog.getAttribute('open'), null);
  });
}
test('settings gear tracks the drawer in aria-expanded', () => {
  const b = boot(), n = b.nodes;
  assert.equal(n.moreBtn.getAttribute('aria-expanded'), 'false');
  n.moreBtn.click(); assert.equal(n.moreBtn.getAttribute('aria-expanded'), 'true');
  n.moreClose.click(); assert.equal(n.moreBtn.getAttribute('aria-expanded'), 'false');
});
test('drawer order: About, Display Options, Export Options, Dictionary Options, then Reset to defaults', () => {
  const html = read('index.html'), at = id => html.indexOf(`id="${id}"`);
  const drawer = html.slice(at('morePanel'), html.indexOf('</dialog>', at('morePanel')));
  const pos = id => drawer.indexOf(`id="${id}"`);
  const order = ['aboutAcc', 'displayAcc', 'exportAcc', 'advancedAcc', 'resetPrefs'];
  order.forEach((id, i) => { assert.ok(pos(id) > 0, id); if (i) assert.ok(pos(id) > pos(order[i - 1]), id + ' comes after ' + order[i - 1]); });
  for (const id of ['lblTone', 'lblTheme', 'lblFont', 'lblSize', 'sizeUp', 'wrapToggle']) assert.ok(pos(id) > pos('displayAcc') && pos(id) < pos('exportAcc'), id + ' is in Display Options');
  for (const id of ['exportCounts', 'exportTotals']) assert.ok(pos(id) > pos('exportAcc') && pos(id) < pos('advancedAcc'), id + ' is in Export Options');
  for (const id of ['useCMUdict', 'retryDictionary', 'advancedLicense']) assert.ok(pos(id) > pos('advancedAcc') && pos(id) < pos('resetPrefs'), id);
  assert.match(drawer, /About Typewrencher™/); assert.match(drawer, /<summary>Display Options<\/summary>/); assert.match(drawer, /<summary>Export Options<\/summary>/);
  assert.equal(drawer.includes('id="clearBtn"'), false);
  for (const gone of ['advancedDlg', 'advancedBtn', 'infoDlg', 'infoBtn']) assert.equal(html.includes(gone), false, gone);
});
test('erase button lives in the main header, not the drawer', () => {
  const html = read('index.html'), header = html.slice(html.indexOf('<header>'), html.indexOf('</header>'));
  assert.ok(header.includes('id="clearBtn"'));
});
test('Display Options starts open; About, Export Options and Dictionary Options start collapsed', () => {
  const n = boot().nodes;
  assert.equal(n.displayAcc.getAttribute('open'), ''); assert.equal(n.exportAcc.getAttribute('open'), null);
  assert.equal(n.advancedAcc.getAttribute('open'), null); assert.equal(n.aboutAcc.getAttribute('open'), null);
});
test('license display drops hard line breaks but keeps paragraphs and wording', () => {
  const shown = boot().nodes.advancedLicense.textContent, norm = t => t.replace(/\s+/g, ' ').trim();
  assert.equal(/[^\n]\n[^\n]/.test(shown), false);
  assert.ok(shown.includes('\n\n'));
  assert.equal(norm(shown), norm(CMU_LICENSE));
  assert.match(CMU_LICENSE, /[^\n]\n[^\n]/);
});
test('blocked preference storage uses defaults', () => {
  const p = AppPreferences.create({getItem() {throw Error('blocked');}});
  assert.equal(p.get('syl-tone'), 'terminal'); assert.equal(p.get('syl-theme'), 'dark'); assert.equal(p.get('syl-font'), 'mono'); assert.equal(p.get('syl-counts'), 'off');
});
test('lookup and cache invalidation', () => {
  const c = SyllableCounter.create(); c.setDictionary({hello:[2], fire:[1,2]});
  assert.deepEqual(c.line('hello fire zorb'), {n:4,words:3,estimated:1,variable:1});
  c.setDictionary(null); assert.equal(c.word('hello').estimated, true);
});
test('bracketed notes are left out of line and word counts', () => {
  const c = SyllableCounter.create(); c.setDictionary({hello:[2], fire:[1,2], chorus:[2], love:[1]});
  assert.deepEqual(c.line('[Chorus]'), {n:0,words:0,estimated:0,variable:0});
  assert.deepEqual(c.line('hello [chorus] love [x2]'), c.line('hello love'));
  assert.equal(c.line('hello[chorus]love').words, 2);
  assert.equal(c.line('hello [unclosed love').words, 3, 'a stray bracket changes nothing');
  assert.equal(c.line('hello (chorus) love').words, 3, 'parentheses still count');
  assert.equal(c.visible('a [b [c] d] e').includes('c'), false);
});
test('parser orders alternate pronunciations', async () => {
  const d = await SyllableCounter.parse('fire(2) F AY1 ER0\nfire F AY1 R\n'); assert.deepEqual(d.fire, [1,2]);
});
test('mobile scrolling CSS is present', () => {
  const css = read('css/styles.css');
  const rule = css.slice(css.lastIndexOf('/* Mobile scroll fix:'));
  for (const fragment of ['100dvh', '100vh', 'overflow-y: auto', 'overflow-x: hidden', 'touch-action: pan-y pinch-zoom', 'overflow: visible', 'scroll-padding-top']) assert.ok(rule.includes(fragment));
});

// ---- retro terminal tone
test('retro_term tone is a valid preference and applies', () => {
  assert.equal(AppPreferences.create({getItem: () => 'terminal'}).get('syl-tone'), 'terminal');
  const b = boot({'syl-tone': 'terminal'});
  assert.equal(b.document.documentElement.getAttribute('data-tone'), 'terminal');
  const pressed = Object.fromEntries(b.document.querySelectorAll('[data-tone-choice]').map(e => [e.getAttribute('data-tone-choice'), e.getAttribute('aria-pressed')]));
  assert.deepEqual(pressed, {warm: 'false', cool: 'false', grey: 'false', terminal: 'true', amber: 'false', 'hc-bw': 'false', 'hc-yellow': 'false', eink: 'false'});
  assert.match(read('index.html'), /data-tone-choice="terminal"[^>]*>[\s\S]*?<span>retro_term<\/span>/);
  assert.doesNotMatch(read('index.html'), /Retro Terminal/);
});

// ---- WCAG contrast of every tone/theme palette (1.4.3 text, 1.4.11 non-text)
function lum(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix55 = (a, b) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * 0.55 + parseInt(b.slice(i, i + 2), 16) * 0.45).toString(16).padStart(2, '0')).join('');
function palette(selector) {
  const css = read('css/styles.css'), at = css.indexOf(selector + ' {');
  assert.ok(at >= 0, selector);
  const vars = {};
  for (const m of css.slice(at, css.indexOf('}', at)).matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)) vars[m[1]] = m[2];
  return vars;
}
for (const selector of [':root', ':root[data-theme="dark"]', ':root[data-tone="warm"]', ':root[data-tone="warm"][data-theme="dark"]',
  ':root[data-tone="grey"]', ':root[data-tone="grey"][data-theme="dark"]', ':root[data-tone="terminal"]', ':root[data-tone="terminal"][data-theme="dark"]',
  ':root[data-tone="amber"]', ':root[data-tone="amber"][data-theme="dark"]', ':root[data-tone="hc-bw"]', ':root[data-tone="hc-bw"][data-theme="dark"]']) {
  test(`palette contrast meets WCAG AA: ${selector}`, () => {
    const p = palette(selector), edge = p.edge || mix55(p.ink, p.bg);
    if (/hc-/.test(selector)) for (const [name, fg, bg, need] of [['ink on sheet (AAA)', p.ink, p.sheet, 7], ['muted on sheet (AAA)', p.muted, p.sheet, 7], ['accent on sheet (AAA)', p.count, p.sheet, 7], ['accent on pressed fill (AAA)', p.count, p['count-bg'], 7], ['border on sheet', edge, p.sheet, 7]]) assert.ok(ratio(fg, bg) >= need, `${name}: ${ratio(fg, bg).toFixed(2)} < ${need}`);
    for (const [name, fg, bg, need] of [
      ['ink on sheet', p.ink, p.sheet, 4.5], ['ink on page', p.ink, p.bg, 4.5],
      ['muted on sheet', p.muted, p.sheet, 4.5], ['muted on page', p.muted, p.bg, 4.5],
      ['accent on pressed fill', p.count, p['count-bg'], 4.5], ['accent on sheet', p.count, p.sheet, 4.5],
      ['muted on pressed fill', p.muted, p['count-bg'], 4.5],
      ['focus ring on sheet', p.focus, p.sheet, 3], ['focus ring on page', p.focus, p.bg, 3],
      ['control border on sheet', edge, p.sheet, 3], ['control border on page', edge, p.bg, 3]]) {
      assert.ok(ratio(fg, bg) >= need, `${name}: ${ratio(fg, bg).toFixed(2)} < ${need}`);
    }
  });
}

// ---- switches, stepper, reset
test('settings are real switches with visible names', () => {
  const html = read('index.html');
  for (const id of ['wrapToggle', 'exportCounts', 'exportTotals', 'useCMUdict']) assert.match(html, new RegExp(`<input id="${id}" type="checkbox" role="switch"`));
  assert.match(html, /Add syllable count to each line/); assert.match(html, /Add totals summary at top/);
});
test('switches change settings and exports', () => {
  const b = boot(), n = b.nodes;
  n.exportCounts.checked = false; n.exportCounts.emit('change');
  n.exportTotals.checked = false; n.exportTotals.emit('change');
  n.ed.value = 'cat'; n.ed.emit('input'); n.save.click();
  assert.equal(b.download, 'cat');
  n.wrapToggle.checked = false; n.wrapToggle.emit('change');
  assert.equal(n.ed.getAttribute('wrap'), 'off');
});
test('text size shows its level and stays within range', () => {
  const n = boot().nodes;
  assert.equal(n.sizeLevel.textContent, '3 of 7'); assert.equal(n.sizeDots.getAttribute('data-level'), '3');
  for (let i = 0; i < 6; i++) n.sizeUp.click();
  assert.equal(n.sizeLevel.textContent, '7 of 7'); assert.equal(n.sizeUp.disabled, true);
  n.sizeDown.click(); assert.equal(n.sizeLevel.textContent, '6 of 7'); assert.equal(n.sizeDots.getAttribute('data-level'), '6');
});
test('reset restores every default and says so', () => {
  const saved = {'syl-tone': 'grey', 'syl-theme': 'light', 'syl-font': 'serif', 'syl-textsize': '1', 'syl-wrap': 'off', 'syl-counts': 'off', 'syl-totals': 'off', 'syl-cmudict-enabled': 'off'};
  const b = boot(saved), n = b.nodes, root = b.document.documentElement;
  n.resetPrefs.click();
  assert.equal(root.getAttribute('data-tone'), 'terminal'); assert.equal(root.getAttribute('data-theme'), 'dark'); assert.equal(root.getAttribute('data-font'), 'mono');
  assert.equal(root.style['--scale'], '1'); assert.equal(n.sizeLevel.textContent, '3 of 7');
  for (const id of ['wrapToggle', 'useCMUdict']) assert.equal(n[id].checked, true, id);
  for (const id of ['exportCounts', 'exportTotals']) assert.equal(n[id].checked, false, id);
  assert.equal(b.loads, 1);
});

// ---- dictionary status outside Dictionary Options
test('footer shows loading, then a fix-it notice and gear badge when the dictionary fails', async () => {
  const b = boot({}, true, {dictLoad: () => Promise.reject(new Error('offline'))}), n = b.nodes;
  assert.equal(n.dictChip.getAttribute('data-state'), 'loading'); assert.equal(n.moreBadge.hidden, true);
  await new Promise(r => setImmediate(r));
  assert.equal(n.dictChip.getAttribute('data-state'), 'failed'); assert.equal(n.moreBadge.hidden, false);
  assert.equal(n.moreBtn.getAttribute('aria-label'), 'Settings, dictionary unavailable');
  assert.match(n.dictChip.getAttribute('aria-label'), /^Dictionary status: .*counts are estimates.*Open dictionary options\.$/);
  n.dictChip.click();
  assert.equal(n.morePanel.getAttribute('open'), ''); assert.equal(n.advancedAcc.getAttribute('open'), ''); assert.equal(b.active, n.retryDictionary);
});
test('footer chip is neutral when CMUdict is off and quiet when it is loaded', async () => {
  const off = boot({'syl-cmudict-enabled': 'off'}).nodes;
  assert.equal(off.dictChip.getAttribute('data-state'), 'off'); assert.equal(off.dictNoticeMsg.textContent, 'CMUdict off'); assert.equal(off.moreBadge.hidden !== false, true);
  const ok = boot({}, true, {dictLoad: async () => ({entries: {}, revision: 'abcdefabcdef', cached: true})}), n = ok.nodes;
  await new Promise(r => setImmediate(r));
  assert.equal(n.dictChip.getAttribute('data-state'), 'ready'); assert.equal(n.dictNoticeMsg.textContent, 'CMUdict ready'); assert.equal(n.moreBadge.hidden, true); assert.equal(n.moreBtn.getAttribute('aria-label'), 'Settings');
});

// ---- docked (wide) vs modal (narrow) drawer
test('wide screens dock a non-modal drawer; Escape closes it and focus returns to the gear', () => {
  const b = boot({}, true, {wide: true}), n = b.nodes, root = b.document.documentElement;
  let modal = 0; n.morePanel.showModal = () => { modal++; n.morePanel.setAttribute('open', ''); };
  n.moreBtn.click();
  assert.equal(modal, 0); assert.equal(root.getAttribute('data-drawer'), 'docked'); assert.equal(n.moreBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(b.active, n.drawerTitle);
  n.morePanel.emit('click'); assert.equal(n.morePanel.getAttribute('open'), '', 'no backdrop dismissal when docked');
  n.morePanel.emit('keydown', {key: 'Escape', preventDefault() {}});
  assert.equal(n.morePanel.getAttribute('open'), null); assert.equal(root.getAttribute('data-drawer'), null); assert.equal(b.active, n.moreBtn);
  n.moreBtn.click(); n.moreBtn.click(); assert.equal(n.morePanel.getAttribute('open'), null, 'gear toggles it closed');
});
test('narrow screens use a modal drawer without docking', () => {
  const b = boot(), n = b.nodes;
  n.moreBtn.click(); assert.equal(b.document.documentElement.getAttribute('data-drawer'), null);
  assert.equal(n.morePanel.getAttribute('open'), '');
});
test('crossing the breakpoint re-docks an open drawer and keeps focus', () => {
  const b = boot({}, true, {wide: false}), n = b.nodes, root = b.document.documentElement;
  n.moreBtn.click(); assert.equal(root.getAttribute('data-drawer'), null);
  n.sizeUp.focus(); b.mq.matches = true; b.mediaListeners.forEach(f => f());
  assert.equal(n.morePanel.getAttribute('open'), ''); assert.equal(root.getAttribute('data-drawer'), 'docked');
  assert.equal(n.moreBtn.getAttribute('aria-expanded'), 'true');
  b.mq.matches = false; b.mediaListeners.forEach(f => f());
  assert.equal(root.getAttribute('data-drawer'), null); assert.equal(n.morePanel.getAttribute('open'), '');
});

// ---- swipe right to close (touch only; Close, Escape and backdrop remain)
function touch(panel, type, x, y) { panel.emit(type, {pointerType: 'touch', pointerId: 1, clientX: x, clientY: y}); }
test('a rightward touch swipe closes the drawer', () => {
  const n = boot().nodes; n.moreBtn.click();
  touch(n.morePanel, 'pointerdown', 100, 300); touch(n.morePanel, 'pointermove', 160, 305); touch(n.morePanel, 'pointermove', 300, 310);
  assert.match(n.morePanel.style.transform, /translateX\(200px\)/);
  touch(n.morePanel, 'pointerup', 300, 310);
  assert.equal(n.morePanel.getAttribute('open'), null); assert.equal(n.morePanel.style.transform, '');
});
test('short, vertical, leftward and mouse drags do not close the drawer', () => {
  const n = boot().nodes; n.moreBtn.click();
  touch(n.morePanel, 'pointerdown', 100, 300); touch(n.morePanel, 'pointermove', 130, 302); touch(n.morePanel, 'pointerup', 130, 302);
  touch(n.morePanel, 'pointerdown', 100, 300); touch(n.morePanel, 'pointermove', 110, 380); touch(n.morePanel, 'pointermove', 300, 400); touch(n.morePanel, 'pointerup', 300, 400);
  touch(n.morePanel, 'pointerdown', 300, 300); touch(n.morePanel, 'pointermove', 100, 300); touch(n.morePanel, 'pointerup', 100, 300);
  n.morePanel.emit('pointerdown', {pointerType: 'mouse', pointerId: 2, clientX: 0, clientY: 0}); n.morePanel.emit('pointermove', {pointerType: 'mouse', pointerId: 2, clientX: 400, clientY: 0}); n.morePanel.emit('pointerup', {pointerType: 'mouse', pointerId: 2, clientX: 400, clientY: 0});
  assert.equal(n.morePanel.getAttribute('open'), '');
});

// ---- accessibility structure
test('every button has an accessible name and groups are labelled', () => {
  const html = read('index.html');
  for (const m of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    const named = /aria-label="[^"]+"/.test(m[1]) || m[2].replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').trim().length > 0;
    assert.ok(named, 'unnamed button: ' + m[1].slice(0, 60));
  }
  for (const m of html.matchAll(/role="group"([^>]*)>/g)) assert.match(m[1], /aria-label(ledby)?=/);
});
test('touch targets, sticky header, forced colors and reduced motion are handled in CSS', () => {
  const css = read('css/styles.css');
  assert.match(css, /--hit: 2\.5rem/); assert.match(css, /pointer: coarse\) \{ :root \{ --hit: 2\.75rem/);
  assert.match(css, /\.drawer-head \{[^}]*position: sticky/); assert.match(css, /scroll-padding-top: calc\(var\(--head-h\)/);
  assert.match(css, /forced-colors: active/); assert.match(css, /prefers-reduced-motion: no-preference/);
  assert.match(css, /html\[data-drawer="docked"\] body \{ padding-right/);
});

// ---- seven text sizes: 0.7, 0.85, 1 (default), 1.15, 1.3, 1.5, 1.75
test('there are seven text sizes, 0.7 to 1.75, and the default is still scale 1', () => {
  const css = read('css/styles.css'), html = read('index.html'), app = read('js/app.js');
  assert.match(app, /SIZES = \[0\.7, 0\.85, 1, 1\.15, 1\.3, 1\.5, 1\.75\]/); assert.match(app, /var sizeIdx = 2;/);
  assert.equal((html.match(/<span id="sizeDots"[^>]*>((?:<i><\/i>)+)/)[1].match(/<i>/g) || []).length, 7);
  assert.match(css, /data-level="7"\] i:nth-child\(-n\+7\)/); assert.equal((css.match(/data-level="7"\] i:nth-child/g) || []).length, 2, 'normal and forced-colors rules');
  assert.equal(AppPreferences.create({getItem: () => '6'}).get('syl-textsize'), '6'); assert.equal(AppPreferences.create({getItem: () => '7'}).get('syl-textsize'), '2');
  assert.equal(AppPreferences.defaults['syl-textsize'], '2'); assert.equal(AppPreferences.defaults['syl-size'], undefined);
});

// ---- high contrast tones
test('hc-bw and amber tones are valid, selectable, and follow the light/dark/system theme', () => {
  const prefs = tone => AppPreferences.create({getItem: () => tone}).get('syl-tone');
  assert.equal(prefs('hc-bw'), 'hc-bw'); assert.equal(prefs('amber'), 'amber'); assert.equal(prefs('hc-color'), 'terminal', 'the removed tone falls back to the default'); assert.equal(prefs('high'), 'terminal');
  for (const tone of ['hc-bw', 'amber']) {
    const b = boot({'syl-tone': tone}); assert.equal(b.document.documentElement.getAttribute('data-tone'), tone);
    const pressed = Object.fromEntries(b.document.querySelectorAll('[data-tone-choice]').map(e => [e.getAttribute('data-tone-choice'), e.getAttribute('aria-pressed')]));
    assert.equal(pressed[tone], 'true'); assert.equal(Object.values(pressed).filter(v => v === 'true').length, 1);
    const click = boot(); click.document.querySelectorAll('[data-tone-choice]').find(e => e.getAttribute('data-tone-choice') === tone).click();
    assert.equal(click.document.documentElement.getAttribute('data-tone'), tone);
  }
  const html = read('index.html'), css = read('css/styles.css');
  assert.match(html, /data-tone-choice="hc-bw"[^>]*>[\s\S]*?<span>B&amp;W<\/span>/); assert.match(html, /data-tone-choice="amber"[^>]*>[\s\S]*?<span>retro_amber<\/span>/);
  assert.doesNotMatch(html + css + read('js/app.js') + read('js/preferences.js'), /hc-color|High contrast color/);
  for (const tone of ['hc-bw', 'amber']) for (const sel of [`:root[data-tone="${tone}"] {`, `:root[data-tone="${tone}"]:not([data-theme="light"]) {`, `:root[data-tone="${tone}"][data-theme="dark"] {`]) assert.ok(css.includes(sel), sel);
  assert.match(css, /:root\[data-tone="amber"\] #ed \{ caret-color: transparent;/);
  const ink = palette(':root[data-tone="amber"][data-theme="dark"]').ink; assert.ok(parseInt(ink.slice(1, 3), 16) > parseInt(ink.slice(5, 7), 16) * 4 && parseInt(ink.slice(3, 5), 16) > 0x80, 'dark amber ink is amber: strong red, mid green, almost no blue');
});

// ---- Safari AutoFill Contact, skull icon, label
test('fields avoid contact-field heuristics', () => {
  const html = read('index.html');
  const fname = html.match(/<input id="fname"[^>]*>/)[0], ed = html.match(/<textarea id="ed"[^>]*>/)[0];
  for (const tag of [fname, ed]) { assert.match(tag, /autocomplete="off"/); assert.match(tag, /name="[a-z-]+"/); }
  assert.match(fname, /name="export-title"/); assert.match(fname, /autocorrect="off"/); assert.match(fname, /autocapitalize="off"/);
  assert.doesNotMatch(fname + ed, /name="(name|filename|title)"/);
});
test('erase button shows a skull and keeps its accessible name', () => {
  const html = read('index.html'), btn = html.match(/<button id="clearBtn"[\s\S]*?<\/button>/)[0];
  assert.match(btn, /fill-rule="evenodd"/); assert.doesNotMatch(btn, /<circle|stroke/); assert.doesNotMatch(btn, /M4 7h16/); assert.match(btn, /aria-label="Erase text and filename"/);
});

// ---- word lists behind the footer counts
const dictOf = entries => ({dictLoad: async () => ({entries, revision: 'abcdefabcdef', cached: true})});
test('footer counts are buttons and update with the text', async () => {
  const b = boot({}, true, dictOf({fire: [1, 2], cat: [1]})), n = b.nodes;
  await new Promise(r => setImmediate(r));
  n.ed.value = 'fire cat zorb fire'; n.ed.emit('input');
  assert.equal(n.estCount.textContent, '1'); assert.equal(n.varCount.textContent, '2');
  assert.match(read('index.html'), /<button id="estBtn"[^>]*aria-haspopup="dialog"/);
});
test('estimated words dialog lists each word once with its uses', async () => {
  const b = boot({}, true, dictOf({cat: [1]})), n = b.nodes;
  await new Promise(r => setImmediate(r));
  n.ed.value = 'cat zorb\nQuux zorb'; n.ed.emit('input'); n.estBtn.click();
  assert.equal(n.morePanel.getAttribute('open'), null); assert.equal(n.wordsDlg.getAttribute('open'), '');
  assert.equal(n.wordsTitle.textContent, 'Estimated words');
  assert.equal(n.wordsSummary.textContent, '2 words · 3 uses in this document');
  assert.match(n.wordsList.html, /zorb<\/span>.*first on line 1 · 2 uses/); assert.match(n.wordsList.html, /quux/);
  assert.doesNotMatch(n.wordsList.html, />cat</);
});
test('variable words dialog shows the used count and the alternates', async () => {
  const b = boot({}, true, dictOf({fire: [1, 2], cat: [1]})), n = b.nodes;
  await new Promise(r => setImmediate(r));
  n.ed.value = 'cat\nfire fire'; n.ed.emit('input'); n.varBtn.click();
  assert.equal(n.wordsTitle.textContent, 'Variable words'); assert.equal(n.wordsSummary.textContent, '1 word · 2 uses in this document');
  assert.match(n.wordsList.html, /fire/); assert.match(n.wordsList.html, /Counted as 1 syllable · also 2 · first on line 2 · 2 uses/);
});
test('empty word lists say so, and unloaded dictionary is explained', () => {
  const b = boot(), n = b.nodes;
  n.ed.value = ''; n.ed.emit('input'); n.varBtn.click();
  assert.equal(n.wordsSummary.textContent, 'No variable words in this document.');
  n.wordsClose.click(); n.ed.value = 'cat'; n.ed.emit('input'); n.estBtn.click();
  assert.match(n.wordsIntro.textContent, /off or not loaded/);
});
test('word list dialog closes and returns focus to the footer button', () => {
  const b = boot(), n = b.nodes;
  n.ed.value = 'cat'; n.ed.emit('input'); n.estBtn.click();
  n.wordsDlg.emit('click', {target: n.wordsClose}); assert.equal(n.wordsDlg.getAttribute('open'), '');
  n.wordsClose.click(); assert.equal(n.wordsDlg.getAttribute('open'), null); assert.equal(b.active, n.estBtn);
  n.varBtn.click(); n.wordsDlg.emit('click'); assert.equal(n.wordsDlg.getAttribute('open'), null); assert.equal(b.active, n.varBtn);
});
test('word list is escaped and the dialog has an accessible name', () => {
  const html = read('index.html');
  assert.match(html, /<dialog id="wordsDlg"[^>]*aria-labelledby="wordsTitle"/); assert.match(html, /aria-label="Close word list"/);
});

// ---- gutter markers
test('gutter flags estimated and variable lines once CMUdict is active', async () => {
  const b = boot({}, true, dictOf({fire: [1, 2], cat: [1]})), n = b.nodes;
  n.ed.value = 'cat\nzorb'; n.ed.emit('input');
  assert.doesNotMatch(n.counts.html, /class="flag/, 'no markers while the dictionary is not loaded');
  await new Promise(r => setImmediate(r));
  n.ed.value = 'cat\nfire\nzorb\nfire zorb'; n.ed.emit('input');
  const rows = n.counts.html.split('</div>');
  assert.doesNotMatch(rows[0], /flag/);
  assert.match(rows[1], /class="flag">\u00b1<[\s\S]*1 variable/); assert.doesNotMatch(rows[1], />~</);
  assert.match(rows[2], /class="flag">~<[\s\S]*1 estimated/); assert.doesNotMatch(rows[2], />\u00b1</);
  assert.match(rows[3], />~</); assert.match(rows[3], />\u00b1</);
  assert.match(rows[1], /class="flags" aria-hidden="true"/);
});
test('no gutter markers when CMUdict is switched off', () => {
  const n = boot({'syl-cmudict-enabled': 'off'}).nodes; n.ed.value = 'zorb'; n.ed.emit('input');
  assert.doesNotMatch(n.counts.html, /class="flag/);
});
test('skull is centered: the empty confirm label takes no space', () => {
  assert.match(read('css/styles.css'), /#clearLabel:empty \{ display: none; \}/);
});

// ---- local CMUdict hosting
const { execFile } = require('node:child_process');
const http = require('node:http');
const os = require('node:os');
const synthDict = (n = 100100) => {
  const lines = ['caramel k eh1 r ah0 m ah0 l', 'caramel(2) k aa1 r m ah0 l', 'fire f ay1 er0', 'fire(2) f ay1 r'];
  for (let i = 0; i < n; i++) lines.push('zz' + i + ' k ae1 t');
  return lines.join('\n') + '\n';
};
const SHA = 'a'.repeat(40);

test('parser accepts lowercase phoneme codes (cmudict.dict style) and uppercase', async () => {
  const lower = await SyllableCounter.parse('caramel k eh1 r ah0 m ah0 l\ncaramel(2) k aa1 r m ah0 l\n');
  const upper = await SyllableCounter.parse('CARAMEL  K EH1 R AH0 M AH0 L\nCARAMEL(2)  K AA1 R M AH0 L\n');
  assert.deepEqual({...lower}, {caramel: [3, 2]}); assert.deepEqual({...upper}, {...lower});
  const c = SyllableCounter.create(); c.setDictionary(lower);
  assert.deepEqual(c.word('caramel'), {n: 3, estimated: false, variable: true, counts: [3, 2]});
});

function fakeIndexedDB(store = {}, failWrites = false) {
  return {store, open() {
    const req = {};
    setTimeout(() => {
      req.result = {
        createObjectStore() {}, close() {},
        transaction() {
          const tx = {objectStore: () => ({
            get: k => { const r = {result: store[k]}; setTimeout(() => tx.oncomplete()); return r; },
            put: (v, k) => { const r = {}; setTimeout(() => { if (failWrites) { tx.error = new Error('quota'); tx.onerror(); } else { store[k] = v; tx.oncomplete(); } }); return r; }
          })};
          return tx;
        }
      };
      if (req.onupgradeneeded) req.onupgradeneeded(); req.onsuccess();
    });
    return req;
  }};
}
function loader(routes, config = {}, idb = null, extra = {}) {
  const calls = [];
  const fetchMock = async (url, options = {}) => {
    calls.push({url, cache: options.cache});
    const hit = routes[url];
    if (hit instanceof Error) throw hit;
    if (hit && hit.stream) {
      const bytes = Buffer.from(hit.stream), chunk = hit.chunk || 65536;
      let at = 0;
      return {ok: true, status: 200, headers: {get: n => hit.headers && hit.headers[n]}, body: {getReader: () => ({read: async () => at >= bytes.length ? {done: true} : {done: false, value: bytes.subarray(at, at += chunk)}})}};
    }
    if (hit && hit.bytes) {
      const bytes = Buffer.from(hit.bytes), chunk = hit.chunk || 65536; let at = 0;
      return {ok: true, status: 200, headers: {get: n => hit.headers && hit.headers[n]}, body: {getReader: () => ({read: async () => at >= bytes.length ? {done: true} : {done: false, value: new Uint8Array(bytes.subarray(at, at += chunk))}})}};
    }
    if (!hit) return {ok: false, status: 404, text: async () => 'Not found', json: async () => { throw Error('no json'); }};
    return {ok: true, status: 200, text: async () => hit, json: async () => JSON.parse(hit)};
  };
  const context = {CMU_LICENSE: globalThis.CMU_LICENSE, SyllableCounter, fetch: fetchMock, AbortController, setTimeout, clearTimeout, crypto: globalThis.crypto, TextEncoder, TextDecoder, ...(idb ? {indexedDB: idb} : {}), ...extra};
  vm.createContext(context);
  vm.runInContext(read('js/dictionary.js'), context);
  Object.assign(context.CMUDictionary.config, config);
  return {dict: context.CMUDictionary, calls};
}
const upstreamRoutes = () => ({
  'https://api.github.com/repos/cmusphinx/cmudict/commits/master': JSON.stringify({sha: SHA}),
  ['https://raw.githubusercontent.com/cmusphinx/cmudict/' + SHA + '/cmudict.dict']: synthDict(),
  ['https://raw.githubusercontent.com/cmusphinx/cmudict/' + SHA + '/LICENSE']: globalThis.CMU_LICENSE
});

test('local dictionary file is used first and GitHub is never contacted', async () => {
  const {dict, calls} = loader({'data/cmudict.dict': synthDict(), 'data/cmudict.json': JSON.stringify({revision: SHA, fetchedAt: '2026-11-17T00:00:00Z'}), ...upstreamRoutes()});
  const result = await dict.load();
  assert.equal(result.local, true); assert.equal(result.source, 'data/cmudict.dict'); assert.equal(result.revision, SHA);
  assert.deepEqual(result.entries.caramel, [3, 2]); assert.ok(Object.keys(result.entries).length > 100000);
  assert.deepEqual(calls.map(c => c.url).filter(u => /^https?:/.test(u)), []);
});
test('local dictionary without a meta file reports revision "local"', async () => {
  const result = await loader({'data/cmudict.dict': synthDict()}).dict.load();
  assert.equal(result.revision, 'local'); assert.equal(result.local, true);
});
test('reloading bypasses the HTTP cache for the local file', async () => {
  const {dict, calls} = loader({'data/cmudict.dict': synthDict()});
  await dict.load(() => {}, true);
  assert.equal(calls.find(c => c.url === 'data/cmudict.dict').cache, 'reload'); const n = calls.length; await dict.load(() => {}, false); assert.equal(calls.slice(n).find(c => c.url === 'data/cmudict.dict').cache, 'default');
});
test('missing local file falls back to the upstream download', async () => {
  const {dict, calls} = loader(upstreamRoutes());
  const result = await dict.load();
  assert.equal(result.local, undefined); assert.equal(result.revision, SHA); assert.match(result.source, /raw\.githubusercontent\.com/);
  assert.ok(calls.some(c => /api\.github\.com/.test(c.url)));
});
test('an HTML page answered for the local path counts as missing', async () => {
  const {dict} = loader({'data/cmudict.dict': '<!doctype html><title>app</title>', ...upstreamRoutes()});
  assert.match((await dict.load()).source, /raw\.githubusercontent\.com/);
});
test('a local file that is not a real CMUdict is an error, with no silent fallback', async () => {
  const {dict, calls} = loader({'data/cmudict.dict': 'cat k ae1 t\n', ...upstreamRoutes()});
  await assert.rejects(dict.load(), /not a usable CMUdict/);
  assert.deepEqual(calls.map(c => c.url).filter(u => /^https?:/.test(u)), []);
});
test('with upstreamFallback off, a missing local file is an error and GitHub is not contacted', async () => {
  const {dict, calls} = loader(upstreamRoutes(), {upstreamFallback: false});
  await assert.rejects(dict.load(), /Local dictionary not found/);
  assert.deepEqual(calls.map(c => c.url).filter(u => /^https?:/.test(u)), []);
});

// ---- cache keyed by the sha256 in data/cmudict.json
const dictText = synthDict();
const sha256 = text => require('node:crypto').createHash('sha256').update(text).digest('hex');
const dictSHA = require('node:crypto').createHash('sha256').update(dictText).digest('hex');
const metaRoute = (sha = dictSHA) => JSON.stringify({revision: SHA, sourceSHA256: sha, fetchedAt: '2026-11-17T00:00:00Z'});
const cacheRoutes = (sha) => ({'data/cmudict.dict': dictText, 'data/cmudict.json': metaRoute(sha), ...upstreamRoutes()});

test('first load downloads the local file and stores it; the next load is served from the cache without the download', async () => {
  const store = {}, idb = fakeIndexedDB(store);
  const first = loader(cacheRoutes(), {}, idb), r1 = await first.dict.load();
  assert.equal(r1.local, true); assert.equal(r1.persisted, true); assert.equal(store.current.sourceSHA256, dictSHA);
  const second = loader(cacheRoutes(), {}, idb), r2 = await second.dict.load();
  assert.equal(r2.cached, true); assert.ok(Object.keys(r2.entries).length > 100000);
  assert.equal(second.calls.some(c => c.url === 'data/cmudict.dict'), false, 'no 3.5 MB download');
  assert.equal(second.calls.find(c => c.url === 'data/cmudict.json').cache, 'no-cache', 'the small meta file is always revalidated');
});
test('a changed hash serves the cached copy now and stores the new file in the background', async () => {
  const store = {}, idb = fakeIndexedDB(store);
  await loader(cacheRoutes('0'.repeat(64)), {}, idb).dict.load();
  assert.equal(store.current.sourceSHA256, dictSHA);
  const old = store.current;
  const next = loader(cacheRoutes(dictSHA.replace(/^./, c => c === 'a' ? 'b' : 'a')), {}, idb), r = await next.dict.load();
  assert.equal(r.cached, true, 'served from the cache at once'); assert.equal(r.refreshError, undefined);
  assert.equal(await r.refresh, false, 'the downloaded file does not match the hash the meta file promised, so it is not stored');
  assert.equal(store.current, old, 'a half-uploaded pair never replaces a good cache');
});
test('background refresh stores the matching new file for the next visit, and never changes the live result', async () => {
  const store = {}, idb = fakeIndexedDB(store);
  const oldText = synthDict(100200), oldSHA = require('node:crypto').createHash('sha256').update(oldText).digest('hex');
  await loader({'data/cmudict.dict': oldText, 'data/cmudict.json': metaRoute(oldSHA)}, {}, idb).dict.load();
  const upgrade = loader(cacheRoutes(), {}, idb), r = await upgrade.dict.load();
  assert.equal(r.sourceSHA256, oldSHA, 'this visit keeps the old dictionary'); assert.equal(Object.keys(r.entries).length, Object.keys((await loader({'data/cmudict.dict': oldText}).dict.load()).entries).length);
  assert.equal(await r.refresh, true); assert.equal(store.current.sourceSHA256, dictSHA);
  assert.equal(upgrade.calls.find(c => c.url === 'data/cmudict.dict').cache, 'reload', 'the background fetch skips a stale HTTP cache');
  const after = loader(cacheRoutes(), {}, idb), r2 = await after.dict.load();
  assert.equal(r2.sourceSHA256, dictSHA); assert.equal(r2.refresh, undefined);
});
test('a failing background refresh is silent and keeps the cache', async () => {
  const store = {}, idb = fakeIndexedDB(store); await loader(cacheRoutes(), {}, idb).dict.load(); const good = store.current;
  const other = 'f'.repeat(64);
  const r = await loader({'data/cmudict.json': metaRoute(other), 'data/cmudict.dict': new TypeError('Failed to fetch')}, {}, idb).dict.load();
  assert.equal(r.cached, true); assert.equal(await r.refresh, false); assert.equal(store.current, good);
});
test('Reload dictionary bypasses a matching cache', async () => {
  const idb = fakeIndexedDB({}); await loader(cacheRoutes(), {}, idb).dict.load();
  const again = loader(cacheRoutes(), {}, idb), r = await again.dict.load(() => {}, true);
  assert.equal(r.cached, false); assert.equal(again.calls.find(c => c.url === 'data/cmudict.dict').cache, 'reload');
});
test('without a hash in the meta file, the cache is kept until a manual reload', async () => {
  const idb = fakeIndexedDB({}), routes = {'data/cmudict.dict': dictText};
  await loader(routes, {}, idb).dict.load();
  const again = loader(routes, {}, idb); assert.equal((await again.dict.load()).cached, true);
  assert.equal(again.calls.some(c => c.url === 'data/cmudict.dict'), false);
});
test('Reload dictionary that fails keeps and returns the good cached dictionary', async () => {
  const store = {}, idb = fakeIndexedDB(store); await loader(cacheRoutes(), {}, idb).dict.load();
  const good = store.current;
  const broken = loader({'data/cmudict.dict': 'cat k ae1 t\n', 'data/cmudict.json': metaRoute('f'.repeat(64))}, {}, idb), r = await broken.dict.load(() => {}, true);
  assert.equal(r.cached, true); assert.match(r.refreshError, /not a usable CMUdict/); assert.equal(store.current, good, 'bad file never cached');
  const gone = await loader({'data/cmudict.json': metaRoute('f'.repeat(64))}, {upstreamFallback: false}, idb).dict.load(() => {}, true);
  assert.equal(gone.cached, true); assert.match(gone.refreshError, /not found/);
  const offline = await loader({}, {}, idb).dict.load(); assert.equal(offline.cached, true, 'offline: cache still serves');
  const down = await loader({'data/cmudict.dict': new TypeError('Failed to fetch')}, {upstreamFallback: false}, idb).dict.load(() => {}, true);
  assert.match(down.refreshError, /Check your connection/);
});
test('an invalid local file is never cached', async () => {
  const store = {}, idb = fakeIndexedDB(store);
  await assert.rejects(loader({'data/cmudict.dict': 'cat k ae1 t\n'}, {}, idb).dict.load(), /not a usable CMUdict/);
  assert.equal(store.current, undefined);
});
test('a cache that cannot be written or read does not break loading', async () => {
  const noWrite = await loader(cacheRoutes(), {}, fakeIndexedDB({}, true)).dict.load();
  assert.equal(noWrite.local, true); assert.equal(noWrite.persisted, false);
  const corrupt = await loader(cacheRoutes(), {}, fakeIndexedDB({current: {schema: 1, entries: {a: [1]}}})).dict.load();
  assert.equal(corrupt.cached, false, 'an invalid cached copy is ignored');
  const absent = await loader(cacheRoutes()).dict.load(); assert.equal(absent.local, true);
});
test('cached upstream copy is still used when no local file exists, and replaced when one appears', async () => {
  const store = {}, idb = fakeIndexedDB(store);
  await loader(upstreamRoutes(), {}, idb).dict.load();
  assert.match(store.current.source, /raw\.githubusercontent\.com/);
  const again = loader(upstreamRoutes(), {}, idb); assert.equal((await again.dict.load()).cached, true);
  assert.equal(again.calls.some(c => /api\.github\.com/.test(c.url)), false);
  const withLocal = await loader(cacheRoutes(), {}, idb).dict.load(); assert.equal(withLocal.local, true);
  assert.equal(store.current.source, 'data/cmudict.dict');
});

// ---- item 2: specific failures
test('failures carry a kind and wording that says what to do', async () => {
  const net = new TypeError('Failed to fetch');
  await assert.rejects(loader({'data/cmudict.dict': net}, {upstreamFallback: false}).dict.load(), e => e.kind === 'network' && /Check your connection/.test(e.message));
  await assert.rejects(loader({'data/cmudict.dict': net, 'https://api.github.com/repos/cmusphinx/cmudict/commits/master': net}).dict.load(), e => e.kind === 'network');
  await assert.rejects(loader({}, {upstreamFallback: false}).dict.load(), e => e.kind === 'missing' && /not found/.test(e.message));
  await assert.rejects(loader({'data/cmudict.dict': 'cat k ae1 t\n'}).dict.load(), e => e.kind === 'invalid');
  await assert.rejects(loader({}).dict.load(), e => e.kind === 'http' && /HTTP 404/.test(e.message) && /refused/.test(e.message));
});

// ---- item 4: progress
test('download progress reports bytes, a percentage when the length is known, and ticks are flagged', async () => {
  const text = synthDict(), seen = [];
  const {dict} = loader({'data/cmudict.dict': {stream: text, chunk: 300000, headers: {'content-length': String(Buffer.byteLength(text))}}});
  await dict.load((m, f, tick) => seen.push({m, f, tick}));
  const ticks = seen.filter(s => s.tick);
  assert.ok(ticks.length > 2); assert.match(ticks[0].m, /^Downloading dictionary… \d+\.\d of \d+\.\d MB \(\d+%\)$/);
  assert.equal(ticks.at(-1).f, 1); assert.ok(ticks.every((s, i) => i === 0 || s.f >= ticks[i - 1].f));
  assert.ok(seen.some(s => !s.tick && /^Preparing/.test(s.m) && s.f === null));
});
test('an unknown or compressed length gives an indeterminate display, not a wrong percentage', async () => {
  const text = synthDict();
  for (const headers of [{}, {'content-length': '1000', 'content-encoding': 'gzip'}]) {
    const seen = []; await loader({'data/cmudict.dict': {stream: text, chunk: 300000, headers}}).dict.load((m, f, tick) => tick && seen.push({m, f}));
    assert.ok(seen.length > 1); assert.ok(seen.every(s => s.f === null && /^Downloading dictionary… \d+\.\d MB$/.test(s.m)), JSON.stringify(seen[0]));
  }
});
test('streamed text decodes multi-byte characters split across chunks', async () => {
  const text = synthDict() + 'caf\u00e9 k ae1 f ey1\n';
  const r = await loader({'data/cmudict.dict': {stream: text, chunk: 7}}).dict.load();
  assert.deepEqual(r.entries['caf\u00e9'], [2], 'the accented word arrives intact although 7-byte chunks split its UTF-8 bytes');
  assert.ok(Object.keys(r.entries).length > 100000);
});

// ---- app wiring for items 2-4
test('footer notice names the problem: connection, missing file, damaged file', async () => {
  for (const [kind, msg, action] of [['network', /Couldn't download/, /Retry/], ['missing', /wasn't found on this site/, /Details/], ['invalid', /incomplete or damaged/, /Details/]]) {
    const b = boot({}, true, {dictLoad: async () => { throw Object.assign(new Error('x'), {kind}); }}), n = b.nodes;
    await tick(); b.flush();
    assert.equal(n.dictChip.getAttribute('data-state'), 'failed'); assert.match(n.dictNoticeMsg.textContent, msg); assert.match(n.dictNoticeAction.textContent, action);
  }
  const other = boot({}, true, {dictLoad: async () => { throw new Error('boom'); }}); await tick();
  assert.match(other.nodes.dictNoticeMsg.textContent, /Dictionary unavailable/); assert.equal(other.nodes.dictNoticeAction.textContent, 'Fix in settings');
});
test('a failed refresh over a good cache keeps the dictionary and says so, without the unavailable notice', async () => {
  const b = boot({}, true, {dictLoad: async () => ({entries: {}, revision: 'local', cached: true, refreshError: 'Couldn\'t download the dictionary. Check your connection and try again.'})}), n = b.nodes;
  await tick(); b.flush();
  assert.equal(n.dictChip.getAttribute('data-state'), 'warn'); assert.equal(n.moreBadge.hidden, true); assert.match(n.dictionaryStatus.textContent, /Update failed — the saved dictionary remains active/);
  assert.match(n.dictionaryDetails.textContent, /Check your connection/);
});
test('version stamp shows entries, revision, date and a short hash', async () => {
  const entries = Object.fromEntries(Array.from({length: 3}, (_, i) => ['w' + i, [1]]));
  const b = boot({}, true, {dictLoad: async () => ({entries, revision: SHA, local: true, fetchedAt: '2026-11-17T12:00:00Z', sourceSHA256: 'abcdef0123456789'})}), n = b.nodes;
  await tick();
  assert.match(n.dictionaryDetails.textContent, /^3 entries · revision a{12} · updated Nov 17, 2026 · SHA-256 abcdef01$/);
});
test('a background update is announced in the details only, as applying next visit', async () => {
  const refresh = deferred(), b = boot({}, true, {dictLoad: async () => ({entries: {}, revision: 'local', cached: true, refresh: refresh.promise})}), n = b.nodes;
  await tick(); assert.doesNotMatch(n.dictionaryDetails.textContent, /next visit/);
  refresh.resolve(true); await tick(); assert.match(n.dictionaryDetails.textContent, /newer version downloaded; it applies on your next visit/);
  const failed = deferred(), c = boot({}, true, {dictLoad: async () => ({entries: {}, revision: 'local', cached: true, refresh: failed.promise})});
  await tick(); failed.resolve(false); await tick(); assert.doesNotMatch(c.nodes.dictionaryDetails.textContent, /next visit/);
});
test('progress drives the welcome bar, and byte ticks never reach the live status region', async () => {
  const d = deferred(), b = boot({}, true, {dictLoad: p => { p('Downloading dictionary…', null); p('Downloading dictionary… 1.0 of 4.0 MB (25%)', 0.25, true); return d.promise; }}), n = b.nodes;
  assert.equal(n.welcomeBar.getAttribute('value'), '25'); assert.equal(n.welcomeProgress.textContent, 'Downloading dictionary… 1.0 of 4.0 MB (25%)');
  assert.equal(n.dictionaryStatus.textContent, 'Downloading dictionary…', 'status keeps the stage message');
  const e = boot({}, true, {dictLoad: p => { p('Downloading dictionary… 1.0 MB', null, true); return deferred().promise; }});
  assert.equal(e.nodes.welcomeBar.getAttribute('value'), null, 'unknown length: indeterminate');
  const css = read('css/styles.css'); assert.match(css, /prefers-reduced-motion: reduce\) \{ \.welcome-bar:indeterminate \{ display: none; \}/);
  assert.match(read('index.html'), /<progress id="welcomeBar"[^>]*aria-hidden="true"/);
});

// ---- one-line dictionary row on phones
test('estimated, variable and the chip share one wrapper that is one line on phones', async () => {
  const html = read('index.html'), row = html.match(/<div class="dict-row">[\s\S]*?<\/div>/)[0];
  for (const id of ['coverage', 'estBtn', 'varBtn', 'dictChip', 'dictChipShort']) assert.match(row, new RegExp('id="' + id + '"'), id);
  const css = read('css/styles.css');
  assert.match(css, /\.dict-row \{ display: contents; \}/, 'transparent on desktop');
  const phone = css.match(/@media \(max-width: 600px\) \{\s*\/\* One line[\s\S]*?\n\}/)[0];
  assert.match(phone, /\.dict-row \{ display: flex;[^}]*justify-content: space-between/); assert.match(phone, /\.chip-long \{ display: none; \}/); assert.match(phone, /\.chip-short \{ display: inline; \}/);
  assert.match(css, /@media \(max-width: 360px\) \{\s*\.dict-row \.cov-btn \{ gap: \.2em; \}/);
});
test('chip has a short label per state, hidden from assistive tech, with the full wording in name and tooltip', async () => {
  const want = {loading: 'Loading…', ready: 'Ready', off: 'Off'};
  const d = deferred(), b = boot({}, true, {dictLoad: () => d.promise}), n = b.nodes;
  assert.equal(n.dictChipShort.textContent, want.loading); assert.equal(n.dictChip.title, 'Loading dictionary…');
  d.resolve({entries: {}, revision: 'local', local: true}); await tick(); assert.equal(n.dictChipShort.textContent, want.ready); assert.equal(n.dictChip.title, 'CMUdict ready');
  assert.equal(boot({'syl-cmudict-enabled': 'off'}).nodes.dictChipShort.textContent, want.off);
  for (const [kind, short] of [['network', 'Retry'], ['missing', 'Details'], ['invalid', 'Details']]) {
    const f = boot({}, true, {dictLoad: async () => { throw Object.assign(new Error('x'), {kind}); }}); await tick();
    assert.equal(f.nodes.dictChipShort.textContent, short, kind); assert.match(f.nodes.dictChip.title, /counts are estimates/);
  }
  const w = boot({}, true, {dictLoad: async () => ({entries: {}, revision: 'local', cached: true, refreshError: 'x'})}); await tick();
  assert.equal(w.nodes.dictChipShort.textContent, 'Saved copy');
  assert.match(read('index.html'), /<span id="dictChipShort" class="chip-short" aria-hidden="true">/);
});

test('footer items share one text size and tap padding so they line up on phone and desktop', () => {
  const css = read('css/styles.css');
  assert.match(css, /footer \{ --ffs: 0\.9rem; --tp: \.25rem; display: flex;[^}]*font-size: var\(--ffs\); \}/);
  assert.match(css, /@media \(pointer: coarse\) \{ footer \{ --tp: \.5rem; \} \}/);
  assert.match(css, /@media \(max-width: 600px\) \{ footer \{ --ffs: \.85rem; \} \}/);
  assert.match(css, /@media \(max-width: 360px\) \{ footer \{ --ffs: \.75rem; --tp: \.25rem; \} \}/);
  assert.match(css, /\.coverage \{\s*font-size: inherit;/);
  const chip = css.match(/\.dict-chip \{[^}]*\}/)[0];
  assert.match(chip, /font: 600 1em var\(--sans\); line-height: inherit;/); assert.match(chip, /padding: \.2rem var\(--tp\)/); assert.match(chip, /margin-right: calc\(-1 \* var\(--tp\) - 1px\)/);
  assert.match(css, /#estBtn \{ margin-left: calc\(-1 \* var\(--tp\)\); \}/, 'first item cancels its tap padding so its icon aligns with the stats');
  assert.match(css, /\.stats \{ display: flex; align-items: center;[^}]*flex: 1 1 100%/, 'chip can reach the right edge');
});

test('tone swatches keep their shape and the tone names fit the narrowest drawer', () => {
  const css = read('css/styles.css');
  assert.match(css, /\.dot \{[^}]*flex: none;/); assert.match(css, /@media \(max-width: 360px\) \{\s*#morePanel \.tone-grid button \{ padding: 0 \.45rem; gap: \.3rem; font-size: \.8rem; \}/);
  assert.doesNotMatch(css, /data-tone-choice\^="hc-"/, 'B&W is short enough to need no full-width row');
});

// ---- B&W: no grays, inverted solids
test('B&W palette contains only pure black and white', () => {
  const css = read('css/styles.css');
  for (const sel of [':root[data-tone="hc-bw"]', ':root[data-tone="hc-bw"][data-theme="dark"]']) {
    const p = palette(sel); assert.ok(Object.keys(p).length >= 9, sel);
    for (const [name, value] of Object.entries(p)) assert.ok(value === '#000000' || value === '#ffffff', `${sel} --${name}: ${value} is not black or white`);
    assert.equal(ratio(p.ink, p.bg), 21); assert.equal(p.muted, p.ink); assert.equal(p.rule, p.ink); assert.equal(p.edge, p.ink);
  }
  const block = css.slice(css.indexOf('/* B&W overrides.'));
  assert.doesNotMatch(block, /opacity: 0?\.\d|rgba?\(|#[0-9a-f]{3,6}\b(?<!#000000)(?<!#fff)/i, 'no translucent or gray values in the overrides');
});
test('B&W: skull, download and selected buttons are inverted solids; light = black with white icons, dark = white with black icons', () => {
  const css = read('css/styles.css');
  assert.match(css, /:root\[data-tone="hc-bw"\] :is\(#clearBtn, #save, #counts b, \.seg button\[aria-pressed="true"\], \.tog\[aria-pressed="true"\], \.tone-grid button\[aria-pressed="true"\]\) \{\s*background: var\(--ink\); color: var\(--bg\);/);
  assert.match(css, /:is\(\.clear, #save\)\[aria-disabled="true"\] \{ opacity: 1; outline: 2px dashed var\(--bg\)/, 'disabled is a dashed ring, not faded gray');
  const mono = ':root:is([data-tone="hc-bw"], [data-tone="terminal"], [data-tone="amber"], [data-tone="hc-yellow"], [data-tone="eink"])';
  assert.ok(css.includes(mono + ' :is(dialog::backdrop, #morePanel::backdrop) { background: transparent; }'));
  assert.ok(css.includes(mono + ' #morePanel { border: 0; border-left: 2px solid var(--ink); box-shadow: none; }'));
  const light = palette(':root[data-tone="hc-bw"]'), dark = palette(':root[data-tone="hc-bw"][data-theme="dark"]');
  assert.deepEqual([light.ink, light.bg], ['#000000', '#ffffff'], 'light: black fill, white icon'); assert.deepEqual([dark.ink, dark.bg], ['#ffffff', '#000000'], 'dark: white fill, black icon');
  assert.match(css, /\.tog\.clear svg \{ fill: currentColor; stroke: none; \}/, 'the skull takes the inverted text color');
});

// ---- cache busting
const runStamp = (dir, ...args) => new Promise(resolve => execFile(process.execPath, [path.join(dir, 'tools', 'stamp.js'), ...args], (error, stdout, stderr) => resolve({code: error ? error.code : 0, stdout, stderr})));
test('every css/js reference in index.html carries a current content version (run: node tools/stamp.js)', async () => {
  const r = await runStamp(base, '--check'); assert.equal(r.code, 0, r.stderr);
  const refs = [...read('index.html').matchAll(/(?:href|src)="((?:css|js)\/[^"]+)"/g)].map(m => m[1]);
  assert.ok(refs.length >= 8); assert.ok(refs.every(u => /\?v=[a-f0-9]{10}$/.test(u)), refs.join(', '));
});
test('stamp tool: an edited file is reported stale, restamping fixes only that file, and the check never writes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stamp-'));
  for (const f of ['index.html', 'css/styles.css', 'js/app.js', 'js/startup.js', 'js/license.js', 'js/preferences.js', 'js/syllables.js', 'js/rhymes.js', 'js/rhymes-ui.js', 'js/mirror.js', 'js/find.js', 'js/dictionary.js', 'js/host.js', 'js/version.js', 'js/editor.js', 'js/dialogs.js', 'tools/stamp.js']) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), {recursive: true}); fs.copyFileSync(path.join(base, f), path.join(dir, f));
  }
  await runStamp(dir); // this copy holds fewer files than the site, so its build id differs from the repository's
  assert.equal((await runStamp(dir, '--check')).code, 0);
  const before = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  fs.appendFileSync(path.join(dir, 'js/app.js'), '\n// edit\n');
  const stale = await runStamp(dir, '--check'); assert.equal(stale.code, 1); assert.match(stale.stderr, /js\/app\.js/); assert.doesNotMatch(stale.stderr, /counter\.js/);
  assert.equal(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), before, 'check does not write');
  assert.match((await runStamp(dir)).stdout, /Updated 2 of 15 references: js\/version\.js, js\/app\.js/, 'app.js, and version.js because the build id changed');
  const after = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  assert.notEqual(after, before); assert.equal((await runStamp(dir, '--check')).code, 0);
  assert.equal(after.replace(/js\/app\.js\?v=[a-f0-9]+/, '').length, before.replace(/js\/app\.js\?v=[a-f0-9]+/, '').length, 'only app.js changed');
  fs.writeFileSync(path.join(dir, 'index.html'), before.replace('js/editor.js', 'js/gone.js'));
  const missing = await runStamp(dir); assert.equal(missing.code, 1); assert.match(missing.stderr, /missing file: js\/gone\.js/);
});

async function toolServer(routes) {
  const server = http.createServer((req, res) => {
    const hit = routes[req.url];
    if (hit === undefined) { res.writeHead(404); res.end(); } else { res.writeHead(200); res.end(hit); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {url: 'http://127.0.0.1:' + server.address().port + '/', close: () => new Promise(resolve => server.close(resolve))};
}
const runTool = args => new Promise(resolve => execFile(process.execPath, [path.join(base, 'tools', 'cmudict.js'), ...args], (error, stdout, stderr) => resolve({code: error ? error.code : 0, stdout, stderr})));
const bundledLicense = () => read('licenses/CMUdict-LICENSE.txt');

test('tools: fetch writes the compact counts file, license and meta, and reports sample words', async () => {
  const server = await toolServer({'/cmudict.dict': synthDict(), '/LICENSE': bundledLicense()});
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'cmu-'));
  try {
    const r = await runTool(['fetch', '--from', server.url, '--out', out]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /caramel\s+3 or 2\s+variable/); assert.match(r.stdout, /hour\s+not in the dictionary/);
    const compact = fs.readFileSync(path.join(out, 'cmudict.counts.txt'), 'utf8');
    assert.ok(compact.length < synthDict().length * 0.6, 'much smaller than the full dictionary'); assert.ok(SyllableCounter.isCounts(compact));
    assert.match(compact, /Carnegie Mellon University/); assert.equal(fs.existsSync(path.join(out, 'cmudict.dict')), false, 'the full file is only written with --full');
    const full = await SyllableCounter.parse(synthDict()), small = SyllableCounter.parseCounts(compact);
    assert.deepEqual(Object.keys(small).sort(), Object.keys(full).sort()); assert.ok(Object.keys(full).every(k => small[k].join() === full[k].join()), 'same counts, same order');
    assert.equal(fs.readFileSync(path.join(out, 'CMUdict-LICENSE.txt'), 'utf8'), bundledLicense());
    const meta = JSON.parse(fs.readFileSync(path.join(out, 'cmudict.json'), 'utf8'));
    assert.equal(meta.revision, 'custom'); assert.match(meta.sourceSHA256, /^[a-f0-9]{64}$/); assert.match(meta.upstreamSHA256, /^[a-f0-9]{64}$/);
    assert.equal(require('node:crypto').createHash('sha256').update(compact).digest('hex'), meta.sourceSHA256, 'the hash is of the file the app downloads');
    const again = await runTool(['fetch', '--from', server.url, '--out', out, '--full']); assert.equal(again.code, 0, again.stderr); assert.ok(fs.existsSync(path.join(out, 'cmudict.dict')));
  } finally { await server.close(); }
});
test('tools: fetch refuses a changed license and writes nothing', async () => {
  const server = await toolServer({'/cmudict.dict': synthDict(), '/LICENSE': 'Some other license text.'});
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cmu-')), 'data');
  try {
    const r = await runTool(['fetch', '--from', server.url, '--out', out]);
    assert.equal(r.code, 1); assert.match(r.stderr, /license differs/); assert.equal(fs.existsSync(out), false);
  } finally { await server.close(); }
});
test('tools: fetch refuses a dictionary that is too small and writes nothing', async () => {
  const server = await toolServer({'/cmudict.dict': 'cat k ae1 t\n', '/LICENSE': bundledLicense()});
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cmu-')), 'data');
  try {
    const r = await runTool(['fetch', '--from', server.url, '--out', out]);
    assert.equal(r.code, 1); assert.match(r.stderr, /not a full CMUdict/); assert.equal(fs.existsSync(out), false);
  } finally { await server.close(); }
});
test('tools: check reports counts and variable words for a file', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cmu-')), 'cmudict.dict');
  fs.writeFileSync(file, synthDict());
  const r = await runTool(['check', file, 'caramel', 'zorb']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /caramel\s+3 or 2\s+variable/); assert.match(r.stdout, /zorb\s+not in the dictionary/);
  assert.match((await runTool(['check', path.join(os.tmpdir(), 'no-such-file.dict')])).stderr, /no file at/);
});
test('local hosting files are in place and documented', () => {
  assert.ok(fs.existsSync(path.join(base, 'data', 'README.md'))); assert.ok(fs.existsSync(path.join(base, 'tools', 'cmudict.js')));
  assert.match(read('serve.js'), /'\.dict'/);
  assert.match(read('js/dictionary.js'), /upstreamFallback: true/);
});

// ---- welcome dialog
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return {promise, resolve, reject}; };
const tick = () => new Promise(r => setImmediate(r));
test('welcome dialog is accessible, has the wrench and the required wording', () => {
  const html = read('index.html'), dlg = html.match(/<dialog id="welcomeDlg"[\s\S]*?<\/dialog>/)[0];
  assert.match(dlg, /aria-labelledby="welcomeTitle"/); assert.match(dlg, /aria-describedby="welcomeText"/);
  assert.match(dlg, /Welcome to Typewrencher™/); assert.match(dlg, /Loading the dictionary/);
  assert.match(dlg, /<div class="hammer-scene" aria-hidden="true">/); assert.match(dlg, /<button id="welcomeClose"[^>]*>Close<\/button>/);
  const css = read('css/styles.css');
  assert.match(css, /@keyframes hammer-spin/); assert.match(css, /prefers-reduced-motion: reduce\) \{\s*\.hammer \{ animation: none; \}/);
});
test('welcome dialog appears after a short delay while the dictionary loads, with progress', async () => {
  const d = deferred(), b = boot({}, true, {dictLoad: p => { p('Downloading dictionary and license…'); return d.promise; }}), n = b.nodes;
  assert.equal(n.welcomeDlg.getAttribute('open'), null, 'not at once: a fast load must not flash it');
  b.flush(350); assert.equal(n.welcomeDlg.getAttribute('open'), '');
  assert.equal(n.welcomeProgress.textContent, 'Downloading dictionary and license…');
});
test('a load that finishes before the delay never shows the dialog', async () => {
  const b = boot({}, true, {dictLoad: async () => ({entries: {}, revision: 'local', local: true})}), n = b.nodes;
  await tick(); b.flush();
  assert.equal(n.welcomeDlg.getAttribute('open'), null);
});
test('welcome dialog closes by itself when the dictionary finishes, after a minimum time', async () => {
  const d = deferred(), b = boot({}, true, {dictLoad: () => d.promise}), n = b.nodes;
  b.flush(350); assert.equal(n.welcomeDlg.getAttribute('open'), '');
  d.resolve({entries: {}, revision: 'local', local: true}); await tick();
  assert.equal(n.welcomeDlg.getAttribute('open'), '', 'held for the minimum display time');
  b.flush(); assert.equal(n.welcomeDlg.getAttribute('open'), null); assert.equal(b.active, n.ed);
});
test('welcome dialog also closes when loading fails, leaving the footer notice', async () => {
  const d = deferred(), b = boot({}, true, {dictLoad: () => d.promise}), n = b.nodes;
  b.flush(350); d.reject(new Error('offline')); await tick(); b.flush();
  assert.equal(n.welcomeDlg.getAttribute('open'), null); assert.equal(n.dictChip.getAttribute('data-state'), 'failed');
});
test('the visitor can close the welcome dialog early, and it stays closed', async () => {
  const d = deferred(), b = boot({}, true, {dictLoad: () => d.promise}), n = b.nodes;
  b.flush(350); n.welcomeClose.click();
  assert.equal(n.welcomeDlg.getAttribute('open'), null); assert.equal(b.active, n.ed);
  d.resolve({entries: {}, revision: 'local', local: true}); await tick(); b.flush();
  assert.equal(n.welcomeDlg.getAttribute('open'), null);
  const e = boot({}, true, {dictLoad: () => deferred().promise}); e.flush(350);
  e.nodes.welcomeDlg.emit('click', {target: e.nodes.welcomeClose}); assert.equal(e.nodes.welcomeDlg.getAttribute('open'), '', 'clicks inside do not dismiss');
  e.nodes.welcomeDlg.emit('click'); assert.equal(e.nodes.welcomeDlg.getAttribute('open'), null, 'backdrop click dismisses');
});
test('closing early before it has even appeared cancels it', async () => {
  const d = deferred(), b = boot({}, true, {dictLoad: () => d.promise}), n = b.nodes;
  d.resolve({entries: {}, revision: 'local'}); await tick(); b.flush();
  assert.equal(n.welcomeDlg.getAttribute('open'), null);
});
test('no welcome dialog when CMUdict is switched off, nor for a later reload', async () => {
  const off = boot({'syl-cmudict-enabled': 'off'}); off.flush(); assert.equal(off.nodes.welcomeDlg.getAttribute('open'), null);
  const b = boot({}, true, {dictLoad: async () => ({entries: {}, revision: 'local', local: true})}), n = b.nodes;
  await tick(); b.flush(); n.retryDictionary.click(); await tick(); b.flush();
  assert.equal(n.welcomeDlg.getAttribute('open'), null);
});

test('footer chip: one control with four glyph states, an accessible name, and sensible focus target', async () => {
  const html = read('index.html'), chip = html.match(/<button id="dictChip"[\s\S]*?<\/button>/)[0];
  for (const icon of ['loading', 'ready', 'warn', 'off']) assert.match(chip, new RegExp('data-icon="' + icon + '"'));
  assert.doesNotMatch(html, /id="dictLoading"|id="dictNotice"/, 'the old separate loading line and notice are gone');
  assert.ok(html.indexOf('id="dictChip"') > html.indexOf('id="varBtn"'), 'chip follows the estimated/variable counts');
  const css = read('css/styles.css'); assert.match(css, /\.dict-chip\[data-state="loading"\] \[data-icon="loading"\] \{ animation: none; \}/);
  const d = deferred(), b = boot({}, true, {dictLoad: () => d.promise}), n = b.nodes;
  assert.equal(n.dictNoticeMsg.textContent, 'Loading dictionary…');
  n.dictChip.click(); assert.equal(b.active, n.useCMUdict, 'while loading, focus the switch (Update is disabled)');
  d.resolve({entries: {}, revision: 'local', local: true}); await tick();
  assert.equal(n.dictChip.getAttribute('data-state'), 'ready'); assert.equal(n.dictChip.getAttribute('aria-label'), 'Dictionary status: CMUdict ready. Open dictionary options.');
  n.morePanel.removeAttribute('open'); n.dictChip.click(); assert.equal(b.active, n.retryDictionary);
});

test('picker order: B&W, then High contrast, then e-ink, then the retro tones', () => {
  const order = [...read('index.html').matchAll(/data-tone-choice="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(order, ['warm', 'cool', 'grey', 'hc-bw', 'hc-yellow', 'eink', 'terminal', 'amber']);
  assert.match(read('index.html'), /data-tone-choice="hc-yellow"[^>]*>[\s\S]*?<span>High contrast<\/span>/); assert.match(read('index.html'), /data-tone-choice="eink"[^>]*>[\s\S]*?<span>e-ink<\/span>/);
});

test('supplement: parses comments and counts, merges after CMUdict, absent words get listed counts', () => {
  const sup = SyllableCounter.parseSupplement('# note\ncaramel 3 2  # trailing\nJewellery 3 2\nbad x\n\nfoo 2 2 3\n');
  assert.deepEqual(Object.keys(sup).sort(), ['caramel', 'foo', 'jewellery']);
  assert.deepEqual(sup.foo, [2, 3]);
  const c = SyllableCounter.create();
  const dict = Object.create(null); dict.caramel = [3]; dict.foo = [3];
  c.setDictionary(dict, sup);
  assert.deepEqual(c.word('Caramel'), {n: 3, estimated: false, variable: true, counts: [3, 2]});
  assert.equal(c.word('foo').n, 3, "CMUdict's primary count wins");
  const j = c.word('jewellery'); assert.equal(j.n, 3); assert.equal(j.variable, true); assert.equal(j.estimated, false);
  assert.equal(c.line('caramel jewellery').variable, 2);
  c.setDictionary(dict); assert.equal(c.word('caramel').variable, false, 'no supplement, no change');
  c.setDictionary(null, sup); assert.equal(c.word('caramel').estimated, true, 'supplement needs the dictionary on');
});

test('shipped data/variable-words.txt: 50 base words, inflections listed, valid and de-duplicated', () => {
  const text = read('data/variable-words.txt');
  const sup = SyllableCounter.parseSupplement(text);
  const lines = text.split('\n').filter(l => l.trim() && !l.startsWith('#'));
  assert.equal(lines.length, Object.keys(sup).length, 'no word listed twice');
  const base = text.split('--- inflected forms ---')[0].split('--- 50 base words ---')[1].split('\n').filter(l => l.trim() && !l.startsWith('#'));
  assert.equal(base.length, 50);
  for (const w of ['caramel', 'caramels', 'chocolates', 'jewellery', 'secretaries']) assert.ok(sup[w], w);
  for (const [w, c] of Object.entries(sup)) assert.ok(c.length > 1, w + ' needs two or more counts');
});

test('supplemental words option: switch in Dictionary Options, on by default, saved and reset', () => {
  const html = read('index.html');
  const adv = html.slice(html.indexOf('id="advancedAcc"'), html.indexOf('id="resetPrefs"'));
  assert.match(adv, /id="useSupplement" type="checkbox" role="switch" checked/);
  assert.match(adv, /<span>Use added words<\/span>/);
  assert.equal(AppPreferences.defaults['syl-supplement'], 'on');
  assert.equal(boot().nodes.useSupplement.checked, true);
  assert.equal(boot({'syl-supplement': 'off'}).nodes.useSupplement.checked, false);
});

test('button reads Re-download dictionary', () => {
  assert.match(read('index.html'), /id="retryDictionary"[^>]*>Re-download dictionary<\/button>/);
  assert.doesNotMatch(read('js/app.js') + read('index.html'), /Update dictionary/);
});

test('About text is as written', () => {
  const html = read('index.html');
  const about = html.slice(html.indexOf('id="aboutAcc"'), html.indexOf('</details>', html.indexOf('id="aboutAcc"')));
  const paras = [...about.matchAll(/<p>([\s\S]*?)<\/p>/g)].map(m => m[1]);
  const plain = p => p.replace(/<br>/g, '\n').replace(/<[^>]+>/g, '').replace(/&rsquo;/g, '\u2019').replace(/&plusmn;/g, '\u00b1');
  assert.deepEqual(paras.map(plain), [
    'Typewrencher™ wrenches words.',
    'Type, paste, or upload a text file. Each line shows its syllable count in the margin.',
    '~ = a word was estimated.\n\u00b1 = it has more than one common pronunciation.',
    'Anything in [square brackets] is ignored by the syllable counts, so you can label sections ([Verse 1], [Chorus]) or add notes without changing the totals.',
    'There is no Save, only Export! A dot on the .txt button means your text has not been exported yet. Typewrencher also keeps a draft on this device, so an accidental refresh or closed tab loses nothing (turn this off in Settings). Tap the skull to erase the text, filename and draft. Your text stays on this device unless you export it.',
    'Counts and rhymes come from CMUdict, a pronunciation dictionary, plus additions for words whose syllable count varies. Words in neither list are estimated. Dictionary Options below contain the dictionary controls for syllables and rhymes and the full CMUdict license.',
    'ABSOLUTELY NO WARRANTY. USE AT YOUR OWN RISK. MAKE A BETTER VERSION YOURSELF.',
    'Typewrencher™', 'Typewrencher™', 'TYPEWRENCHER™'
  ]);
  assert.doesNotMatch(about, /<p><strong>Typewrencher™<\/strong><\/p>[\s\S]*<p><strong>Typewrencher™<\/strong><\/p>[\s\S]*<p><strong>WORD/, 'the first trailing line is plain, the next two are bold');
  assert.match(paras[6], /^<strong>ABSOLUTELY NO WARRANTY[^<]*<\/strong>$/, 'the warranty line is bold');
  assert.equal((paras[2].match(/class="flag"/g) || []).length, 2, 'the same ~ and \u00b1 icons as the margin');
  assert.match(about, /<strong class="about-lead">There is no Save, only Export!<\/strong>/, 'the export sentence is emphasized'); assert.match(read('css/styles.css'), /\.about-lead \{[^}]*display: block/, 'and stands on its own line');
  assert.match(read('index.html'), /like <i>night\/mine<\/i>\. - Not recommended\./, 'the near-rhymes help ends with the recommendation');
});

// ---- Share sheet save and Open .txt
const IPHONE = {userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5};
const shareGlobals = (nav, log) => ({
  File: class {constructor(parts, name, o) { this.parts = parts; this.name = name; this.type = o.type; }},
  navigator: {...nav, canShare: () => true, share: data => { log.push(data); return nav.reject ? Promise.reject(Object.assign(new Error('x'), {name: nav.reject})) : Promise.resolve(); }}
});
const typed = (b, text) => { b.nodes.ed.value = text; b.nodes.ed.emit('input'); };

test('iPhone: Save .txt opens the share sheet with a text file, and does not also download', async () => {
  const log = [], b = boot({}, true, {globals: shareGlobals(IPHONE, log)});
  typed(b, 'one two'); b.nodes.fname.value = 'poem'; b.nodes.save.click(); await tick();
  assert.equal(log.length, 1); assert.equal(log[0].files[0].name, 'poem.txt'); assert.equal(log[0].files[0].type, 'text/plain');
  assert.match(log[0].files[0].parts.join(''), /one two/); assert.equal(b.download, null);
});
test('iPad that reports as a Mac (touch points) also uses the share sheet', async () => {
  const log = [], b = boot({}, true, {globals: shareGlobals({userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5}, log)});
  typed(b, 'x'); b.nodes.save.click(); await tick(); assert.equal(log.length, 1);
});
test('dismissing the share sheet does nothing; other share errors fall back to a download', async () => {
  const a = boot({}, true, {globals: shareGlobals({...IPHONE, reject: 'AbortError'}, [])});
  typed(a, 'x'); a.nodes.save.click(); await tick(); assert.equal(a.download, null);
  const c = boot({}, true, {globals: shareGlobals({...IPHONE, reject: 'NotAllowedError'}, [])});
  typed(c, 'hello'); c.nodes.save.click(); await tick(); assert.match(c.download, /hello/);
});
test('Windows, Linux and desktop Mac keep the plain download even if the browser can share files', async () => {
  for (const nav of [{userAgent: 'Mozilla/5.0 (Windows NT 10.0)', platform: 'Win32', maxTouchPoints: 0}, {userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', platform: 'Linux x86_64', maxTouchPoints: 0}, {userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 0}]) {
    const log = [], b = boot({}, true, {globals: shareGlobals(nav, log)});
    typed(b, 'abc'); b.nodes.save.click(); await tick();
    assert.equal(log.length, 0, nav.platform); assert.match(b.download, /abc/);
  }
});
test('iPhone without file sharing support falls back to a download', async () => {
  const g = shareGlobals(IPHONE, []); g.navigator.canShare = () => false;
  const b = boot({}, true, {globals: g}); typed(b, 'abc'); b.nodes.save.click(); await tick(); assert.match(b.download, /abc/);
});

const fileOf = (bytes, name = 'note.txt', type = 'text/plain') => ({name, type, size: bytes.length, arrayBuffer: async () => Uint8Array.from(bytes).buffer});
const openIn = async (b, file) => { b.nodes.openFile.files = [file]; b.nodes.openFile.emit('change'); await tick(); await tick(); };
test('Open .txt loads the file, sets the filename, and counts it', async () => {
  const b = boot(); await openIn(b, fileOf(Buffer.from('\uFEFFhello world\r\nsecond line')));
  assert.equal(b.nodes.ed.value, 'hello world\nsecond line'); assert.equal(b.nodes.fname.value, 'note');
  assert.equal(b.nodes.save.getAttribute('aria-disabled'), 'false');
});
test('Open .txt reads Windows-1252 files and asks before replacing existing text', async () => {
  const b = boot({}, true, {globals: {confirm: () => false}}); typed(b, 'keep me');
  await openIn(b, fileOf(Buffer.from('caf\xe9', 'latin1'))); assert.equal(b.nodes.ed.value, 'keep me', 'declined: text unchanged');
  const c = boot({}, true, {globals: {confirm: () => true}}); typed(c, 'old');
  await openIn(c, fileOf(Buffer.from('caf\xe9', 'latin1'))); assert.equal(c.nodes.ed.value, 'caf\u00e9');
});
test('Open .txt refuses non-text and oversized files', async () => {
  const b = boot(); await openIn(b, fileOf(Buffer.from('x'), 'pic.png', 'image/png')); assert.equal(b.nodes.ed.value, '');
  await openIn(b, {...fileOf(Buffer.from('x')), size: 6 * 1024 * 1024}); assert.equal(b.nodes.ed.value, '');
});
test('Open button and editor drop are wired; Open is a plain accessible control', async () => {
  const html = read('index.html');
  assert.match(html, /id="openBtn"[^>]*aria-label="Import a \.txt file"/); assert.match(html, /<span class="open-label">Import<\/span>/); assert.match(html, /id="openFile" type="file" accept="\.txt,text\/plain" hidden/);
  const b = boot(); let clicked = 0; b.nodes.openFile.click = () => clicked++; b.nodes.openBtn.click(); assert.equal(clicked, 1);
  let prevented = 0; b.nodes.ed.emit('drop', {dataTransfer: {files: [fileOf(Buffer.from('dropped'))]}, preventDefault: () => prevented++}); await tick(); await tick();
  assert.equal(prevented, 1); assert.equal(b.nodes.ed.value, 'dropped');
  b.nodes.ed.emit('drop', {dataTransfer: {files: []}, preventDefault: () => prevented++}); assert.equal(prevented, 1, 'text drops keep their default');
});

// ---- Compact counts file
test('counts format: round trips, keeps order of counts, ignores comments and bad lines', () => {
  const entries = Object.assign(Object.create(null), {cat: [1], caramel: [3, 2], fire: [2, 1], dog: [1], x: [12, 3]});
  const text = SyllableCounter.serializeCounts(entries, ['note']);
  assert.ok(SyllableCounter.isCounts(text)); assert.equal(SyllableCounter.isCounts('cat k ae1 t'), false);
  assert.deepEqual({...SyllableCounter.parseCounts(text)}, {...entries});
  assert.deepEqual({...SyllableCounter.parseCounts('# cmudict-counts 1\n# c\n\nbad x y\n0 nope\n2,3 ok\n')}, {ok: [2, 3]});
  assert.equal(text, SyllableCounter.serializeCounts(entries, ['note']), 'deterministic output');
});
test('loader prefers the compact file and never touches the full one', async () => {
  const text = SyllableCounter.serializeCounts(await SyllableCounter.parse(synthDict()), ['t']);
  const {dict, calls} = loader({'data/cmudict.counts.txt': text, 'data/cmudict.dict': 'cat k ae1 t\n'});
  const r = await dict.load();
  assert.equal(r.source, 'data/cmudict.counts.txt'); assert.equal(r.local, true); assert.ok(Object.keys(r.entries).length > 100000);
  assert.deepEqual([...r.entries.caramel], [3, 2]); assert.equal(calls.some(c => c.url === 'data/cmudict.dict'), false);
  assert.match(r.sourceSHA256, /^[a-f0-9]{64}$/);
});
test('loader falls back to the full dictionary when the compact file is absent or is an HTML page', async () => {
  for (const counts of [undefined, '<!doctype html><title>app</title>']) {
    const {dict, calls} = loader({'data/cmudict.dict': synthDict(), ...(counts ? {'data/cmudict.counts.txt': counts} : {})});
    const r = await dict.load(); assert.equal(r.source, 'data/cmudict.dict'); assert.equal(calls[0].url, 'data/cmudict.json');
  }
});
test('a compact file that is too short is rejected, and the hash in cmudict.json upgrades an old cached full dictionary', async () => {
  await assert.rejects(loader({'data/cmudict.counts.txt': '# cmudict-counts 1\n1 cat\n'}).dict.load(), e => e.kind === 'invalid' && /cmudict.counts.txt/.test(e.message));
  const idb = fakeIndexedDB({}), old = synthDict(100100), compact = SyllableCounter.serializeCounts(await SyllableCounter.parse(synthDict(100200)), ['t']);
  await loader({'data/cmudict.dict': old}, {}, idb).dict.load();
  const upgraded = loader({'data/cmudict.counts.txt': compact, 'data/cmudict.json': metaRoute(await sha256(compact))}, {}, idb);
  const r = await upgraded.dict.load(); assert.equal(r.cached, true, 'this visit uses the saved copy'); assert.equal(r.source, 'data/cmudict.dict');
  assert.equal(await r.refresh, true); assert.equal((await loader({}, {}, idb).dict.load()).source, 'data/cmudict.counts.txt');
});

test('retro_term and retro_amber use the B&W high-contrast logic, with solid (not dashed) disabled rings on the skull and .txt', () => {
  const css = read('css/styles.css'), at = css.indexOf('/* retro_term and retro_amber: the same high-contrast logic');
  assert.ok(at > css.indexOf(':root[data-tone="hc-bw"] #clearBtn.armed'), 'comes after the B&W block');
  const block = css.slice(at, css.indexOf('/* ---- Rhymes dock')), sel = ':root:is([data-tone="terminal"], [data-tone="amber"], [data-tone="hc-yellow"], [data-tone="eink"])';
  assert.ok(block.includes(sel + ' :is(#clearBtn, #save, #counts b, .seg button[aria-pressed="true"], .tog[aria-pressed="true"], .tone-grid button[aria-pressed="true"]) {\n  background: var(--ink); color: var(--bg); border-color: var(--ink); box-shadow: none;'));
  assert.match(block, /:is\(\.clear, #save\)\[aria-disabled="true"\] \{ opacity: 1; outline: 2px solid var\(--bg\); outline-offset: -4px; \}/);
  assert.doesNotMatch(block.replace(/\/\*[\s\S]*?\*\//g, ''), /dashed/, 'no dashed lines in the retro tones');
  assert.match(css.slice(css.indexOf(':root[data-tone="hc-bw"] :is(.clear, #save)[aria-disabled="true"]')), /^[^\n]*dashed/, 'B&W keeps its dashed ring');
  for (const tone of ['terminal', 'amber', 'hc-yellow', 'eink']) for (const extra of ['', '[data-theme="dark"]']) {
    const p = palette(':root[data-tone="' + tone + '"]' + extra);
    assert.ok(ratio(p.ink, p.bg) >= 7, tone + extra + ' inverted solids need AAA contrast, got ' + ratio(p.ink, p.bg).toFixed(1));
  }
});

// ---- Rhymes
const Rhymes = require('../js/rhymes.js'), RhymePanelApi = require('../js/rhymes-ui.js'), AppMirror = require('../js/mirror.js');
const rhymeFixture = () => [
  'light l ay1 t', 'night n ay1 t', 'daylight d ey1 l ay2 t', 'bite b ay1 t', 'height h ay1 t', 'kite k ay1 t', 'alight ah0 l ay1 t',
  'moon m uw1 n', 'moonlight m uw1 n l ay2 t', 'mine m ay1 n', 'time t ay1 m', 'tin t ih1 n', 'read r iy1 d', 'bread b r eh1 d', 'red r eh1 d',
  'day d ey1', 'lighthouse l ay1 t hh aw2 s', ...Array.from({length: 99990}, (_, i) => 'zq' + i + ' k ae1 t'),
  'cat k ae1 t', "can't k ae1 n t", 'caramel k eh1 r ah0 m ah0 l', 'ending eh1 n d ih0 ng'
].join('\n') + '\n';
test('rhymes: perfect and near rhymes, grouped by syllable count, excluding the word and its compounds', () => {
  const d = Rhymes.parse(rhymeFixture()), r = d.find('light');
  assert.equal(r.word, 'light'); assert.equal(r.syllables, 1); assert.equal(r.pronunciation.join(' '), 'l ay1 t');
  assert.deepEqual(r.perfect[1], ['bite', 'height', 'kite', 'night']);
  assert.deepEqual(r.perfect[2], ['alight'], 'a real prefix word is a rhyme'); assert.ok(!Object.values(r.perfect).flat().includes('daylight'), 'a compound of the word is not');
  assert.deepEqual(r.near[1], ['mine', 'time']); assert.ok(!Object.values(r.near).flat().includes('light'));
  assert.deepEqual(d.find('Light').perfect, r.perfect, 'case-insensitive');
});
test('rhymes: strict hides rich rhymes (same sound before the rhyme); near rhymes use the stressed vowel only', () => {
  const d = Rhymes.parse(rhymeFixture());
  const lax = d.find('bread'), strict = d.find('bread', {strict: true});
  assert.ok(lax.perfect[1].includes('red'), 'bread/red share the sound before the rhyme (r), so they are rich');
  assert.equal(strict.perfect[1], undefined, 'hidden when rich rhymes are hidden');
  assert.deepEqual(d.find('night', {strict: true}).perfect[1].includes('light'), true);
  assert.equal(Object.values(d.find('kite', {strict: true}).perfect).flat().includes('kite'), false);
});
test('rhymes: unknown words give null; apostrophes and edge quotes are handled', () => {
  const d = Rhymes.parse(rhymeFixture());
  assert.equal(d.find('zzzznotaword'), null); assert.equal(d.find("'cat'").word, 'cat'); assert.ok(d.find("can't"));
});
test('rhymes: parseAsync builds the same index as parse, in slices, with progress', async () => {
  const text = rhymeFixture(), seen = [];
  const sync = Rhymes.parse(text), async = await Rhymes.parseAsync(text, f => seen.push(f));
  assert.equal(async.pron.size, sync.pron.size); assert.deepEqual(async.find('light'), sync.find('light'));
  assert.ok(seen.length >= 10 && seen.every((f, i) => f >= 0 && f <= 1 && (!i || f >= seen[i - 1])), 'monotonic progress');
});
test('rhyme panel helpers: word at caret or selection, apostrophes, capitalization', () => {
  const w = RhymePanelApi.wordAt;
  assert.deepEqual(w('the moonlight fades', 7, 7), {word: 'moonlight', start: 4, end: 13});
  assert.deepEqual(w('the moonlight fades', 13, 13), {word: 'moonlight', start: 4, end: 13}, 'caret at the end of a word');
  assert.deepEqual(w('don’t go', 2, 2), {word: "don't", start: 0, end: 5});
  assert.equal(w('a  b', 2, 2), null); assert.equal(w('', 0, 0), null); assert.equal(w('one two', 0, 7), null, 'a selection of two words is not a word');
  assert.deepEqual(w('one two', 4, 7), {word: 'two', start: 4, end: 7});
  const m = RhymePanelApi.matchCase; assert.equal(m('Night', 'light'), 'Light'); assert.equal(m('night', 'light'), 'light'); assert.equal(m('NIGHT', 'light'), 'LIGHT'); assert.equal(m('I', 'eye'), 'Eye');
});

// A tiny DOM, enough to drive RhymePanel.attach without a browser.
function miniDom() {
  class N {
    constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.events = {}; this.className = ''; this._text = ''; this.checked = false; }
    set textContent(v) { this._text = String(v); this.children = []; } get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
    setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return this.attrs[k] ?? null; }
    appendChild(c) { this.children.push(c); return c; }
    addEventListener(k, f) { (this.events[k] ??= []).push(f); } emit(k, e = {}) { (this.events[k] || []).forEach(f => f({preventDefault() {}, ...e})); }
    get classList() { const self = this; return {add: k => { if (!self.className.split(' ').includes(k)) self.className = (self.className + ' ' + k).trim(); }}; }
    all(pred, out = []) { if (pred(this)) out.push(this); this.children.forEach(c => c.all(pred, out)); return out; }
    querySelector(sel) { const c = sel.slice(1); return this.all(n => sel[0] === '.' ? n.className.split(' ').includes(c) : n.tag === sel)[0] || null; }
  }
  return N;
}
function panelHarness(text, caret, dictText = rhymeFixture(), extra = {}) {
  const N = miniDom(), docListeners = {}, log = [];
  global.document = {createElement: t => new N(t), createTextNode: t => Object.assign(new N('#text'), {_text: String(t)}), addEventListener: (k, f) => { docListeners[k] = f; }, removeEventListener() {}, execCommand: () => false, activeElement: null};
  global.Event = class { constructor(type) { this.type = type; } };
  const ta = Object.assign(new N('textarea'), {
    value: text, selectionStart: caret, selectionEnd: caret, focus() { document.activeElement = ta; },
    setSelectionRange(a, b) { ta.selectionStart = a; ta.selectionEnd = b; }, dispatchEvent(e) { log.push(e.type); ta.emit(e.type); }
  });
  const box = new N('div'), said = [];
  const mirror = extra.mirrorEl ? AppMirror.create({textarea: ta, el: extra.mirrorEl, document: global.document}) : undefined;
  const panel = RhymePanelApi.attach({textarea: ta, container: box, dict: Rhymes.parse(dictText), say: m => said.push(m), mirror, ...extra});
  const pills = () => box.all(n => n.className.split(' ').includes('rhyme-pill') && !n.className.includes('rhyme-more'));
  return {ta, box, panel, log, said, pills, btn: label => box.all(n => n.tag === 'button' && n.textContent === label)[0]};
}
test('rhyme panel: edge cases are explained (no word, no pronunciation, no results)', () => {
  assert.match(panelHarness('', 0).box.textContent, /Tap a word to see rhymes\./);
  assert.match(panelHarness('one  two', 4).box.textContent, /Tap a word/);
  assert.match(panelHarness('a zzzznotaword b', 5).box.textContent, /No pronunciation found for “zzzznotaword”\./);
  assert.match(panelHarness('ending', 2).box.textContent, /No exact rhymes found\. Turn on Include near rhymes/);
  const h = panelHarness('ending', 2, undefined, {mode: 'near'}); assert.match(h.box.textContent, /1 syllable|2 syllables/, 'near rhymes found by vowel');
});
test('rhyme panel: choosing a word replaces it, keeps capitalization, fires input, and has no in-panel Perfect/Near or rich-rhyme controls', () => {
  const h = panelHarness('the Night ends', 6);
  assert.equal(/Rhymes for/.test(h.box.textContent), false, 'no header row in the panel'); assert.deepEqual(h.pills().map(p => p.textContent).slice(0, 3), ['bite', 'height', 'kite']);
  const kite = h.pills().find(p => p.textContent === 'kite'); kite.emit('click', {});
  assert.equal(h.ta.value, 'the Kite ends'); assert.deepEqual(h.log, ['input'], 'the app is told to recount exactly once');
  assert.equal(h.ta.selectionStart, 8, 'the caret is placed after the new word'); assert.ok(h.said.some(m => /Replaced Night with Kite/.test(m)));
  assert.equal(h.btn('Perfect'), undefined); assert.equal(h.btn('Near'), undefined); assert.equal(h.box.querySelector('.rhyme-strict'), null); assert.equal(h.box.querySelector('input'), null);
});
test('rhyme panel: defaults to perfect with rich rhymes hidden; setOptions switches them from outside', () => {
  const h = panelHarness('night', 2), keys = () => h.pills().map(p => p.textContent);
  assert.ok(keys().includes('kite'));
  h.panel.setOptions({mode: 'near'}); assert.ok(!keys().includes('kite'), 'near rhymes are a different list');
  h.panel.setOptions({mode: 'perfect', strict: false}); assert.ok(keys().includes('kite'));
});
test('rhyme panel: shift-click copies instead of replacing; a selection is replaced in place', () => {
  const copied = [], savedNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {value: {clipboard: {writeText: t => { copied.push(t); return Promise.resolve(); }}}, configurable: true});
  const h = panelHarness('light', 0); h.ta.selectionStart = 0; h.ta.selectionEnd = 5;
  h.panel.refresh(); h.pills()[0].emit('click', {shiftKey: true});
  assert.deepEqual(copied, ['bite']); assert.equal(h.ta.value, 'light'); assert.deepEqual(h.log, []);
  h.pills()[0].emit('click', {}); assert.equal(h.ta.value, 'bite');
  if (savedNav) Object.defineProperty(globalThis, 'navigator', savedNav); else delete globalThis.navigator;
});
test('rhyme panel: long groups are capped at 24 with a +N more button', () => {
  const words = Array.from({length: 30}, (_, i) => 'w' + String.fromCharCode(97 + i % 26) + String.fromCharCode(97 + (i / 26 | 0)) + ' k ae1 t').join('\n');
  const h = panelHarness('cat', 1, rhymeFixture() + words + '\n', {strict: false});
  const group = () => h.box.all(n => n.className.includes('rhyme-group') && !n.className.includes('label'))[0];
  assert.equal(h.pills().filter(p => p.className === 'rhyme-pill').length, 24 + 0, 'capped');
  const more = h.box.all(n => n.className.includes('rhyme-more'))[0]; assert.match(more.textContent, /^\+\d+ more$/); more.emit('click');
  assert.equal(h.box.all(n => n.className.includes('rhyme-more')).length, 0, 'all shown after expanding'); assert.ok(h.pills().length > 24);
});

// ---- Rhymes: app wiring and data loading
const rhymeApp = (saved = {}, over = {}) => {
  const calls = {pron: 0, parse: 0, attach: [], say: []};
  const globals = {
    CMUDictionary: {load: () => new Promise(() => {}), pronunciations: async progress => { calls.pron++; progress('Downloading rhyme data\u2026 1.0 MB', 0.5); if (over.fail) throw new Error(over.fail); return 'text'; }},
    Rhymes: {parseAsync: async (text, onProgress) => { calls.parse++; onProgress(0.5); return {pron: {size: over.size ?? 120000}}; }},
    RhymePanel: {attach: o => { calls.attach.push(o); return {setOptions() {}, refresh() { calls.refreshed = (calls.refreshed || 0) + 1; }}; }}
  };
  return {b: boot(saved, true, {globals}), calls};
};
const settle = async () => { for (let i = 0; i < 4; i++) await tick(); };
test('rhymes setting: on by default, dock and options shown, dictionary loaded at start; saved off hides it and downloads nothing', async () => {
  const {b, calls} = rhymeApp(), n = b.nodes; await settle();
  assert.equal(AppPreferences.defaults['syl-rhymes'], 'on'); assert.equal(n.rhymesEnabled.checked, true);
  assert.equal(n.rhymeDock.hidden, false); assert.equal(n.rhymeOptions.hidden, false); assert.equal(calls.pron, 1);
  const off = rhymeApp({'syl-rhymes': 'off'}); await settle(); const m = off.b.nodes;
  assert.equal(m.rhymesEnabled.checked, false); assert.equal(m.rhymeDock.hidden, true); assert.equal(m.rhymeOptions.hidden, true); assert.equal(off.calls.pron, 0);
});
test('rhymes setting: enabling loads the dictionary, shows the dock and options, defaults to exact rhymes with rich rhymes excluded', async () => {
  const store = {'syl-rhymes': 'off'}, {b, calls} = rhymeApp(store), n = b.nodes;
  n.rhymesEnabled.checked = true; n.rhymesEnabled.emit('change'); await settle();
  assert.equal(n.rhymeDock.hidden, false); assert.equal(n.rhymeOptions.hidden, false);
  assert.equal(calls.pron, 1); assert.equal(calls.attach.length, 1);
  assert.equal(calls.attach[0].mode, 'perfect'); assert.equal(calls.attach[0].strict, true);
  assert.equal(n.rhymeNear.checked, false, 'Include near rhymes is off: exact rhymes only'); assert.equal(n.rhymeRich.checked, false, 'Include rich rhymes is off');
  assert.equal(store['syl-rhymes'], 'on');
});
test('rhymes setting: Perfect/Near and Include rich rhymes drive the panel and persist; Reset restores the defaults', async () => {
  const store = {'syl-rhymes': 'on'}, {b, calls} = rhymeApp(store); const n = b.nodes; await settle();
  assert.equal(calls.pron, 1, 'a saved setting loads the dictionary at start'); assert.equal(n.rhymeDock.hidden, false);
  assert.equal(n.rhymeToggle.getAttribute('aria-expanded'), 'true', 'the dock starts expanded');
  n.rhymeNear.checked = true; n.rhymeNear.emit('change'); n.rhymeRich.checked = true; n.rhymeRich.emit('change');
  assert.equal(store['syl-rhymes-type'], 'near'); assert.equal(store['syl-rhymes-include-rich'], 'on');
  n.rhymeToggle.click(); assert.equal(n.rhymePanel.hidden, true); assert.equal(store['syl-rhymes-open'], 'off');
  n.resetPrefs.click(); await settle();
  assert.equal(n.rhymesEnabled.checked, true, 'Show rhymes is on by default'); assert.equal(n.rhymeDock.hidden, false); assert.equal(n.rhymeOptions.hidden, false);
  assert.equal(n.rhymeNear.checked, false); assert.equal(n.rhymeRich.checked, false); assert.equal(n.rhymePanel.hidden, false);
});
test('rhymes setting: the panel markup no longer holds Perfect/Near or Include rich rhymes', () => {
  assert.doesNotMatch(read('js/rhymes-ui.js'), /rich rhymes|'Perfect'|rhyme-seg/);
  assert.match(read('index.html'), /id="rhymeRich"[\s\S]{0,200}Include rich rhymes/);
  const html = read('index.html'), adv = html.slice(html.indexOf('id="advancedAcc"'));
  for (const id of ['rhymesEnabled', 'rhymeNear', 'rhymeRich']) assert.ok(adv.includes('id="' + id + '"'), id + ' lives in Dictionary Options');
  assert.match(adv, /Include near rhymes/); assert.doesNotMatch(adv, /Hide near rhymes/); assert.doesNotMatch(html, /id="rhymePerfect"/);
});
test('rhymes dock: a failed load explains itself and offers Try again; unusable data is refused', async () => {
  const on = {'syl-rhymes': 'on'};
  const bad = rhymeApp(on, {fail: 'Rhymes need the full dictionary at data/cmudict.dict'}), n = bad.b.nodes; await settle();
  assert.match(n.rhymePanel.children[0].text, /Rhymes need the full dictionary/); assert.equal(n.rhymePanel.children[1].text, 'Try again'); assert.equal(bad.calls.attach.length, 0);
  const small = rhymeApp(on, {size: 10}); await settle();
  assert.match(small.b.nodes.rhymePanel.children[0].text, /not a full CMUdict/); assert.equal(small.calls.attach.length, 0);
});

test('pronunciations: read from this site first and never from GitHub when the file is there', async () => {
  const {dict, calls} = loader({'data/cmudict.dict': 'cat k ae1 t\n'}), seen = [];
  assert.equal(await dict.pronunciations((m, f) => seen.push(m)), 'cat k ae1 t\n');
  assert.deepEqual(calls.map(c => c.url), ['data/cmudict.dict']);
});
test('pronunciations: falls back to GitHub when the site has no file (or an HTML page), and says what to run when it may not', async () => {
  for (const local of [undefined, '<!doctype html><title>app</title>']) {
    const {dict, calls} = loader({...(local ? {'data/cmudict.dict': local} : {}), ...upstreamRoutes()});
    assert.ok((await dict.pronunciations(() => {})).length > 1000); assert.ok(calls.some(c => c.url.startsWith('https://raw.githubusercontent.com/')));
  }
  await assert.rejects(loader({}, {upstreamFallback: false}).dict.pronunciations(() => {}), /node tools\/cmudict\.js fetch --full/);
  const net = new TypeError('Failed to fetch');
  await assert.rejects(loader({'data/cmudict.dict': net}, {upstreamFallback: false}).dict.pronunciations(() => {}), e => e.kind === 'network' && /Check your connection/.test(e.message));
});

// ---- Rhymes: word frequency
test('frequency: parseFrequency ranks by line order, skips comments and duplicates, lowercases', () => {
  const r = Rhymes.parseFrequency('# note\nThe\nof\n\nthe\nAnd\n');
  assert.deepEqual([...r], [['the', 0], ['of', 1], ['and', 2]]);
});
test('frequency: common words come first in every group, the rest alphabetically; works with parse and parseAsync', async () => {
  const text = rhymeFixture() + 'zebra z ay1 t\napple ae1 p ay1 t\n';
  for (const d of [Rhymes.parse(text), await Rhymes.parseAsync(text)]) {
    assert.deepEqual(d.find('light').perfect[1], ['bite', 'height', 'kite', 'night', 'zebra'], 'alphabetical before a list is set');
    assert.equal(d.hasFrequency(), false);
    d.setFrequency(Rhymes.parseFrequency('night\nzebra\nkite\n'));
    assert.equal(d.hasFrequency(), true);
    assert.deepEqual(d.find('light').perfect[1], ['night', 'zebra', 'kite', 'bite', 'height'], 'ranked words first, then alphabetical');
    assert.deepEqual(d.find('light').near[1], ['mine', 'time'], 'unranked groups stay alphabetical');
    d.setFrequency(null); assert.equal(d.hasFrequency(), false);
  }
});
test('frequency: the shipped list is 25,000 words, most common first, unfiltered and not limited to CMUdict, with its license header', () => {
  const text = read('data/wordfreq-en.txt'), rank = Rhymes.parseFrequency(text);
  assert.equal(rank.size, 25000); assert.equal(rank.get('the'), 0); assert.ok(rank.get('of') < rank.get('and'));
  assert.ok(rank.has('00') && rank.has('u.s'), 'numbers and abbreviations are kept, not limited to dictionary words');
  assert.match(text.slice(0, 600), /CC BY-SA|Attribution-ShareAlike 4\.0/); assert.match(text.slice(0, 600), /Changed: log-frequencies removed/);
  assert.match(read('index.html'), /wordfreq<\/a>[\s\S]{0,300}CC BY-SA 4\.0/); assert.match(read('THIRD_PARTY_NOTICES.md'), /## wordfreq/);
});
test('frequency: the app loads the list after the rhyme data, and works without it', async () => {
  const set = [], calls = {};
  const mk = (ok, body) => ({
    CMUDictionary: {load: () => new Promise(() => {}), pronunciations: async () => 'text', fetchText: async url => { calls.url = url; if (!ok) throw new Error('HTTP 404'); return body; }},
    Rhymes: {parseAsync: async () => ({pron: {size: 120000}, setFrequency: r => set.push(r)}), parseFrequency: t => 'ranked:' + t},
    RhymePanel: {attach: () => ({refresh() {}})}
  });
  const a = boot({'syl-rhymes': 'on'}, true, {globals: mk(true, 'the\nof\n')}); await tick(); await tick(); await tick(); await tick();
  assert.equal(calls.url, 'data/wordfreq-en.txt'); assert.deepEqual(set, ['ranked:the\nof\n']);
  for (const [ok, body] of [[false, ''], [true, '<!doctype html>']]) {
    set.length = 0; const b = boot({'syl-rhymes': 'on'}, true, {globals: mk(ok, body)}); await tick(); await tick(); await tick(); await tick();
    assert.deepEqual(set, [], 'a missing file or an HTML error page is ignored'); assert.equal(b.nodes.rhymePanel.hidden, false);
  }
});
test('tools: wordfreq.js writes the ordered list, refuses bad input', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-')), out = path.join(dir, 'w.txt');
  const rows = Array.from({length: 1200}, (_, i) => ['w' + i, -1 - i / 1000]); rows[3][0] = 'W0'; rows.push(['w5', -9]);
  fs.writeFileSync(path.join(dir, 'in.json'), JSON.stringify(rows));
  const run = a => new Promise(resolve => execFile(process.execPath, [path.join(base, 'tools', 'wordfreq.js'), ...a], (error, stdout, stderr) => resolve({code: error ? error.code : 0, stdout, stderr})));
  const r = await run([path.join(dir, 'in.json'), '--out', out]); assert.equal(r.code, 0, r.stderr); assert.match(r.stdout, /1,199 words/);
  const lines = fs.readFileSync(out, 'utf8').split('\n').filter(l => l && l[0] !== '#'); assert.equal(lines[0], 'w0'); assert.equal(lines[3], 'w4', 'the lowercased duplicate W0 was dropped'); assert.equal(new Set(lines).size, lines.length);
  fs.writeFileSync(path.join(dir, 'bad.json'), JSON.stringify([['a', -5], ['b', -1]]));
  assert.notEqual((await run([path.join(dir, 'bad.json'), '--out', out])).code, 0);
  assert.notEqual((await run([path.join(dir, 'missing.json')])).code, 0);
});

// ---- Pre-compressed (.gz) data files, unpacked in the browser
const zlib2 = require('node:zlib');
const gzEnv = {DecompressionStream, Blob, Response};
const gzOf = text => zlib2.gzipSync(text, {level: 9});
test('gz twin: preferred when the browser can unpack it, hashed as the plain text, and the plain file is never requested', async () => {
  const plain = SyllableCounter.serializeCounts(await SyllableCounter.parse(synthDict()), ['t']);
  const {dict, calls} = loader({'data/cmudict.counts.txt.gz': {bytes: gzOf(plain), headers: {'content-length': String(gzOf(plain).length)}}, 'data/cmudict.counts.txt': plain}, {}, null, gzEnv);
  const seen = [], r = await dict.load((m, f, tick) => tick && seen.push(f));
  assert.equal(r.source, 'data/cmudict.counts.txt'); assert.ok(Object.keys(r.entries).length > 100000);
  assert.equal(r.sourceSHA256, sha256(plain), 'the hash is of the unpacked text, so cmudict.json stays valid');
  assert.equal(calls.some(c => c.url === 'data/cmudict.counts.txt'), false); assert.ok(seen.length && seen.at(-1) === 1, 'progress follows the compressed bytes');
});
test('gz twin: falls back to the plain file when it is absent, an HTML page, damaged, or the browser cannot unpack gzip', async () => {
  const plain = SyllableCounter.serializeCounts(await SyllableCounter.parse(synthDict()), ['t']);
  const bad = Buffer.concat([Buffer.from([0x1f, 0x8b]), Buffer.from('not really gzip')]);
  for (const [twin, env] of [[undefined, gzEnv], ['<!doctype html><title>x</title>', gzEnv], [{bytes: bad}, gzEnv], [{bytes: gzOf(plain)}, {}]]) {
    const {dict, calls} = loader({...(twin ? {'data/cmudict.counts.txt.gz': twin} : {}), 'data/cmudict.counts.txt': plain}, {}, null, env);
    const r = await dict.load(); assert.equal(r.source, 'data/cmudict.counts.txt'); assert.equal(r.sourceSHA256, sha256(plain));
    assert.equal(calls.some(c => c.url.endsWith('.gz')), Object.keys(env).length > 0, 'no .gz request when it cannot be unpacked');
  }
});
test('gz twin: a host that already decoded the .gz (Content-Encoding: gzip) still works', async () => {
  const plain = SyllableCounter.serializeCounts(await SyllableCounter.parse(synthDict()), ['t']);
  const {dict} = loader({'data/cmudict.counts.txt.gz': {bytes: Buffer.from(plain), headers: {'content-encoding': 'gzip', 'content-length': '1'}}}, {}, null, gzEnv);
  assert.ok(Object.keys((await dict.load()).entries).length > 100000);
});
test('gz twin: also used for the full dictionary (rhyme data) and the frequency list; fetchText is exported', async () => {
  const full = synthDict(), {dict, calls} = loader({'data/cmudict.dict.gz': {bytes: gzOf(full)}, 'data/cmudict.dict': 'x'}, {}, null, gzEnv);
  assert.equal(await dict.pronunciations(() => {}), full); assert.equal(calls.some(c => c.url === 'data/cmudict.dict'), false);
  const f = loader({'data/wordfreq-en.txt.gz': {bytes: gzOf('the\nof\n')}}, {}, null, gzEnv);
  assert.equal(await f.dict.fetchText('data/wordfreq-en.txt'), 'the\nof\n');
});
test('tools: every data file written also has a .gz twin that unpacks to the same bytes', async () => {
  const server = await toolServer({'/cmudict.dict': synthDict(), '/LICENSE': bundledLicense()}), out = fs.mkdtempSync(path.join(os.tmpdir(), 'cmu-'));
  try {
    const r = await runTool(['fetch', '--from', server.url, '--out', out, '--full']); assert.equal(r.code, 0, r.stderr);
    for (const name of ['cmudict.counts.txt', 'cmudict.dict']) {
      const plain = fs.readFileSync(path.join(out, name)), twin = fs.readFileSync(path.join(out, name + '.gz'));
      assert.deepEqual(zlib2.gunzipSync(twin), plain, name); assert.ok(twin.length < plain.length * 0.5, name + ' is much smaller');
    }
    const meta = JSON.parse(fs.readFileSync(path.join(out, 'cmudict.json'), 'utf8'));
    assert.equal(sha256(fs.readFileSync(path.join(out, 'cmudict.counts.txt'), 'utf8')), meta.sourceSHA256, 'the hash is of the plain text');
  } finally { await server.close(); }
  const shipped = ['data/cmudict.counts.txt', 'data/wordfreq-en.txt'];
  for (const name of shipped) assert.equal(zlib2.gunzipSync(fs.readFileSync(path.join(base, name + '.gz'))).toString('utf8'), read(name), name + '.gz matches its plain file');
});

test('Typewrencher name: title, heading, About, welcome dialog and spinner; no leftover old name', () => {
  const html = read('index.html');
  assert.match(html, /<title>Typewrencher™: A plain text editor for songwriters and poets\.<\/title>/);
  assert.match(html, /<h1 class="sr">Typewrencher™<\/h1>/);
  assert.match(html, /<summary>About Typewrencher™ <svg class="wh-icon"[^>]*aria-hidden="true"/);
  assert.doesNotMatch(html, /Syllable Counter/);
  const dlg = html.slice(html.indexOf('id="welcomeDlg"'));
  assert.doesNotMatch(dlg.slice(0, dlg.indexOf('</dialog>')), /M12 2a9 9 0/, 'the skull is gone from the loading dialog');
  assert.match(dlg, /<svg class="hammer"/);
});

test('Export Options: the group spans the full width on desktop (no narrow label column)', () => {
  const html = read('index.html'), css = read('css/styles.css');
  assert.match(html, /id="exportAcc"[\s\S]*?<div class="opt opt-solo">/);
  assert.match(css, /\.opt:not\(\.opt-solo\) \{\s*grid-template-columns: 5\.5rem/);
});
test('Include rich rhymes: off by default means strict (rich rhymes hidden); on passes strict false', async () => {
  const {b, calls} = rhymeApp({'syl-rhymes': 'on'}); await settle();
  assert.equal(calls.attach[0].strict, true); assert.equal(AppPreferences.defaults['syl-rhymes-include-rich'], 'off');
  const on = rhymeApp({'syl-rhymes': 'on', 'syl-rhymes-include-rich': 'on'}); await settle();
  assert.equal(on.calls.attach[0].strict, false); assert.equal(on.b.nodes.rhymeRich.checked, true);
});

test('erase confirmation is a solid bright red with white text; saving says Done on every path, never Saved, Shared or Exporting', () => {
  const css = read('css/styles.css'), js = read('js/app.js');
  assert.match(css, /\.clear\.armed \{ color: #fff; border-color: #e00000; background: #e00000;/);
  for (const old of ['Saved', 'Shared', 'Exporting']) assert.equal(js.includes('flash("' + old + '")'), false, old);
  assert.equal((js.match(/flash\("Done", "Done " \+ fileName\(\)\)/g) || []).length, 3, 'download, share sheet and native save');
});
test('Done: the download button shows Done, the status line says "Done <file>.txt", and the label returns to .txt', () => {
  const b = boot(), n = b.nodes; n.ed.value = 'cat'; n.ed.emit('input'); n.fname.value = 'My Poem';
  n.save.click(); b.flush(60);
  assert.equal(n.saveLabel.textContent, 'Done'); assert.equal(n.status.textContent, 'Done My Poem.txt');
  assert.equal(n.save.getAttribute('aria-label'), 'Done My Poem.txt');
  b.flush(2500); assert.equal(n.saveLabel.textContent, 'Export'); assert.equal(n.save.getAttribute('aria-label'), 'Export .txt');
  n.fname.value = ''; n.save.click(); b.flush(60); assert.equal(n.status.textContent, 'Done title.txt', 'the default name is reported too');
});
test('Done: the iPhone and iPad share sheet says Done too, and dismissing the sheet says nothing', async () => {
  const shared = [], make = share => boot({}, true, {globals: {
    navigator: {userAgent: 'iPhone', platform: 'iPhone', maxTouchPoints: 5, share, canShare: () => true},
    File: class {constructor(parts, name) { this.name = name; this.parts = parts; }}}});
  const ok = make(data => { shared.push(data.files[0].name); return Promise.resolve(); }), n = ok.nodes;
  n.ed.value = 'cat'; n.ed.emit('input'); n.fname.value = 'Song'; n.save.click(); await Promise.resolve(); await Promise.resolve(); ok.flush(60);
  assert.deepEqual(shared, ['Song.txt']); assert.equal(n.saveLabel.textContent, 'Done'); assert.equal(n.status.textContent, 'Done Song.txt');
  const abort = make(() => Promise.reject(Object.assign(new Error('x'), {name: 'AbortError'}))), m = abort.nodes;
  m.ed.value = 'cat'; m.ed.emit('input'); m.save.click(); await Promise.resolve(); await Promise.resolve(); abort.flush(60);
  assert.notEqual(m.saveLabel.textContent, 'Done'); assert.equal(m.status.textContent, '');
});
test('Done: a native save through the host says Done, and a failed one still says it could not save', async () => {
  const ok = bootHost(), n = ok.nodes; n.ed.value = 'cat'; n.ed.emit('input'); n.fname.value = 'A'; n.save.click();
  await new Promise(r => setImmediate(r)); ok.flush(60); assert.equal(n.saveLabel.textContent, 'Done'); assert.equal(n.status.textContent, 'Done A.txt');
  const bad = bootHost({}, {reply: m => m.type === 'export' ? Promise.reject(new Error('disk full')) : Promise.resolve()}), m = bad.nodes; m.ed.value = 'cat'; m.ed.emit('input'); m.save.click();
  await new Promise(r => setImmediate(r)); bad.flush(60); assert.equal(m.saveLabel.textContent, 'Couldn\u2019t save');
});

// ---- Count/line alignment: one whole-pixel line height, rows snapped to whole text lines
test('alignment: --lh is a whole number of pixels at every size, narrow and wide', () => {
  const style = fs => ({fontSize: fs});
  const narrow = boot({}, true, {globals: {getComputedStyle: () => style('16px')}}), root = narrow.document.documentElement;
  assert.equal(root.style['--lh'], '32px');
  narrow.nodes.sizeUp.click(); assert.equal(root.style['--lh'], '37px', '32 x 1.15 = 36.8 rounds to 37');
  const wide = boot({}, true, {globals: {getComputedStyle: () => style('16px'), matchMedia: q => ({matches: q.includes('800px'), addEventListener() {}})}});
  assert.equal(wide.document.documentElement.style['--lh'], '37px', '2.3rem = 36.8 rounds to 37');
  for (let i = 0; i < 3; i++) wide.nodes.sizeUp.click();
  assert.equal(wide.document.documentElement.style['--lh'], '55px', '36.8 x 1.5 = 55.2 rounds to 55');
  const big = boot({'syl-textsize': '6'}, true, {globals: {getComputedStyle: () => style('20px')}});
  assert.equal(big.document.documentElement.style['--lh'], String(Math.round(2 * 20 * 1.75)) + 'px', 'follows a larger root font size');
});
test('alignment: measured rows snap to whole text lines, so tiny differences cannot accumulate', () => {
  const b = boot({}, true, {globals: {getComputedStyle: () => ({fontSize: '16px', lineHeight: '31.6px', paddingLeft: '16px', paddingRight: '20px'})}});
  b.nodes.ed.value = 'one\ntwo'; b.nodes.ed.emit('input');
  assert.match(b.nodes.counts.html, /style="height:31\.6px"/, 'a 32px measurement on a 31.6px line is exactly one line');
  assert.doesNotMatch(b.nodes.counts.html, /height:32px/);
});
test('alignment: the hidden copy takes its wrapping from the text box; text is not auto-resized; rows are flex-aligned', () => {
  const css = read('css/styles.css'), js = read('js/app.js');
  assert.match(css, /html \{ -webkit-text-size-adjust: 100%; text-size-adjust: 100%;/);
  assert.match(css, /#ed, #measure, #hl \{ letter-spacing: normal; word-spacing: normal; word-break: normal;/);
  assert.match(css, /#counts div \{[^}]*display: flex;[^}]*align-items: flex-start;/);
  assert.match(css, /margin-top: calc\(\(var\(--lh\) - 1\.55rem\) \/ 2\)/);
  for (const k of ['fontFamily', 'letterSpacing', 'wordBreak', 'overflowWrap', 'tabSize']) assert.ok(js.includes('"' + k + '"'), k + ' is copied');
  for (const hook of ['orientationchange', 'visualViewport', 'document.fonts.ready', 'loadingdone']) assert.ok(js.includes(hook), hook + ' re-measures');
});

// ---- Icon, manifest and offline support
const pngSize = file => { const b = fs.readFileSync(path.join(base, file)); assert.equal(b.slice(1, 4).toString(), 'PNG', file); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
test('manifest and icons: installable name, standalone display, real icon files of the declared sizes', () => {
  const m = JSON.parse(read('manifest.webmanifest'), (k, v) => v);
  assert.equal(m.name, 'Typewrencher'); assert.equal(m.display, 'standalone'); assert.equal(m.start_url, './');
  for (const icon of m.icons) {
    assert.ok(fs.existsSync(path.join(base, icon.src)), icon.src);
    if (icon.type === 'image/png') assert.deepEqual(pngSize(icon.src), icon.sizes.split('x').map(Number), icon.src);
  }
  assert.ok(m.icons.some(i => i.purpose === 'maskable' && i.sizes === '512x512')); assert.ok(m.icons.some(i => i.sizes === '192x192'));
  assert.deepEqual(pngSize('icons/apple-touch-icon.png'), [180, 180]);
  const html = read('index.html');
  assert.match(html, /<link rel="manifest" href="manifest\.webmanifest">/); assert.match(html, /<link rel="apple-touch-icon" href="icons\/apple-touch-icon\.png">/);
  assert.match(html, /<link rel="icon" href="icons\/icon\.svg" type="image\/svg\+xml">/); assert.match(html, /<meta name="apple-mobile-web-app-title" content="Typewrencher">/);
  assert.match(html, /<meta name="theme-color" content="#020502">/);
});
test('offline: the app registers the service worker on https or localhost only, and the page works if it cannot', () => {
  assert.match(read('js/app.js'), /navigator\.serviceWorker\.register\('sw\.js'\)\.catch\(\(\) => \{\}\)/);
  assert.match(read('js/app.js'), /location\.protocol === 'https:' \|\| location\.hostname === 'localhost'/);
  const registered = []; const b = boot({}, true, {globals: {navigator: {serviceWorker: {register: u => { registered.push(u); return Promise.resolve(); }}}, location: {protocol: 'http:', hostname: 'example.com'}}});
  assert.deepEqual(registered, [], 'no registration on plain http');
  boot({}, true, {globals: {navigator: {}, location: {protocol: 'https:', hostname: 'example.com'}}}); // no serviceWorker support: no error
});
test('offline: sw.js lists every css/js reference, the manifest, icons and data; its version tracks the files', async () => {
  const sw = read('sw.js'), core = JSON.parse(/const CORE = (\[.*?\]);/.exec(sw)[1]), optional = JSON.parse(/const OPTIONAL = (\[.*?\]);/.exec(sw)[1]);
  for (const u of read('index.html').match(/(?:css|js)\/[^"]+\?v=[a-f0-9]{10}/g)) assert.ok(core.includes(u), u);
  for (const f of ['index.html', 'manifest.webmanifest', 'icons/apple-touch-icon.png']) assert.ok(core.includes(f), f);
  for (const f of ['data/cmudict.json', 'data/variable-words.txt', 'data/CMUdict-LICENSE.txt']) assert.ok(optional.includes(f), f);
  assert.ok(optional.some(f => /^data\/cmudict\.counts\.txt(\.gz)?$/.test(f))); assert.equal(optional.some(f => /cmudict\.dict/.test(f)), false, 'the 3.5 MB rhyme dictionary is saved only once Rhymes uses it');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swstamp-'));
  const copy = f => { fs.mkdirSync(path.dirname(path.join(dir, f)), {recursive: true}); fs.copyFileSync(path.join(base, f), path.join(dir, f)); };
  ['index.html', 'sw.js', 'manifest.webmanifest', 'tools/stamp.js', 'css/styles.css', ...fs.readdirSync(path.join(base, 'js')).map(f => 'js/' + f), ...fs.readdirSync(path.join(base, 'icons')).map(f => 'icons/' + f),
    'data/cmudict.json', 'data/cmudict.counts.txt.gz', 'data/variable-words.txt', 'data/CMUdict-LICENSE.txt'].forEach(copy);
  await runStamp(dir); // this folder holds fewer data files than the project, so its version differs until stamped
  assert.equal((await runStamp(dir, '--check')).code, 0);
  fs.appendFileSync(path.join(dir, 'data/variable-words.txt'), '\n# edit\n');
  const stale = await runStamp(dir, '--check'); assert.equal(stale.code, 1); assert.match(stale.stderr, /sw\.js is out of date/);
  const before = fs.readFileSync(path.join(dir, 'sw.js'), 'utf8'); assert.match((await runStamp(dir)).stdout, /Updated sw\.js/);
  assert.notEqual(fs.readFileSync(path.join(dir, 'sw.js'), 'utf8'), before); assert.equal((await runStamp(dir, '--check')).code, 0);
});
function swHarness({online = true, origin = 'https://x.test'} = {}) {
  const store = new Map(), caches = new Map(), listeners = {}, fetched = [];
  const makeCache = name => caches.get(name) || (caches.set(name, new Map()), caches.get(name));
  const cacheApi = {
    keys: async () => [...caches.keys()], delete: async k => caches.delete(k),
    open: async name => { const c = makeCache(name), keyOf = r => (typeof r === 'string' ? r : r.url); return {
      add: async r => { const res = await ctx.fetch(r); c.set(keyOf(r), res); }, put: async (r, res) => { c.set(keyOf(r), res); },
      match: async r => c.get(keyOf(r)), keys: async () => [...c.keys()] }; }
  };
  const state = {online};
  const ctx = {
    caches: cacheApi, console, setTimeout, clearTimeout, AbortController, URL,
    Request: class { constructor(url, init = {}) { this.url = new URL(url, 'https://x.test/').href; Object.assign(this, init); } },
    fetch: async (r) => { const url = typeof r === 'string' ? new URL(r, 'https://x.test/').href : r.url; fetched.push(url + (r.cache ? '#' + r.cache : '')); if (!state.online) throw new TypeError('offline'); return {status: 200, type: 'basic', url, body: 'net:' + url, clone() { return this; }}; },
    self: {registration: {scope: origin + '/'}, location: {origin}, addEventListener: (k, f) => { listeners[k] = f; }, skipWaiting: async () => {}, clients: {claim: async () => {}}}
  };
  vm.createContext(ctx); vm.runInContext(read('sw.js').replace('const VERSION', 'var VERSION'), ctx);
  const send = async (k, event) => { let p; listeners[k]({...event, waitUntil: x => { p = x; }, respondWith: x => { p = x; }}); return p ? await p : undefined; };
  const get = (url, extra = {}) => { const e = {request: {method: 'GET', url, headers: {has: () => false}, mode: 'cors', cache: 'default', ...extra}}; let hit = null; listeners.fetch({...e, respondWith: x => { hit = x; }}); return hit; };
  return {caches, fetched, state, send, get, listeners};
}
test('offline worker: installs the file list, serves saved copies offline, never touches other sites or range requests', async () => {
  const w = swHarness(); await w.send('install', {}); await w.send('activate', {});
  assert.ok(w.caches.size === 1 && [...w.caches.keys()][0].startsWith('typewrencher-')); assert.ok(w.fetched.every(u => /#reload$/.test(u)), 'install bypasses the HTTP cache');
  const css = [...w.caches.values()][0], cssKey = [...css.keys()].find(k => k.includes('css/styles.css'));
  w.state.online = false;
  assert.equal((await w.get(cssKey)).body, 'net:' + cssKey, 'a saved stylesheet is served with no network');
  assert.equal((await w.get('https://x.test/', {mode: 'navigate'})).body.includes('index.html'), true, 'a page visit offline gets the saved page');
  assert.equal(w.get('https://other.example/x.js'), null); assert.equal(w.get('https://x.test/a.txt', {headers: {has: h => h === 'range'}}), null);
  assert.equal(w.get('https://x.test/a.txt', {method: 'POST'}), null);
  await assert.rejects(w.get('https://x.test/never-saved.js'), /offline/);
});
test('offline worker: online page loads use the network first and refresh the saved copy; "reload" requests never fall back', async () => {
  const w = swHarness(); await w.send('install', {});
  const nav = await w.get('https://x.test/index.html', {mode: 'navigate'}); assert.equal(nav.body, 'net:https://x.test/index.html');
  const meta = await w.get('https://x.test/data/cmudict.json'); assert.equal(meta.body, 'net:https://x.test/data/cmudict.json');
  w.state.online = false; assert.equal((await w.get('https://x.test/data/cmudict.json')).body, 'net:https://x.test/data/cmudict.json', 'offline: the saved meta file');
  await assert.rejects(w.get('https://x.test/data/cmudict.counts.txt', {cache: 'reload'}), /offline/, 'Reload Dictionary offline fails honestly');
  w.state.online = true; const re = await w.get('https://x.test/data/cmudict.counts.txt.gz', {cache: 'reload'}); assert.equal(re.body, 'net:https://x.test/data/cmudict.counts.txt.gz');
  w.state.online = false; assert.equal((await w.get('https://x.test/data/cmudict.counts.txt.gz')).body, 'net:https://x.test/data/cmudict.counts.txt.gz', 'a reloaded copy is saved');
});
test('offline worker: a new version deletes old saved copies', async () => {
  const w = swHarness(); w.caches.set('typewrencher-old', new Map()); w.caches.set('wordhammer-abc', new Map()); w.caches.set('other-app', new Map());
  await w.send('install', {}); await w.send('activate', {});
  assert.equal(w.caches.has('typewrencher-old'), false); assert.equal(w.caches.has('wordhammer-abc'), false, 'caches saved under the earlier name are cleaned up'); assert.equal(w.caches.has('other-app'), true, 'only this app’s caches');
});

test('retro_term and retro_amber are monochrome like B&W: one ink on one background, no tints, in light and dark', () => {
  for (const tone of ['terminal', 'amber', 'hc-yellow']) {
    for (const sel of [`:root[data-tone="${tone}"]`, `:root[data-tone="${tone}"][data-theme="dark"]`]) {
      const p = palette(sel), css = read('css/styles.css');
      const block = new RegExp(sel.replace(/[[\]"=]/g, m => '\\' + m) + ' \\{([^}]*)\\}').exec(css)[1];
      const val = name => new RegExp('--' + name + ':\\s*(#[0-9a-f]{6})').exec(block)[1];
      for (const name of ['muted', 'rule', 'count', 'focus', 'edge']) assert.equal(val(name), val('ink'), tone + ' ' + name + ' is the ink');
      for (const name of ['sheet', 'count-bg']) assert.equal(val(name), val('bg'), tone + ' ' + name + ' is the background');
      assert.ok(ratio(p.ink, p.bg) >= 7, sel + ' contrast ' + ratio(p.ink, p.bg).toFixed(1));
    }
  }
  const css = read('css/styles.css');
  assert.match(css, /:root\[data-tone="terminal"\] \.tone-grid button:not\(\[data-tone-choice="terminal"\]\) \.dot,\s*:root\[data-tone="amber"\] \.tone-grid button:not\(\[data-tone-choice="amber"\]\) \.dot,\s*:root\[data-tone="hc-yellow"\] \.tone-grid button:not\(\[data-tone-choice="hc-yellow"\]\) \.dot,\s*:root\[data-tone="eink"\] \.tone-grid button:not\(\[data-tone-choice="eink"\]\) \.dot \{ background: transparent; border: 2px solid var\(--ink\); \}/, 'each retro tone shows only its own swatch colour: the other retro swatch is a hollow ring');
  assert.match(css, /:root:is\(\[data-tone="terminal"\], \[data-tone="amber"\], \[data-tone="hc-yellow"\], \[data-tone="eink"\]\) #clearBtn\.armed \{ background: var\(--bg\); color: var\(--ink\); border: 3px double var\(--ink\); \}/, 'the red confirmation is inverted, not red, here');
});

test('licensing: CC0 for our code and word list; CMUdict and wordfreq keep their own notices', () => {
  const lic = read('LICENSE');
  assert.match(lic, /CC0 1\.0 Universal/); assert.match(lic, /Statement of Purpose/); assert.match(lic, /Public License Fallback/);
  assert.match(lic, /THIRD-PARTY MATERIAL IS NOT COVERED/); assert.match(lic, /Carnegie Mellon University/); assert.match(lic, /CC BY-SA 4\.0/);
  const NOTICE = 'Dedicated to the public domain under CC0 1.0 (see LICENSE).';
  for (const f of ['index.html', 'css/styles.css', 'sw.js', 'serve.js', 'tests/app.test.js', 'tools/cmudict.js', 'tools/stamp.js', 'tools/wordfreq.js', 'data/variable-words.txt',
    ...['app', 'startup', 'syllables', 'dialogs', 'dictionary', 'editor', 'preferences', 'rhymes', 'rhymes-ui', 'mirror'].map(n => 'js/' + n + '.js')]) assert.ok(read(f).slice(0, 900).includes(NOTICE), f + ' carries the CC0 notice');
  // Third-party files are never relabelled as CC0 and keep their notices.
  assert.equal(read('js/license.js').includes('CC0'), false); assert.match(read('js/license.js'), /Carnegie Mellon University/);
  assert.equal(read('data/wordfreq-en.txt').slice(0, 800).includes('CC0'), false);
  assert.match(read('data/wordfreq-en.txt').slice(0, 800), /Attribution-ShareAlike 4\.0/); assert.match(read('data/wordfreq-en.txt').slice(0, 800), /Changed: log-frequencies removed/);
  assert.equal(read('data/cmudict.counts.txt').slice(0, 800).includes('CC0'), false); assert.match(read('data/cmudict.counts.txt').slice(0, 800), /Carnegie Mellon University/);
  assert.match(read('data/CMUdict-LICENSE.txt'), /Carnegie Mellon University/); assert.match(read('licenses/CMUdict-LICENSE.txt'), /Carnegie Mellon University/);
  const html = read('index.html'); assert.match(html, /id="advancedLicense"/); assert.match(html, /wordfreq<\/a>[\s\S]{0,300}CC BY-SA 4\.0/);
  const third = read('THIRD_PARTY_NOTICES.md'); assert.match(third, /## CMUdict/); assert.match(third, /## wordfreq/); assert.match(third, /CC0 1\.0/);
  for (const f of ['js/app.js', 'js/rhymes.js', 'js/rhymes-ui.js', 'README.md', 'index.html']) assert.equal(/Syllable Counter/.test(read(f)), false, f + ' has no stale name');
});

test('rhyme panel: the checked word is marked in the mirror layer and the collapsed label names it', () => {
  const N = miniDom(), hl = new N('div'), titles = [];
  const h = panelHarness('the Night ends', 6, undefined, {mirrorEl: hl, onTitle: t => titles.push(t)});
  const mark = hl.all(n => n.tag === 'mark')[0];
  assert.ok(mark, 'a mark is drawn'); assert.equal(mark.textContent, 'Night'); assert.equal(hl.textContent.replace('\u200b', ''), 'the Night ends', 'the mirror holds the same text');
  const t = titles[titles.length - 1]; assert.equal(t.word, 'night'); assert.equal(t.count, 7); assert.match(t.detail, /1 syllable/);
  h.panel.setHighlight(false); assert.equal(hl.textContent, '', 'cleared when the panel closes or Rhymes is off');
  h.panel.setHighlight(true); assert.equal(hl.all(n => n.tag === 'mark')[0].textContent, 'Night');
  h.ta.value = 'the Night ends'; h.ta.setSelectionRange(1, 1); h.panel.refresh(); assert.equal(hl.all(n => n.tag === 'mark')[0].textContent, 'the', 'follows the caret to another word');
  h.ta.setSelectionRange(3, 3); h.ta.value = 'a  b'; h.ta.setSelectionRange(2, 2); h.panel.refresh();
  assert.equal(hl.all(n => n.tag === 'mark').length, 0, 'no mark between words'); assert.equal(titles[titles.length - 1], null);
  h.panel.destroy(); assert.equal(hl.textContent, '');
});
test('rhymes panel layout: collapsed one-line label, capped height, headerless list, highlight mirror CSS', () => {
  const css = read('css/styles.css'), html = read('index.html'), js = read('js/app.js');
  assert.match(html, /<span id="rhymeLabel">Rhymes<\/span>/); assert.match(html, /<\/textarea>\s*<div id="hl" aria-hidden="true"><\/div>/, 'the mirror follows the text box so it paints over it');
  assert.match(css, /\.rhyme-panel \{\s*max-height: 9rem;/); assert.equal(/\.rhyme-title/.test(css), false);
  assert.match(css, /#ed, #hl \{ grid-area: 1 \/ 2; \}/); assert.match(css, /#hl \{[^}]*pointer-events: none;[^}]*color: transparent;/);
  assert.match(css, /#ed\.wrap ~ #hl \{ white-space: pre-wrap;/);
  const hcMark = /:root:is\(\[data-tone="hc-bw"\], \[data-tone="terminal"\], \[data-tone="amber"\], \[data-tone="hc-yellow"\], \[data-tone="eink"\]\) #hl mark \{([^}]*)\}/.exec(css);
  assert.ok(hcMark, 'one rule marks the word in every monochrome tone, e-ink included');
  assert.match(hcMark[1], /linear-gradient\(var\(--ink\), var\(--ink\)\) 0 100% \/ 100% 3px no-repeat/, 'a thick underline');
  assert.match(hcMark[1], /0 100% \/ 3px 8px no-repeat[^;]*100% 100% \/ 3px 8px no-repeat/s, 'with upturned ends');
  assert.match(hcMark[1], /padding: 0; margin: 0;/, 'no width, so the text stays aligned'); assert.doesNotMatch(hcMark[1], /background-color|color-mix/, 'ink only, no fill or gray');
  assert.doesNotMatch(css, /\[data-tone="eink"\] #hl mark/, 'e-ink uses the same mark; it has no box-shadow to rely on');
  assert.doesNotMatch(css, /#hl mark \.bc/, 'the cursor keeps its own solid look inside a marked word');
  assert.match(css, /#hl mark \{ background: color-mix\(in srgb, var\(--count\) 18%/, 'tint in the colour tones');
  assert.match(js, /function rhymesShown\(\) \{ return rhymesEnabled\.checked && rhymeToggle\.getAttribute\('aria-expanded'\) === 'true'; \}/);
  assert.match(js, /rhymeLabel\.textContent = info \?/); assert.match(js, /rhymeCtl\.refresh\(\); \/\/ the rhymed-word mark follows the new text/);
});

test('keyboard layout: html.kb is set from the visual viewport, and CSS turns Rhymes into one row of chips', () => {
  const listeners = {}, vv = {height: 800, offsetTop: 0, scale: 1, addEventListener(k, f) { (listeners[k] ??= []).push(f); }};
  const run = (h, extra = {}) => { Object.assign(vv, {height: h, offsetTop: 0, scale: 1}, extra); (listeners.resize || []).forEach(f => f()); };
  const coarse = {matches: true, addEventListener() {}};
  const b = boot({}, false, {globals: {visualViewport: vv, innerHeight: 800, matchMedia: q => /coarse/.test(q) ? coarse : {matches: false, addEventListener() {}}}});
  const root = b.document.documentElement;
  assert.equal(root.classList.contains('kb'), false, 'normal height: no compact layout');
  run(380, {offsetTop: 12}); assert.equal(root.classList.contains('kb'), true); assert.equal(root.style['--vvh'], '380px'); assert.equal(root.style['--vvt'], '12px');
  assert.equal(root.classList.contains('kb-tall'), false, '380px visible: one row of chips'); run(430); assert.equal(root.classList.contains('kb-tall'), true, '430px visible: room for two rows'); run(419); assert.equal(root.classList.contains('kb-tall'), false);
  run(800); assert.equal(root.classList.contains('kb'), false); assert.equal(root.classList.contains('kb-tall'), false); assert.equal(root.style['--vvh'], undefined, 'variables are removed again');
  run(700); assert.equal(root.classList.contains('kb'), false, '100px covered (browser toolbar): not a keyboard');
  run(660); assert.equal(root.classList.contains('kb'), true, 'layout viewport 800 with 660 visible: 140px covered counts as a keyboard');
  run(300, {scale: 2}); assert.equal(root.classList.contains('kb'), false, 'a pinch-zoomed page is not a keyboard');
  const css = read('css/styles.css'), js = read('js/app.js');
  assert.match(css, /html\.kb \.app \{ position: fixed; left: 0; right: 0; top: var\(--vvt, 0px\);[^}]*height: var\(--vvh, 100%\)/);
  assert.match(css, /html\.kb \.sheet \{ min-height: calc\(var\(--lh\) \* 3 \+ var\(--pad\) \* 2\); \}/);
  assert.match(css, /html\.kb \.rhyme-panel:not\(\[hidden\]\) \{[^}]*flex-wrap: nowrap;[^}]*overflow-x: auto;/, 'one row of chips that scrolls sideways');
  assert.match(css, /html\.kb\.kb-tall \.rhyme-panel:not\(\[hidden\]\) \{ flex-wrap: wrap;[^}]*max-height: 4\.7rem;/, 'two rows when there is room');
  assert.match(css, /html\.kb \.rhyme-dock \{[^}]*flex-direction: column;[^}]*border: 1px solid var\(--edge\);/, 'one bordered card: header line, then chips');
  assert.match(css, /html\.kb \.rhyme-hint, html\.kb \.rhyme-more \{ display: none; \}/); assert.match(css, /html\.kb \.rhyme-group:first-child \.rhyme-group-label \{ display: none; \}/);
  assert.match(read('index.html'), /<div class="rhyme-head">[\s\S]*<span id="rhymeGroup" class="rhyme-group-now" aria-hidden="true"><\/span>/, 'decorative group label beside the toggle');
  assert.match(js, /root\.classList\.toggle\('kb-tall', on && vv\.height >= 420\)/);
  assert.match(js, /vv\.height < 520 \|\| covered > 120/);
});
test('README: Safari save wording and offline dictionary download are explained', () => {
  const r = read('README.md');
  assert.equal(/Safari cannot save back/.test(r), false); assert.match(r, /Ask for each download/);
  assert.match(r, /Go online and open the app once so the syllable\s+dictionary downloads/); assert.match(r, /turn them on while online before going offline/);
});

test('High contrast (yellow) tone: black on yellow in light, yellow on black in dark, one ink on one background, valid preference', () => {
  assert.equal(AppPreferences.create({getItem: () => 'hc-yellow'}).get('syl-tone'), 'hc-yellow');
  const b = boot({'syl-tone': 'hc-yellow'}); assert.equal(b.document.documentElement.getAttribute('data-tone'), 'hc-yellow');
  const l = palette(':root[data-tone="hc-yellow"]'), d = palette(':root[data-tone="hc-yellow"][data-theme="dark"]');
  assert.deepEqual([l.ink, l.bg], ['#000000', '#ffe600']); assert.deepEqual([d.ink, d.bg], ['#ffe600', '#000000']);
  assert.ok(ratio(l.ink, l.bg) >= 15, 'light contrast ' + ratio(l.ink, l.bg).toFixed(1)); assert.ok(ratio(d.ink, d.bg) >= 15);
  const css = read('css/styles.css'); assert.match(css, /@media \(prefers-color-scheme: dark\) \{\s*:root\[data-tone="hc-yellow"\]:not\(\[data-theme="light"\]\)/, 'System theme follows the OS');
});
test('e-ink tone: paper grey with soft ink, outlined badges, no transitions or animation, valid preference', () => {
  assert.equal(AppPreferences.create({getItem: () => 'eink'}).get('syl-tone'), 'eink');
  const b = boot({'syl-tone': 'eink'}); assert.equal(b.document.documentElement.getAttribute('data-tone'), 'eink');
  for (const sel of [':root[data-tone="eink"]', ':root[data-tone="eink"][data-theme="dark"]']) {
    const p = palette(sel);
    assert.ok(ratio(p.ink, p.sheet) >= 7 && ratio(p.ink, p.bg) >= 7, sel + ' ink contrast ' + ratio(p.ink, p.sheet).toFixed(1));
    assert.ok(ratio(p.muted, p.bg) >= 4.5, sel + ' muted text contrast ' + ratio(p.muted, p.bg).toFixed(1));
    assert.ok(ratio(p.edge, p.bg) >= 3, sel + ' control border contrast ' + ratio(p.edge, p.bg).toFixed(1));
    assert.ok(ratio(p.focus, p.bg) >= 3, sel + ' focus ring contrast');
  }
  const css = read('css/styles.css');
  assert.match(css, /:root\[data-tone="eink"\] \*, :root\[data-tone="eink"\] \*::before, :root\[data-tone="eink"\] \*::after \{ transition: none !important; animation: none !important; box-shadow: none !important; \}/);
  assert.ok(css.lastIndexOf(':root[data-tone="eink"] #counts b { background: transparent;') > css.lastIndexOf('#counts b, .seg button'), 'outlined badges come after the inverted-solid rule');
});

test('block cursor: drawn only in the mirror, on the caret character, never over a selection; blinks unless reduced motion', () => {
  const N = miniDom(), hl = new N('div');
  global.document = {createElement: x => new N(x), createTextNode: x => Object.assign(new N('#text'), {_text: String(x)}), addEventListener() {}, removeEventListener() {}, activeElement: null};
  const ta = Object.assign(new N('textarea'), {value: 'ab\ncd', selectionStart: 1, selectionEnd: 1, scrollTop: 0, scrollLeft: 0});
  const m = AppMirror.create({textarea: ta, el: hl, document: global.document});
  const cells = () => hl.all(n => (n.className || '').split(' ').includes('bc'));
  m.setCaret(true); assert.equal(cells().length, 0, 'not focused: no cursor'); document.activeElement = ta;
  m.refresh(); assert.equal(cells()[0].textContent, 'b'); assert.equal(hl.textContent.replace('\u200b', ''), 'ab\ncd', 'text is unchanged');
  ta.selectionStart = 0; ta.selectionEnd = 2; m.refresh(); assert.equal(cells().length, 0, 'a selection hides it');
  ta.selectionStart = ta.selectionEnd = 2; m.refresh(); assert.match(cells()[0].className, /eol/, 'end of a line gets a block');
  ta.selectionStart = ta.selectionEnd = 5; m.refresh(); assert.match(cells()[0].className, /eol/, 'end of text too');
  m.setCaret(false); assert.equal(cells().length, 0); assert.equal(hl.textContent, '');
  const css = read('css/styles.css');
  assert.match(css, /#hl \.bc \{[^}]*animation: bc-blink/); assert.match(css, /prefers-reduced-motion: reduce\) \{ #hl \.bc \{ animation: none; \}/);
  assert.match(css, /:root\[data-tone="terminal"\] #ed \{ caret-color: transparent;/);
  assert.doesNotMatch(css, /:root\[data-tone="(?:grey|cool|warm|hc-bw|hc-yellow|eink)"\] #ed \{ caret-color: transparent/);
  assert.match(read('js/app.js'), /mirror\.setCaret\(t === "terminal" \|\| t === "amber"\)/);
});

test('bracketed notes: boxed in the mirror (matched pairs on one line, as the counter reads them), with mark and cursor still inside', () => {
  assert.deepEqual(AppMirror.noteRanges('[Chorus]\nla [x2] la\n[stray\nok] [a [b] c]'), [[0, 8], [12, 16], [34, 37]], 'matched pairs on one line only; nested ones box the inner pair');
  assert.deepEqual(AppMirror.noteRanges('no notes'), []);
  const N = miniDom(), hl = new N('div');
  global.document = {createElement: x => new N(x), createTextNode: x => Object.assign(new N('#text'), {_text: String(x)}), addEventListener() {}, removeEventListener() {}, activeElement: null};
  const ta = Object.assign(new N('textarea'), {value: '[Verse] la rough [x2]\nend', selectionStart: 0, selectionEnd: 0, scrollTop: 0, scrollLeft: 0});
  const m = AppMirror.create({textarea: ta, el: hl, document: global.document});
  const notes = () => hl.all(n => (n.className || '') === 'bnote');
  assert.equal(notes().length, 0, 'off until switched on'); assert.equal(hl.textContent, '');
  m.setNotes(true); assert.deepEqual(notes().map(n => n.textContent), ['[Verse]', '[x2]']); assert.equal(hl.textContent.replace('\u200b', ''), ta.value, 'text is unchanged');
  m.setMark({start: 8, end: 13}); assert.equal(hl.all(n => n.tagName === 'MARK' || n.nodeName === 'MARK' || n.tag === 'mark').length, 1, 'the rhyme mark still shows between notes');
  m.setMark({start: 1, end: 6}); assert.equal(notes()[0].textContent, '[Verse]', 'a mark inside a note stays inside its box');
  m.setMark(null); document.activeElement = ta; m.setCaret(true); ta.selectionStart = ta.selectionEnd = 3; m.refresh();
  assert.equal(notes()[0].all(n => (n.className || '').split(' ').includes('bc')).length, 1, 'the cursor cell is drawn inside the box');
  m.setCaret(false); m.setNotes(false); assert.equal(hl.textContent, '');
  const css = read('css/styles.css'), html = read('index.html'), app = read('js/app.js');
  assert.match(css, /\n\.bnote \{ border-radius: 5px; padding: 0 3px; margin: 0 -3px; background: rgba\(128, 128, 128, 0\.22\); \}/);
  assert.match(css, /\n  \.bnote \{ background: color-mix\(in srgb, var\(--ink\) 22%, transparent\); \}/);
  assert.match(css, /\[data-tone="eink"\]\) \.bnote \{[^}]*padding: 0; margin: 0; border-radius: 0;[^}]*linear-gradient\(var\(--ink\), var\(--ink\)\) right top \/ 2px 100% no-repeat;/s, 'monochrome tones: a gradient box, no fill, no shadow');
  assert.match(html, /Anything in <span class="bnote">\[square brackets\]<\/span>[^]*<span class="bnote">\[Verse 1\]<\/span>[^]*<span class="bnote">\[Chorus\]<\/span>/, 'the About examples use the same box');
  assert.match(css, /html\[data-perf="on"\] #hl \.bnote \{ visibility: visible; \}/, 'notes keep their box in Performance view');
  assert.match(html, /id="notesToggle" type="checkbox" role="switch" checked aria-describedby="notesHint"/); assert.match(html, /<span>Mark \[bracketed\] notes<\/span>/);
  assert.match(app, /setNotes\(load\("syl-notes"\) !== "off"\)/); assert.equal(AppPreferences.defaults['syl-notes'], 'on');
});
test('bracketed notes switch: on by default, remembered, announced, and reset with the other settings', () => {
  const b = bootWeb(), n = b.nodes;
  assert.equal(n.notesToggle.checked, true);
  n.notesToggle.checked = false; n.notesToggle.emit('change'); b.flush(60); assert.equal(b.saved['syl-notes'], 'off'); assert.equal(n.status.textContent, 'Bracketed notes are not marked.');
  n.notesToggle.checked = true; n.notesToggle.emit('change'); assert.equal(b.saved['syl-notes'], 'on');
  const again = bootWeb({'syl-notes': 'off'}); assert.equal(again.nodes.notesToggle.checked, false, 'a saved choice comes back');
  again.nodes.resetPrefs.click(); assert.equal(again.nodes.notesToggle.checked, true); assert.equal(again.saved['syl-notes'], 'on');
});
test('content security policy: strict, matches what the app really loads, no inline scripts', () => {
  const html = read('index.html');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  const dir = n => new RegExp('(?:^|; )' + n + ' ([^;]+)').exec(csp)?.[1];
  assert.equal(dir('default-src'), "'none'"); assert.equal(dir('script-src'), "'self'"); assert.equal(dir('object-src'), "'none'");
  assert.equal(dir('base-uri'), "'none'"); assert.equal(dir('form-action'), "'none'"); assert.equal(dir('worker-src'), "'self'"); assert.equal(dir('manifest-src'), "'self'");
  assert.equal(/unsafe-eval|script-src[^;]*unsafe-inline/.test(csp), false);
  assert.match(dir('connect-src'), /^'self' https:\/\/api\.github\.com https:\/\/raw\.githubusercontent\.com$/, 'only the optional CMUdict refresh reaches out');
  for (const m of html.matchAll(/<script\b([^>]*)>/g)) assert.match(m[1], /\bsrc="[^":]+"/, 'every script is an external same-origin file');
  assert.equal(/\son[a-z]+="/i.test(html), false, 'no inline event handlers'); assert.equal(/<style/i.test(html), false); assert.equal(/javascript:/i.test(html), false);
  assert.equal(/<(?:script|link|img)[^>]+(?:src|href)="https?:\/\//.test(html), false, 'no third-party scripts, styles or images');
  assert.equal(/(?:eval|new Function)\(/.test(['js/app.js', 'js/mirror.js', 'js/rhymes-ui.js', 'js/dictionary.js', 'sw.js'].map(read).join('\n')), false);
  const hosts = new Set(); for (const f of ['js/app.js', 'js/dictionary.js', 'js/rhymes.js', 'js/rhymes-ui.js', 'sw.js']) for (const m of read(f).matchAll(/https?:\/\/([a-z.]+)/g)) hosts.add(m[1]);
  assert.deepEqual([...hosts].sort(), ['api.github.com', 'raw.githubusercontent.com'], 'every host the code contacts is allowed by the policy');
});

test('per-line cache: repeated lines are not recounted, results stay correct, and a dictionary change invalidates', () => {
  const c = SyllableCounter.create();
  const a = c.line('the poem zzxq'); assert.equal(c.line('the poem zzxq'), a, 'same object served from the cache');
  assert.equal(a.words, 3); assert.equal(a.estimated >= 1, true);
  const before = c.line('poem').n; c.setDictionary({poem: [2, 3]}, null);
  const after = c.line('poem'); assert.equal(after.variable, 1); assert.equal(after.estimated, 0); assert.notEqual(after, c.line('poem ') , 'different text, different entry');
  assert.equal(after.n, 2); assert.equal(typeof before, 'number');
  for (let i = 0; i < 25000; i++) c.line('w' + i); assert.equal(c.line('poem').n, 2, 'still right after the cache is trimmed');
  const app = read('js/app.js'); assert.match(app, /heightCache/); assert.match(app, /sig !== heightSig/);
});

test('rhymes dock: one card with a flat full-width header, unchanged on-screen-keyboard layout', () => {
  const css = read('css/styles.css');
  assert.match(css, /html:not\(\.kb\) \.rhyme-dock \{[^}]*border: 1px solid var\(--edge\);[^}]*overflow: hidden;/);
  assert.match(css, /html:not\(\.kb\) \.rhyme-toggle \{[^}]*width: 100%;[^}]*border: 0;[^}]*background: transparent;[^}]*box-shadow: none;/);
  assert.match(css, /html:not\(\.kb\) \.rhyme-panel \{ border: 0; border-top: 1px solid var\(--rule\);/);
  assert.match(read('index.html'), /<span id="rhymeLabel">Rhymes<\/span>/, 'the label with the word and count is kept');
});

test('first run: Settings opens once with About expanded; never again, never for returning visitors, never when storage is unwritable', () => {
  const saved = {}, b = boot(saved, true, {firstRun: true}), n = b.nodes;
  assert.equal(n.morePanel.getAttribute('open'), ''); assert.equal(n.aboutAcc.getAttribute('open'), ''); assert.equal(n.displayAcc.getAttribute('open'), null, 'Display collapses so About is in view');
  assert.equal(n.moreBtn.getAttribute('aria-expanded'), 'true'); assert.equal(saved['syl-welcomed'], '1', 'flag saved as soon as it opens');
  n.moreClose.click(); assert.equal(n.moreBtn.getAttribute('aria-expanded'), 'false');
  const again = boot(saved, true, {firstRun: true}).nodes; assert.equal(again.morePanel.getAttribute('open'), null, 'second visit: closed'); assert.equal(again.displayAcc.getAttribute('open'), ''); assert.equal(again.aboutAcc.getAttribute('open'), null);
  const returning = {'syl-tone': 'warm'}, r = boot(returning, true, {firstRun: true}).nodes;
  assert.equal(r.morePanel.getAttribute('open'), null, 'saved preferences: not a first run'); assert.equal(returning['syl-welcomed'], '1', 'flagged so a later reset cannot trigger it');
  boot(saved, true).nodes.resetPrefs.click(); assert.equal(saved['syl-welcomed'], '1', 'Reset to defaults leaves the flag alone');
  assert.equal(boot({}, true, {firstRun: true}).nodes.morePanel.getAttribute('open'), '');
  assert.equal(boot({}, true, {firstRun: true, readOnlyStorage: true}).nodes.morePanel.getAttribute('open'), null, 'unwritable storage: no auto-open');
});

// ---- Native host bridge (js/host.js): inert in a browser, active only inside the Mac app's web view
function bootHost(saved = {}, opts = {}) {
  const messages = [], listeners = {};
  const handler = {postMessage(m) { messages.push(m); return opts.reply ? opts.reply(m) : Promise.resolve(); }};
  const win = {addEventListener(type, f) { (listeners[type] ??= []).push(f); }, webkit: {messageHandlers: {typewrencher: handler}}};
  const b = boot(saved, true, {...opts, globals: {...(opts.globals || {}), window: win}});
  return Object.assign(b, {messages, win, listeners, host: () => win.TypewrencherHost, types: () => messages.map(m => m.type)});
}
test('in a browser the host bridge is off: Open and Save stay visible and no global is added', () => {
  const b = boot();
  assert.equal(b.nodes.savebox.hidden, false);
  assert.equal(b.nodes.clearBtn.movedBefore, undefined, 'in a browser Open stays beside the name field');
  assert.equal(AppHost.create({addEventListener() {}}, {}), null);
  assert.equal(AppHost.create({webkit: {messageHandlers: {}}}, {}), null);
  assert.equal(AppHost.create({webkit: {messageHandlers: {typewrencher: {}}}}, {}), null, 'a handler without postMessage is not a host');
});
test('inside the Mac app the page keeps Open, the filename and .txt export, announces itself and exposes TypewrencherHost', () => {
  const b = bootHost();
  assert.equal(b.nodes.savebox.hidden, false);
  assert.notEqual(b.nodes.openBtn.hidden, true);
  assert.equal(b.nodes.openBtn.getAttribute('aria-label'), 'Open a document');
  assert.deepEqual(b.nodes.clearBtn.movedBefore, [b.nodes.openBtn], 'in the app Open moves in front of New: files drawer, Open, +, name, Export, Settings');
  assert.equal(b.nodes.clearBtn.getAttribute('aria-label'), 'New document');
  assert.deepEqual(JSON.parse(JSON.stringify(b.messages)), [{type: 'ready', protocol: 1}]); // the page runs in its own realm
  assert.equal(b.host().protocol, 1);
  for (const fn of ['setDocument', 'getText', 'exportText', 'setFiles', 'notify', 'exportNow']) assert.equal(typeof b.host()[fn], 'function', fn);
});
test('host: edits are sent once, about 300 ms after typing stops, with the newest text', () => {
  const b = bootHost(), n = b.nodes;
  n.ed.value = 'c'; n.ed.emit('input'); n.ed.value = 'cat'; n.ed.emit('input');
  assert.deepEqual(b.types(), ['ready'], 'nothing is sent while typing');
  b.flush(300);
  assert.deepEqual(b.messages.slice(1), [{type: 'textChanged', text: 'cat'}]);
  b.flush(300); assert.equal(b.messages.length, 2, 'the same edit is not sent twice');
});
test('host: leaving the editor or hiding the page sends unsent text at once', () => {
  const b = bootHost(), n = b.nodes;
  n.ed.value = 'dog'; n.ed.emit('input'); n.ed.emit('blur');
  assert.deepEqual(b.messages.at(-1), {type: 'textChanged', text: 'dog'});
  n.ed.value = 'dog food'; n.ed.emit('input'); for (const f of b.listeners.pagehide) f();
  assert.deepEqual(b.messages.at(-1), {type: 'textChanged', text: 'dog food'});
});
test('host: setDocument shows the text and name, recounts, and does not echo the text back', () => {
  const b = bootHost(), n = b.nodes;
  b.host().setDocument({text: 'cat sat\r\nthe mat\r\n', name: 'Morning Fog.txt'});
  assert.equal(n.ed.value, 'cat sat\nthe mat\n', 'line endings are normalised like Open');
  assert.equal(n.fname.value, 'Morning Fog');
  assert.equal(n.sLines.textContent, '2'); assert.equal(n.sWords.textContent, '4');
  b.flush(); assert.deepEqual(b.types(), ['ready'], 'nothing is sent back to the native side');
  assert.equal(b.host().getText(), 'cat sat\nthe mat\n');
});
test('host: setDocument replaces text that was typed but not yet sent', () => {
  const b = bootHost(), n = b.nodes;
  n.ed.value = 'typed'; n.ed.emit('input');
  b.host().setDocument({text: 'from disk', name: 'A'});
  b.flush(); assert.deepEqual(b.types(), ['ready']);
  assert.equal(n.ed.value, 'from disk');
});
test('host: setDocument keeps a clamped selection and tolerates missing fields', () => {
  const b = bootHost(), n = b.nodes; let range = null;
  n.ed.selectionStart = 10; n.ed.selectionEnd = 12; n.ed.setSelectionRange = (a, c) => { range = [a, c]; };
  b.host().setDocument({text: 'short', name: 'A'});
  assert.deepEqual(range, [5, 5]);
  b.host().setDocument({}); assert.equal(n.ed.value, ''); assert.equal(n.fname.value, '');
  b.host().setDocument(); assert.equal(n.ed.value, '');
});
test('host: exportText gives the text the native File > Export saves, with counts and totals when on', () => {
  const b = bootHost({'syl-counts': 'on', 'syl-totals': 'on'});
  b.host().setDocument({text: 'cat', name: 'Poem.txt'});
  assert.equal(b.host().exportText(), 'Typewrencher Export: Poem\nLines: 1 | Words: 1 | Syllables: 1\n\ncat  (1)');
  assert.equal(bootHost().host().exportText(), '', 'plain by default');
});
test('host: the skull is a New document button: one press sends unsent text, then new, and erases nothing', () => {
  const b = bootHost(), n = b.nodes; n.ed.value = 'a poem'; n.ed.emit('input');
  assert.equal(n.clearBtn.getAttribute('aria-label'), 'New document');
  n.clearBtn.click();
  assert.deepEqual(JSON.parse(JSON.stringify(b.messages.slice(1))), [{type: 'textChanged', text: 'a poem'}, {type: 'new'}], 'one press, newest text first'); // the page runs in its own realm
  assert.equal(n.ed.value, 'a poem'); assert.equal(n.clearBtn.classList.contains('armed'), false);
  b.flush(3000); assert.equal(b.messages.length, 3); assert.equal(n.clearBtn.getAttribute('aria-label'), 'New document');
  assert.equal(b.types().includes('close'), false, 'the page no longer sends close');
});
test('host: New works on an empty document too', () => {
  const b = bootHost(), n = b.nodes;
  assert.equal(n.clearBtn.getAttribute('aria-disabled'), 'false');
  n.clearBtn.click(); assert.deepEqual(b.types(), ['ready', 'new']);
});
test('browser: the skull still erases, with its confirmation, and the .txt button keeps its label', () => {
  const b = boot(), n = b.nodes; n.ed.value = 'a poem'; n.ed.emit('input'); n.fname.value = 'Poem';
  assert.equal(n.clearBtn.getAttribute('aria-label'), 'Erase text and filename');
  assert.match(read('index.html'), /<span id="saveLabel">Export<\/span><span class="save-ext" aria-hidden="true">\.txt<\/span>/); assert.equal(n.saveLabel.textContent, '', 'the page leaves the written label alone');
  assert.equal(n.save.getAttribute('aria-label'), 'Export .txt, not exported yet');
  n.clearBtn.click(); assert.equal(n.clearBtn.classList.contains('armed'), true, 'first press asks'); assert.equal(n.ed.value, 'a poem');
  n.clearBtn.click(); assert.equal(n.ed.value, ''); assert.equal(n.fname.value, '');
});
test('host: the .txt button is Export a copy, still posts export, and exportNow does the same with its Done label', async () => {
  const b = bootHost(), n = b.nodes;
  assert.equal(n.saveLabel.textContent, 'Export'); assert.equal(n.save.getAttribute('aria-label'), 'Export a copy as .txt');
  n.ed.value = 'cat'; n.ed.emit('input'); n.fname.value = 'Cat';
  b.host().exportNow();
  assert.deepEqual(JSON.parse(JSON.stringify(b.messages.at(-1))), {type: 'export', filename: 'Cat.txt', data: 'cat'});
  await new Promise(r => setImmediate(r)); assert.equal(n.saveLabel.textContent, 'Done'); assert.equal(n.status.textContent, '');
  b.flush(60); assert.equal(n.status.textContent, 'Done Cat.txt');
  b.flush(2500); assert.equal(n.saveLabel.textContent, 'Export', 'back to Export, not .txt'); assert.equal(n.save.getAttribute('aria-label'), 'Export a copy as .txt');
});
test('host: the name field asks to rename on Return, on leaving it and after a pause, and never because of setDocument', () => {
  const b = bootHost(), n = b.nodes, renames = () => JSON.parse(JSON.stringify(b.messages.filter(m => m.type === 'rename')));
  b.host().setDocument({text: 'x', name: 'Morning Fog.txt'}); b.flush(); n.fname.emit('blur');
  assert.deepEqual(renames(), [], 'showing a name is not a rename');
  n.fname.value = 'Evening'; n.fname.emit('input'); assert.deepEqual(renames(), [], 'not while typing');
  b.flush(1000); assert.deepEqual(renames(), [{type: 'rename', name: 'Evening'}], 'a second after typing stops');
  n.fname.emit('blur'); assert.equal(renames().length, 1, 'unchanged since the last rename: nothing more');
  n.fname.value = 'Night'; n.fname.emit('input'); let prevented = false;
  n.fname.emit('keydown', {key: 'Enter', preventDefault() { prevented = true; }});
  assert.equal(prevented, true); assert.deepEqual(renames().at(-1), {type: 'rename', name: 'Night'}, 'Return commits');
  assert.equal(b.types().includes('export'), false, 'Return does not export in the app');
  b.flush(1000); assert.equal(renames().length, 2, 'the pending pause timer was cancelled');
  b.host().setDocument({text: 'x', name: 'Night'}); n.fname.emit('blur'); assert.equal(renames().length, 2);
});
test('browser: Return in the name field still exports', () => {
  const b = boot(), n = b.nodes; n.ed.value = 'cat'; n.ed.emit('input'); n.fname.value = 'Cat';
  n.fname.emit('keydown', {key: 'Enter', preventDefault() {}});
  assert.equal(b.download, 'cat');
});
test('host: notify shows the message on the notice line and announces it; a browser has no notice', () => {
  const b = bootHost(), n = b.nodes;
  assert.equal(n.hostNote.hidden !== false, true, 'hidden until there is a message');
  b.host().notify('A file named My poem already exists.');
  assert.equal(n.hostNote.hidden, false); assert.equal(n.hostNoteText.textContent, 'A file named My poem already exists.');
  b.flush(60); assert.equal(n.status.textContent, 'A file named My poem already exists.', 'screen readers hear it');
  b.flush(12000); assert.equal(n.hostNote.hidden, true);
  const w = boot(); assert.equal(w.nodes.hostNote.hidden !== false, true); assert.ok(Object.hasOwn(w.nodes.hostNote.attrs, 'hidden'));
});
test('notice banner: at the top before the header, info icon on the left, dismiss button, hidden in Performance view; dismissing clears it and its timer', () => {
  const html = read('index.html'), css = read('css/styles.css');
  assert.ok(html.indexOf('id="hostNote"') < html.indexOf('<header>') && html.indexOf('id="hostNote"') < html.indexOf('<footer>'), 'above the header, not in the footer');
  assert.match(html, /id="hostNote"[^>]*hidden>\s*<svg[^>]*aria-hidden="true"[^>]*>.*?<\/svg>\s*<p id="hostNoteText"><\/p>\s*<button id="hostNoteClose"[^>]*aria-label="Dismiss message"/s, 'icon, text, then the dismiss button');
  assert.match(css, /html\[data-perf="on"\] #hostNote/, 'Performance view hides it');
  const b = bootHost(), n = b.nodes; b.host().notify('A file named My poem already exists.');
  assert.equal(n.hostNote.hidden, false);
  n.hostNoteClose.click(); assert.equal(n.hostNote.hidden, true); assert.equal(n.hostNoteText.textContent, '');
  b.host().notify('Again'); n.hostNoteClose.click(); b.host().notify('Third');
  assert.equal(n.hostNote.hidden, false, 'the next message shows after a dismissal'); assert.equal(n.hostNoteText.textContent, 'Third');
  b.flush(12000); assert.equal(n.hostNote.hidden, true, 'and times out on its own');
  b.host().notify('Sticky', {sticky: true}); n.hostNoteClose.click(); assert.equal(n.hostNote.hidden, true, 'sticky notices can be dismissed too');
});
test('host: a sticky notice stays past 12 s until replaced or cleared; a plain one still times out', () => {
  const b = bootHost(), n = b.nodes;
  b.host().notify('Typewrencher couldn’t save Poem: no permission.', {sticky: true});
  b.flush(12000); b.flush(); assert.equal(n.hostNote.hidden, false, 'still showing after every timer'); assert.match(n.hostNoteText.textContent, /couldn.t save Poem/);
  b.host().notify(''); assert.equal(n.hostNote.hidden, true); assert.equal(n.hostNoteText.textContent, '', 'an empty message clears it');
  b.host().notify('Sticky again', {sticky: true}); b.host().notify('A plain message');
  assert.equal(n.hostNoteText.textContent, 'A plain message', 'a new message replaces a sticky one');
  b.flush(12000); assert.equal(n.hostNote.hidden, true, 'and times out like any plain message');
});
test('name field label: Export as in a browser, Name in the Mac app; the placeholder stays', () => {
  assert.match(read('index.html'), /<span id="fnameText" class="fname-text">Export as<\/span>/);
  assert.equal(boot().nodes.fnameText.textContent, '', 'a browser leaves the written Export as alone');
  const h = bootHost().nodes; assert.equal(h.fnameText.textContent, 'Name'); assert.equal(h.fname.getAttribute('placeholder'), 'filename');
});
test('host: the Open button asks the native side for its Open panel instead of the file picker', () => {
  const b = bootHost(), n = b.nodes; let picked = 0; n.openFile.click = () => picked++;
  n.openBtn.click();
  assert.deepEqual(b.types(), ['ready', 'open']); assert.equal(picked, 0);
});
// ---- Files drawer (Mac app only)
const plain = v => JSON.parse(JSON.stringify(v)); // the page runs in its own realm
const fileButtons = n => n.filesList.children.map(li => li.children[0]);
test('icons: Open and .txt show arrows on the website and a folder and a diskette in the Mac app', () => {
  const html = read('index.html');
  for (const id of ['openBtn', 'save']) {
    const btn = html.match(new RegExp('<button id="' + id + '"[\\s\\S]*?</button>'))[0];
    assert.equal((btn.match(/<svg class="icon-web"/g) || []).length, 1, id); assert.equal((btn.match(/<svg class="icon-app"/g) || []).length, 1, id);
  }
  assert.match(read('css/styles.css'), /html:not\(\[data-host="mac"\]\) \.icon-app, html\[data-host="mac"\] \.icon-web \{ display: none !important; \}/);
  assert.equal(boot().document.documentElement.getAttribute('data-host'), null, 'a browser');
  assert.equal(bootHost().document.documentElement.getAttribute('data-host'), 'mac');
});
test('About: the skull sentence describes the plus button inside the Mac app, and erase in a browser', () => {
  assert.equal(boot().nodes.aboutSkull.textContent, '', 'the browser keeps the sentence written in index.html');
  assert.equal(bootHost().nodes.aboutSkull.textContent, 'The plus button starts a new document. Your text is saved to its file as you type.');
});
test('files drawer: a narrow row floats the drawer over the text instead of squeezing it', () => {
  const css = read('css/styles.css');
  assert.match(css, /\.work \{[^}]*container: work \/ inline-size;/);
  assert.match(css, /@container work \(max-width: 44rem\) \{\s*\.files-panel \{ position: absolute;[^}]*inset: 0; width: auto;/, 'on a narrow row the drawer fills it');
  assert.match(css, /@container work \(max-width: 44rem\) \{[^@]*\.files-head \.files-close \{ display: inline-flex; \}/, 'and shows its close button');
  assert.ok(css.indexOf('.files-head .files-close { display: none;') > 0 && css.indexOf('.files-head .files-close { display: none;') < css.indexOf('@container work (max-width: 44rem)'), 'which is hidden when the drawer sits beside the text, declared before the narrow rule so that rule wins');
  assert.match(css, /@media \(hover: none\) \{\s*\.file-trash \{ opacity: 1; min-width: var\(--hit\);/, 'on a touch screen the trash button is always shown, full size');
});
test('files drawer: a browser never shows the button or the drawer', () => {
  const n = boot().nodes;
  for (const id of ['filesBtn', 'filesPanel']) { assert.ok(Object.hasOwn(n[id].attrs, 'hidden'), id); assert.notEqual(n[id].hidden, false, id); }
});
test('files drawer: the button opens and closes it, remembers that, and tells the native side', () => {
  const store = {}, b = bootHost(store), n = b.nodes;
  assert.equal(n.filesBtn.hidden, false); assert.equal(n.filesBtn.getAttribute('aria-pressed'), 'false');
  n.filesBtn.click();
  assert.equal(n.filesPanel.hidden, false); assert.equal(n.filesBtn.getAttribute('aria-pressed'), 'true'); assert.equal(store['syl-files'], 'on');
  n.filesBtn.click();
  assert.equal(n.filesPanel.hidden, true); assert.equal(store['syl-files'], 'off');
  assert.deepEqual(plain(b.messages.slice(1)), [{type: 'files', open: true}, {type: 'files', open: false}]);
});
test('files drawer: a remembered open drawer opens after ready, and Reset to defaults closes it', () => {
  const b = bootHost({'syl-files': 'on'}), n = b.nodes;
  assert.deepEqual(plain(b.messages), [{type: 'ready', protocol: 1}, {type: 'files', open: true}]);
  assert.equal(n.filesPanel.hidden, false);
  n.resetPrefs.click();
  assert.equal(n.filesPanel.hidden, true); assert.deepEqual(plain(b.messages.at(-1)), {type: 'files', open: false});
});
test('files drawer: in the iPhone and iPad app it is a sheet as wide as Settings that slides in from the left over a dimmed page', () => {
  const css = read('css/styles.css');
  assert.match(css, /html\[data-files="sheet"\] \.files-panel \{\s*position: fixed; z-index: 5; inset: 0 auto 0 0; width: min\(var\(--drawer-w\), calc\(100vw - 2\.5rem\)\); height: 100vh; height: 100dvh;/, 'full height, as wide as Settings, leaving 2.5rem of the page on a phone');
  assert.match(css, /html\[data-files="sheet"\] \.files-panel \{[^}]*padding: env\(safe-area-inset-top, 0px\) 0 env\(safe-area-inset-bottom, 0px\) env\(safe-area-inset-left, 0px\);/, 'inside the safe areas');
  assert.match(css, /\.files-scrim \{ position: fixed; z-index: 4; inset: 0; background: rgba\(0, 0, 0, \.2\); \}/, 'under the panel, over the page, dimmed like the Settings backdrop');
  assert.match(css, /html\[data-files="sheet"\] \.files-head \.files-close \{ display: inline-flex; \}/, 'with its close button, since it is outside the @container rule');
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*html\[data-files="sheet"\] \.files-panel \{ transition: transform \.22s ease; \}\s*@starting-style \{\s*html\[data-files="sheet"\] \.files-panel \{ transform: translateX\(-100%\); \}/, 'sliding in from the left');
  const mac = bootHost(), app = bootHost();
  mac.host().setFiles({access: 'granted', folder: 'F', current: 'a.txt', files: [{name: 'a.txt', modified: 1}]});
  assert.equal(mac.document.documentElement.getAttribute('data-files'), null, 'the Mac app keeps its docked drawer');
  assert.ok(!mac.document.body.children.includes(mac.nodes.filesPanel));
  app.host().setFiles({access: 'granted', folder: 'F', current: 'a.txt', files: [{name: 'a.txt', modified: 1}], chooseFolder: true});
  assert.equal(app.document.documentElement.getAttribute('data-files'), 'sheet');
  assert.ok(app.document.body.children.includes(app.nodes.filesPanel), 'moved out of .work, which would confine a fixed panel to the text row');
  app.host().setFiles({access: 'granted', folder: 'G', current: 'a.txt', files: [], chooseFolder: true});
  assert.equal(app.document.body.children.filter(c => c === app.nodes.filesPanel).length, 1, 'moved once');
});
test('files drawer: the dimmed backdrop shows only while the sheet is open, and a tap on it closes the sheet', () => {
  const list = {access: 'granted', folder: 'F', current: 'a.txt', files: [], chooseFolder: true};
  const scrimOf = b => b.document.body.children.filter(c => c.className === 'files-scrim');
  const mac = bootHost(); mac.nodes.filesBtn.click(); mac.host().setFiles({access: 'granted', folder: 'F', files: []});
  assert.equal(scrimOf(mac).length, 0, 'the Mac app has no backdrop');
  const b = bootHost(), n = b.nodes;
  b.host().setFiles(list);
  assert.equal(scrimOf(b).length, 1); assert.equal(scrimOf(b)[0].hidden, true, 'hidden while the drawer is closed');
  n.filesBtn.click();
  assert.equal(n.filesPanel.hidden, false); assert.equal(scrimOf(b)[0].hidden, false, 'shown with the open drawer');
  b.host().setFiles(list); assert.equal(scrimOf(b).length, 1, 'made once');
  scrimOf(b)[0].click();
  assert.equal(n.filesPanel.hidden, true); assert.equal(scrimOf(b)[0].hidden, true);
  assert.deepEqual(plain(b.messages.at(-1)), {type: 'files', open: false});
  const opened = bootHost(); opened.nodes.filesBtn.click(); opened.host().setFiles(list);
  assert.equal(scrimOf(opened)[0].hidden, false, 'a drawer already open when the page learns it is the sheet gets its backdrop');
});
test('files drawer: the sheet does not stay open from the remembered setting at launch, but one the person opened does', () => {
  const list = {access: 'granted', folder: 'F', current: 'a.txt', files: [], chooseFolder: true};
  const restored = bootHost({'syl-files': 'on'});
  assert.equal(restored.nodes.filesPanel.hidden, false);
  restored.host().setFiles(list);
  assert.equal(restored.nodes.filesPanel.hidden, true, 'it would cover the text');
  assert.deepEqual(plain(restored.messages.at(-1)), {type: 'files', open: false});
  const opened = bootHost();
  opened.nodes.filesBtn.click(); opened.host().setFiles(list);
  assert.equal(opened.nodes.filesPanel.hidden, false, 'the person asked for it');
  const reopened = bootHost({'syl-files': 'on'});
  reopened.nodes.filesBtn.click(); reopened.nodes.filesBtn.click(); reopened.host().setFiles(list);
  assert.equal(reopened.nodes.filesPanel.hidden, false, 'a tap after launch counts, even if it only closed and reopened it');
});
test('files drawer: setFiles lists the folder, marks the open file and dates each one', () => {
  const b = bootHost(), n = b.nodes, now = Date.now();
  b.host().setFiles({access: 'granted', folder: 'Word Hammer', path: '~/Documents/Word Hammer', current: 'Creeps.txt',
    files: [{name: 'Creeps.txt', modified: now}, {name: 'Tin Roof.txt', modified: now - 86400000}, {name: 'Old.txt', modified: Date.UTC(2020, 5, 15)}]});
  assert.equal(n.filesFolder.textContent, 'Word Hammer'); assert.equal(n.filesCount.textContent, '3 files');
  assert.equal(n.filesPath.textContent, '~/Documents/Word Hammer'); assert.equal(n.filesNote.hidden, true); assert.equal(n.filesGrant.hidden, true);
  const btns = fileButtons(n);
  assert.deepEqual(btns.map(x => x.children[0].textContent), ['Creeps', 'Tin Roof', 'Old'], 'names without .txt');
  assert.deepEqual(btns.map(x => x.getAttribute('aria-current')), ['true', null, null]);
  assert.equal(btns[1].children[1].textContent, 'Yesterday');
  assert.match(btns[2].children[1].textContent, /2020/, 'an older year is shown');
  b.host().setFiles({access: 'granted', folder: 'A', current: 'a.txt', files: [{name: 'a.txt', modified: now}]});
  assert.equal(n.filesCount.textContent, '1 file'); assert.equal(fileButtons(n).length, 1, 'a new list replaces the old one');
});
test('files drawer: choosing another file sends unsent text, then asks to switch to it; the open file does nothing', () => {
  const b = bootHost(), n = b.nodes;
  b.host().setFiles({access: 'granted', folder: 'F', current: 'a.txt', files: [{name: 'a.txt', modified: 1}, {name: 'b.txt', modified: 1}]});
  n.ed.value = 'fresh'; n.ed.emit('input');
  fileButtons(n)[0].click(); assert.deepEqual(b.types(), ['ready'], 'the open file');
  fileButtons(n)[1].click();
  assert.deepEqual(plain(b.messages.slice(1)), [{type: 'textChanged', text: 'fresh'}, {type: 'openFile', name: 'b.txt'}]);
});
const fullDrawer = {getComputedStyle: () => ({position: 'absolute', fontSize: '16px', lineHeight: '30px', paddingLeft: '16px', paddingRight: '16px'})};
const twoFiles = {access: 'granted', folder: 'F', current: 'a.txt', files: [{name: 'a.txt', modified: 1}, {name: 'b.txt', modified: 1}]};
test('files drawer, narrow row: opening it covers the text (out of the Tab order) and moves focus to Close; closing restores both', () => {
  const store = {}, b = bootHost(store, {globals: fullDrawer}), n = b.nodes;
  assert.equal(n.sheet.getAttribute('inert'), null);
  n.filesBtn.click();
  assert.equal(n.filesPanel.hidden, false); assert.equal(n.sheet.getAttribute('inert'), '', 'the text behind the drawer is inert');
  assert.equal(b.document.activeElement, n.filesClose, 'focus moves into the drawer');
  n.filesClose.emit('click', {detail: 1});
  assert.equal(n.filesPanel.hidden, true); assert.equal(n.sheet.getAttribute('inert'), null); assert.equal(store['syl-files'], 'off', 'Close is the Files button toggled');
  assert.equal(b.document.activeElement, n.ed, 'a finger or mouse puts the caret back in the text');
});
test('files drawer, narrow row: Escape closes it and focus goes back to the Files button', () => {
  const b = bootHost({}, {globals: fullDrawer}), n = b.nodes; let prevented = false;
  n.filesBtn.click();
  n.filesPanel.emit('keydown', {key: 'Escape', preventDefault() { prevented = true; }});
  assert.equal(n.filesPanel.hidden, true); assert.ok(prevented); assert.equal(b.document.activeElement, n.filesBtn);
});
test('files drawer, narrow row: choosing a file asks to switch and closes the drawer without changing the remembered choice; the open file just closes it', () => {
  const store = {'syl-files': 'on'}, b = bootHost(store, {globals: fullDrawer}), n = b.nodes;
  assert.notEqual(n.filesPanel.hidden, false, 'a remembered open drawer stays closed at launch, because it would cover the text');
  assert.equal(store['syl-files'], 'on');
  n.filesBtn.click(); n.filesBtn.click(); assert.equal(store['syl-files'], 'off', 'the Files button remembers as before'); n.filesBtn.click(); assert.equal(store['syl-files'], 'on');
  b.host().setFiles(twoFiles);
  fileButtons(n)[1].click();
  assert.equal(n.filesPanel.hidden, true); assert.equal(n.sheet.getAttribute('inert'), null);
  assert.deepEqual(plain(b.messages.slice(-2)), [{type: 'openFile', name: 'b.txt'}, {type: 'files', open: false}], 'the switch is asked for first, then the drawer closes'); assert.equal(store['syl-files'], 'on', 'picking a file leaves the remembered choice alone');
  n.filesBtn.click(); const before = b.messages.length;
  fileButtons(n)[0].emit('click', {detail: 0});
  assert.equal(n.filesPanel.hidden, true, 'the open file closes the drawer'); assert.equal(b.messages.slice(before).some(m => m.type === 'openFile'), false);
  assert.equal(b.document.activeElement, n.filesBtn, 'a keyboard user lands back on the Files button');
});
test('files drawer, wide row: picking a file leaves the drawer open, the text stays usable and the remembered drawer opens at launch', () => {
  const b = bootHost({'syl-files': 'on'}), n = b.nodes;
  assert.equal(n.filesPanel.hidden, false); b.host().setFiles(twoFiles);
  fileButtons(n)[1].click(); assert.equal(n.filesPanel.hidden, false); assert.equal(n.sheet.getAttribute('inert'), null);
});
test('files drawer: without folder access it offers to ask; an untitled document says to save first', () => {
  const b = bootHost(), n = b.nodes;
  b.host().setFiles({access: 'needed', folder: 'Word Hammer', path: '~/Documents/Word Hammer', current: 'Creeps.txt'});
  assert.equal(n.filesNote.hidden, false); assert.match(n.filesNote.textContent, /permission/); assert.equal(n.filesGrant.hidden, false);
  assert.equal(fileButtons(n).length, 0); assert.equal(n.filesCount.textContent, '');
  n.filesGrant.click(); assert.deepEqual(b.types().at(-1), 'grantFolder');
  b.host().setFiles({access: 'none'});
  assert.equal(n.filesFolder.textContent, 'Files'); assert.match(n.filesNote.textContent, /Save this document/); assert.equal(n.filesGrant.hidden, true);
});
// ---- Trash (Mac app only; no Undo: the sandbox cannot move files back out of the Trash)
const trashList = (b, current = 'a.txt') => b.host().setFiles({access: 'granted', folder: 'F', current, files: [{name: 'a.txt', modified: 1}, {name: 'My Poem.txt', modified: 1}]});
const trashBtn = (n, i) => n.filesList.children[i].children[1];
test('trash: every row has its own Tab stop with the accessible name "Move <name> to the Trash", after the file button', () => {
  const b = bootHost(), n = b.nodes; trashList(b);
  assert.equal(n.filesList.children.length, 2);
  for (const li of n.filesList.children) { assert.equal(li.children.length, 2); assert.equal(li.children[1].tag, 'button'); assert.equal(li.children[1].className, 'file-trash'); assert.equal(li.children[1].getAttribute('tabindex'), null, 'a natural Tab stop'); }
  assert.equal(trashBtn(n, 0).getAttribute('aria-label'), 'Move a to the Trash');
  assert.equal(trashBtn(n, 1).getAttribute('aria-label'), 'Move My Poem to the Trash');
  assert.equal(n.filesList.children[1].children[0].children[0].textContent, 'My Poem', 'the file button is still first');
});
test('trash: the first click arms "Delete?" for 4 seconds and sends nothing; then it reverts', () => {
  const b = bootHost(), n = b.nodes; trashList(b);
  trashBtn(n, 1).click();
  const li = n.filesList.children[1];
  assert.equal(b.types().includes('trash'), false);
  assert.ok(li.classList.contains('armed')); assert.equal(trashBtn(n, 1).children[0].textContent, 'Delete?');
  assert.match(trashBtn(n, 1).getAttribute('aria-label'), /^Delete\? .*My Poem.*Trash/);
  assert.ok(b.timers.some(t => t.ms === 4000 && !t.done), 'a 4 second timer');
  b.flush(4000);
  assert.equal(li.classList.contains('armed'), false); assert.equal(trashBtn(n, 1).children[0].textContent, '');
  assert.equal(trashBtn(n, 1).getAttribute('aria-label'), 'Move My Poem to the Trash'); assert.equal(b.types().includes('trash'), false);
});
test('trash: arming another row disarms the first; a refreshed list keeps the armed row armed, a list without it disarms', () => {
  const b = bootHost(), n = b.nodes; trashList(b);
  trashBtn(n, 0).click(); trashBtn(n, 1).click();
  assert.equal(n.filesList.children[0].classList.contains('armed'), false); assert.ok(n.filesList.children[1].classList.contains('armed'));
  trashList(b); assert.ok(n.filesList.children[1].classList.contains('armed'), 'still armed after setFiles');
  b.host().setFiles({access: 'granted', folder: 'F', current: 'a.txt', files: [{name: 'a.txt', modified: 1}]});
  trashList(b); assert.equal(n.filesList.children[1].classList.contains('armed'), false, 'it left the list, so it was disarmed');
});
test('trash: the second click flushes text and sends { type: trash, name }; the bar says it cannot be undone here, announces it and times out after 12 seconds', async () => {
  const b = bootHost({}, {reply: m => m.type === 'trash' ? Promise.resolve({ok: true}) : Promise.resolve()}), n = b.nodes; trashList(b);
  assert.ok(Object.hasOwn(n.trashBar.attrs, 'hidden')); assert.notEqual(n.trashBar.hidden, false, 'hidden until a file is trashed');
  n.ed.value = 'fresh'; n.ed.emit('input');
  trashBtn(n, 1).click(); trashBtn(n, 1).click();
  assert.deepEqual(plain(b.messages.slice(1)), [{type: 'textChanged', text: 'fresh'}, {type: 'trash', name: 'My Poem.txt'}]);
  await settle();
  const said = 'Moved \u201cMy Poem\u201d to the Trash. This can\u2019t be undone here; to get it back, open the Trash in Finder.';
  assert.equal(n.trashBar.hidden, false); assert.equal(n.trashMsg.textContent, said);
  assert.equal(n.trashUndo, undefined, 'there is no Undo button');
  b.flush(60); assert.equal(n.status.textContent, said, 'the status line announces it');
  assert.equal(n.filesList.children[1].classList.contains('armed'), false);
  b.flush(12000); assert.equal(n.trashBar.hidden, true);
});
test('trash: the page never sends untrash, and Dismiss closes the bar', async () => {
  const b = bootHost({}, {reply: m => m.type === 'trash' ? Promise.resolve({ok: true}) : Promise.resolve({ok: true})}), n = b.nodes; trashList(b);
  trashBtn(n, 1).click(); trashBtn(n, 1).click(); await settle();
  assert.equal(b.types().includes('untrash'), false);
  n.trashDismiss.click(); assert.equal(n.trashBar.hidden, true);
  assert.equal(/id="trashUndo"/.test(read('index.html')), false);
});
test('trash: a refusal from the native side shows its reason inline', async () => {
  const b = bootHost({}, {reply: m => m.type === 'trash' ? Promise.reject(new Error('no permission')) : Promise.resolve()}), n = b.nodes; trashList(b);
  trashBtn(n, 0).click(); trashBtn(n, 0).click(); await settle();
  assert.equal(n.trashBar.hidden, false); assert.equal(n.trashMsg.textContent, 'Couldn\u2019t move \u201ca\u201d to the Trash: no permission.');
});
test('trash: markup (a bar at the top of the drawer, labelled buttons), styles, and browsers are unchanged', () => {
  const html = read('index.html'), css = read('css/styles.css');
  assert.ok(html.indexOf('id="filesPanel"') < html.indexOf('id="trashBar"') && html.indexOf('id="trashBar"') < html.indexOf('id="filesFolder"'), 'the bar sits at the top of the drawer, so the text area does not move');
  assert.match(html, /<div id="trashBar" class="strip-bar trash-bar" role="group" aria-label="Moved to the Trash" hidden>/);
  assert.match(css, /\.files-list li:has\(:focus-visible\) \.file-trash \{ opacity: 1; \}/, 'keyboard focus shows the trash button');
  assert.match(css, /@media \(hover: hover\) \{\s*\.files-list li:hover \.file-trash \{ opacity: 1; \}/, 'hover shows it only where a pointer can hover');
  assert.match(css, /\.files-list li\.armed \.file \{ padding-right:/, 'an armed row shortens the name');
  assert.match(css, /\.file-trash:focus-visible \{ outline:/);
  const w = boot(); // a browser: no files drawer, no bridge, no trash
  assert.notEqual(w.nodes.trashBar.hidden, false); assert.equal(w.document.documentElement.getAttribute('data-host'), null);
  assert.equal(w.nodes.filesList.children.length, 0);
});
test('trash: the protocol is documented in host.js and handled in Swift', () => {
  const header = read('js/host.js'), swift = read('mac/Typewrencher/EditorSession.swift');
  assert.match(header, /\{ type: 'trash', name \}/); assert.doesNotMatch(header, /untrash/); assert.doesNotMatch(swift, /untrash|undoId/);
  assert.match(swift, /case "trash":/); assert.match(swift, /trashItem\(at: target, resultingItemURL: nil\)/);
});
test('host: dropping a file does not replace the document; the native side opens files', () => {
  const b = bootHost(), n = b.nodes; let prevented = false;
  n.ed.value = 'keep me'; n.ed.emit('input');
  n.ed.emit('drop', {dataTransfer: {files: [{name: 'x.txt', size: 3, arrayBuffer: () => Promise.resolve(new ArrayBuffer(3))}]}, preventDefault() { prevented = true; }});
  assert.equal(prevented, true); assert.equal(n.ed.value, 'keep me');
});
test('host: the download hook asks the native side to save and maps a cancel to code declined', async () => {
  const b = bootHost(); b.nodes.ed.value = 'cat'; b.nodes.ed.emit('input'); b.nodes.save.click();
  assert.deepEqual(b.messages.at(-1), {type: 'export', filename: 'title.txt', data: 'cat'});
  const make = reply => AppHost.create({webkit: {messageHandlers: {typewrencher: {postMessage: () => reply}}}}, {setTimeout, clearTimeout});
  await make(Promise.resolve()).downloads.save({filename: 'a.txt', data: 'x'});
  await assert.rejects(make(Promise.reject(new Error('User declined'))).downloads.save({filename: 'a.txt', data: 'x'}), {code: 'declined'});
  await assert.rejects(make(Promise.reject(new Error('disk full'))).downloads.save({filename: 'a.txt', data: 'x'}), {code: 'failed'});
});
test('host: a handler that throws never breaks the page', () => {
  const host = AppHost.create({webkit: {messageHandlers: {typewrencher: {postMessage() { throw new Error('gone'); }}}}}, {setTimeout, clearTimeout});
  assert.doesNotThrow(() => { host.post({type: 'ready'}); host.textChanged('x'); host.flush(); });
});
test('host: the offline worker is not registered inside the Mac app', () => {
  const src = read('js/app.js'); assert.match(src, /if \(!host && typeof navigator/);
});
test('host.js is in the page and its stamp is current', () => {
  assert.match(read('index.html'), /<script defer src="js\/host\.js\?v=[a-f0-9]{10}"><\/script>/);
  assert.ok(read('index.html').indexOf('js/host.js') < read('index.html').indexOf('js/app.js'), 'host.js loads before app.js');
});

// ---- Version line in About: release number (set at build time) and build id (changes with every code change)
const { execFileSync } = require('node:child_process');
const siteBuild = (dir, ...args) => execFileSync(process.execPath, [path.join(base, 'tools', 'build-site.js'), dir, ...args], {encoding: 'utf8'});
test('About ends with the version line: "Version dev" in the repo, with the build id from version.js', () => {
  const n = boot().nodes, line = n.versionLine.textContent;
  assert.match(line, /^Version dev \u00b7 build [a-f0-9]{10}$/);
  assert.equal(line, 'Version ' + AppVersion.release + ' \u00b7 build ' + AppVersion.build);
  const html = read('index.html'), about = html.slice(html.indexOf('id="aboutAcc"'), html.indexOf('</details>', html.indexOf('id="aboutAcc"')));
  assert.ok(about.indexOf('id="versionLine"') > about.indexOf('TYPEWRENCHER'), 'the version is the last line of About');
  assert.ok(about.trimEnd().endsWith('</p>\n      </div>') || about.indexOf('id="versionLine"') > about.lastIndexOf('<strong>'), 'nothing follows it but the closing tags');
});
test('the build id in version.js is the offline cache version in sw.js, and version.js loads before app.js', () => {
  const sw = /const VERSION = '([a-f0-9]{10})'/.exec(read('sw.js'))[1];
  assert.equal(AppVersion.build, sw);
  assert.match(read('js/version.js'), /build: "[a-f0-9]{10}"/);
  const html = read('index.html'); assert.ok(html.indexOf('js/version.js') > 0 && html.indexOf('js/version.js') < html.indexOf('js/app.js'));
});
test('editing a site file changes the build id; editing only version.js does not', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-id-'));
  execFileSync(process.execPath, [path.join(base, 'tools', 'build-site.js'), dir]);
  const id = () => /build: "([a-f0-9]+)"/.exec(fs.readFileSync(path.join(dir, 'js/version.js'), 'utf8'))[1];
  const run = () => execFileSync(process.execPath, [path.join(base, 'tools', 'stamp.js'), '--root', dir], {encoding: 'utf8'});
  const first = id(); run(); assert.equal(id(), first, 'restamping an unchanged copy changes nothing');
  fs.writeFileSync(path.join(dir, 'js/version.js'), fs.readFileSync(path.join(dir, 'js/version.js'), 'utf8').replace('release: "dev"', 'release: "9.9.9"')); run();
  assert.equal(id(), first, 'the release number is not part of the build id');
  fs.appendFileSync(path.join(dir, 'js/app.js'), '\n// edit\n'); run();
  assert.notEqual(id(), first, 'any other site file is');
});
test('build-site --release=X puts X in the built copy and keeps its stamps and offline list current', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-rel-'));
  assert.match(siteBuild(dir, '--release=0.1.7'), /release 0.1.7/);
  const v = fs.readFileSync(path.join(dir, 'js/version.js'), 'utf8');
  assert.match(v, /release: "0\.1\.7", build: "[a-f0-9]{10}"/);
  const stamp = /js\/version\.js\?v=([a-f0-9]{10})/.exec(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'))[1];
  assert.equal(stamp, require('node:crypto').createHash('sha256').update(v).digest('hex').slice(0, 10), 'index.html names the built file');
  assert.ok(fs.readFileSync(path.join(dir, 'sw.js'), 'utf8').includes('js/version.js?v=' + stamp), 'the offline list names it too');
  assert.match(fs.readFileSync(path.join(base, 'js/version.js'), 'utf8'), /release: "dev"/, 'the repository copy is untouched');
  assert.match(siteBuild(fs.mkdtempSync(path.join(os.tmpdir(), 'site-dev-'))), /release dev/);
  assert.throws(() => execFileSync(process.execPath, [path.join(base, 'tools', 'build-site.js'), dir, '--release=bad value'], {stdio: 'pipe'}), /usable release number/);
});
test('release number counts merges on main that changed a site file, and needs full history', () => {
  const {releaseNumber} = require('../tools/build-site.js');
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'rel-'));
  const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], {encoding: 'utf8'});
  const commit = (file, text, msg) => { fs.writeFileSync(path.join(repo, file), text); git('add', '.'); git('commit', '-q', '-m', msg); };
  git('init', '-q', '-b', 'main');
  assert.throws(() => releaseNumber(repo, ['index.html']), /no commit changed a site file|Cannot count/, 'no history yet');
  commit('index.html', 'a', 'site 1'); commit('notes.md', 'a', 'notes only'); commit('index.html', 'b', 'site 2');
  git('checkout', '-q', '-b', 'feature'); commit('notes.md', 'b', 'branch notes'); commit('index.html', 'c', 'branch site');
  git('checkout', '-q', 'main'); git('merge', '--no-ff', '-q', '-m', 'Merge feature', 'feature');
  git('checkout', '-q', '-b', 'docs'); commit('notes.md', 'c', 'docs'); git('checkout', '-q', 'main'); git('merge', '--no-ff', '-q', '-m', 'Merge docs', 'docs');
  assert.equal(releaseNumber(repo, ['index.html']), '0.1.3', 'site 1, site 2 and the feature merge count; notes-only commits and the docs merge do not');
  const shallow = fs.mkdtempSync(path.join(os.tmpdir(), 'rel-shallow-'));
  execFileSync('git', ['clone', '-q', '--depth=1', 'file://' + repo, shallow]);
  assert.throws(() => releaseNumber(shallow, ['index.html']), /shallow/);
  assert.throws(() => releaseNumber(fs.mkdtempSync(path.join(os.tmpdir(), 'rel-none-')), ['index.html']), /Cannot count releases/);
});
test('Lock Rhymes height: switch sits under Show rhymes and above Include near rhymes; on by default; saved and reset', async () => {
  const html = read('index.html'), pos = s => html.indexOf(s);
  assert.ok(pos('id="rhymesEnabled"') < pos('id="rhymeLock"') && pos('id="rhymeLock"') < pos('id="rhymeNear"'), 'order: Show rhymes, Lock Rhymes height, Include near rhymes');
  assert.ok(pos('id="rhymeLock"') > pos('<div id="rhymeOptions"'), 'inside the options that show only when Rhymes is on');
  assert.match(html, /<input id="rhymeLock" type="checkbox" role="switch"/); assert.match(html, /Lock Rhymes height/);
  const store = {}, {b} = rhymeApp(store), n = b.nodes; await settle();
  assert.equal(n.rhymeLock.checked, true, 'on by default'); assert.equal(b.document.documentElement.getAttribute('data-rhymes-lock'), 'on');
  n.rhymeLock.checked = false; n.rhymeLock.emit('change');
  assert.equal(b.document.documentElement.getAttribute('data-rhymes-lock'), null); assert.equal(store['syl-rhymes-lock'], 'off');
  n.resetPrefs.click(); await settle();
  assert.equal(n.rhymeLock.checked, true); assert.equal(b.document.documentElement.getAttribute('data-rhymes-lock'), 'on'); assert.equal(store['syl-rhymes-lock'], 'on');
  const again = rhymeApp({'syl-rhymes-lock': 'off'}); await settle();
  assert.equal(again.b.document.documentElement.getAttribute('data-rhymes-lock'), null, 'a saved off is restored');
});
test('Lock Rhymes height CSS: tall desktop size, tall keyboard layout only, never the short one-row layout', () => {
  const css = read('css/styles.css');
  assert.match(css, /html\[data-rhymes-lock="on"\]:not\(\.kb\) \.rhyme-panel:not\(\[hidden\]\) \{[^}]*height: 9rem/);
  assert.match(css, /html\.kb\.kb-tall\[data-rhymes-lock="on"\] \.rhyme-panel:not\(\[hidden\]\) \{[^}]*height: 4\.7rem/);
  assert.doesNotMatch(css, /html\.kb\[data-rhymes-lock="on"\] /);
});
test('Page width: control sits above Wrap long lines; Standard default; saved, applied and reset; hidden on narrow windows', () => {
  const html = read('index.html'), pos = s => html.indexOf(s);
  assert.ok(pos('id="sizeUp"') < pos('id="widthOpt"') && pos('id="widthOpt"') < pos('id="wrapToggle"') && pos('id="wrapToggle"') < pos('id="exportAcc"'), 'above Wrap long lines, inside Display Options');
  for (const w of ['narrow', 'standard', 'wide']) assert.match(html, new RegExp(`data-width-choice="${w}"`));
  const css = read('css/styles.css');
  assert.match(css, /max-width: var\(--page-w, 62rem\)/);
  assert.match(css, /@media \(max-width: 799px\) \{ #widthOpt \{ display: none; \} \}/);
  assert.match(css, /@media \(min-width: 800px\) \{[^@]*data-width="narrow"[^@]*data-width="wide"/);
  assert.equal(AppPreferences.create(null).get('syl-width'), 'standard');
  assert.equal(AppPreferences.create({getItem: () => 'huge'}).get('syl-width'), 'standard');
  const saved = {}, b = boot(saved), root = b.document.documentElement, btn = w => b.document.querySelectorAll('[data-width-choice]').find(e => e.getAttribute('data-width-choice') === w);
  assert.equal(root.getAttribute('data-width'), null); assert.equal(btn('standard').getAttribute('aria-pressed'), 'true');
  btn('wide').click();
  assert.equal(root.getAttribute('data-width'), 'wide'); assert.equal(saved['syl-width'], 'wide'); assert.equal(btn('wide').getAttribute('aria-pressed'), 'true'); assert.equal(btn('standard').getAttribute('aria-pressed'), 'false');
  b.nodes.resetPrefs.click();
  assert.equal(root.getAttribute('data-width'), null); assert.equal(saved['syl-width'], 'standard');
  const restored = boot({'syl-width': 'narrow'});
  assert.equal(restored.document.documentElement.getAttribute('data-width'), 'narrow');
});

test('Page width: at Narrow the open files drawer (Mac app) widens the page by its width instead of floating over the text', () => {
  const css = read('css/styles.css');
  assert.match(css, /@media \(min-width: 800px\) \{[^@]*:root\[data-width="narrow"\] \.app:has\(#filesPanel:not\(\[hidden\]\)\) \{ max-width: calc\(var\(--page-w\) \+ 15\.75rem\); \}/);
  // 15.75rem is the drawer's width plus the row's gap.
  assert.match(css, /\.files-panel \{\n  width: 15rem;/);
  assert.match(css, /\.work \{[^}]*gap: 0\.75rem;/);
});

// ---- Exports carry a marker; opening one takes the syllable counts back out
const hasWord = line => /\p{L}/u.test(line);
test('AppEditor.strip: a marked export loses the marker, the summary and the counts, and nothing else', () => {
  const r = AppEditor.strip('Typewrencher Export: Poem\nLines: 2 | Words: 6 | Syllables: 8\n\nYou know these creeps.  (4)\n\nsee note  (3)', hasWord);
  assert.deepEqual({...r}, {looks: true, marked: true, text: 'You know these creeps.\n\nsee note'});
  const c = AppEditor.strip('Typewrencher Export: Poem\n\nYou know these creeps.  (4)\n(3)', hasWord);
  assert.equal(c.text, 'You know these creeps.\n(3)', 'a counts-only export; a line with no words keeps its (3)');
});
test('AppEditor.strip: older exports are recognised without a marker', () => {
  assert.deepEqual({...AppEditor.strip('Poem\nLines: 1 | Words: 1 | Syllables: 1\n\ncat  (1)', hasWord)}, {looks: true, marked: false, text: 'cat'});
  const counts = AppEditor.strip('one two  (2)\nthree four  (2)\n\nfive six  (2)', hasWord);
  assert.deepEqual({...counts}, {looks: true, marked: false, text: 'one two\nthree four\n\nfive six'});
});
test('AppEditor.strip: ordinary writing is left alone, even with a stray "(3)" ending', () => {
  for (const text of ['You know these creeps.', 'see note  (3)', 'a  (1)\nb\nc\nd', 'one (2)\ntwo (2)', 'Lines: 1 | Words: 1 | Syllables: 1']) {
    assert.deepEqual({...AppEditor.strip(text, hasWord)}, {looks: false, marked: false, text}, text);
  }
});
test('exports: plain stays plain; counts only and totals both start with the Typewrencher Export line', () => {
  const run = saved => { const b = boot(saved), n = b.nodes; n.ed.value = 'cat\n\ndog house'; n.fname.value = 'Poem'; n.ed.emit('input'); n.save.click(); return b.download; };
  assert.equal(run({}), 'cat\n\ndog house');
  assert.equal(run({'syl-counts': 'on'}), 'Typewrencher Export: Poem\n\ncat  (1)\n\ndog house  (2)');
  assert.equal(run({'syl-totals': 'on'}), 'Typewrencher Export: Poem\nLines: 2 | Words: 3 | Syllables: 3\n\ncat\n\ndog house');
  assert.equal(run({'syl-counts': 'on', 'syl-totals': 'on'}), 'Typewrencher Export: Poem\nLines: 2 | Words: 3 | Syllables: 3\n\ncat  (1)\n\ndog house  (2)');
});
test('Open in a browser: a marked export opens clean; a lookalike opens as is and offers to remove the counts', async () => {
  const bytes = text => Array.from(Buffer.from(text));
  const b = boot(); await openIn(b, fileOf(bytes('Typewrencher Export: Poem\n\ncat  (1)\ndog house  (2)'), 'Poem.txt'));
  assert.equal(b.nodes.ed.value, 'cat\ndog house'); assert.notEqual(b.nodes.stripBar.hidden, false);
  const c = boot(); await openIn(c, fileOf(bytes('cat  (1)\ndog house  (2)'), 'old.txt'));
  assert.equal(c.nodes.ed.value, 'cat  (1)\ndog house  (2)'); assert.equal(c.nodes.stripBar.hidden, false);
  assert.equal(c.nodes.stripMsg.textContent, 'This looks like an export with syllable counts.');
  c.nodes.stripYes.click(); assert.equal(c.nodes.ed.value, 'cat\ndog house'); assert.equal(c.nodes.stripBar.hidden, true);
  const d = boot(); await openIn(d, fileOf(bytes('cat  (1)\ndog house  (2)'), 'old.txt')); d.nodes.stripNo.click();
  assert.equal(d.nodes.ed.value, 'cat  (1)\ndog house  (2)'); assert.equal(d.nodes.stripBar.hidden, true);
  const e = boot(); await openIn(e, fileOf(bytes('cat  (1)\ndog house  (2)'), 'old.txt')); e.nodes.ed.value = 'cat  (1)\ndog house  (2)!'; e.nodes.ed.emit('input');
  assert.equal(e.nodes.stripBar.hidden, true, 'typing withdraws the offer');
  const f = boot(); await openIn(f, fileOf(bytes('plain words\nmore words'), 'plain.txt')); assert.notEqual(f.nodes.stripBar.hidden, false);
});
test('Mac app: an exported document is never changed without a click; Remove counts saves the clean text', () => {
  const b = bootHost(), n = b.nodes;
  b.host().setDocument({text: 'Typewrencher Export: Poem\n\ncat  (1)', name: 'Poem.txt'});
  assert.equal(n.ed.value, 'Typewrencher Export: Poem\n\ncat  (1)'); assert.equal(n.stripBar.hidden, false);
  assert.equal(n.stripMsg.textContent, 'This file was exported from Typewrencher with syllable counts.');
  n.stripYes.click(); assert.equal(n.ed.value, 'cat'); b.flush(300);
  assert.deepEqual(JSON.parse(JSON.stringify(b.messages.at(-1))), {type: 'textChanged', text: 'cat'});
  b.host().setDocument({text: 'plain', name: 'b.txt'}); assert.equal(n.stripBar.hidden, true, 'the next document clears the offer');
});
test('Mac app: the Name field selects a default untitled name when it gets focus, so typing replaces it; other names and browsers are untouched', () => {
  const b = bootHost(), n = b.nodes; let selected = 0, prevented = 0;
  n.fname.select = () => { selected++; };
  b.host().setDocument({text: '', name: 'untitled'});
  n.fname.emit('mousedown'); n.fname.emit('focus'); n.fname.emit('mouseup', {preventDefault() { prevented++; }});
  assert.equal(selected, 1, 'untitled is selected on focus'); assert.equal(prevented, 1, 'the click does not clear the selection');
  b.host().setDocument({text: '', name: 'untitled 12'}); n.fname.emit('focus'); assert.equal(selected, 2, 'untitled 12 too');
  b.host().setDocument({text: '', name: 'My Poem'}); n.fname.emit('focus'); assert.equal(selected, 2, 'a real name is not selected');
  n.fname.emit('mousedown'); n.fname.emit('mouseup', {preventDefault() { prevented++; }}); assert.equal(prevented, 1, 'a click on a real name places the caret as usual');
  const w = boot(), r = w.nodes; let ws = 0; r.fname.select = () => { ws++; }; r.fname.value = 'untitled'; r.fname.emit('focus'); assert.equal(ws, 0, 'browsers keep the placeholder and never select');
});
test('Name field on phones: own full-width row under 480px, 16px on touch screens so iOS does not zoom, desktop layout untouched', () => {
  const css = read('css/styles.css');
  assert.match(css, /@media \(max-width: 479px\) \{\s*header \{ flex-wrap: wrap; \}\s*\.actions, \.savebox \{ display: contents; \}\s*#save \{ order: 8; margin-left: auto; \}\s*\.more \{ order: 9; \}\s*\.fname \{ order: 20; flex: 1 1 100%; \}\s*\}/);
  assert.match(css, /@media \(pointer: coarse\) \{ #fname \{ font-size: 1rem; \} \}/, 'at least 16px');
  assert.doesNotMatch(css, /@media \(max-width: (4[89]\d|[5-9]\d\d)px\)[^{]*\{\s*header \{ flex-wrap: wrap/, 'the narrow-header rules stop below 480px');
  const html = read('index.html'); // the order the page relies on: Name stays inside .savebox, before Export
  assert.ok(html.indexOf('id="fname"') < html.indexOf('id="save"') && html.indexOf('class="savebox"') < html.indexOf('id="fname"'));
});
test('Export button on narrow screens: idle label hidden under 480px, label shown while it flashes, still 44px wide', () => {
  const css = read('css/styles.css');
  assert.match(css, /@media \(max-width: 479px\) \{\s*#save:not\(\.flashing\) #saveLabel \{ display: none; \}\s*#save:not\(\.flashing\) \{ min-width: var\(--hit\); justify-content: center; \}/);
  const b = boot(), n = b.nodes; n.ed.value = 'cat'; n.ed.emit('input');
  assert.equal(n.save.classList.contains('flashing'), false, 'idle: no flash class');
  n.save.click(); b.flush(60);
  assert.equal(n.save.classList.contains('flashing'), true, 'the label shows while Done flashes'); assert.equal(n.saveLabel.textContent, 'Done');
  b.flush(2500);
  assert.equal(n.save.classList.contains('flashing'), false, 'and goes again'); assert.equal(n.saveLabel.textContent, 'Export');
});
test('Performance view: the exit is a floating icon button (the Performance icon), the header row goes, the page border is transparent', () => {
  const html = read('index.html'), css = read('css/styles.css');
  const perf = html.match(/id="perfBtn"[^>]*>(<svg.*?<\/svg>)/s)[1], exit = html.match(/id="perfExit"[^>]*>(<svg.*?<\/svg>)<\/button>/s)[1];
  assert.equal(exit, perf, 'same icon as the Performance button'); assert.doesNotMatch(html.match(/<button id="perfExit".*?<\/button>/s)[0], /<span>/, 'no word on it');
  assert.match(html, /id="perfExit"[^>]*aria-label="Back to the editor" title="Back to the editor"/);
  assert.match(css, /html\[data-perf="on"\] header \{ display: contents; \}/);
  assert.match(css, /html\[data-perf="on"\] \.perf-exit \{\s*position: fixed;[^}]*width: 2\.75rem; height: 2\.75rem;/, 'fixed in the corner with a 44px tap area');
  assert.match(css, /html\[data-perf="on"\] \.sheet \{ border-color: transparent; \}/);
});
test('Import and Export .txt labels: words on the website, gone in the apps, short on phones, Import icon-only under 360px', () => {
  const css = read('css/styles.css');
  assert.match(css, /html\[data-host\] :is\(\.open-label, \.save-ext\), #save\.flashing \.save-ext \{ display: none; \}/, 'apps and the Done flash never show them');
  assert.match(css, /@media \(max-width: 479px\) \{ \.save-ext \{ display: none; \} \}/, 'phones read "Export"');
  assert.match(css, /@media \(max-width: 359px\) \{ \.open-label \{ display: none; \} \}/, 'Slide Over keeps the icon');
  assert.match(read('index.html'), /id="fname"[^>]*placeholder="filename"/, 'the placeholder stays "filename"');
});
test('Export failure on very narrow screens shows in the Name row, not on the button; cleared after 2.5s; wider screens keep the button label', async () => {
  const css = read('css/styles.css'), html = read('index.html');
  assert.match(css, /\.fname-note \{ display: none; \}/);
  assert.match(css, /@media \(max-width: 359px\) \{[^@]*\.savebox\.flash-error \.fname-text \{ display: none; \}\s*\.savebox\.flash-error \.fname-note \{ display: inline;/);
  assert.match(html, /<span id="fnameNote" class="fname-note" aria-hidden="true"><\/span>/, 'decorative: the status line announces the failure');
  const bad = bootHost({}, {reply: m => m.type === 'export' ? Promise.reject(new Error('disk full')) : Promise.resolve()}), m = bad.nodes;
  m.ed.value = 'cat'; m.ed.emit('input'); m.save.click(); await new Promise(r => setImmediate(r)); bad.flush(60);
  assert.equal(m.fnameNote.textContent, 'Couldn\u2019t save'); assert.equal(m.savebox.classList.contains('flash-error'), true);
  assert.equal(m.save.classList.contains('flashing'), false, 'the button stays icon-only at that width'); assert.equal(m.saveLabel.textContent, 'Couldn\u2019t save', 'wider screens still show it on the button');
  assert.equal(m.status.textContent, 'Couldn\u2019t save');
  bad.flush(2500);
  assert.equal(m.fnameNote.textContent, ''); assert.equal(m.savebox.classList.contains('flash-error'), false);
});
test('Files drawer: closing it with a pointer returns the caret to the text; opening it, or closing it from the keyboard, does not', () => {
  const b = bootHost(), n = b.nodes; b.host();
  const focused = () => b.document.activeElement;
  n.filesBtn.focus(); n.filesBtn.emit('click', {detail: 1});               // open with a pointer
  assert.equal(n.filesPanel.hidden, false); assert.notEqual(focused(), n.ed, 'opening leaves focus alone');
  n.filesBtn.emit('click', {detail: 1});                                     // close with a pointer
  assert.equal(n.filesPanel.hidden, true); assert.equal(focused(), n.ed, 'the caret is back in the text');
  n.filesBtn.emit('click', {detail: 1}); n.filesBtn.focus();                 // open, put focus on the button
  n.filesBtn.emit('click', {detail: 0});                                     // close from the keyboard (Space or Enter)
  assert.equal(n.filesPanel.hidden, true); assert.equal(focused(), n.filesBtn, 'a keyboard user keeps focus on the button');
});
test('Files drawer rows: every :hover style is inside @media (hover: hover), so a touch screen opens a file with one tap', () => {
  const css = read('css/styles.css'), lines = css.split('\n');
  const hoverLines = lines.map((l, i) => [l, i]).filter(([l]) => /\.files-list[^{]*:hover|\.file-trash:hover/.test(l));
  assert.ok(hoverLines.length >= 4, 'the row, trash and date hover rules are still there');
  for (const [line, i] of hoverLines) {
    const inline = /@media \(hover: hover\)/.test(line);
    const before = lines.slice(0, i).reverse().find(l => /^@media|^\}/.test(l));   // the nearest block start or end above
    assert.ok(inline || /^@media \(hover: hover\) \{$/.test(before || ''), 'not inside a hover media query: ' + line.trim());
  }
  // The keyboard-focus versions stay unconditional, and the current row still beats the hover tint.
  assert.match(css, /\.files-list li:has\(:focus-visible\) \.file-trash \{ opacity: 1; \}/);
  assert.ok(css.indexOf('.files-list .file:hover') < css.indexOf('.files-list .file[aria-current="true"],'), 'the current-file rule comes after the hover tint');
});
test('Files drawer: double-tap zoom is off in the panel and its scrolling list, pinch zoom is not', () => {
  const css = read('css/styles.css');
  assert.match(css, /\.files-panel, \.files-list \{ touch-action: manipulation; \}/);
  assert.doesNotMatch(css, /\.files-(panel|list)[^{]*\{[^}]*touch-action: (none|pan-)/, 'nothing disables pinch zoom or scrolling');
});
test('setFiles trash: false (the iPhone and iPad app) draws no trash buttons; left out or true keeps them (the Mac app)', () => {
  const files = [{name: 'a.txt', modified: 1}, {name: 'My Poem.txt', modified: 1}];
  const draw = extra => { const b = bootHost(), n = b.nodes; b.host().setFiles({access: 'granted', folder: 'F', current: 'a.txt', files, ...extra}); return n.filesList.children; };
  for (const rows of [draw({}), draw({trash: true})]) { assert.equal(rows.length, 2); for (const li of rows) assert.equal(li.children.length, 2, 'file button and trash button'); }
  const none = draw({trash: false});
  assert.equal(none.length, 2, 'the rows are still listed');
  for (const li of none) { assert.equal(li.children.length, 1, 'only the file button'); assert.equal(li.children[0].className, 'file'); assert.equal(li.children[0].children.length, 2, 'name and date stay'); }
  assert.match(read('js/host.js'), /setFiles\(\{ access, folder, path, current, files: \[\{ name, modified \}\], trash, chooseFolder \}\)/, 'documented in the host.js header');
});
test('Files drawer: the date is hidden on hover or focus only for a row that has a trash button', () => {
  const css = read('css/styles.css');
  assert.match(css, /\.files-list li:has\(\.file-trash\):has\(:focus-visible\) \.file-when \{ visibility: hidden; \}/);
  assert.match(css, /\.files-list li:has\(\.file-trash\):hover \.file-when \{ visibility: hidden; \}/);
  assert.doesNotMatch(css, /\.files-list li:hover \.file-when|\.files-list li:has\(:focus-visible\) \.file-when/, 'no unscoped rule that would hide a date with nothing to replace it');
});
test('Choose folder button: last thing in the drawer, hidden unless setFiles says chooseFolder: true, posts chooseFolder', () => {
  const html = read('index.html'), pos = s => html.indexOf(s);
  assert.ok(pos('id="filesPath"') < pos('id="filesChoose"') && pos('id="filesChoose"') < pos('</aside>'), 'under the path line, inside the drawer');
  assert.match(html, /<button id="filesChoose" type="button" class="tog files-choose" hidden>Choose folder<\/button>/);
  const b = bootHost(), n = b.nodes, files = [{name: 'a.txt', modified: 1}];
  assert.ok(Object.hasOwn(n.filesChoose.attrs, 'hidden') && n.filesChoose.hidden !== false, 'hidden before any list');
  b.host().setFiles({access: 'granted', folder: 'F', current: 'a.txt', files});
  assert.equal(n.filesChoose.hidden, true, 'left out: no button (the Mac app and browsers)');
  b.host().setFiles({access: 'granted', folder: 'F', current: 'a.txt', files, chooseFolder: false});
  assert.equal(n.filesChoose.hidden, true, 'false: no button');
  b.host().setFiles({access: 'granted', folder: 'F', current: 'a.txt', files, chooseFolder: true});
  assert.equal(n.filesChoose.hidden, false, 'true: the button shows');
  n.filesChoose.click();
  assert.equal(JSON.stringify(b.messages.filter(m => m.type === 'chooseFolder')), '[{"type":"chooseFolder"}]', 'one message, nothing else attached');
  b.host().setFiles({access: 'granted', folder: 'F', current: 'a.txt', files});
  assert.equal(n.filesChoose.hidden, true, 'the next list without the flag hides it again');
  assert.match(read('js/host.js'), /\{ type: 'chooseFolder' \}/, 'documented in the host.js header');
});
test('Choose folder button: a browser has no host, no drawer, and the button never shows', () => {
  const b = boot(), n = b.nodes;
  assert.ok(Object.hasOwn(n.filesChoose.attrs, 'hidden') && n.filesChoose.hidden !== false); assert.ok(Object.hasOwn(n.filesPanel.attrs, 'hidden') && n.filesPanel.hidden !== false);
});

// ---- lost-text protection (browser only): kept draft, quiet dot, leave-site prompt
function bootWeb(saved = {}, opts = {}) {
  const listeners = {}, removed = [];
  const win = {addEventListener(t, f) { (listeners[t] ??= []).push(f); }, removeEventListener(t, f) { removed.push(t); listeners[t] = (listeners[t] || []).filter(g => g !== f); }};
  const b = boot(saved, true, {...opts, globals: {...(opts.globals || {}), window: win}});
  return Object.assign(b, {saved, listeners, removed});
}
const type = (b, text) => { b.nodes.ed.value = text; b.nodes.ed.emit('input'); };
test('draft: typing keeps a draft about 400 ms later, and the next visit puts it back with a notice', () => {
  const b = bootWeb(), n = b.nodes;
  type(b, 'cat'); n.fname.value = 'Pet'; n.fname.emit('input');
  assert.equal(b.saved['syl-draft'], undefined, 'nothing is written while typing');
  b.flush(400);
  assert.deepEqual(JSON.parse(b.saved['syl-draft']), {text: 'cat', name: 'Pet', clean: false});
  const again = bootWeb(b.saved), m = again.nodes;
  assert.equal(m.ed.value, 'cat'); assert.equal(m.fname.value, 'Pet');
  assert.equal(m.hostNote.hidden, false); assert.match(m.hostNoteText.textContent, /Brought back your text.*not been exported/);
  assert.equal(m.save.classList.contains('unsaved'), true);
});
test('draft: leaving the page writes the draft at once; erasing, or turning the setting off, removes it', () => {
  const b = bootWeb(), n = b.nodes;
  type(b, 'dog'); for (const f of b.listeners.pagehide) f();
  assert.equal(JSON.parse(b.saved['syl-draft']).text, 'dog');
  n.clearBtn.click(); n.clearBtn.click();
  assert.equal(b.saved['syl-draft'], undefined, 'the skull erases the draft too');
  type(b, 'bird'); b.flush(400); assert.ok(b.saved['syl-draft']);
  n.draftToggle.checked = false; n.draftToggle.emit('change');
  assert.equal(b.saved['syl-draft'], undefined); assert.equal(b.saved['syl-keepdraft'], 'off');
  type(b, 'fish'); b.flush(400); assert.equal(b.saved['syl-draft'], undefined, 'nothing is kept while it is off');
  assert.equal(bootWeb({'syl-keepdraft': 'off', 'syl-draft': JSON.stringify({text: 'x', name: '', clean: false})}).nodes.ed.value, '', 'an off setting restores nothing');
});
test('draft: the restored-draft banner goes when the skull erases or a file is imported, and not before', async () => {
  const b = bootWeb(), n = b.nodes; type(b, 'cat'); b.flush(400);
  const erase = bootWeb({...b.saved}), e = erase.nodes;
  assert.equal(e.hostNote.hidden, false, 'shown on restore');
  e.clearBtn.click(); assert.equal(e.hostNote.hidden, false, 'the first press only asks');
  e.clearBtn.click(); assert.equal(e.ed.value, ''); assert.equal(e.hostNote.hidden, true, 'erasing takes it down'); assert.equal(e.hostNoteText.textContent, '');
  const imp = bootWeb({...b.saved}, {globals: {confirm: () => true}}), i = imp.nodes;
  assert.equal(i.hostNote.hidden, false);
  i.ed.emit('drop', {dataTransfer: {files: [fileOf(Buffer.from('from a file'))]}, preventDefault() {}}); await tick(); await tick();
  assert.equal(i.ed.value, 'from a file'); assert.equal(i.hostNote.hidden, true, 'importing takes it down too');
  const keep = bootHost(), k = keep.nodes; keep.host().notify('Typewrencher couldn\u2019t save Poem.', {sticky: true}); k.ed.value = 'x'; k.ed.emit('input'); k.clearBtn.click();
  assert.equal(k.hostNote.hidden, false, 'other notices are not dismissed by it');
});
test('draft: the setting is shown in a browser, on by default, and reset turns it back on', () => {
  const b = bootWeb({'syl-keepdraft': 'off'}), n = b.nodes;
  assert.equal(n.draftOpt.hidden, false); assert.equal(n.draftToggle.checked, false);
  n.resetPrefs.click(); assert.equal(n.draftToggle.checked, true); assert.equal(b.saved['syl-keepdraft'], 'on');
  assert.equal(bootWeb().nodes.draftToggle.checked, true);
});
test('draft: an exported text restores as already exported; a storage failure is harmless', () => {
  const b = bootWeb(), n = b.nodes;
  type(b, 'rose'); n.fname.value = 'Rose'; n.save.click();
  assert.equal(JSON.parse(b.saved['syl-draft']).clean, true);
  const again = bootWeb(b.saved);
  assert.equal(again.nodes.ed.value, 'rose'); assert.equal(again.nodes.save.classList.contains('unsaved'), false);
  assert.match(again.nodes.hostNoteText.textContent, /^Brought back your text from last time\. The skull/);
  const ro = bootWeb({}, {readOnlyStorage: true}); type(ro, 'x'); ro.flush(400); // no throw
  const bad = bootWeb({'syl-draft': '{not json'}); assert.equal(bad.nodes.ed.value, '');
});
test('cue: a dot class and accessible name show while text is not exported, and clear after an export or an open', async () => {
  const b = bootWeb(), n = b.nodes;
  assert.equal(n.save.classList.contains('unsaved'), false);
  type(b, 'cat'); assert.equal(n.save.classList.contains('unsaved'), true);
  assert.equal(n.save.getAttribute('aria-label'), 'Export .txt, not exported yet');
  n.save.click(); assert.equal(n.save.classList.contains('unsaved'), false);
  b.flush(2500); assert.equal(n.save.getAttribute('aria-label'), 'Export .txt');
  type(b, 'cats'); assert.equal(n.save.classList.contains('unsaved'), true, 'a later edit shows it again');
  b.flush(2500); assert.equal(n.save.getAttribute('aria-label'), 'Export .txt, not exported yet', 'the label reset keeps the cue');
  n.openFile.files = [{name: 'a.txt', size: 3, type: 'text/plain', arrayBuffer: () => Promise.resolve(new TextEncoder().encode('abc').buffer)}];
  n.openFile.emit('change'); await new Promise(r => setImmediate(r));
  assert.equal(n.ed.value, 'abc'); assert.equal(n.save.classList.contains('unsaved'), false, 'an opened file is already on disk');
});
test('leave prompt: attached only while text is not exported, and cancels the unload', () => {
  const b = bootWeb(), n = b.nodes, bu = () => (b.listeners.beforeunload || []).length;
  assert.equal(bu(), 0); type(b, 'cat'); assert.equal(bu(), 1); type(b, 'cats'); assert.equal(bu(), 1, 'not attached twice');
  const ev = {prevented: false, preventDefault() { this.prevented = true; }};
  b.listeners.beforeunload[0](ev); assert.equal(ev.prevented, true); assert.equal(ev.returnValue, '');
  n.save.click(); assert.equal(bu(), 0, 'after an export there is nothing to protect');
  type(b, 'cats!'); assert.equal(bu(), 1); n.clearBtn.click(); n.clearBtn.click(); assert.equal(bu(), 0, 'erased text needs no prompt');
});
test('native apps: no draft, no cue, no leave prompt, no setting', () => {
  const b = bootHost(), n = b.nodes;
  n.ed.value = 'cat'; n.ed.emit('input'); b.flush(400); b.flush(300); for (const f of b.listeners.pagehide) f();
  assert.equal(Object.keys(b.saved || {}).includes('syl-draft'), false);
  assert.equal(n.save.classList.contains('unsaved'), false); assert.equal(n.save.getAttribute('aria-label'), 'Export a copy as .txt');
  assert.equal(b.listeners.beforeunload, undefined);
  assert.equal(n.draftOpt.hidden, undefined); assert.ok(Object.hasOwn(n.draftOpt.attrs, 'hidden'), 'the setting stays hidden');
  const kept = {'syl-draft': JSON.stringify({text: 'old', name: '', clean: false})};
  assert.equal(bootHost(kept).nodes.ed.value, '', 'a draft left in browser storage is never restored in the app');
});
test('Draft setting: switch and hint share one stacked cell so the hint is not squeezed into the label column', () => {
  const html = read('index.html'), at = html.indexOf('id="draftOpt"'), block = html.slice(at, html.indexOf('</details>', at));
  assert.match(block, /<div class="opt-stack">\s*<label class="switch"><input id="draftToggle"[\s\S]*<p class="opt-hint" id="draftHint">[\s\S]*<\/p>\s*<\/div>/);
  assert.ok(html.indexOf('id="exportTotals"') < at && at < html.indexOf('id="advancedAcc"') && at > html.indexOf('id="exportAcc"'), 'Draft sits in Export Options');
});

// ---- Performance view
const keyEsc = () => ({key: 'Escape', prevented: false, preventDefault() { this.prevented = true; }});
test('Performance view (web): the button leads the header; entering shows only the text, read-only; the corner button and Escape return', () => {
  const html = read('index.html'), pos = s => html.indexOf(s);
  assert.ok(pos('id="perfBtn"') < pos('id="clearBtn"'), 'on the web the button sits left of the skull');
  assert.ok(pos('id="moreBtn"') < pos('id="perfExit"') && pos('id="perfExit"') < pos('</header>'), 'the exit button is in the header, in the corner');
  assert.match(html, /<button id="perfExit"[^>]*aria-label="Back to the editor" title="Back to the editor" hidden>/); assert.match(html, /<button id="perfBtn"[^>]*aria-label="Performance view"/);
  const b = boot(), n = b.nodes, root = b.document.documentElement;
  assert.equal(n.clearBtn.movedAfter, undefined, 'the web order is not changed'); assert.ok(Object.hasOwn(n.perfExit.attrs, 'hidden'), 'the exit button starts hidden');
  n.ed.value = 'Roses are red'; n.ed.focus(); n.perfBtn.click();
  assert.equal(root.getAttribute('data-perf'), 'on'); assert.equal(n.ed.readOnly, true); assert.equal(n.perfExit.hidden, false);
  assert.equal(b.active, n.perfExit, 'focus moves to the exit button, so no keyboard shows on a phone'); b.flush(60); assert.match(n.status.textContent, /^Performance view\./);
  assert.equal(n.ed.value, 'Roses are red', 'the text is untouched');
  n.perfExit.emit('click', {detail: 0});
  assert.equal(root.getAttribute('data-perf'), null); assert.equal(n.ed.readOnly, false); assert.equal(n.perfExit.hidden, true); assert.equal(b.active, n.perfBtn, 'a keyboard user lands back on the button');
  n.perfBtn.click(); n.perfExit.emit('click', {detail: 1}); assert.equal(b.active, n.ed, 'a click puts the caret back in the text');
  n.perfBtn.click(); const esc = keyEsc(); b.document.emit('keydown', esc);
  assert.equal(esc.prevented, true); assert.equal(root.getAttribute('data-perf'), null); assert.equal(b.active, n.perfBtn);
  const idle = keyEsc(); b.document.emit('keydown', idle); assert.equal(idle.prevented, false, 'Escape does nothing in the editor');
});
test('Performance view: display options carry over untouched, and the CSS hides the counts, rhymes, header and files but keeps the layout', () => {
  const b = boot({'syl-tone': 'amber', 'syl-font': 'serif', 'syl-textsize': '4', 'syl-theme': 'light'}), n = b.nodes, root = b.document.documentElement;
  const before = ['data-tone', 'data-font', 'data-theme'].map(k => root.getAttribute(k)), scale = root.style['--scale'];
  n.perfBtn.click();
  assert.deepEqual(['data-tone', 'data-font', 'data-theme'].map(k => root.getAttribute(k)), before); assert.equal(root.style['--scale'], scale);
  assert.equal(Object.keys(b.saved).some(k => /perf/i.test(k)), false, 'the view is never remembered: a reload opens the editor');
  const css = read('css/styles.css');
  assert.match(css, /html\[data-perf="on"\] header > :not\(#perfExit\), html\[data-perf="on"\] #stripBar, html\[data-perf="on"\] #rhymeDock,\s*html\[data-perf="on"\] footer, html\[data-perf="on"\] \.files-panel, html\[data-perf="on"\] #hostNote, html\[data-perf="on"\] \.find-panel \{ display: none; \}/);
  assert.match(css, /html\[data-perf="on"\] #hl \{ visibility: hidden; \}/, 'the rhyme highlight mirror stays hidden');
  assert.match(css, /html\[data-perf="on"\] #gutter \{ display: none; \}/, 'no count gutter: the text is centered and a little wider');
});
test('Performance view: new text leaves it (erase, Open, and the native side replacing the text)', async () => {
  const b = boot(), n = b.nodes, root = b.document.documentElement;
  n.ed.value = 'one'; n.perfBtn.click(); n.clearBtn.click(); n.clearBtn.click();
  assert.equal(root.getAttribute('data-perf'), null, 'erasing leaves the view'); assert.equal(n.ed.readOnly, false);
  n.perfBtn.click();
  n.openFile.files = [{name: 'a.txt', size: 3, type: 'text/plain', arrayBuffer: () => Promise.resolve(new TextEncoder().encode('abc').buffer)}];
  n.openFile.emit('change'); await new Promise(r => setImmediate(r));
  assert.equal(root.getAttribute('data-perf'), null, 'opening a file leaves the view'); assert.equal(n.ed.value, 'abc');
  const h = bootHost(), m = h.nodes, hr = h.document.documentElement;
  h.host().setDocument({name: 'Poem', text: 'one'}); m.perfBtn.click(); assert.equal(hr.getAttribute('data-perf'), 'on');
  h.host().setDocument({name: 'Poem', text: 'one'}); assert.equal(hr.getAttribute('data-perf'), 'on', 'the same text keeps the view');
  h.host().setDocument({name: 'Other', text: 'two'}); assert.equal(hr.getAttribute('data-perf'), null, 'different text leaves the view'); assert.equal(m.ed.value, 'two'); assert.equal(m.ed.readOnly, false);
});
test('Performance view: a change another app made to the file is held until the person leaves (keepView), and the newest one wins', () => {
  const h = bootHost(), n = h.nodes, root = h.document.documentElement;
  h.host().setDocument({name: 'Poem', text: 'one'}); n.perfBtn.click();
  const sent = h.types().length;
  h.host().setDocument({name: 'Poem', text: 'two', keepView: true});
  assert.equal(root.getAttribute('data-perf'), 'on', 'the view stays'); assert.equal(n.ed.value, 'one', 'the text on show does not change under the person'); assert.equal(n.ed.readOnly, true);
  h.host().setDocument({name: 'Poem', text: 'three', keepView: true});
  assert.equal(n.ed.value, 'one', 'a second change is held too');
  n.perfExit.emit('click', {detail: 0});
  assert.equal(root.getAttribute('data-perf'), null); assert.equal(n.ed.readOnly, false); assert.equal(n.ed.value, 'three', 'leaving shows the newest change');
  h.flush(60); assert.match(n.status.textContent, /updated because the file was changed elsewhere/, 'and says why the text changed');
  assert.equal(h.types().slice(sent).filter(t => t === 'textChanged').length, 0, 'showing it sends nothing back');
  n.perfBtn.click(); n.perfExit.emit('click', {detail: 0}); h.flush(60);
  assert.equal(n.ed.value, 'three', 'nothing is held a second time'); assert.match(n.status.textContent, /^Editor view\.$/);
  // Not in the view: the change shows at once, as before.
  h.host().setDocument({name: 'Poem', text: 'four', keepView: true}); assert.equal(n.ed.value, 'four');
});
test('Performance view: anything else the native side sets drops the held change; Escape shows it', () => {
  const h = bootHost(), n = h.nodes, root = h.document.documentElement;
  h.host().setDocument({name: 'Poem', text: 'one'}); n.perfBtn.click();
  h.host().setDocument({name: 'Poem', text: 'held', keepView: true});
  h.host().setDocument({name: 'Other', text: 'new file'});
  assert.equal(root.getAttribute('data-perf'), null, 'another file leaves the view as before'); assert.equal(n.ed.value, 'new file');
  n.perfBtn.click(); n.perfExit.emit('click', {detail: 0}); assert.equal(n.ed.value, 'new file', 'the held change was out of date and is gone');
  h.host().setDocument({name: 'Poem', text: 'one'}); n.perfBtn.click();
  h.host().setDocument({name: 'Poem', text: 'held', keepView: true});
  h.host().setDocument({name: 'Poem', text: 'one'});   // the native side shows the same text again: newer than the held one
  h.document.emit('keydown', {key: 'Escape', preventDefault() {}}); assert.equal(n.ed.value, 'one', 'a newer setDocument dropped the held change');
  n.perfBtn.click(); h.host().setDocument({name: 'Poem', text: 'via escape', keepView: true});
  h.document.emit('keydown', {key: 'Escape', preventDefault() {}}); assert.equal(n.ed.value, 'via escape', 'Escape shows the held change too');
  assert.doesNotMatch(read('js/host.js'), /perf/i, 'the protocol note does not mention the view by name');
});
test('Performance view (apps): the button moves right of the +; a files drawer closes for it and comes back, without changing the remembered choice; no bridge message is added', () => {
  const h = bootHost(), n = h.nodes;
  assert.deepEqual(n.clearBtn.movedAfter, [n.perfBtn], 'right of the "+" in the apps');
  n.filesBtn.click(); assert.equal(n.filesPanel.hidden, false); const kept = h.saved['syl-files'], sent = h.types().length;
  n.perfBtn.click(); assert.equal(n.filesPanel.hidden, true, 'the drawer would cover the text');
  n.perfExit.emit('click', {detail: 0}); assert.equal(n.filesPanel.hidden, false, 'and it returns on exit'); assert.equal(h.saved['syl-files'], kept);
  assert.deepEqual([...new Set(h.types().slice(sent))], ['files'], 'only the existing files message is posted');
  assert.match(read('js/host.js'), /protocol/); assert.doesNotMatch(read('js/host.js'), /perf/i);
});
test('Performance view: the screen is kept awake while it is on, where the browser allows it', async () => {
  const log = {requests: 0, released: 0, locks: []};
  const wakeLock = {request: () => { log.requests++; const lock = {fire: null, release() { log.released++; return Promise.resolve(); }, addEventListener(k, f) { if (k === 'release') lock.fire = f; }}; log.locks.push(lock); return Promise.resolve(lock); }};
  const b = boot({}, false, {globals: {navigator: {wakeLock}}}), n = b.nodes; b.document.visibilityState = 'visible';
  const tick = () => new Promise(r => setImmediate(r));
  n.perfBtn.click(); await tick(); assert.equal(log.requests, 1);
  b.document.emit('visibilitychange'); await tick(); assert.equal(log.requests, 1, 'already held: no second request');
  log.locks[0].fire(); b.document.emit('visibilitychange'); await tick(); assert.equal(log.requests, 2, 'taken back when the system released it and the page is visible again');
  n.perfExit.emit('click', {detail: 0}); await tick(); assert.equal(log.released, 1, 'released on exit');
  n.perfBtn.click(); n.perfExit.emit('click', {detail: 0}); await tick(); assert.equal(log.released >= 2, true, 'a lock that arrives after leaving is released at once');
  const plain = boot(), p = plain.nodes; p.perfBtn.click(); p.perfExit.emit('click', {detail: 0}); // no wake lock support: nothing throws
  const denied = boot({}, false, {globals: {navigator: {wakeLock: {request: () => Promise.reject(new Error('no'))}}}}); denied.nodes.perfBtn.click(); await tick();
});

test('link previews: description and Open Graph tags are present, absolute, and point at a real 1200x630 image', () => {
  const html = read('index.html'), tag = (attr, key) => (html.match(new RegExp('<meta ' + attr + '="' + key + '" content="([^"]*)"')) || [])[1];
  assert.match(tag('name', 'description'), /plain text editor for songwriters and poets/);
  assert.equal(tag('property', 'og:title'), html.match(/<title>([^<]*)<\/title>/)[1], 'the preview title matches the page title');
  assert.equal(tag('property', 'og:type'), 'website'); assert.equal(tag('property', 'og:url'), 'https://typewrencher.app/');
  assert.equal(tag('property', 'og:description'), tag('name', 'description')); assert.equal(tag('name', 'twitter:card'), 'summary_large_image');
  assert.match(tag('property', 'og:image'), /^https:\/\/typewrencher\.app\/icons\/social-preview\.png$/); assert.match(tag('property', 'og:image:alt'), /\S/);
  const png = fs.readFileSync(path.join(__dirname, '..', 'icons', 'social-preview.png'));
  assert.equal(png.subarray(1, 4).toString(), 'PNG'); assert.equal(png.readUInt32BE(16), Number(tag('property', 'og:image:width'))); assert.equal(png.readUInt32BE(20), Number(tag('property', 'og:image:height')));
  assert.ok(png.length < 600 * 1024, 'small enough for every app that fetches previews');
  assert.ok(require('../tools/build-site.js').SITE_FILES.includes('icons'), 'the image ships with the site');
});

test('script names avoid the file names that common ad and tracker blocklists match (counter.js was blocked by uBlock Origin)', () => {
  const names = [...read('index.html').matchAll(/<script[^>]*\ssrc="js\/([^"?]+)/g)].map(m => m[1]);
  assert.ok(names.length >= 10 && names.includes('syllables.js'));
  for (const name of names) assert.doesNotMatch(name, /^(counter|stats?|analytics|tracker?|tracking|ads?|adverts?|beacon|pixel|metrics|telemetry|banner|popup|widget)\.js$/, name + ' is a name blocklists commonly match');
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'js', 'counter.js')), false);
});

// ---- startup notice (js/startup.js)
function bootStartup({globals = {}, ready = false, state = 'loading'} = {}) {
  const attrs = ready ? {'data-ready': '1'} : {}, box = {hidden: true}, msg = {textContent: ''}, reload = {on: {}, addEventListener(k, f) { this.on[k] = f; }}, loads = [];
  let reloaded = 0;
  const context = {globalThis: undefined, window: {addEventListener(k, f) { loads.push([k, f]); }}, location: {reload() { reloaded++; }},
    document: {readyState: state, documentElement: {getAttribute: k => attrs[k] ?? null}, getElementById: id => ({loadFail: box, loadFailMsg: msg, loadFailReload: reload})[id]}};
  context.globalThis = context; Object.assign(context, globals);
  vm.createContext(context); vm.runInContext(read('js/startup.js'), context);
  return {box, msg, reload, loads, get reloaded() { return reloaded; }, run: () => { for (const [k, f] of loads) if (k === 'load') f(); }};
}
const allGlobals = {CMU_LICENSE: 1, AppVersion: 1, AppPreferences: 1, SyllableCounter: 1, Rhymes: 1, AppMirror: 1, AppFind: 1, RhymePanel: 1, CMUDictionary: 1, AppHost: 1, AppEditor: 1, AppDialogs: 1};
test('startup notice: stays hidden when everything loaded and app.js finished', () => {
  const s = bootStartup({globals: allGlobals, ready: true}); assert.equal(s.loads.length, 1, 'waits for the page to finish loading'); s.run();
  assert.equal(s.box.hidden, true); assert.equal(s.msg.textContent, '');
  const late = bootStartup({globals: allGlobals, ready: true, state: 'complete'}); assert.equal(late.box.hidden, true);
});
test('startup notice: names the blocked script(s) and offers Reload', () => {
  const globals = {...allGlobals}; delete globals.SyllableCounter; delete globals.Rhymes;
  const s = bootStartup({globals}); s.run();
  assert.equal(s.box.hidden, false); assert.match(s.msg.textContent, /didn't finish loading/); assert.match(s.msg.textContent, /Missing: js\/syllables\.js, js\/rhymes\.js\./);
  assert.doesNotMatch(s.msg.textContent, /app\.js|editor\.js/, 'only what is missing is named'); assert.match(s.msg.textContent, /content blocker/);
  assert.equal(s.reloaded, 0); s.reload.on.click(); assert.equal(s.reloaded, 1);
});
test('startup notice: with every library present but app.js not finished, it names app.js; a page that already finished loading is checked at once', () => {
  const s = bootStartup({globals: allGlobals, state: 'complete'}); assert.equal(s.box.hidden, false); assert.match(s.msg.textContent, /Missing: js\/app\.js\./);
});
test('startup notice: markup is in the page, starts hidden, the script loads first, and app.js sets the ready flag at its end', () => {
  const html = read('index.html');
  assert.match(html, /<div id="loadFail" class="load-fail" role="alert" hidden>\s*<p id="loadFailMsg"><\/p>\s*<button id="loadFailReload" type="button" class="tog">Reload<\/button>/);
  assert.ok(html.indexOf('js/startup.js') < html.indexOf('js/license.js'));
  const app = read('js/app.js'); assert.ok(app.indexOf('root.setAttribute("data-ready", "1")') > app.indexOf('loadDictionary(); } else showDictionaryState();'));
  const b = boot(); assert.equal(b.document.documentElement.getAttribute('data-ready'), '1', 'the page reaches the end of app.js in the test harness');
});

// ---- Tab key (Settings > Display Options > Tab key, Tab width)
function tabBoot(mode, width, saved = {}) {
  saved['syl-tab'] = mode; if (width) saved['syl-tabwidth'] = String(width);
  const b = boot(saved, true, {globals: {Event: class { constructor(type) { this.type = type; } }}}), ed = b.nodes.ed; // the test page has no Event class; browsers do
  b.inputs = 0; ed.addEventListener('input', () => b.inputs++);
  Object.assign(ed, {selectionStart: 0, selectionEnd: 0, setSelectionRange(a, c) { ed.selectionStart = a; ed.selectionEnd = c; }, dispatchEvent(e) { ed.emit(e.type); }});
  return b;
}
const press = (b, key, o = {}) => { const r = {prevented: false}; b.nodes.ed.emit('keydown', {key, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, preventDefault: () => { r.prevented = true; }, ...o}); return r; };
const put = (b, text, a, c = a) => { b.nodes.ed.value = text; b.nodes.ed.setSelectionRange(a, c); };
const sel = b => [b.nodes.ed.selectionStart, b.nodes.ed.selectionEnd];

test('Tab key: it moves on by default, and bad saved values fall back to the defaults', () => {
  const b = tabBoot('focus'); put(b, 'ab', 1);
  const r = press(b, 'Tab'); assert.equal(r.prevented, false, 'the browser moves focus'); assert.equal(b.nodes.ed.value, 'ab');
  const modes = id => b.document.querySelectorAll('[data-tab-choice]').map(x => x.getAttribute('aria-pressed') + ':' + x.getAttribute('data-tab-choice')).join(' ');
  assert.equal(modes(), 'true:focus false:tab false:spaces'); assert.equal(b.document.documentElement.style['--tab'], '4');
  const bad = tabBoot('sideways', 12); assert.equal(bad.document.documentElement.style['--tab'], '4', 'a width outside 1 to 8 is ignored'); put(bad, 'ab', 1); assert.equal(press(bad, 'Tab').prevented, false, 'an unknown mode is "moves on"');
});
test('Tab key: Tab types a tab character at the caret, or as many spaces as the tab width', () => {
  const t = tabBoot('tab'); put(t, 'ab', 1);
  assert.equal(press(t, 'Tab').prevented, true); assert.equal(t.nodes.ed.value, 'a\tb'); assert.deepEqual(sel(t), [2, 2]); assert.equal(t.inputs, 1, 'the app is told, as for typing');
  const s = tabBoot('spaces', 3); put(s, 'ab', 1); press(s, 'Tab'); assert.equal(s.nodes.ed.value, 'a   b'); assert.deepEqual(sel(s), [4, 4]);
  const one = tabBoot('spaces', 1); put(one, 'ab', 1); press(one, 'Tab'); assert.equal(one.nodes.ed.value, 'a b');
  const eight = tabBoot('spaces', 8); put(eight, '', 0); press(eight, 'Tab'); assert.equal(eight.nodes.ed.value, '        ');
});
test('Tab key: with text selected Tab indents the lines it touches and never replaces the selection', () => {
  const t = tabBoot('tab'); put(t, 'one\ntwo\nthree', 2, 10); press(t, 'Tab');
  assert.equal(t.nodes.ed.value, '\tone\n\ttwo\n\tthree'); assert.deepEqual(sel(t), [3, 13], 'the selection still covers the same text');
  put(t, 'hello', 1, 3); press(t, 'Tab'); assert.equal(t.nodes.ed.value, '\thello', 'a selection inside one line indents that line'); assert.deepEqual(sel(t), [2, 4]);
  put(t, 'one\ntwo\nthree', 4, 7); press(t, 'Tab'); assert.equal(t.nodes.ed.value, 'one\n\ttwo\nthree'); assert.deepEqual(sel(t), [4, 8], 'a selection starting at a line start keeps the new indent inside it');
  put(t, 'a\n\nb', 0, 4); press(t, 'Tab'); assert.equal(t.nodes.ed.value, '\ta\n\n\tb', 'blank lines in a block stay blank');
  put(t, 'a\nb\nc', 0, 4); press(t, 'Tab'); assert.equal(t.nodes.ed.value, '\ta\n\tb\nc', 'a selection ending just after a line break leaves the next line alone');
  const s = tabBoot('spaces', 2); put(s, 'a\nb', 0, 3); press(s, 'Tab'); assert.equal(s.nodes.ed.value, '  a\n  b');
});
test('Tab key: Shift+Tab takes one level off the caret line or the selected lines, and does nothing when there is none', () => {
  const t = tabBoot('tab'); put(t, '\tone', 3); press(t, 'Tab', {shiftKey: true}); assert.equal(t.nodes.ed.value, 'one'); assert.deepEqual(sel(t), [2, 2]);
  put(t, '\t\tx', 1); press(t, 'Tab', {shiftKey: true}); assert.equal(t.nodes.ed.value, '\tx'); assert.deepEqual(sel(t), [0, 0], 'a caret inside the removed indent goes to the line start');
  put(t, '\ta\n\tb\nc', 0, 6); press(t, 'Tab', {shiftKey: true}); assert.equal(t.nodes.ed.value, 'a\nb\nc'); assert.deepEqual(sel(t), [0, 4]);
  const before = t.inputs; put(t, 'x', 1); const r = press(t, 'Tab', {shiftKey: true}); assert.equal(r.prevented, true); assert.equal(t.nodes.ed.value, 'x'); assert.equal(t.inputs, before, 'no edit, no undo step, nothing sent');
  const s = tabBoot('spaces', 4); put(s, '    x', 5); press(s, 'Tab', {shiftKey: true}); assert.equal(s.nodes.ed.value, 'x'); assert.deepEqual(sel(s), [1, 1]);
  put(s, '  x', 3); press(s, 'Tab', {shiftKey: true}); assert.equal(s.nodes.ed.value, 'x', 'less than a full indent is taken off whole');
  put(s, '\t  x', 4); press(s, 'Tab', {shiftKey: true}); assert.equal(s.nodes.ed.value, '  x', 'a tab counts as one level, whichever mode is on');
});
test('Tab key: Escape, then Tab, moves on, so the keyboard is never trapped', () => {
  const b = tabBoot('tab'); put(b, 'ab', 1);
  press(b, 'Tab'); assert.equal(b.nodes.ed.value, 'a\tb');
  assert.equal(press(b, 'Escape').prevented, false, 'Escape is left to everything else');
  assert.equal(press(b, 'Tab').prevented, false, 'the next Tab is the browser\'s'); assert.equal(b.nodes.ed.value, 'a\tb');
  assert.equal(press(b, 'Tab').prevented, true, 'and the one after types again'); assert.equal(b.nodes.ed.value, 'a\t\tb');
  press(b, 'Escape'); press(b, 'a'); assert.equal(press(b, 'Tab').prevented, true, 'another key in between cancels it');
  press(b, 'Escape'); press(b, 'Shift', {shiftKey: true}); assert.equal(press(b, 'Tab', {shiftKey: true}).prevented, false, 'Shift+Tab moves back after Escape too');
  press(b, 'Escape'); b.nodes.ed.emit('blur'); assert.equal(press(b, 'Tab').prevented, true, 'leaving the editor cancels it');
});
test('Tab key: modifier shortcuts, composition and Performance view are left alone', () => {
  const b = tabBoot('tab'); put(b, 'ab', 1);
  for (const o of [{ctrlKey: true}, {altKey: true}, {metaKey: true}, {isComposing: true}]) assert.equal(press(b, 'Tab', o).prevented, false, JSON.stringify(o));
  assert.equal(b.nodes.ed.value, 'ab');
  b.nodes.perfBtn.click(); assert.equal(b.nodes.ed.readOnly, true); assert.equal(press(b, 'Tab').prevented, false, 'the text on show is read-only'); assert.equal(b.nodes.ed.value, 'ab');
});
test('Tab key: it goes through execCommand (so Undo works) and falls back to setting the text', () => {
  const b = tabBoot('tab'), ed = b.nodes.ed, calls = [];
  b.document.execCommand = (cmd, ui, text) => { calls.push([cmd, text, ed.selectionStart, ed.selectionEnd]); ed.value = ed.value.slice(0, ed.selectionStart) + text + ed.value.slice(ed.selectionEnd); const p = ed.selectionStart + text.length; ed.setSelectionRange(p, p); ed.emit('input'); return true; };
  put(b, 'ab', 1); press(b, 'Tab'); assert.deepEqual(calls, [['insertText', '\t', 1, 1]]); assert.equal(ed.value, 'a\tb'); assert.deepEqual(sel(b), [2, 2]); assert.equal(b.inputs, 1, 'only the browser\'s own input event, no second one');
  put(b, 'one\ntwo', 1, 6); calls.length = 0; press(b, 'Tab');
  assert.deepEqual(calls, [['insertText', '\tone\n\ttwo', 0, 7]], 'one edit for the whole block, so one Undo step'); assert.deepEqual(sel(b), [2, 8]);
});
test('Tab key: the Settings controls choose the mode and the width, remember them, announce, and reset to the defaults', () => {
  const saved = {}, b = tabBoot('focus', 0, saved), n = b.nodes, root = b.document.documentElement;
  const choice = m => b.document.querySelectorAll('[data-tab-choice]').find(x => x.getAttribute('data-tab-choice') === m);
  choice('spaces').click(); assert.equal(choice('spaces').getAttribute('aria-pressed'), 'true'); assert.equal(choice('focus').getAttribute('aria-pressed'), 'false'); assert.equal(saved['syl-tab'], 'spaces');
  b.flush(60); assert.match(n.status.textContent, /Tab key now types 4 spaces\. Press Escape, then Tab, to move on\./);
  choice('tab').click(); b.flush(60); assert.match(n.status.textContent, /now types a tab\. Press Escape/); assert.equal(saved['syl-tab'], 'tab');
  choice('focus').click(); b.flush(60); assert.equal(n.status.textContent, 'The Tab key moves to the next control.');
  n.tabUp.click(); n.tabUp.click(); assert.equal(root.style['--tab'], '6'); assert.equal(n.tabWidthOut.textContent, '6 characters'); assert.equal(saved['syl-tabwidth'], '6');
  n.tabUp.click(); n.tabUp.click(); assert.equal(n.tabUp.disabled, true, 'eight is the most'); assert.equal(root.style['--tab'], '8'); assert.equal(b.document.activeElement, n.tabDown, 'focus moves to the button that still works');
  for (let i = 0; i < 7; i++) n.tabDown.click();
  assert.equal(n.tabDown.disabled, true, 'one is the least'); assert.equal(n.tabWidthOut.textContent, '1 character'); assert.equal(root.style['--tab'], '1'); b.flush(60); assert.match(n.status.textContent, /^Tab width 1 character\.$/);
  choice('spaces').click(); b.flush(60); assert.match(n.status.textContent, /types 1 space\./);
  n.resetPrefs.click(); assert.equal(choice('focus').getAttribute('aria-pressed'), 'true'); assert.equal(root.style['--tab'], '4'); assert.equal(n.tabWidthOut.textContent, '4 characters'); assert.equal(saved['syl-tab'], 'focus'); assert.equal(saved['syl-tabwidth'], '4');
  const again = tabBoot('spaces', 7); assert.equal(again.document.documentElement.style['--tab'], '7', 'remembered at the next start'); assert.equal(again.nodes.tabWidthOut.textContent, '7 characters');
});
test('Tab key: one width sets how wide a tab looks in the editor, its measuring copy and the mirror layer, so highlights stay aligned', () => {
  const css = read('css/styles.css');
  assert.equal((css.match(/tab-size: var\(--tab, 4\)/g) || []).length, 3, 'the editor, #measure and #hl share it'); assert.doesNotMatch(css, /tab-size: 4;/);
  const html = read('index.html'), acc = html.slice(html.indexOf('<summary>Display Options</summary>'), html.indexOf('</details>', html.indexOf('<summary>Display Options</summary>')));
  assert.match(acc, /id="lblTab">Tab key<\/div>/); assert.match(acc, /data-tab-choice="focus" aria-pressed="true">Moves on</); assert.match(acc, /aria-describedby="tabHint"/);
  assert.match(acc, /Press Escape, then Tab, to move on\./); assert.match(acc, /id="tabDown" aria-label="Narrower tabs"/); assert.match(acc, /id="tabUp" aria-label="Wider tabs"/);
  assert.ok(acc.indexOf('wrapToggle') < acc.indexOf('notesToggle') && acc.indexOf('notesToggle') < acc.indexOf('lblTab'), 'Wrap long lines, then Brackets, then the Tab key');
});

// ---- Find and Replace (js/find.js, the panel in js/app.js, the match drawn by js/mirror.js)
test('Find and Replace logic: plain text, any case, matches never overlap, nothing is searched twice', () => {
  const F = AppFind, text = 'Night falls. night Falls, NIGHT.';
  assert.deepEqual(F.after(text, 'night', 0), {start: 0, end: 5}); assert.deepEqual(F.after(text, 'night', 1), {start: 13, end: 18}); assert.equal(F.after(text, 'night', 40), null);
  assert.deepEqual(F.before(text, 'night', 25), {start: 13, end: 18}); assert.equal(F.before(text, 'night', 0), null);
  assert.deepEqual(F.count(text, 'night', 13), {total: 3, index: 2, capped: false}); assert.deepEqual(F.count(text, 'night', -1), {total: 3, index: 0, capped: false});
  assert.deepEqual(F.count('aaa', 'aa', 0), {total: 1, index: 1, capped: false}, 'matches do not overlap');
  assert.deepEqual(F.after('a.b a+b (x)', 'a+b', 0), {start: 4, end: 7}); assert.equal(F.after('a.b axb', 'a.b', 1), null, '"." is a dot, not any character');
  for (const s of ['(x)', '[y]', '{z}', '\\', '^$|?*']) assert.notEqual(F.after('cost (x) [y] {z} \\ ^$|?*', s, 0), null, s + ' is plain text');
  assert.deepEqual(F.replaceAll(text, 'night', 'day'), {text: 'day falls. day Falls, day.', count: 3});
  assert.deepEqual(F.replaceAll('a b', 'a', '$&$1'), {text: '$&$1 b', count: 1}, 'a dollar in the replacement is a dollar');
  assert.deepEqual(F.replaceAll('aaaa', 'aa', 'a'), {text: 'aa', count: 2}, 'the replaced text is not searched again');
  assert.deepEqual(F.replaceAll(text, '', 'x'), {text, count: 0}); assert.equal(F.after(text, '', 0), null); assert.equal(F.before(text, '', 9), null);
  assert.deepEqual(F.after('Ünder', 'ünder', 0), {start: 0, end: 5}, 'accented letters ignore case too');
  const big = F.count('e'.repeat(F.LIMIT + 50), 'e', 0); assert.deepEqual([big.total, big.capped], [F.LIMIT, true], 'counting stops at the limit and says so');
  assert.equal(F.count('e'.repeat(F.LIMIT), 'e', 0).capped, false, 'exactly the limit is not "more"');
});
test('Find and Replace: the mirror layer draws the current match, and it can sit over the rhyme mark and inside a note box', () => {
  const N = miniDom(), hl = new N('div');
  global.document = {createElement: x => new N(x), createTextNode: x => Object.assign(new N('#text'), {_text: String(x)}), addEventListener() {}, removeEventListener() {}, activeElement: null};
  const ta = Object.assign(new N('textarea'), {value: 'Night [x2] night falls', selectionStart: 0, selectionEnd: 0, scrollTop: 0, scrollLeft: 0});
  const m = AppMirror.create({textarea: ta, el: hl, document: global.document});
  const found = () => hl.all(n => (n.className || '') === 'fmark'), marks = () => hl.all(n => n.tag === 'mark');
  assert.equal(found().length, 0); assert.equal(hl.textContent, '', 'nothing is drawn until there is a match');
  m.setFind({start: 11, end: 16}); assert.deepEqual(found().map(n => n.textContent), ['night']); assert.equal(hl.textContent.replace('​', ''), ta.value, 'the text itself is unchanged');
  m.setMark({start: 12, end: 14}); assert.equal(found()[0].all(n => n.tag === 'mark').length, 1, 'a rhyme mark inside the match stays inside it'); assert.equal(marks()[0].textContent, 'ig');
  m.setMark({start: 8, end: 13}); assert.equal(marks().length >= 1 && found().length === 1, true, 'a rhyme mark that straddles the edge still shows, and so does the match');
  m.setMark(null); m.setNotes(true); m.setFind({start: 7, end: 9}); assert.equal(hl.all(n => n.className === 'bnote')[0].all(n => n.className === 'fmark').length, 1, 'a match inside a [note] is drawn inside its box');
  for (const bad of [{start: 5, end: 5}, {start: 9, end: 3}, {start: 20, end: 99}, {start: -2, end: 4}]) { m.setFind(bad); assert.equal(found().length, 0, JSON.stringify(bad) + ' draws nothing'); }
  m.setNotes(false); m.setFind({start: 0, end: 5}); assert.equal(found().length, 1); m.setFind(null); assert.equal(hl.textContent, '', 'cleared'); m.setFind({start: 0, end: 5}); m.destroy(); assert.equal(found().length, 0, 'destroy clears it');
  const css = read('css/styles.css'); assert.match(css, /#hl \.fmark \{ background: var\(--ink\); color: var\(--bg\); border-radius: 2px; \}/, 'an inverted block in every tone');
});

function findBoot(text = '', opts = {}) {
  const globals = {Event: class { constructor(type) { this.type = type; } }, ...(opts.globals || {})};
  const b = opts.host ? bootHost({}, {globals}) : boot({}, true, {globals}), ed = b.nodes.ed;
  Object.assign(ed, {value: text, selectionStart: 0, selectionEnd: 0, setSelectionRange(a, c) { ed.selectionStart = a; ed.selectionEnd = c; }, dispatchEvent(e) { ed.emit(e.type); }});
  b.inputs = 0; ed.addEventListener('input', () => b.inputs++);
  return b;
}
const findKey = (node, key, o = {}) => { const r = {prevented: false}; node.emit('keydown', {key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => { r.prevented = true; }, ...o}); return r; };
const findFor = (b, s) => { b.nodes.findInput.value = s; b.nodes.findInput.emit('input'); b.flush(120); };
const saidNow = b => { b.flush(60); return b.nodes.status.textContent; };
const SONG = 'Night falls. night Falls, NIGHT.';

test('Find and Replace: the markup, the button next to Performance view, and the script that loads first', () => {
  const html = read('index.html'), pos = s => html.indexOf(s);
  assert.ok(pos('id="findBtn"') < pos('id="perfBtn"') && pos('id="perfBtn"') < pos('id="clearBtn"'), 'on the web: Find, Performance view, then the skull');
  assert.ok(pos('</header>') < pos('id="findPanel"') && pos('id="findPanel"') < pos('id="stripBar"'), 'the panel sits under the header, so it pushes the text down');
  assert.match(html, /<button id="findBtn"[^>]*aria-pressed="false" aria-controls="findPanel" aria-label="Find and replace"/);
  assert.match(html, /<section id="findPanel" class="find-panel" aria-label="Find and replace" hidden>/);
  for (const id of ['findInput', 'replaceInput']) assert.match(html, new RegExp('<input id="' + id + '" type="text"[^>]*autocomplete="off"[^>]*spellcheck="false"'), id + ' is a single-line field');
  assert.doesNotMatch(html, /<textarea id="(find|replace)/);
  assert.ok(pos('js/find.js') < pos('js/app.js') && pos('js/find.js') > 0, 'find.js loads before app.js'); assert.match(read('js/startup.js'), /\['find\.js', 'AppFind'\]/, 'a blocked find.js is named in the startup notice');
  const b = findBoot(); assert.ok(Object.hasOwn(b.nodes.findPanel.attrs, 'hidden'), 'closed at the start');
  const h = findBoot('', {host: true}); assert.deepEqual(h.nodes.clearBtn.movedAfter, [h.nodes.perfBtn], 'in the apps Performance view follows the "+"'); assert.deepEqual(h.nodes.perfBtn.movedBefore, [h.nodes.findBtn], 'and Find sits left of it');
  assert.equal(b.nodes.perfBtn.movedBefore, undefined, 'the web order is not changed in script');
});
test('Find: the button opens the panel with the cursor in Find; typing finds the first match from the top and counts them', () => {
  const b = findBoot(SONG), n = b.nodes; n.findBtn.click();
  assert.equal(n.findPanel.hidden, false); assert.equal(n.findBtn.getAttribute('aria-pressed'), 'true'); assert.equal(b.document.activeElement, n.findInput);
  for (const id of ['findNext', 'replaceOne', 'replaceAll']) assert.equal(n[id].getAttribute('aria-disabled'), 'true', id + ' waits for something to find');
  findFor(b, 'night'); assert.equal(n.findCount.textContent, '1 of 3'); for (const id of ['findNext', 'replaceOne', 'replaceAll']) assert.equal(n[id].getAttribute('aria-disabled'), 'false', id);
  assert.deepEqual([n.ed.selectionStart, n.ed.selectionEnd], [0, 0], 'the editor is untouched while searching');
  findFor(b, 'zzz'); assert.equal(n.findCount.textContent, 'none'); findFor(b, ''); assert.equal(n.findCount.textContent, ''); assert.equal(n.findNext.getAttribute('aria-disabled'), 'true');
  findFor(b, 'FALLS'); assert.equal(n.findCount.textContent, '1 of 2', 'any case'); findFor(b, 'falls.'); assert.equal(n.findCount.textContent, '1 of 1', 'a dot is a dot: "falls," does not match "falls."');
  n.findBtn.click(); assert.equal(n.findPanel.hidden, true, 'the header button closes it again'); assert.equal(n.findBtn.getAttribute('aria-pressed'), 'false');
});
test('Find: Next goes on and wraps, Shift+Return goes back, and Return right after typing makes the first match current instead of skipping it', () => {
  const b = findBoot(SONG), n = b.nodes; n.findBtn.click(); findFor(b, 'night');
  n.findNext.click(); assert.equal(n.findCount.textContent, '2 of 3'); assert.equal(saidNow(b), '2 of 3.');
  n.findNext.click(); assert.equal(n.findCount.textContent, '3 of 3');
  n.findNext.click(); assert.equal(n.findCount.textContent, '1 of 3'); assert.equal(saidNow(b), 'Back at the top. 1 of 3.');
  assert.equal(findKey(n.findInput, 'Enter', {shiftKey: true}).prevented, true); assert.equal(n.findCount.textContent, '3 of 3'); assert.equal(saidNow(b), 'Back at the bottom. 3 of 3.');
  findKey(n.findInput, 'Enter', {shiftKey: true}); assert.equal(n.findCount.textContent, '2 of 3');
  findKey(n.findInput, 'Enter'); assert.equal(n.findCount.textContent, '3 of 3');
  n.findInput.value = 'falls'; n.findInput.emit('input'); findKey(n.findInput, 'Enter'); assert.equal(n.findCount.textContent, '1 of 2', 'typed and pressed Return before the search ran: the first match, not the second'); assert.equal(saidNow(b), '1 of 2.');
  findKey(n.findInput, 'Enter'); assert.equal(n.findCount.textContent, '2 of 2');
  findFor(b, 'zzz'); n.findNext.click(); assert.equal(saidNow(b), 'No matches.');
  findFor(b, ''); n.findNext.click(); assert.equal(saidNow(b), 'Type what to find.'); assert.equal(b.document.activeElement, n.findInput);
  findFor(b, 'only'); b.nodes.ed.value = 'only one only'; findFor(b, 'one'); n.findNext.click(); assert.equal(n.findCount.textContent, '1 of 1'); assert.equal(saidNow(b), 'Back at the top. 1 of 1.', 'a single match wraps onto itself');
});
test('Replace: one match at a time, then on to the next; replacing never searches the new text again', () => {
  const b = findBoot(SONG), n = b.nodes; n.findBtn.click(); findFor(b, 'night'); n.replaceInput.value = 'day';
  n.replaceOne.click(); assert.equal(n.ed.value, 'day falls. night Falls, NIGHT.'); assert.equal(n.findCount.textContent, '1 of 2'); assert.equal(saidNow(b), 'Replaced. 1 of 2.'); assert.equal(b.inputs, 1, 'one edit, announced like typing');
  findKey(n.replaceInput, 'Enter'); assert.equal(n.ed.value, 'day falls. day Falls, NIGHT.'); findKey(n.replaceInput, 'Enter'); assert.equal(n.ed.value, 'day falls. day Falls, day.'); assert.equal(saidNow(b), 'Replaced. No more matches.'); assert.equal(n.findCount.textContent, 'none');
  const c = findBoot('a a'), m = c.nodes; m.findBtn.click(); findFor(c, 'a'); m.replaceInput.value = 'aa'; m.replaceOne.click(); m.replaceOne.click(); assert.equal(m.ed.value, 'aa aa', 'the inserted text is not searched again, so it cannot loop');
  const d = findBoot('one two'), k = d.nodes; k.findBtn.click(); findFor(d, 'two'); k.findNext.click(); k.replaceInput.value = 'x'; findFor(d, 'one'); k.replaceOne.click(); assert.equal(k.ed.value, 'x two');
  const e = findBoot('abc abc'), q = e.nodes; q.findBtn.click(); findFor(e, 'abc'); q.replaceInput.value = ''; q.replaceOne.click(); assert.equal(q.ed.value, ' abc', 'an empty Replace field deletes the match');
  const f = findBoot('no match here'), r = f.nodes; r.findBtn.click(); findFor(f, 'zzz'); r.replaceOne.click(); assert.equal(r.ed.value, 'no match here'); assert.equal(saidNow(f), 'No matches.'); findFor(f, ''); r.replaceOne.click(); assert.equal(saidNow(f), 'Type what to find.');
  const g = findBoot('x'); g.nodes.findBtn.click(); findFor(g, 'x'); g.nodes.findNext.click(); g.nodes.ed.value = 'changed'; g.nodes.replaceOne.click(); assert.equal(g.nodes.ed.value, 'changed', 'if the match is gone, Replace only moves on');
});
test('Replace All: every match in one edit, one Undo step, the editor keeps the focus, and the banner says how many', () => {
  const b = findBoot(SONG), n = b.nodes; n.findBtn.click(); findFor(b, 'night'); n.replaceInput.value = 'day'; n.replaceAll.click();
  assert.equal(n.ed.value, 'day falls. day Falls, day.'); assert.equal(b.inputs, 1, 'one edit'); assert.equal(n.findCount.textContent, 'none'); assert.equal(b.document.activeElement, n.ed, 'Undo works at once');
  assert.equal(n.hostNote.hidden, false); assert.equal(n.hostNoteText.textContent, 'Replaced 3 matches with “day”. Undo brings them back.');
  const calls = [], c = findBoot(SONG), m = c.nodes; c.document.execCommand = (cmd, ui, text) => { calls.push([cmd, text, m.ed.selectionStart, m.ed.selectionEnd]); m.ed.value = text; m.ed.emit('input'); return true; };
  m.findBtn.click(); findFor(c, 'night'); m.replaceInput.value = 'day'; m.replaceAll.click(); assert.deepEqual(calls, [['insertText', 'day falls. day Falls, day.', 0, SONG.length]], 'a single insertText over the whole text: one Undo step'); assert.equal(c.inputs, 1);
  const one = findBoot('a b'), o = one.nodes; o.findBtn.click(); findFor(one, 'a'); o.replaceInput.value = 'x'; o.replaceAll.click(); assert.equal(o.hostNoteText.textContent, 'Replaced 1 match with “x”. Undo brings them back.');
  const gone = findBoot('aa bb aa'), g = gone.nodes; g.findBtn.click(); findFor(gone, 'aa'); g.replaceInput.value = ''; g.replaceAll.click(); assert.equal(g.ed.value, ' bb '); assert.equal(g.hostNoteText.textContent, 'Removed 2 matches. Undo brings them back.');
  const none = findBoot('abc'), z = none.nodes; z.findBtn.click(); findFor(none, 'zzz'); z.replaceAll.click(); assert.equal(z.ed.value, 'abc'); assert.equal(saidNow(none), 'No matches.'); assert.equal(none.inputs, 0, 'nothing edited');
  findFor(none, ''); z.replaceAll.click(); assert.equal(saidNow(none), 'Type what to find.');
  const dollar = findBoot('cost'), d = dollar.nodes; d.findBtn.click(); findFor(dollar, 'cost'); d.replaceInput.value = '$&'; d.replaceAll.click(); assert.equal(d.ed.value, '$&', 'the replacement is taken as written');
});
test('Find: Escape or the close button closes the panel and selects the current match in the editor; the count follows edits and new documents', () => {
  const b = findBoot(SONG), n = b.nodes; n.findBtn.click(); findFor(b, 'falls'); n.findNext.click();
  assert.equal(findKey(n.findInput, 'Escape').prevented, true); assert.equal(n.findPanel.hidden, true); assert.equal(b.document.activeElement, n.ed); assert.deepEqual([n.ed.selectionStart, n.ed.selectionEnd], [19, 24], 'the match that was current');
  n.findBtn.click(); findFor(b, 'night'); findKey(n.replaceInput, 'Escape'); assert.equal(n.findPanel.hidden, true, 'Escape works in the Replace field too'); assert.deepEqual([n.ed.selectionStart, n.ed.selectionEnd], [0, 5]);
  n.findBtn.click(); findFor(b, 'night'); n.findClose.click(); assert.equal(n.findPanel.hidden, true); assert.equal(n.findBtn.getAttribute('aria-pressed'), 'false'); assert.equal(b.document.activeElement, n.ed);
  n.findBtn.click(); assert.equal(n.findInput.value, 'night', 'the Find text is kept while the page stays open'); assert.equal(n.findCount.textContent, '1 of 3');
  n.ed.value += ' night'; n.ed.emit('input'); b.flush(150); assert.equal(n.findCount.textContent, '1 of 4', 'typing in the text updates the count');
  n.ed.value = 'x'; n.ed.emit('input'); b.flush(150); assert.equal(n.findCount.textContent, 'none');
  const e = findBoot(SONG), q = e.nodes; q.findBtn.click(); findFor(e, 'falls'); q.findNext.click(); q.ed.value = 'falls once'; q.ed.emit('input'); e.flush(150); assert.equal(q.findCount.textContent, '1 match', 'the old position is not kept when the text under it changed');
});
test('Find: Performance view closes it, and Cmd or Ctrl-F opens it in the apps only, leaving the browser\'s own find alone', () => {
  const b = findBoot(SONG), n = b.nodes; n.findBtn.click(); findFor(b, 'night'); n.perfBtn.click();
  assert.equal(n.findPanel.hidden, true, 'entering Performance view closes the panel'); assert.equal(n.findBtn.getAttribute('aria-pressed'), 'false'); n.findBtn.click(); assert.equal(n.findPanel.hidden, true, 'and it cannot open while the text is on show');
  n.perfExit.emit('click', {detail: 0}); n.findBtn.click(); assert.equal(n.findPanel.hidden, false); assert.equal(n.findInput.value, 'night');
  const css = read('css/styles.css'); assert.match(css, /html\[data-perf="on"\] header > :not\(#perfExit\)/, 'the header button is hidden there with the rest of the header');
  const web = findBoot(SONG), w = web.document; const r = {p: false}; w.emit('keydown', {key: 'f', metaKey: true, preventDefault: () => { r.p = true; }}); assert.equal(r.p, false, 'a browser keeps its own find'); assert.notEqual(web.nodes.findPanel.hidden, false);
  for (const o of [{metaKey: true}, {ctrlKey: true}, {metaKey: true, key: 'F'}]) { const app = findBoot(SONG, {host: true}), hit = {p: false}; app.document.emit('keydown', {key: 'f', ...o, preventDefault: () => { hit.p = true; }}); assert.equal(hit.p, true, JSON.stringify(o)); assert.equal(app.nodes.findPanel.hidden, false); assert.equal(app.document.activeElement, app.nodes.findInput); }
  const plain = findBoot(SONG, {host: true}), p2 = {p: false}; plain.document.emit('keydown', {key: 'f', preventDefault: () => { p2.p = true; }}); assert.equal(p2.p, false, 'plain F is typing'); const sh = {p: false}; plain.document.emit('keydown', {key: 'f', metaKey: true, shiftKey: true, preventDefault: () => { sh.p = true; }}); assert.equal(sh.p, false, 'Shift-Cmd-F is left alone');
});
test('Find and Replace: styles for the panel, the one-row wide layout, the Export label under 480 px, and a dashed ring for disabled buttons in B&W', () => {
  const css = read('css/styles.css');
  assert.match(css, /\.find-panel \{ display: grid; gap: 0\.5rem;/); assert.match(css, /\.find-field input \{[^}]*font-size: 1rem;/, '16px, so iOS does not zoom');
  assert.match(css, /@media \(min-width: 900px\) \{\s*\.find-panel \{ display: flex; align-items: center; \}\s*\.find-row \{ display: contents; \}/, 'one row on a wide screen');
  assert.ok(css.indexOf('.find-panel {') < css.indexOf('/* B&W overrides.'), 'before the B&W block, which may not hold faded values');
  assert.match(css, /:root\[data-tone="hc-bw"\] \.find-btn\[aria-disabled="true"\] \{ opacity: 1; outline: 2px dashed var\(--bg\); outline-offset: -4px; \}/);
  assert.match(css, /@media \(max-width: 479px\) \{\s*#save:not\(\.flashing\) #saveLabel \{ display: none; \}/, 'seven icons fit at 393 pt');
});
