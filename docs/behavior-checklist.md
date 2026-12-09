# Behaviour checklist

The acceptance test for every step of [`refactor-plan.md`](../refactor-plan.md):
the app must behave exactly as it does today. Each line is an observable rule
from [`loggerUI.md`](../loggerUI.md) and [`prototype/AGENTS.md`](../prototype/AGENTS.md)
as the prototype implements it, with the test that proves it.

Run the suite with `npm test` (domain, no browser), `npm run test:ui` (the real
page in headless Chromium) or `npm run test:all`. Golden files are regenerated
with `npm run test:update` and reviewed like code.

`manual` means the rule is real but not automated yet. A `manual` rule still has
to be walked by hand before a phase is called done.

Session audio runs on Chromium's fake microphone (`playwright.config.js`), so
`audio.spec.js` records real takes without hardware. It covers the recording
bookkeeping only; playback and span rules are still walked by hand.

## Boot

| Rule | Covered by |
| --- | --- |
| A fresh profile opens on Sessions, with `No active session.` and `No other sessions yet.` | `boot.spec.js` |
| `data-logger-ready="1"` is set only after boot finishes | `helpers.js › openApp` |
| With an active session, boot opens Operate | `keyboard.spec.js › a logged QSO survives a reload` |
| Operate and Log with no session show only the gate and one button to Sessions | `boot.spec.js` |
| A failed IndexedDB open keeps the app usable in memory and says so | manual |

## Composer

| Rule | Covered by |
| --- | --- |
| The input line is focused whenever Operate is showing and no line is selected | `boot.spec.js`, `keyboard.spec.js` |
| It carries no placeholder text in either mode | `keyboard.spec.js › the composer carries no placeholder` |
| Typed text is uppercased in the value, not just styled | `keyboard.spec.js › typing is uppercased` |
| `Enter` commits RX, clears the field and returns focus | `keyboard.spec.js › typing is uppercased` |
| `Shift`+`Enter` sends TX; refused with a toast when the Keyer is not ready | `keyboard.spec.js › Shift+Enter sends` |
| `Ctrl`+`Shift`+`Enter` commits a note (`NT`) | manual |
| `Ctrl`+`Enter` with no QSO opens one from the typed line | `keyboard.spec.js › Ctrl+Enter opens a QSO` |
| `Ctrl`+`Enter` with a QSO open adds the line, then logs | `keyboard.spec.js › Ctrl+Enter opens a QSO` |
| `Ctrl`+`1…8` and `F1…F8` send macros | `keyboard.spec.js › Ctrl+1 macros` (refusal path) |
| `Esc` stops a send, else stops playback, else clears the line | manual |
| `Tab` does not move focus out of the composer | `keyboard.spec.js › Tab does not escape` |
| The direction pill reads `RX`, `TX`, `NT` or `QSO` for the pending action | `keyboard.spec.js` (RX) |

## Review mode

| Rule | Covered by |
| --- | --- |
| Only `↑` enters review, and it selects the newest line | `keyboard.spec.js › the up arrow enters review` |
| `↓` in the composer does nothing | manual |
| Focus moves into the pane and the caret lands at the end of the line | `keyboard.spec.js › the up arrow enters review` |
| Arrows step through the log like a list, caret at the end each time | `keyboard.spec.js › arrows step through the log` |
| While the text is dirty the arrows belong to the caret | `keyboard.spec.js › dirty text keeps the arrows` |
| `↓` past the last line returns to the composer | `keyboard.spec.js › the down arrow past the last line` |
| `Esc` closes the pane and refocuses the composer | `keyboard.spec.js › Esc leaves review` |
| A review step repaints the pane and the changed rows, never the 400-line window | `render.spec.js › stepping through review does not rebuild the transcript` |
| `Enter` and `Shift`+`Enter` both save; newlines collapse to spaces | `keyboard.spec.js › saving an edit` |
| Saving an RX edit appends a correction, marks the row `corrected`, toasts | `keyboard.spec.js › saving an edit` |
| A note can be inserted after a line and saved in place | `keyboard.spec.js › a note can be inserted` |
| Only RX and note lines can be deleted | manual |
| Only the most recent RX line can be converted to TX | manual |
| Add to / remove from QSO follows the previous-QSO and last-line rules | manual |

## QSO derivation and logging

| Rule | Covered by |
| --- | --- |
| The QSO bar is derived from the transcript; nothing is typed into it | `keyboard.spec.js › Ctrl+Enter opens a QSO` |
| The call is the first callsign that is not mine | `parse.test.js` |
| A park or summit ref is never read as a callsign | `parse.test.js` |
| `RST sent` falls back to `5NN` / `599` when nothing was sent | `parse.test.js` |
| Reports accept `N` and normalize to `9` | `parse.test.js` |
| State is taken after the report; a note may carry it anywhere | `parse.test.js` |
| Grids are 4 or 6 characters | `parse.test.js` |
| My own refs never come back as theirs | `parse.test.js` |
| Logging writes one QSO, a `QSO logged` notice and a toast | `keyboard.spec.js` |
| Notice lines are never parsed, never in a QSO, never uppercased | manual |
| Macro tokens resolve; unknown tokens survive verbatim | `parse.test.js` |

## Keyer link

| Rule | Covered by |
| --- | --- |
| Choosing a port and connecting reaches `Ready`; the chip shows speed | `keyer.spec.js` |
| A send inks token by token from `TXAPP`; `ABORT` leaves the rest unsent | `keyer.spec.js` (ink), manual (abort) |
| Diagnostics lists both directions of a real exchange | `keyer.spec.js` |
| A send over 119 tokens splits at a space into separate lines | manual |
| Paddle characters arrive as `TXKEY` and collect into their own line | manual |
| 400 ms of pause is a word gap; 5 s ends the line | manual |
| Typing mutes the paddle; swallowed presses report once as `TXMUTED` | manual |
| `Ctrl`+`M` mutes the paddle by hand and survives a Keyer reboot | manual |
| A reconnect rewrites `SPD`, `MODE`, `SIDE`, `TONE`, `VOL`, `FSPD` | manual |
| A Keyer on another protocol version is disconnected, not guessed at | `keyer.test.js` |
| The Keyer client is DOM-free: a fake transport replays `READY`, `SEND`, `TXAPP`, `ABORT` and `SPD` and produces the same ink, queue and refusals | `keyer.test.js` |

## Session audio

| Rule | Covered by |
| --- | --- |
| Recording never starts itself; the cell reads `No audio` until asked | `audio.spec.js` |
| A take is the recording between pauses, with its own id and zero | `audio.spec.js` |
| A take is stored in the audio database with its chunks, never in the log | `audio.spec.js` |
| The public audio state is plain data: no MediaRecorder, stream, <audio> element or timer | `audio.spec.js › plain data` |
| Leaving a session ends the take and the next session starts with no audio | `audio.spec.js` |
| `Record session audio` off means the chip asks for nothing | `audio.spec.js` |
| Every start, stop and unexpected end writes a notice line | manual |
| RX and TX lines carry an `audio` span; `NT` and notices do not | manual |
| A QSO carries one span per take it crossed | manual |
| Playback needs the recorder paused; `Ctrl`+`↑`/`↓`, `Ctrl`+`Space`, `Esc` | manual |
| A finished take's session clip plays from its stored chunks and ends back at Play | `audio.spec.js › plays back` |
| `Line padding` widens spans at playback only, never the stored offset | manual |

## Log and export

| Rule | Covered by |
| --- | --- |
| ADIF is 3.1.4 with the same tags in the same order | `export.test.js` golden |
| One ADIF file per my ref; one record per their-ref combination | `export.test.js` golden |
| ADIF lengths are UTF-8 bytes | `export.test.js` |
| A deleted QSO never reaches ADIF or the sidecar | `export.test.js` |
| The sidecar is `schemaVersion: 1` with session, QSOs and lines | `export.test.js` golden |
| File names are `n7td-<date>-<ref>.adif` / `.transcript.json`, sanitized | `export.test.js` |
| Ref lint runs on the Log's `Export ADIF`, not on Sessions `Export` | manual |
| Search filters by call, ref, state, grid and UTC date | manual |

## Settings

| Rule | Covered by |
| --- | --- |
| Changes apply immediately; there is no Save button | manual |
| Transcript colours apply as they are picked | manual |
| Farnsworth reads `off` or `N WPM` | manual |
| Macro edits persist and reach the macro bar | manual |

## Layers

| Rule | Covered by |
| --- | --- |
| `domain` imports only `domain` | `npm run lint`; `test/lint/boundaries.test.mjs` |
| `platform` imports only `domain` and `platform` | same |
| `ui` imports `app` and `domain`, never `platform` | same |
| `app` imports no `ui` except the DOM helper; root screen modules may use the `ui/shell` pipeline until they move under `ui/` | same |
| Each screen's controls are bound in its own `ui/screens/*/bind.js`; one key map in `ui/shell/keyboard.js` | manual; keyboard suite |
| State is written only through `app/actions/*`; a direct `ui`/`status` write throws | `npm run lint`; `test/domain/store.test.mjs` |
| Commit, log, delete and correction return effects; actions import no renderer and run in Node | `test/domain/effects.test.mjs` |
| One commit repaints the transcript and the QSO bar only | `test/ui/render.spec.js` |
| `ui/shell/render.js` is the only effect consumer; actions name containers, they do not call renderers | `npm run lint`; `test/domain/effects.test.mjs` |
| Reads are served from one per-revision index; a 5,000-line session builds it once | `test/domain/index.test.mjs` |
| The open QSO is its opener id, and a QSO's opener is its first line with that `qsoId` — no second field | `test/domain/index.test.mjs` |
| Focus is an effect (`input`, `linePane`, `restore`); no timer moves focus | `test/lint/focus.test.mjs`; `keyboard.spec.js` |
| Every write records a change; the journal replays to the same log | `test/domain/journal.test.mjs` |
| Starting a session and entering a past one reset the same seven view fields through one action | `test/domain/store.test.mjs` |

## Persistence

| Rule | Covered by |
| --- | --- |
| A logged QSO, its session and the transcript survive a reload | `keyboard.spec.js › a logged QSO survives a reload` |
| Writes are diffed and committed in one transaction | manual |
| A legacy `localStorage` log is migrated once and then cleared | manual |
| `normalizeDb` is idempotent and clamps out-of-range settings | `state.test.js` |
| A correction chain resolves to the newest record, deterministically | `state.test.js` |

## Fixed after the safety net

Each of these was a real defect the review found. The test named is what keeps
it fixed.

| Defect | Fix | Pinned by |
| --- | --- | --- |
| Saving a correction left the selection on the superseded record, so the pane showed the old text and the row lost its highlight | The selection moves to the new record | `keyboard.spec.js › saving an edit` |
| `save()` handed the live `db` to the repository, which hashes it later, so a mutation during a flush could change what was written | `save()` persists a snapshot | `persistence.spec.js › a save writes a snapshot` |
| Nothing drained the repository on the way out, so a reload could outrun a queued write | `pagehide` flushes, and `flush()` drains a queued snapshot | `persistence.spec.js › pagehide` |
| The transcript `<ol>` was `aria-live="polite"`, so every re-render re-announced up to 400 lines | The list is silent; one hidden status line speaks only the newest line | `a11y.spec.js` |
| `navigator.storage.persist()` was never called, though `logger.md` requires it | Asked once per boot, reported in Diagnostics | `boot.spec.js › storage` |
| No favicon, so every load logged a 404 | An empty `data:` icon | the UI suite runs with no console filter |
| Leaving a session kept its take in memory, so the next session's chip read `Paused` and its playback bar offered the other session's audio | A take from a session that is no longer active is dropped from the working set | `audio.spec.js › leaving a session` |

## Known defects, still open

1. **Notice lines are stored as English text**, which freezes the log's
   language. Fix in W3.6.
