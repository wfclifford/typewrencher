/*
 * startup.js - says so on the page when part of the app did not load.
 * Typewrencher. Dedicated to the public domain under CC0 1.0 (see LICENSE).
 *
 * A content blocker, a bad connection or a damaged file can stop one script from loading, and then nothing starts and the
 * page looks as if it is still loading. Once the page has loaded this checks that every script defined what it should and
 * that app.js reached its end (it sets data-ready on <html>). If not, the notice in index.html is shown, naming the files,
 * with a Reload button. This file stays tiny and has no dependencies, so it works when the others do not.
 */
(function () {
  'use strict';
  const EXPECTED = [
    ['license.js', 'CMU_LICENSE'], ['version.js', 'AppVersion'], ['preferences.js', 'AppPreferences'], ['syllables.js', 'SyllableCounter'],
    ['rhymes.js', 'Rhymes'], ['mirror.js', 'AppMirror'], ['rhymes-ui.js', 'RhymePanel'], ['dictionary.js', 'CMUDictionary'],
    ['host.js', 'AppHost'], ['find.js', 'AppFind'], ['editor.js', 'AppEditor'], ['dialogs.js', 'AppDialogs']
  ];
  function check() {
    if (document.documentElement.getAttribute('data-ready') === '1') return;
    const missing = EXPECTED.filter(pair => typeof globalThis[pair[1]] === 'undefined').map(pair => 'js/' + pair[0]);
    if (!missing.length) missing.push('js/app.js'); // everything else is there, so app.js itself did not load or stopped early
    const box = document.getElementById('loadFail'), message = document.getElementById('loadFailMsg'), reload = document.getElementById('loadFailReload');
    if (!box || !message) return;
    message.textContent = "Typewrencher didn't finish loading, so counts and other features may not work. Missing: " + missing.join(', ') +
      '. A content blocker may be stopping it. Reload to try again.';
    if (reload) reload.addEventListener('click', function () { location.reload(); });
    box.hidden = false;
  }
  if (document.readyState === 'complete') check(); else window.addEventListener('load', check);
})();
