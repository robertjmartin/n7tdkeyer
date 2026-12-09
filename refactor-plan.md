# N7TD Logger — prototype to production: review and work plan

Status: plan for review. No code in this pass.
Scope: `prototype/` (the clickable reference the product will be built from).
Contract: [`logger.md`](logger.md) and [`loggerUI.md`](loggerUI.md) define behaviour;
`prototype/AGENTS.md` defines the keyboard and UX invariants. **The app must behave
exactly as it does today** through this work. Every work item below is judged against
that, not against how modern the code looks afterwards.

---

## 1. Definition of done

The foundation is "solid" when all of the following are true:

1. Modules have one direction of dependency and the boundary is enforced by a check,
   not by convention (no script order, no globals).
2. Domain logic (parse, derive, export, corrections, macros) runs in Node with no DOM
   and no storage, covered by tests.
3. One render pipeline: an action changes state and names the effects it needs; it never
   calls another screen's `renderX()`.
4. Every user-facing string comes from a locale catalog; no string is stored in the log
   as English-only text.
5. Components have a written contract (props in, intents out), so a screen can be
   replaced without touching its neighbours.
6. The persisted schema has a version and a migration path; existing logs keep loading.
7. A golden-master suite proves transcript → QSO → ADIF/sidecar output is unchanged,
   and a headless suite proves the keyboard model is unchanged.
8. No runtime dependencies (unless deliberately adopted at the Phase 5 gate), no
   network calls, no hidden global state.

---

## 2. What exists today

Measured on the current tree (uncommitted placeholder change included).

| Fact | Value |
| --- | --- |
| Files | 18 classic scripts, 1 stylesheet, 1 HTML page; ~7,100 lines (~5,600 JS) |
| Module system | none — `var`/`function` globals, load order set by `<script>` order in `index.html` |
| Largest modules | `audio.js` 1,161 · `keyerlink.js` 1,001 · `linepane.js` 527 · `serial.js` 454 · `events.js` 387 |
| Shared mutable state | `db` (persisted) and `ui` (ephemeral) in `state.js`, written directly from 12 modules: **77 assignments to `ui.*`**, 18 to `db.*` |
| Cross-module render calls | ~125 `renderX()` references across 12 modules; e.g. `composer.js` drives `renderOperate`, `renderTranscript`, `renderStation`; `keyerlink.js` drives `renderStation`, `renderBanner`, `renderSettings`, `renderDiagnostics` |
| Lines containing DOM lookups | `settings.js` 43, `events.js` 36, `sessions.js` 18, `operate.js` 11, `audio.js` 10 |
| User-facing strings | 78 `toast()` literals plus labels/hints/notices embedded in every template string |
| Tests / lint / CI | none. No `package.json`, no build, no type checking |
| Network | none (verified: no `fetch`, `XMLHttpRequest`, `WebSocket`) |
| Docs vs code | drifted — `loggerUI.md` "Prototype deltas" still calls the Keyer simulated and the v2 protocol unimplemented, while `serial.js`/`keyerlink.js` implement both |

What is already good, and should be kept rather than rewritten:

- `repository.js` is a real interface (`open/load/save/flush`) with diffed writes and a
  clean error hook.
- `serial.js` is a real seam: two adapters behind one transport contract, frame codec
  separate from frame meaning.
- `parse.js` and `export.js` are pure and DOM-free; `serial.js` and `repository.js` are
  already module-wrapped and `module.exports`-aware.
- `audioState.endReason` stores a **reason code** and maps it to text at render time —
  the pattern the rest of the strings should follow.
- The keyboard model is documented and deliberate; it is the most valuable asset here.

---

## 3. Findings

Ordered by how much they cost future work, with the work item that fixes each.

### A. No module boundary, so everything is global (F1 → W1.1)
`index.html` script order *is* the dependency graph. `app.js` must be last, `util.js`
first, and any new file must be inserted in the right place. Functions resolve by hoisting,
so nothing catches a missing or renamed symbol until runtime. This makes every other
refactor riskier and blocks tree-shaking, type checking and test isolation.

### B. Rendering is a web, not a pipeline (F2 → W2.2, W2.3)
There is no render owner. A mutation is followed by an ad-hoc set of `renderX()` calls
chosen by whichever module made the change, and those functions call other modules'
renderers in turn. Examples: `keyerlink.js` renders Operate, Settings and Diagnostics;
`transcript.js` calls `renderBanner` and `renderQsoBar`; `audio.js` calls `renderLog`.
Consequences: re-render storms on a single keypress in review mode, focus fixups with
`setTimeout(..., 0)`, and no way to know what a change will repaint.

### C. State is written from everywhere (F3 → W2.1, W2.2)
77 direct `ui.*` writes across 12 modules. Nothing owns transitions: e.g. entering a
session manually clears eight `ui` fields in `sessions.js` (twice, in two functions);
`linepane.js` alone makes 25 `ui.*` assignments. `ui.sending` is derived in `keyerlink.js`
from the send queue, while `stopSend()` in `composer.js` acts on it. This is the actual
reason features are hard to add — not the absence of a store library.

### D. Layer leaks in both directions (F4 → W1.5, W1.6, W1.7)
- `keyerlink.js` (protocol + queue + timing) reads `#input` and `#lineText`, calls
  `selectedLine()`, renders `#btnPaddleMute`, and produces HTML (`keyerLineInkHtml`).
- `audio.js` (recorder/player/storage) holds 30 render functions, UI text, and a DOM
  `<audio>` element inside `audioState.playing.el`.
- `state.js` (state) owns `toast()`, which is presentation, and `sessionTitle()`, which
  is a UI label with a fallback string.
- `util.js` mixes DOM helpers, UTC formatting, escaping and download side effects.

### E. Duplicated and mislocated queries (F5 → W1.3, W2.4)
`findLineById` (linepane) and `keyerLineById` (keyerlink) are the same function;
`liveQso`, `previousQsoFor` live in the line-pane UI but are used by Log and events;
`openDerived()` (operate) and the opener lookup in `logQso()` (composer) duplicate the
same scan over `db.lines`; `sessionLines()` re-resolves the correction chain on every
call, including inside render loops.

### F. Two sources of truth for an open QSO (F6 → W2.1)
`ui.openQso` and `line.opener` both describe the same fact. `logQso()` sets
`opener.opener = true`; corrections copy `qsoId`; deletion and session entry clear one
but not the other. Any new feature touching QSO membership has to know both.

### G. Persistence has a latent aliasing bug (F7 → W2.6)
`save()` hands the **live** `db` object to `repository.save()`, which stores it as
`_pending` and hashes it later in `_persist()`. A mutation between the call and the
flush changes the snapshot being written, and `JSON.stringify` can observe a
half-mutated object. Today the UI thread usually hides this; with any async action
(import, sync, undo) it becomes a real data bug. Fix: snapshot on save (clone), and make
mutations go through one action boundary.

### H. Schema changes are migrational deletions (F8 → W1.4)
`normalizeDb()` patches records in place and deletes fields (`l.ts`,
`settings.server/sync*`). There is a `version: 1` in the record and `DB_VERSION` in the
repository, but no migration chain and no fixture proving an old log still loads.

### I. Strings are welded into code and into stored records (F9 → W3.1–W3.4, W3.6)
78 toast literals, labels inside template strings, and — worse — **notice lines are
persisted English text** (`noticeLine('QSO logged · ' + call)`), so the log itself would
freeze a language. Same for `audioState.status`-adjacent labels that already got this
right via `endReason`. Strings are also concatenated (`'Take ' + n + ' of ' + total`),
which no translator can reorder.

### J. Formatting is locale-hostile (F10 → W3.4)
Manual `pad2`, `toFixed(3)`, `' · '`, `'WPM'`, `'Hz'`, `fmtBytes` returning `'MB'`, and
`toUpperCase()` applied to operator input. Some of this is domain (`CW` convention, UTC,
ADIF dates, filenames) and must stay fixed; some is presentation and must be localized.

### K. HTML is built by string concatenation and trusted escaping (F11 → W4.3)
`esc()` is used in 80+ places, inconsistently, and every new template is one missed
call away from injected markup. The fix is construction (`textContent`, DOM APIs) for
all operator/parsed data, with `innerHTML` reserved for static markup.

### L. Focus and `aria-live` are handled implicitly (F12 → W2.5, W4.5)
Focus is restored by scattered `focusInput()`/`setTimeout` calls, and the transcript
`<ol>` carries `aria-live="polite"`, so every re-render re-announces up to 400 lines to
a screen reader. The keyboard model deserves explicit effect types (`focus:input`,
`focus:linePane`, `restore:control`) and a live region that speaks only the new line.

### M. No safety net (F13 → W0.*)
There is no way to prove "behaves exactly as before": no fixtures, no tests, no
headless keyboard suite. The README has a CDP harness that can be scripted — that is the
cheapest possible starting point.

### N. Docs have drifted from code (F14 → W0.1, W6.5)
`loggerUI.md` (45 KB) is the de-facto spec and is now wrong about the Keyer. Anyone
building on the prototype will make decisions from it. Reconcile before freezing
fixtures, then keep it under review.

### O. Production gaps (F15 → Phase 6)
No global error handler, no storage-quota path, no `navigator.storage.persist()` (the
core doc requires it), no service worker/offline packaging, no CSP, no data-erase
action, no cross-tab coordination beyond `onversionchange`, no performance budget, and
`localStorage` legacy migration with no removal date.

---

## 4. Target architecture

```
src/
  domain/                    # pure: no DOM, no storage, no timers, no globals
    model.js                 # record shapes, defaults, normalizers, idle schema
    corrections.js           # revise-chain resolution, stamps
    derive.js                # deriveQso, provenance (from parse.js)
    parse.js                 # calls, reports, refs, grid, state (existing, renamed)
    macros.js                # token resolution
    export/
      adif.js                # ADIF 3.1.4 writer (existing)
      transcript.js          # sidecar writer (existing)
      lint.js                # ref validation (existing)
  platform/                  # browser edges; no UI, no business rules
    storage/
      log-repository.js      # existing interface, + migration runner, + clone-on-save
      audio-repository.js    # takes/chunks
    serial/
      framing.js             # marker/LEN/CRC codec (from serial.js)
      web-serial.js          # real adapter
      simulated.js           # simulator adapter
      transport.js           # the interface both adapters satisfy
    keyer/
      protocol.js            # opcodes, token codec, prosigns, ERR/ABORT names
      client.js              # connection, send queue, paddle timing, mute — state machine,
                             # emits events, touches no DOM
    audio/
      recorder.js            # getUserMedia + MediaRecorder + chunking
      player.js              # WebM playback, padding, parts
      devices.js             # enumerate/permission/test
  app/                       # orchestration; the only layer that knows both sides
    store.js                 # state + dispatch + subscribe (see §5.1)
    selectors.js             # activeSession, sessionLines, openDerived, lineIndex…
    actions/
      session.js  line.js  qso.js  keyer.js  audio.js  settings.js  diagnostics.js
    effects.js               # effect types: render, toast, focus, persist, play, download
    boot.js                  # open stores, migrate, hydrate, first render
  i18n/
    en.js                    # the catalog (namespaced keys)
    index.js                 # t(key, params), plural rules, formatters
    format.js                # UTC date/time, duration, bytes, numbers (Intl)
  ui/
    shell/
      render.js              # the single render pipeline (effect consumer)
      focus.js               # focus policy from AGENTS.md, in one place
      keyboard.js            # global key map (Alt+1…5, Ctrl+M, Ctrl+↑/↓)
      router.js              # screens, tab state
    screens/
      operate/  sessions/  log/  settings/  diagnostics/
    components/              # station-strip, banner, transcript, qso-bar, macros,
                             # playback-bar, line-pane, toast, tx-ink
    styles/                  # tokens.css, base.css, layout.css, screens/*.css
```

**Dependency rule (enforced by lint, W1.7/W6.5):**

```
ui ──▶ app ──▶ domain
        │
        └────▶ platform        domain ──▶ (nothing)
```

- `domain` may import only `domain`.
- `platform` may import `domain` types, never `app` or `ui`.
- `ui` may import `app` (actions, selectors, store) and read-only domain types; it may
  not import `platform` directly.
- Nothing imports `ui`.

**Component contract (W4.1):**

```
render(props) -> Node | DocumentFragment      // idempotent, no store access
props: { state subset via selector, t, format, handlers: { "line-save": fn } }
```

The shell owns the subtree; a component owns exactly its container and emits intents
through `data-action`, never by calling another component. That is what makes a screen
replaceable — including by a framework later.

**Store contract (W2.1):**

```
store.getState()                     // { log, ui, keyer, audio, status }
store.dispatch(action)               // one action = one transition
store.subscribe(listener)            // listener(state, effects)
selectors.*                          // every read the UI needs, memoised
```

---

## 5. Decisions you asked for

### 5.1 Do we need a central store — Zustand, Redux, something else?

**Yes to a central store; no to both libraries, for now.**

- The app already has a store: `db` + `ui`. The problem is that it is unowned and
  writable from anywhere. Moving the same two objects behind `getState/dispatch/subscribe`
  and a set of actions fixes the maintainability issue. That is roughly 100 lines.
- **Redux** is a poor fit: the durable log is already an append-only, revisioned record
  set with a diffing repository; time-travel, middleware chains and action-type
  boilerplate buy nothing here, and a 400-line transcript in a normalized store is the
  wrong shape.
- **Zustand** is fine but premature: it is a dependency whose main value shows up when
  React is adopted (`useSyncExternalStore`). Its vanilla `createStore` is a legitimate
  future swap precisely because the contract above is compatible.
- What matters far more than the library is **the effect split** (W2.2): today an action
  both mutates state and calls `renderX()`. In the target, an action returns
  `[render('operate'), toast('…'), focus('input')]` and the shell executes it. That is
  the piece that makes new features cheap, and no library provides it for us.

**Recommendation:** hand-rolled `app/store.js` + actions + selectors now; revisit
Zustand only if/when React is adopted, or if devtools/middleware are actually needed.
Adopt `structuredClone` snapshots on save to close F7.

### 5.2 Is it time for Solid or React?

**Not as the first step. Do the modularisation and the render pipeline first, then
decide at an explicit gate with a one-screen spike.**

Reasons:

1. **The hardest invariants are imperative.** Arrow keys own selection *unless* the text
   is dirty, carets land at end-of-line, focus moves into the pane on navigation,
   `Esc` exits, re-renders must not drop focus. This is exactly the behaviour a VDOM or
   reactive port rewrites first and regresses quietly.
2. **A framework port now would move the mess, not remove it.** With globals, no
   fixtures and no tests, 100% of the UI would be rewritten while the domain/platform
   entanglement (F4) stays. Highest risk, lowest incremental value.
3. **Phases 1–4 are prerequisites either way.** A framework over `domain/` +
   `platform/` + a store is a pleasant port; over today's tree it is a rewrite.
4. **A build step arrives in Phase 1 regardless**, so the "no build step" objection does
   not force a framework decision early.

At the gate (Phase 5), the criteria are: does the spike keep the keyboard checklist
green, does it cut lines of code, what is the bundle cost, and can one screen be adopted
without touching the others? If yes:

- **Solid** is the better fit for this app: fine-grained DOM updates match today's
  targeted rendering, ~7 KB, no diffing to fight over focus/caret, and the store above
  maps to a signal-backed store cleanly.
- **React** is acceptable if team familiarity or ecosystem (future tables, charts, sync
  UI) dominates; then Zustand + `useSyncExternalStore`. Budget the bundle accordingly.
- Port **Settings or Diagnostics** first — they are the least focus-sensitive screens —
  and never Operate as the proof.

**Recommendation:** stay vanilla through Phase 4; then spike one screen in Solid; adopt
only if the checklist and the diff both improve.

---

## 6. Work items

Sizes: XS < 0.5 d · S ≈ 1 d · M ≈ 2–3 d · L ≈ 4–6 d · XL > 6 d. Estimates are rough and
for one developer; they exist to order the work, not to be quoted.

### Phase 0 — Safety net (do first, ship nothing user-visible)

| ID | Item | Size | Depends |
| --- | --- | --- | --- |
| W0.1 | Reconcile docs with code; freeze the behaviour checklist | M | — |
| W0.2 | Dev tooling: `package.json`, static dev server, `node --test` | S | — |
| W0.3 | Golden-master fixtures for parse/derive/corrections/export | M | W0.1, W0.2 |
| W0.4 | Headless keyboard + smoke suite (Playwright) | M | W0.2 |
| W0.5 | Lint, format, `tsc --checkJs --noEmit`, CI on every push | S | W0.2 |

**W0.1** Update `loggerUI.md` "Prototype deltas" and `AGENTS.md` to the code as it is
(WebSerial + v2 protocol are implemented; `serial.js` is the seam). Then write
`docs/behavior-checklist.md` from `loggerUI.md` + `AGENTS.md`: one line per observable
rule (key, focus, notice, export name, timing constant). This list is the acceptance
test for every later item.
*Accept:* no statement in the docs contradicts the code; checklist reviewed.

**W0.2** Add `package.json` with **devDependencies only**, `npm run dev` (a static
server), `npm test` (`node --test`), `npm run check` (lint + types). The app itself keeps
running from `python3 -m http.server` during Phase 0.
*Accept:* `npm test` runs and reports zero tests; CI green.

**W0.3** Script the existing CDP harness (README) to drive the prototype through
recorded scenarios and dump `db.qsos`, `db.lines`, ADIF files and sidecars as fixtures.
Cover: call + report + refs + state + grid; correction chains; multi-ref ADIF; UTF-8
call comments (byte length); stopped send (`ink`, `aborted`); notice lines; deleted QSO.
*Accept:* fixtures checked in; a runner compares prototype output byte-for-byte.

**W0.4** Playwright suite that types in the real page: arrows enter/exit review, caret at
end, dirty text keeps arrows for the caret, `Esc` closes, `Ctrl+Enter` logs, `Ctrl+1..8`
macros, `Alt+1..5` screens, focus lands back in the composer after each action.
*Accept:* suite green against the prototype, and it fails if focus handling is broken.

**W0.5** ESLint (no-restricted-globals, import boundaries as a no-op placeholder),
Prettier, `checkJs` with JSDoc typedefs for the record shapes.
*Accept:* clean run; types cover `line`, `qso`, `session`, `settings`, repository and
transport interfaces.

**Exit criterion:** any later change can prove "same behaviour" by running `npm test`.

### Phase 1 — Modules and layers (behaviour identical)

| ID | Item | Size | Depends |
| --- | --- | --- | --- |
| W1.1 | ES modules + Vite (dev + build), delete script-order dependency | M | W0.2 |
| W1.2 | Move pure modules to `domain/`, named exports, no globals | S | W1.1 |
| W1.3 | Extract model + normalization from `state.js`; add selectors | M | W1.2 |
| W1.4 | Storage layer: migrations, versioned schema, clone-on-save | M | W1.3 |
| W1.5 | Split Keyer: protocol / client (no DOM) / tx-ink component | L | W1.1, W1.3 |
| W1.6 | Split audio: recorder / player / devices / take store; UI out | L | W1.1, W1.3 |
| W1.7 | Split event binding per screen; shared keyboard map; import lint | M | W1.5, W1.6 |

**W1.1** `<script type="module">`, `src/` tree from §4, Vite for dev and a production
build. Runtime stays dependency-free. Keep `index.html` DOM structure and ids intact so
CSS and the W0.4 suite keep working. Update `README.md`, `AGENTS.md`, `runlocal`.
*Accept:* build output runs from a static server; W0.3/W0.4 green; no global functions.

**W1.2** `parse.js` → `domain/parse.js`, `export.js` → `domain/export/*` with explicit
imports of the formatters they used to inherit (`pad2`). Add unit tests directly against
the golden fixtures.
*Accept:* fixtures byte-identical; domain has zero DOM/storage references (lint rule).

**W1.3** `domain/model.js` holds `freshDb`, `DEFAULT_SETTINGS`, `DEFAULT_MACROS`,
normalizers (pure, returning new objects — no in-place `delete`), and correction
resolution. `app/selectors.js` holds `activeSession`, `sessionQsos`, `sessionLines`,
`findLineById`, `liveQso`, `previousQsoFor`, `openDerived`. Delete the duplicates
(F5): one `findLineById`, one opener lookup.
*Accept:* selectors return identical results on fixtures; no module defines a second copy.

**W1.4** `log-repository.js`: `SCHEMA_VERSION` in the record, an ordered migration list
(`v1 → v2 …`, each a pure function), `load()` runs migrations in memory and reports to
the caller; `save()` accepts an immutable snapshot. Remove the legacy `localStorage`
path behind a dated removal note (W6.5).
*Accept:* a saved v1 fixture loads and re-saves without data loss; a test asserts
`normalize(normalize(x)) === normalize(x)`; F7 closed by a test that mutates the source
object after `save()`.

**W1.5** `platform/keyer/protocol.js` (opcodes, token codec, prosigns, ERR/ABORT names),
`platform/keyer/client.js` (connection + handshake, send queue and byte budget, paddle
timing, mute policy) emitting `{type: 'ready'|'send-progress'|'send-done'|'paddle-char'|
'error'|'frame', …}`. `ui/components/tx-ink.js` owns `keyerLineInkHtml`. `#input`/
`#lineText` reads become a `typing` input to the client, not a DOM query.
*Accept:* a fake transport replays recorded frames from the firmware tests and produces
the same transcript ink, aborts and notices; keyer client has no DOM import.

**W1.6** `platform/audio/{recorder,player,devices}.js` + `audio-repository.js`. Public
state becomes serialisable (`status, takeId, playing: {take, from, to, label}`); the
`<audio>` element, MediaRecorder, stream and timers stay private. `audioState.takes`
becomes a selector result. The 30 render functions move to `ui/`.
*Accept:* `JSON.stringify(audioPublicState)` has no cycles and no DOM; recording,
padding playback, QSO clip and take export unchanged on the W0.4 suite.

**W1.7** `events.js` splits into `ui/screens/*/bind.js` plus `ui/shell/keyboard.js`.
A screen's bind file may only call its own actions and the shared store. Add
`import/no-restricted-paths` (or `eslint-plugin-boundaries`) enforcing §4.
*Accept:* lint fails on an illegal import; `events.js` is gone and no module mixes two
screens' handlers. File size is not a target — split at logical boundaries, not line counts.

**Exit criterion:** the pages behave as before, are tree-shaken into a bundle, and no
module can reach across a layer without the lint step failing.

### Phase 2 — State, actions, one render pipeline

| ID | Item | Size | Depends |
| --- | --- | --- | --- |
| W2.1 | Store with slices, actions, subscribe; ban direct writes | M | W1.3 |
| W2.2 | Action → effects split (render/toast/focus/persist/play/download) | L | W2.1 |
| W2.3 | Single render pipeline; remove cross-module renders | L | W2.2 |
| W2.4 | Indexed selectors + memoisation; one open-QSO source of truth | M | W1.3 |
| W2.5 | Focus and live-region as explicit effects | M | W2.3 |
| W2.6 | Command/change records for undo, sync and import | M | W2.2 |

**W2.1** `app/store.js` with `log`, `ui`, `keyer`, `audio`, `status` slices. Writes only
through actions in `app/actions/*`. In dev, freeze state after each transition and throw
on direct mutation so leaks surface immediately. Every session-change reset (today eight
hand-cleared fields in two functions) becomes one action.
*Accept:* `grep`-style lint rule: no assignment to `state.*` outside `actions/`; the
session-reset test covers both entry points.

**W2.2** Each action returns its effects. The shell executes them. No action imports a
renderer.
*Accept:* actions are callable in Node with a fake store; a test asserts which effects a
commit, a log, a delete and a correction produce.

**W2.3** `ui/shell/render.js` consumes effects and renders only the containers named.
Components re-render from selectors. Review-mode arrow navigation should repaint the
pane and the two changed transcript rows, not the whole list.
*Accept:* W0.4 green; a render-count probe shows one commit repaints the transcript
(and QSO bar) only.

**W2.4** Build a per-session index (`byId`, `indexById`, `qsoById`) with a revision
counter; `sessionLines()` becomes O(1) lookups. Resolve F6 by making `qsoId`/`opener`
derived from one field and computing the open QSO in a selector.
*Accept:* fixtures identical; a 5,000-line session renders and steps within the budget
set in W6.4.

**W2.5** Focus policy in `ui/shell/focus.js`: `focus.input`, `focus.linePane(end)`,
`restore.control(selector)`. Replace `setTimeout(focusInput, 0)` ordering hacks. Give
the transcript a single `role="status"` sink that announces only the newest line.
*Accept:* keyboard checklist green with no `setTimeout` used for focus; axe reports no
`aria-live` on the list.

**W2.6** Actions emit change records (`line.added`, `line.revised`, `qso.logged`,
`qso.edited`, `session.entered`). Persistence consumes them (or keeps diffing the
snapshot); undo, import and the sync drafts in `sync.md`/`googlesync.md` get a hook
without a redesign. Snapshot-on-save closes F7.
*Accept:* an in-memory journal replays to the same state; no caller mutates `db` outside
an action.

**Exit criterion:** adding a screen or a feature touches one action file, one screen
folder, and no other screen's render code.

### Phase 3 — Strings and localization

| ID | Item | Size | Depends |
| --- | --- | --- | --- |
| W3.1 | Extract every UI string into `i18n/en.js`, namespaced | L | W2.3 |
| W3.2 | `t(key, params)` with interpolation and plurals; missing-key guard | M | W3.1 |
| W3.3 | Static HTML labels via `data-i18n` (or rendered shell) | M | W3.1 |
| W3.4 | Locale-aware formatters; sorted domain vs presentation | M | W3.1 |
| W3.5 | Language selection + `<html lang>`; document the rules | S | W3.2 |
| W3.6 | Store notices by code, not by English text | M | W2.6, W3.1 |

**W3.1** Inventory and move: `index.html` labels/hints, 78 toast strings, template
strings in all 18 modules, `MACRO_LABELS`, `serial.js describe()` errors, `keyerLabel`,
`sessionTitle` fallback, `exportLabel`, audio end labels (keep the code→label pattern),
diagnostics text, `settings.js` badge text. Namespacing: `operate.gate.title`,
`toast.qso.noCall`, `audio.end.manual`, `settings.keyer.badge.*`.
*Accept:* an eslint/CI check finds no user-facing literal outside `i18n/` (allowlist:
protocol names, ADIF tags, CSS class names, `console` messages, file names); a counter
shows 0 remaining.

**W3.2** `t()` supports `{name}` interpolation and `Intl.PluralRules` (`count`), throws
in dev on a missing key, and is injected into components (no global).
*Accept:* `'Take 2 of 4'` comes from one key; changing word order needs no code change.

**W3.3** Static markup: mark labels with `data-i18n`/`data-i18n-aria` and apply at boot,
or render the shell's text from the catalog. Keep ids and classes stable.
*Accept:* no visible English literal remains in `index.html` except brand and CW sample
data; `<html lang>` follows the active locale.

**W3.4** `i18n/format.js`: `Intl.DateTimeFormat` with `timeZone: 'UTC'` for display,
`Intl.NumberFormat` for freq/bytes, explicit duration formatter. Leave
**locale-invariant** on purpose: ADIF tags and timestamps, filenames, protocol names, the
`toUpperCase()` CW convention, and all operator text (transcript, macro text, notes).
*Accept:* tests pin UTC output under `LANG=de_DE` and `LANG=tr_TR` (dotless-i case trap:
never use `toLocaleUpperCase` on CW text).

**W3.5** Persisted language preference (settings, not `ui`), `?lang=` override, and a
short "what is localized" section in `AGENTS.md`.
*Accept:* switching language needs no reload and does not touch the log.

**W3.6** Notice lines are currently stored as English. Change the record to
`{ kind: 'qso-logged', params: { call } }` with a render-time translation, and keep a
migration that recognizes old plain-text notices. This is the item that stops the log
from freezing a locale.
*Accept:* a notice created in one language renders in another; old fixtures still render
their original text.

**Exit criterion:** an untranslated UI is impossible; a second locale can be added by
adding one file.

### Phase 4 — Components, DOM ownership, styling

| ID | Item | Size | Depends |
| --- | --- | --- | --- |
| W4.1 | Written component contract + `ui/README.md` | S | W2.3 |
| W4.2 | Container ownership; remove full-subtree re-render where focus lives | M | W4.1 |
| W4.3 | Build operator/parsed text with DOM APIs; `innerHTML` only for static | M | W4.1 |
| W4.4 | Split `styles.css` into tokens/base/layout/components/screens | M | W1.1 |
| W4.5 | Accessibility pass: roles, labels, live regions, focus ring, axe in CI | S | W4.2 |

**W4.1** Contract from §4, with two examples (transcript component, playback bar) and a
rule: a component that needs another component's data receives it as props; it never
imports the other.
*Accept:* every component file matches the contract in review.

**W4.2** One owner per subtree. Line pane, playback bar, QSO bar and station strip
update their own containers; the transcript keeps a keyed update so selection changes
don't rebuild 400 rows. Focus restoration becomes an effect, not a workaround.
*Accept:* selection change touches ≤ 3 nodes; a MutationObserver count in a test proves
it.

**W4.3** Replace `esc()` + string templates for line text, calls, refs, notes, toast
payloads, session titles and correction "was" text with `textContent`/`createElement`.
`tx-ink` builds spans, not HTML. Keep `innerHTML` for static shells or `<template>`.
*Accept:* a test pastes `<img src=x onerror=…>` into the composer and a note; no element
is created; no `innerHTML` on the user-data path remains.

**W4.4** `styles.css` (875 lines) → tokens (`--qso-bg` … stay settings-driven), base,
layout, components, per-screen files. Move inline `style="…"` from `index.html` and
`sessions.js`/`log.js` templates into classes.
*Accept:* zero inline style attributes in generated markup; visual diff on the headless
screenshots unchanged.

**W4.5** Verify screen-reader behaviour of the transcript, QSO bar, playback bar and
toasts; keyboard-only pass on every screen; `axe-core` in the Playwright suite with a
small, justified allowlist.
*Accept:* axe clean; checklist includes a screen-reader walkthrough note.

**Exit criterion:** components are swappable and the UI is safe by construction.

### Phase 5 — Framework decision gate

| ID | Item | Size | Depends |
| --- | --- | --- | --- |
| W5.1 | Written criteria + one-screen spike (Solid, optionally React) | M | W4.1 |
| W5.2 | Adopt or decline; record the decision | S | W5.1 |
| W5.3 | If adopting: port screens, keep `domain/`, `platform/`, `app/` untouched | L | W5.2 |

**W5.1** Port **Settings** (or Diagnostics) behind a flag. Measure: lines changed, bundle
size, keyboard checklist pass, time to add one small feature (a settings row).
Do not port Operate as the proof.
*Accept:* `docs/framework-decision.md` with numbers and a recommendation.

**W5.2** Decide. If declining, keep the vanilla components and note what would have to
change to revisit (e.g. a data-heavy screen).
*Accept:* decision recorded with conditions that would reopen it.

### Phase 6 — Production readiness

| ID | Item | Size | Depends |
| --- | --- | --- | --- |
| W6.1 | Error handling: global handler, degraded mode, quota recovery | M | W1.4 |
| W6.2 | Offline packaging: PWA shell, cache versioning, update path | M | W1.1 |
| W6.3 | Privacy/security: CSP, `storage.persist()`, erase-all, permission UX | S | W1.4 |
| W6.4 | Performance budget + measurement on a large fixture | M | W2.4 |
| W6.5 | Release engineering: version, changelog, ADRs, doc review, legacy removal | S | Phase 4 |
| W6.6 | Cross-tab safety and the sync decision | M | W2.6 |

**W6.1** Replace the one-shot `storageErrorShown` toast with an error module; handle
`QuotaExceededError` by offering to delete audio takes (the disposable data), keep the
log writable, and show a persistent degraded-mode banner. Wrap boot so a failed
migration opens read-only instead of throwing.
*Accept:* simulated quota and failed-migration tests; the app never loses a committed QSO.

**W6.2** Service worker precaches the built shell; version + skip-waiting update
affordance; audio stays out of the app cache. Verify `file://` is no longer supported,
and document "serve over HTTP" (README already does).
*Accept:* offline reload works; an update is visible in Diagnostics.

**W6.3** CSP (no inline script, no network), `navigator.storage.persist()` on first run
(required by `logger.md` and currently missing), explicit "delete all local data" with a
typed confirmation, microphone permission copy.
*Accept:* CSP report has no violations; persist status visible in Diagnostics.

**W6.4** Fixtures at 10 sessions × 500 QSOs × 5,000 lines. Targets on desktop Chrome
(the only target): boot to interactive < 300 ms, commit-to-visible < 50 ms, review-step
< 16 ms, export of 500 QSOs < 1 s. Add the measurement to CI (trend, not a hard gate at first).
*Accept:* numbers recorded; regressions flagged in CI.

**W6.5** `APP_VERSION` surfaced in Diagnostics (the Keyer has `version.h`; the app has
nothing), changelog, ADR folder (`docs/adr/0001-modules.md`…), a documentation review as
part of the release checklist, and removal of the `localStorage` legacy path plus
`mockup/` once the build ships.
*Accept:* release checklist references the docs; no dead migration code remains.

**W6.6** Two tabs today can both write, and single tab is the accepted constraint
(§10.3). Take a lock at boot (`navigator.locks`, falling back to `BroadcastChannel`); a
second tab does not open the database, shows that the log is already open and offers to
focus the tab that holds it. Decide the sync question from `sync.md`/`googlesync.md`
separately — it is a product decision, not a refactor.
*Accept:* documented behaviour; a second tab cannot write, and it says why.

---

## 7. Sequencing and value at each stop

```
P0  safety net                  ~10 d   ── shippable: prototype + tests
P1  modules + layers            ~21 d   ── shippable: same UI, no globals
P2  state + render pipeline     ~17 d   ── shippable: features get cheap
P3  i18n                        ~11 d   ── shippable: second language possible
P4  components + a11y           ~10 d   ── shippable: UI safe to extend
    ── framework gate ──
P5  spike + decision            ~3 d    ── decide with evidence
P6  production hardening        ~12 d   ── shippable: installable, recoverable
```

Stop-anywhere property: each phase ends with the app behaving as before and the suite
green, so the work can pause between phases without a half-migrated tree. Inside a phase,
migrate **one module per change and delete the old file in the same change** — never leave
two live copies.

Recommended first three items, in order: **W0.1 → W0.3 → W0.4**. They are what makes
"behaves exactly as before" falsifiable, and they cost less than a single feature.

---

## 8. Risks

| Risk | Mitigation |
| --- | --- |
| Refactor silently changes behaviour | Golden fixtures (W0.3) + keyboard suite (W0.4) run on every change |
| Keyboard/focus regressions | The checklist is an executable test; focus becomes one module (W2.5) |
| Two implementations drift during migration | One module per change, old file deleted in the same commit |
| Build step breaks the "open the folder" workflow | Vite dev server + static build output; `runlocal` updated; runtime deps stay zero |
| Existing user logs break | Versioned migrations with fixtures, read-only fallback (W1.4, W6.1) |
| i18n churn blocks feature work | Extract per screen, starting with Operate; no code freeze needed |
| Framework decision dominates the work | Gate is time-boxed to a one-screen spike with written criteria |
| Audio work destabilises recording | Audio split is mechanical (move + hide internals) and verified on the same suite |

## 9. Non-goals (this plan)

- New features from `logger.md` that are not implemented yet (import, ZIP, per-QSO cut
  files, `NAME`/`QTH`, command line, mode selection).
- Sync/Google Drive implementation; only the seam (W2.6, W6.6).
- Rewriting the Keyer protocol or the firmware; `keyer_protocol_v2.md` stays the contract.
- Changing the interaction design. `loggerUI.md` is the spec; this plan moves code under it.
- TypeScript conversion. JSDoc + `checkJs` gives the safety without a syntax shift; a
  later, optional step.

## 10. Open questions, answered

Settled 2026-12-09; the items that depended on them are written to match.

1. **Target platforms** — **desktop Chrome only.** No Android WebView, no Safari or
   Firefox support claim. Every packaging and measurement number (W6.2, W6.4) is taken
   on desktop Chromium, and "300 ms on a mid-range phone" is not a target.
2. **Second locale** — **not planned.** Phase 3 stays exactly as written, because its
   value is not translation: it is keeping display strings out of the markup, out of the
   log and out of the domain. The catalog ships as one file, `i18n/en.js`; `t()` keeps its
   interpolation and plural shape, and `Intl.PluralRules` only has to handle English for
   now. A second locale is then a new catalog file, not a refactor.
3. **Single tab** — **one tab, and a second one is blocked.** There is no leader
   election: the app takes a lock at boot, and a second tab refuses to run, saying the log
   is already open (with a button to focus it). W6.6 becomes that detection plus the
   documented constraint, and W2.6 does not need merge semantics for two writers.
4. **Import (sidecar → app)** — **deferred.** Not a priority for the initial release and
   not in this plan; see below for what it would take.
5. **Ownership** — the lint rule (W1.7) plus the checklist are the reviewers, and an
   agent reviews every lint/layer violation: a violation is a failing check, it gets fixed
   in the change that introduced it, and a phase cannot close over one.

### 4a. What "sidecar" and "import" mean here

**Sidecar** is the `n7td-<date>-<ref>.transcript.json` file written next to each ADIF
file on export (`prototype/src/domain/export/transcript.js`). ADIF is the logbook's
sharing format: it carries the contact data and nothing else — no transcript, no
corrections, no notices, no audio spans. The sidecar is the app's own snapshot in a
file: `{ schemaVersion: 1, exportedAt, session, qsos, lines }`, written by
`buildTranscript` from the session, its live QSOs (deleted ones dropped) and
`sessionLines()`. That last one matters for import: the lines are *resolved* — a
corrected line appears as its newest text, not as a chain — but they do keep their ids,
timestamps, `NT` notices and `audio` spans. It is the only artefact that can reproduce a
session as the operator saw it.

**Import** is the reverse direction: pick a sidecar and bring it back in. Uses are
recovery (site data cleared, profile lost), moving a log between machines, or opening
someone else's transcript for review. Today nothing ever reads a sidecar back.

Why it is not in this plan: import has to merge, not just restore. A session with the
same id may already be in the log, so import needs the same append-only change records
as undo (W2.6) to avoid duplicating ids or rewriting history. Note also what the sidecar
cannot give back: since it stores resolved lines, importing it cannot recreate a
correction chain — the imported session starts with its lines as plain records, and any
later edit is a new chain. That is a product decision, not a format bug. Until W2.6
lands, an import feature would invent a second write path; the format itself needs no
change — the reader, the id policy and the merge are the work.

Deferred as of 2026-12-09. When it is picked up, these are the questions to settle first:
(a) restore-into-empty-log only, or merge into an existing log; (b) whether imported
lines stay one flat session or keep anything of their original chain; and (c) audio —
the sidecar names takes and spans, but the chunks are in the separate audio database and
are not exported as files, so an imported span has nothing to play unless that is
decided too. The sidecar format itself needs no change to support any of the answers.
