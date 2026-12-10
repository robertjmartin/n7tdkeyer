# App structure

How `prototype/src` is put together after Phase 2 of
[`refactor-plan.md`](../refactor-plan.md): the layers, the one transition path
from a keypress to a repaint, and where a new piece of code belongs.

This document describes the code as it is, not the target tree in the plan.
The behaviour those modules must keep is in
[`behavior-checklist.md`](behavior-checklist.md); the keyboard and UX rules are
in [`../prototype/AGENTS.md`](../prototype/AGENTS.md).

## Layers

```
index.html ──▶ main.js
                 │
                 ▼
     ui ──▶ app ──▶ domain
             │
             └────▶ platform ──▶ domain
```

| Layer | Directory | May import | Owns |
| --- | --- | --- | --- |
| domain | `src/domain/` | domain | record shapes, parsing, derivation, CW text, formatting, export writers |
| platform | `src/platform/` | domain | the Keyer wire protocol and client, the recorder/player/devices, the audio database |
| app | `src/app/` | domain, platform | state, actions, effects, selectors, the log index, the change journal, the Keyer-to-log link |
| ui | `src/ui/` | app, domain | the shell (binding, keys, focus, render), screen bindings, components |
| entry | `src/main.js`, `src/app.js` | everything | boot, screen navigation, the test handle |

The rule is enforced by `import/no-restricted-paths` in the repository's
`eslint.config.mjs`, and `test/lint/boundaries.test.mjs` proves the rule is live. `ui` never imports
`platform` directly; `domain` imports nothing outside itself.

Some modules are still at the `src/` root rather than in a layer folder:
`state.js` (working-copy re-exports, persistence, theme), `audio.js` (the audio
facade), `serial.js` (the serial seam), and the screen modules
(`operate.js`, `transcript.js`, `linepane.js`, `composer.js`, `sessions.js`,
`log.js`, `settings.js`, `diagnostics.js`). The eslint zones list them by name;
[Known deviations](#known-deviations) records what still crosses a boundary
because of them.

## Boot

`index.html` contains the whole DOM for the five screens and loads exactly one
module:

```html
<script type="module" src="src/main.js"></script>
```

1. `main.js` imports `app.js`, which runs `boot()` at module load.
2. `boot()` reads the pre-IndexedDB log (`localStorage`, key
   `n7td-logger-prototype-v1`), opens the repository and loads the snapshot.
   Migrations run in memory (`repository.migrate`), and a migrated log is
   written back once so the stored record carries the version.
3. The snapshot (or the legacy log, or a fresh one) goes through `normalizeDb`
   and replaces the working copy through `setDb` → `loadLog`, which clears the
   change journal and dispatches the one transition that assigns `state.log`.
4. If IndexedDB fails, the app falls back to memory, sets
   `status.persistenceReady = false`, says so in a toast, and still boots.
5. `finishBoot()` applies the theme, picks the first screen (Operate when a
   session is active, otherwise Sessions), installs the bindings, paints, loads
   audio, asks for persistent storage, removes `#bootStatus` and finally sets
   `document.documentElement.dataset.loggerReady = "1"`.

The behaviour suite waits for that last attribute, so it exists only after boot
has finished.

Back in `main.js`, the shell subscribes `runEffects` to the store and publishes
`window.__logger` (`db`, `audioState`, `repo`, `save`, `flush`,
`renderCounts`, `resetRenderCounts`). That handle is the only global; the app
itself never reads `window`.

## One transition

Every change follows the same path. There is no second way to repaint.

```
DOM event
  → ui/screens/<screen>/bind.js        (or ui/shell/keyboard.js)
  → an action                          app/actions/*.js
      · mutates state.log in place, or replaces state.ui / state.status
      · recordChange(...)              app/changes.js
      · returns effects                app/effects.js
  → store.dispatch                     app/store.js
      · revision += 1
      · freezes ui and status
      · re-binds the live exports db / ui / status
      · notifies subscribers
  → runEffects                         ui/shell/render.js
      render → paint(containers)
      toast  → state.js
      focus / restore → ui/shell/focus.js
      persist → state.js save()
```

`dispatch` throws if an action dispatches another action, so one user gesture
is always one transition and one effect list.

Two kinds of action exist:

- **Effect-returning actions** (`app/actions/line.js`, `qso.js`) take the state
  as their first argument and are called as `dispatch(action, payload)` by the
  module that owns the control, e.g. `transcript.js`:
  `dispatch(commitLineAction, line)`. They import no renderer and no DOM, so
  they run in Node.
- **Write actions** (`app/actions/log.js`, `session.js`, `ui.js`,
  `status.js`) call `dispatch` inside themselves, so callers just call
  `addLine(...)`, `enterSession(id)`, `setScreen(...)`.

### Store

`app/store.js` holds five slices:

| Slice | Contents | Written by |
| --- | --- | --- |
| `log` | `sessions`, `qsos`, `lines`, `settings`, `exports`, `diag`, `activeSessionId` | `app/actions/log.js`, `line.js`, `qso.js`, `session.js` |
| `ui` | screen, open QSO, selection, review, edit/delete arming, toast timer | `app/actions/ui.js` (and the two entry-point actions above) |
| `status` | `booted`, `persistenceReady`, `storagePersisted` | `app/actions/status.js` |
| `keyer` | the `KeyerClient` instance | registered by `app/keyer-link.js` |
| `audio` | the public audio facade (`audioState`) | registered by `audio.js` |

`ui` and `status` are deep-frozen after every transition, so a write that
bypasses an action throws instead of quietly working. `log` is not frozen — it
holds the whole transcript and line ink updates while a send keys — so a lint
rule (`no-restricted-syntax` in the root `eslint.config.mjs`) keeps its writes
inside `app/actions/`.

`getRevision()` is the store revision: it changes on every transition. The log
has a second, narrower counter described under [the change journal](#the-change-journal).

### Effects and the render map

`app/effects.js` defines five plain-data values:

| Effect | Meaning | Executed by |
| --- | --- | --- |
| `render(...containers)` | repaint these containers, in this order | `ui/shell/render.js` → `paint` |
| `toast(message)` | show the transient message | `state.js` `toast()` |
| `focus(target)` | move focus by policy (`input`, `linePane`) | `ui/shell/focus.js` |
| `restore(selector)` | focus one control after a repaint replaced it | `ui/shell/focus.js` |
| `persist()` | queue a snapshot write | `state.js` `save()` |

`ui/shell/render.js` is the only effect consumer and the only render map:

| Container | Renderer | Notes |
| --- | --- | --- |
| `operate` | `renderOperate`, `renderTranscript`, `renderPlaybackBar`, `renderLinePane(true)` | the composite screen |
| `sessions`, `log`, `logTable`, `settings`, `diagnostics` | the screen modules | `logTable` is the Log table alone |
| `transcript` / `transcriptSelection` | `transcript.js` | full render vs. selection classes only |
| `banner`, `station`, `qsoBar`, `macros` | `operate.js` | individually named by the Keyer link |
| `linePane`, `playbackBar`, `audioSettings` | `linepane.js`, `ui/audio-panel.js` | `audioSettings` is the Settings audio section and the take list |

`paint(names)` is the same map for code that is not an action: `app.js` uses it
for boot and screen navigation. Every other module that needs a repaint outside
an action calls `repaint(...)` from `app/actions/ui.js`, which dispatches a
transition that returns `render` effects — so the shell is still the only thing
that runs renders.

`renderCounts()` and `resetRenderCounts()` expose how many times each container
was painted since the last reset; `test/ui/render.spec.js` uses them to prove a
commit repaints only the transcript and the QSO bar.

## Selectors and the index

`app/selectors.js` is the only place screens read state through:
`activeSession`, `sessionLines`, `sessionQsos`, `findLineById`, `liveQso`,
`previousQsoFor`, `lineIndexOf`, `openQso`, `openQsoId`, `isOpener`,
`openDerived`, `sessionTitle`, `exportLabel`.

They are served by `app/session-index.js`, which builds Maps once per **log
revision** (`app/changes.js`), not once per store transition:

- `sessions` / `sessionsLive`, `lines`, `linePositions`
- `sessionLines` and `sessionLinePositions`, with the correction chain resolved
  once per session by `resolveLines`
- `openerByQso` — the first line carrying a `qsoId`
- `qsos`, `sessionQsos` (live QSOs only)

A view-only transition (selection, screen change, scroll) leaves the log
revision alone, so moving through the transcript does not rebuild a 5,000-line
index. `indexBuilds()` / `resetIndexBuilds()` let the tests prove that.

QSO membership is stored in one place: `line.qsoId`. The open QSO is stored as
`ui.openQso = { openerId }`; its call is derived from the opener's text by
`openQso()`, and "is this line an opener" is derived from `openerByQso`. There
is no `line.opener` flag and no stored call on the open QSO, so the two cannot
drift.

## The change journal

Every write action appends a record through `recordChange` in
`app/changes.js` — `line.added`, `lines.added`, `line.inserted`,
`line.removed`, `lines.removed`, `line.updated`, `line.audio`,
`line.fields-cleared`, `qso.logged`, `qso.edited`, `qso.deleted`,
`session.started`, `session.entered`, `session.updated`, `session.deleted`,
`settings.updated`, `macro.updated`, `active-session.set`, `diag.added`,
`diag.cleared`, `export.recorded`.

- Records carry data, cloned at record time, not references to live objects.
- The journal is in memory, capped at 4,000 records, and reset by `loadLog`.
- `applyChange(log, change)` applies one record; `replay(log, changes)` clones a
  log and replays a list, which is how `test/domain/journal.test.mjs` checks
  that a journal reproduces the live log.
- Recording a change bumps the log revision, which invalidates the index.

Persistence still writes snapshots. The journal is the seam undo, import and
sync need, not the storage format.

## Domain

Pure modules: no DOM, no storage, no timers, no globals.

| Module | Responsibility |
| --- | --- |
| `domain/model.js` | `freshDb`, `DEFAULT_SETTINGS`, colour keys, normalizers, `resolveLines` (correction chains) |
| `domain/parse.js` | call extraction, reports, refs, grid, state, `deriveQso`, macro token resolution |
| `domain/format.js` | ids, UTC date/time, escaping, `clone`, small pure helpers |
| `domain/keyer-text.js` | CW text normalisation, tokens, prosigns and the morse table |
| `domain/export/adif.js` | ADIF 3.1.4 writer (UTF-8 byte lengths) |
| `domain/export/transcript.js` | the `*.transcript.json` sidecar |
| `domain/export/lint.js` | ref validation before export |

## Platform

Browser edges. They know records and bytes, not screens.

| Module | Responsibility |
| --- | --- |
| `serial.js` (root) | the transport seam: `WebSerialAdapter`, `SimulatedAdapter`, frame codec `0x7E │ OP │ LEN │ payload │ CRC8` |
| `platform/keyer/protocol.js` | opcodes, names, frame text, named Diagnostics commands |
| `platform/keyer/client.js` | connection and handshake, send queue and byte budget, paddle timing, mute policy; emits events |
| `platform/audio/recorder.js` | `getUserMedia`, `MediaRecorder`, take bookkeeping, chunk flush |
| `platform/audio/player.js` | WebM parts played in order, clipped to a span; private `<audio>` |
| `platform/audio/devices.js` | input enumeration, permission, five-second test |
| `platform/audio/audio-repository.js` | takes and chunks in the `n7td-audio` IndexedDB database |

The app side of both seams lives in `app/keyer-link.js` (client events become
transcript lines, diag entries and actions) and `audio.js` (recorder, player and
devices wired to the log, exposing a plain serialisable `audioState`).

## UI

| Module | Responsibility |
| --- | --- |
| `ui/shell/bind.js` | the one entry that installs bindings: tabs, paddle mute, `data-go`, the key map, each screen's bindings |
| `ui/shell/keyboard.js` | the document-wide key map: `Alt+1…5` screens, `Ctrl+M` paddle mute, `Ctrl+↑/↓` audio review, arrow stepping, `Esc` |
| `ui/shell/focus.js` | focus policy: `focusInput`, `focusLinePane` (caret at end), `restoreControl`; no timers |
| `ui/shell/render.js` | the render map and effect consumer |
| `ui/dom.js` | `$`, `$$`, download helpers; the only place outside a component that touches the document |
| `ui/screens/*/bind.js` | one file per screen: its controls, its actions, nothing of another screen |
| `ui/components/tx-ink.js` | a TX line's ink (queued, confirmed, aborted) |
| `ui/audio-panel.js` | station-strip chip, Settings audio section, take list, playback bar |

The screen bodies are still modules at `src/` root — `operate.js` (station
strip, macros, QSO bar, banner), `transcript.js`, `linepane.js` (review, edit,
correct, delete), `composer.js` (typing, RX/TX/NT, macros), `sessions.js`,
`log.js`, `settings.js`, `diagnostics.js`. They read through selectors and
repaint through `repaint`; they no longer call each other's renderers.

## Persistence

`repository.js` keeps the log in IndexedDB `n7td-logger` (version 1) in the
stores `sessions`, `qsos`, `lines`, `settings` and `meta`.

- `SCHEMA_VERSION` and an ordered `MIGRATIONS` list run in `load()`, in memory.
  A record from a newer version is left as it is.
- `save(snapshot)` hashes the snapshot and diffs it against what was last
  written, committing only changed records.
- `state.js` `save()` is guarded by `status.booted` and
  `status.persistenceReady`, and hands the repository `clone(db)` so a mutation
  between the call and the async flush cannot change what gets written.
- `pagehide` asks the repository to `flush()` anything queued.
- A write failure is reported once through `repo.onError`, which toasts and
  keeps the session in memory.
- The localStorage log is imported once and then removed; the removal note in
  `state.js` dates it 2027-06-09.

Audio lives in a separate database (`n7td-audio`, `takes` and `chunks`) and
never enters the log or a transcript sidecar.

## Tests

| Path | Covers |
| --- | --- |
| `test/domain/*.test.mjs` | parse, derive, export against golden files, keyer text, model/state, store, effects, index, journal |
| `test/lint/boundaries.test.mjs` | the dependency rule rejects an illegal import |
| `test/lint/focus.test.mjs` | no `setTimeout(...focus...)` anywhere |
| `test/ui/*.spec.js` | boot, keyboard/focus, persistence across reload, Keyer over the simulated adapter, audio bookkeeping, render counts, accessibility |

Commands: `npm test`, `npm run test:ui`, `npm run lint`, `npm run build` (see
[`../prototype/README.md`](../prototype/README.md)).

## Where new code goes

| You are adding | Put it in |
| --- | --- |
| a pure rule (parse, derive, format, export) | `domain/`, with a test in `test/domain/` |
| a browser edge (device, port, storage) | `platform/`, emitting events; no DOM, no app imports |
| a stored field | default and normaliser in `domain/model.js`; write in `app/actions/log.js`; read through `app/selectors.js` |
| a user action | `app/actions/`; record the change; return effects, never call a renderer |
| a new patch of view state | `app/actions/ui.js` and a field in `INITIAL_UI` (`app/store.js`) |
| a repaint | a named container in `ui/shell/render.js`, requested with `render(...)` or `repaint(...)` |
| a control | its screen's `ui/screens/<screen>/bind.js`, calling an action |
| a keyboard shortcut | `ui/shell/keyboard.js` for document-wide keys, the screen's bind file for its own |
| focus after an action | a `focus`/`restore` effect; never a `setTimeout` |
| a hot read | a selector in `app/selectors.js`, backed by a map in `app/session-index.js` |

## Known deviations

These are the crossings the current tree still has; `eslint.config.mjs` names
each one where it can:

- `state.js`, `audio.js`, `serial.js` and the screen modules are at `src/` root
  rather than in a layer folder. The lint zones list them explicitly.
- `src/state.js` still owns `toast()`, which writes `#toast`, and the
  persistence and theme helpers. The `toast` effect lands there.
- `app/keyer-link.js` imports `ui/dom.js` (exempted in the zone) and `../audio.js`.
- `audio.js` re-exports the audio panel's chip HTML, so the facade imports
  `ui/audio-panel.js`; that is the one `app`-side read of `ui`.
- User-facing strings are still literals in the modules, and notice lines are
  stored as English text (`noticeLine('QSO logged · ' + call)`). Phase 3 of the
  plan moves them into a catalog and stores notices by code.
