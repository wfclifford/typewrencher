# Backlog

Personal working list for Typewrencher. This project does not take issues, pull requests or feature requests; forks are welcome.

## Design principles

- **Focused writing environment.** A main goal on every platform. Keep people inside the UI whenever possible.
- No `alert()` or `confirm()` dialogs, no new tabs or windows, and no sending people to settings or docs elsewhere.
- Feedback is inline: button labels, the status line, the drawer. No modals or toasts.
- Accessibility fixes live in the app, not in instructions for changing browser settings.
- The iOS share sheet for export is the one accepted exit, because iOS offers no other way to save a file. New features that need to leave the writing surface (file pickers, in-place save, outbound links) face a higher bar.

**Status key:** Ready (decided, build on "build it") · Idea (documented or proposed, not scheduled) · Testing (shipped, needs verification) · Done · Rejected

## Ready

- **Delete files from the files drawer (Mac app only).** Decided: the file moves to the macOS Trash (not permanent delete), with Undo. Hover or focus shows a trash button in place of the date; first click arms it as "Delete?" for 4 seconds; second click trashes the file and the bar under the header shows "Moved “name” to the Trash." with Undo and Dismiss for about 8 seconds. No dialogs. Needs a new bridge message pair (`trash` and `untrash`, additive to protocol 1). Open points: sandbox write access to the folder, whether Undo can move the file back out of the Trash under the sandbox, deleting the open document (switch to a new empty document, cancel autosave), and iCloud or in-use files. Mockup approved; the Mac session prompt is written. Must be built and checked on the Mac.

## Idea

- **"Set as default" in settings.** A button in the settings drawer that saves every setting as it is currently configured (tone, theme, font, text size, wrap, page width, counts, dictionary and Rhymes options, and the rest) as the person's own defaults, so "Reset to defaults" returns to those instead of the built-in ones (retro_term, Dark, Mono and so on). Per-device, like the other settings. Open questions: a way to go back to the built-in defaults, what the button label shows once it has been used (inline, no dialogs), whether Mac-only settings such as the files drawer are included, and how it should work with the host bridge on Mac and iOS.
- **Proper nouns switch for rhyme suggestions.** *Include proper nouns* in the rhyme options; on by default, so nothing changes for existing users, and off hides names and places from the suggestions. CMUdict is all lowercase with no proper-noun flag, so this needs a new data file built by a tool from public-domain sources (US Census and Social Security names for first names and surnames, plus countries and major cities), loaded with the rhyme data and cached for offline use. Words that are also common words (rose, will, mark, grace, hope, bill) stay: a word counts as a proper noun only if it is on the list and not common by frequency, and the help text says so. It filters results, so the dictionary and its cache are untouched. Brands and rarer places will be missed. Decisions made: default on; first names, surnames and places. Page-only: no native code, and the apps pick it up when rebuilt. Rough effort: one session for the switch, filter and tests, one more for sourcing, license-checking and sanity-checking the list.
- **Lyrics: section awareness.** Builds on the bracket rule (shipped). Treat `[Verse]`, `[Chorus]` or `Bridge:` lines as stanza starts and show a syllable subtotal per section. Plain text only.
- **Lyrics: line-match view.** Compare verse 2 to verse 1 line by line and flag lines whose syllable counts differ, so lyrics fit the same melody. Uses sections.
- **Lyrics: internal rhyme highlighting.** Link matching sounds inside and across lines. Related to the alliteration and assonance idea below.
- **Syllable targets per line.** Pick a form (haiku 5-7-5, tanka, limerick, or a custom count) and the gutter shows whether each line is on target, short or over. Builds on the existing line counts; forms live in a small list in settings. Stays inside the editor.
- **Rhyme scheme labels.** Letters in the margin (A, B, C) showing the scheme, such as ABAB or AABB, found by matching line endings with the rhyme engine. Computed on the device. Needs the rhyme dictionary loaded; decide what to show when it is off (the mockup hides the column). Mockup: a small letter badge beside each line's syllable count, same letter for lines that rhyme, letters distinguished by style as well as color (filled, outlined, tinted), a dim dot for a line with no rhyme partner, and a one-line scheme summary under the editor (for example ABAB). Mocked in the planning chat; not built.
- **Stress and meter.** CMUdict marks stressed syllables, so a line's stress pattern could be shown and checked against a meter such as iambic pentameter. The most ambitious idea. Needs care with words that have several pronunciations (the app already marks those "variable").
- **Focus mode.** Dim every line except the current one. A small CSS and JS change that fits the focused-writing goal on every platform.
- **Read it aloud.** Read the text or the current line with the device's built-in voice so people can hear the rhythm. On-device and offline on Apple platforms. Needs a clear stop control; check it works inside the Mac web view.
- **Alliteration and assonance highlights.** Optional marks, like the rhyme mark, for repeated sounds. Cheap once the phoneme data is loaded for rhymes.
- **Skull button on Mac and iOS: hold to bury, with a Graveyard.** Today the skull is "+" (New) in the Mac app and erases text in browsers. Idea: bring the skull back on Mac and iOS as a fun, safe "start over". Press and hold fills a ring around the skull; releasing early cancels, holding through clears the document; the button then reads "Undo" for a few seconds (inline, no dialogs). Erasing keeps the old text as a dated file in a "Graveyard" (the Trash on the Mac; a recoverable list in the files drawer on iOS), so nothing is lost. Extras to consider: text dissolving with the jaw rattling (skipped under reduced motion), "Last words: N syllables" in the status line, a shake-to-bury gesture on iOS (needs an off switch). Not scheduled; decide how it relates to "+" New before building.
- **Autism-friendly improvements.** Documented in the Docs artifact "Autism-friendly improvements for Typewrencher".
- **Safari Tab behavior.** Safari skips buttons and toggles by default. In-app fix only (no README note or browser-settings instructions), such as `tabindex` on the controls. Unverified in Safari.
- **Node 24 upgrade.** Bump the GitHub Actions versions in `.github/workflows/pages.yml`. Effort is documented in the Docs artifact "Upgrading GitHub Actions to Node 24".

## Testing

- **Bracketed notes.** Boxed in the mirror layer (`js/mirror.js`, class `bnote`; not `note`, which is a footer style): tint in the Cool/Warm/Grey tones, solid gradient outline in the monochrome tones; `syl-notes` switch, on by default; kept in Performance view. Web changes only, no bridge message. Checked in Chromium (Light, Dark, B&W, terminal, Performance view); not yet on Safari, Firefox or the native apps.
- **Performance view.** Monitor button; text only, read-only and scrollable; floating corner button (monitor icon, 44 px tap area) and Escape return, no header row or page border; screen kept awake through the Screen Wake Lock API; leaves the view when the text is replaced. Web changes only, no bridge message. Checked in Chromium (web, phone width, and with a stand-in host bridge for the button order) and in tests. Still to try on devices: Safari on the Mac, Safari and the iPhone and iPad apps (does the screen stay awake inside the app's web view, and does no keyboard appear), and the Mac app (New and Open from the menu while in the view). If the web view refuses the wake lock, add a small native message for it.
- **Lost-text protection (browsers only).** A draft kept in `localStorage` (on by default, a switch in Display Options) and restored with a top banner (dismissible, timed); a dot on the .txt button while text is not exported; the browser's own leave-site prompt while such text exists. Nothing runs in the Mac, iPhone or iPad apps. Checked in Chromium and in tests. Still to try: Safari on the Mac, Safari on iPhone and iPad (the prompt is expected to be skipped there, the draft is the safeguard), Firefox, and the native apps to confirm nothing changed. Note for the design principles: the leave-site prompt is the browser's dialog, not ours, and appears only when text would be lost.
- **Tab key.** Display Options: *Tab key* (Moves on, Tab or Spaces; Moves on by default, so nothing changes until someone chooses) and *Tab width* (1 to 8, with a stepper; the number of spaces typed and how wide a tab character looks: `--tab`, shared by the editor, `#measure` and the mirror layer so highlights stay aligned). Tab types at the caret; with a selection it indents the lines it touches and never replaces the selection, Shift+Tab takes one level off; Escape, then Tab, moves on, so the keyboard is never trapped. Each Tab is one Undo step (through `execCommand('insertText')`, with a plain edit as the fallback). Web changes only, no bridge message. Checked in Chromium with real key events (indent a selection, one Undo, Escape then Tab, spaces mode, the tab width in all three layers, the Settings controls at phone width) and in tests, and in the iPhone and iPad app's web view in the simulator (the edits and keys work; there the web view had no real focus, so only the fallback edit ran and Undo could not be tried). On an iPad with a hardware keyboard, Tab then Cmd-Z passes (owner, 2026-12-11; the owner did not list further steps, so this records that check only). In the Mac app, the Tab key reaches the page and Escape then Tab leaves the editor (owner, 2026-12-11; no further steps were listed). Still to try: Safari on the Mac and Firefox (the website).

## Done
- Blocked script fix: uBlock Origin's filter `/js/counter.js?` (a web hit-counter rule) blocked the syllable counter, so the app never started and "Loading dictionary" spun. `js/counter.js` is now `js/syllables.js`, a test rejects script names that common blocklists match, and `js/startup.js` shows an inline notice (naming the missing files, with Reload) if any script fails to load. Confirmed fixed by the owner with uBlock Origin on.
- Link previews for `typewrencher.app` (description, Open Graph tags, `icons/social-preview.png`, 1200x630): the Slack card looks right, confirmed by the owner.
- Page title is now "Typewrencher™: A plain text editor for songwriters and poets." The Home Screen label and manifest name stay "Typewrencher".
- Live site moved to the custom domain `typewrencher.app` (GitHub Pages, DNS at Namecheap, HTTPS enforced). The old `wfclifford.github.io/typewrencher/` address redirects to it. Browsers keep settings and drafts per address, so anything saved at the old address does not appear on the new one.
- Export marker and removing counts on Open: exports with counts or totals start with `Typewrencher Export: <name>`, which shows in the saved file only. Opening one in a browser removes the marker line, summary and counts, so the editor shows the original text; the Mac app, and older exports without the marker, show a "Remove counts / Keep" bar instead. Tried in the web app by the owner and works. Not yet tried in Safari on iOS or the Mac app.
- Keyboard-open Rhymes layout (header line plus one or two chip rows, switching at 420px visible height): tried by the owner on a real device and passes.
- Live Pages deploy at the `typewrencher` address: confirmed working.
- **Width controls (desktop and tablet).** Settings control with a few fixed steps (Narrow, Standard, Wide; Standard equals today) that widens the UI and line length. Today `.app` has `max-width: 62rem`; drive that from an app-wide per-device setting. Show it only on wide screens (desktop, Mac, iPad); hide it on phones and narrow windows. Check that the syllable gutter, line wrapping and per-line counts stay aligned at every step, font and size. Standard must look exactly as it does now. Add tests. Released in 0.1.17. Checked by the owner on iPad and iPhone; the Mac app check is still open (see `mac/HANDOFF.md`).

- **Lock Rhymes height.** Settings toggle (per-device, off by default) that holds the Rhymes panel at its tallest setting even when there are few or no rhymes, so the editor above it stops resizing while typing. Desktop layout: panel `max-height` is 9rem in `.rhyme-panel`, so give it that as a fixed height when locked. Keyboard-open layout (`html.kb`): the tall row set is `max-height: 4.7rem` under `kb-tall`; lock it to that only when `kb-tall` applies, never on short viewports, and keep the editor's three-line minimum. Only when the panel is open. Follow the existing settings pattern, add the toggle to the drawer, and add tests. Check on real iOS devices; the keyboard-open layout is still unverified there. Released in 0.1.17. Checked by the owner on iPad and iPhone; the Mac app check is still open (see `mac/HANDOFF.md`).
- **Mac app: move Open between the files drawer and New.** In the Mac app's top controls, put the Open button between the files drawer button and the "+" (New) button. The order becomes: files drawer, Open, +, name field, Export, Settings. Mac app only: browsers keep their current layout. Update tests. Checked in the running Mac app by the owner.

- "Done" success label: the `.txt` button reads "Done" on downloads, the iOS share sheet and native saves; the status line and accessible name say "Done title.txt".
- Version in About: last line of About shows `Version 0.1.N · build <id>`. The build id changes with every code change (`tools/stamp.js`); the release number counts merges on `main` that changed a site file and is set only in the deployed copy (`tools/build-site.js --release`). Local and pull request builds show `dev`.
- Content Security Policy, block cursor (retro_term, retro_amber), per-line cache, e-ink tone, high-contrast yellow tone.
- New defaults: retro_term, Dark, Mono.
- First-run welcome (drawer open, About expanded).
- Rename to Typewrencher, wrench icon, tagline "Typewrencher wrenches words."
- GitHub Pages deploy through Actions.

## Rejected

- **OpenDyslexic font.** Removed at the owner's request after issues were found. Do not re-add unless asked.
- **File System Access in-place save.**
- **Custom pronunciation file** and an **easter-egg trigger for e-ink.**
- **iOS AutoFill changes.** Leave alone.

## Notes

- Name site files so blocklists do not match them: avoid `counter`, `stats`, `analytics`, `tracker`, `ads`, `beacon`, `pixel`, `metrics`, `telemetry`, `banner`, `popup` and `widget` as script names (a test enforces this).
- Other color-tone ideas (Sepia, Typewriter, Night, Solarized, Nord, Gruvbox, pastel, Blueprint, Forest, punk) are documented only.
- The native Apple app is tracked separately.
- Installed copies keep the old icon and manifest until reinstalled.
