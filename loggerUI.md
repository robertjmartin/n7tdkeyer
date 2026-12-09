# N7TD Logger — user interface

The Operate screen is used for about 90% of the time, outdoors, with one hand on a paddle and the other on the keyboard. Everything here follows from that.

**Keyboard first, always.** Every operating action is a key press on **one text field**. The operator never tabs between fields, never reaches for the screen, and never touches a mouse — with a Bluetooth keyboard on an iPhone exactly as on a desktop. Touch and mouse work, but they are never required and never the intended path.

Data model, storage, and export are in [`logger.md`](logger.md). Keyer wire behaviour is in [`keyer_protocol_v2.md`](keyer_protocol_v2.md).

---

## Screens

Five screens, reached by `Alt`+`1` … `Alt`+`5` from anywhere or by the tabs in the header. The tabs are the touch fallback; no screen needs a mouse.

1. **Operate** (default whenever a session is active, 90% of time here)
   - Header: brand, the `prototype` tag, and the screen tabs.
   - Mode banner: `CQ` · `QSO`, with a sub-label (`not in a QSO`, `with KE5ABC`, `· sending` while a send is in flight), and the one gesture that matters — `Ctrl`+`Enter` → `opens a QSO` / `logs the QSO`.
   - Station strip: my call, my refs, band, frequency, Keyer connection status, and the audio state — `REC 00:41` while a take is running, `Paused` when the operator stopped it, `No audio` when the session has none. Keyer and audio are buttons; the rest is read-only.
   - Transcript: scrolling log, direction-coloured, timestamped, monospace, large text for outdoor use. Every line is seekable to its own audio (see [Session audio](#session-audio)).
   - **Playback bar**, under the transcript and only while the session has audio: play/pause, `Pause recording`, position and total, `Take 2 of 4`, a `Line` / `Session` label saying which is playing, and `Prev` / `Next` buttons as touch fallbacks for the arrow keys. It is a review control: nothing in it is ever needed to log a QSO.
   - **QSO bar** — read-only, one row per derived field, present only while a QSO is open (see [Derived, not entered](#derived-not-entered)).
   - Macro bar: eight macros, `Ctrl`+`1` … `Ctrl`+`8`, each showing its key and its label (`CQ`, `599 BK`, `TU QRZ`, `73`, `QRL?`, `AGN?`, `QRS`, `QSY`). The label is the operator's name for the macro; the macro text is edited in Settings. `F1`–`F8` are aliases.
   - Action row: `Start QSO` / `Log QSO` (the same action as `Ctrl`+`Enter`), `Stop` (`Esc`), `Clear`. Touch fallbacks for a phone without a keyboard, not the operating path.
   - **Composer**: the direction pill, **the input line** — always focused while operating, and the only editable control in the operating state — and an `Enter` button that does exactly what the `Enter` key does (commit RX); it is not a send button. It carries no placeholder text in either mode: the QSO bar already says what is expected, and a prompt is not traffic.
2. **Sessions**: the active session, a `New session` form, and past sessions with enter, export, and delete. The only place a session is created or entered.
3. **Log**: the active session's summary and QSO list, search by call/ref/state/grid/date, post-hoc edit, per-QSO playback, delete, export (ADIF, the transcript sidecar, and the session audio).
4. **Settings**: session audio, station, transcript colours, Keyer, macros per activity. Configuration, not part of the QSO loop.
5. **Diagnostics**: raw serial monitor and a hand-command box.

**Operate and Log belong to one session.** With no active session — a fresh device, a wiped profile, or an imported log that has not been entered — both render only a single empty state: `No session` / `Enter a session first — start or open one on Sessions`, plus a single button that opens Sessions. There is no banner, station strip, transcript, QSO bar, macro bar, or composer, and no operating key does anything; a key that looked live over an empty session is exactly the mistake this design exists to prevent. The app opens on Sessions in that state. Once a session is active, Operate is the default again, and the station strip, the input line, and the transcript all belong to that session.

No modal, and no second *input* field on the Operate screen: a field that can take focus mid-QSO is how the operator ends up typing into the wrong place with the other station waiting. The one deliberate exception is the RX correction editor — a review action, not an input, which greys the composer, labels itself `CORRECTING`, and refuses to open while a send is in flight (see [Session audio](#session-audio)).

**Feedback that is not traffic is a toast.** A refused send, a refused open, a queue count, a delete confirmation: a small message at the bottom of the screen for about 2.6 s. It never takes focus and never blocks. Anything that must survive — the QSO opened, the QSO logged, a stopped send, a missing report — is a notice line in the transcript instead, so the record explains itself later.

---

## Keyboard model

| Key | Action |
| --- | --- |
| `Enter` | Commit the line to the transcript as RX |
| `Shift`+`Enter` | Send the line through the Keyer as TX (refused, with a notice, when the Keyer is not ready) |
| `Ctrl`+`Shift`+`Enter` | Commit the line to the transcript as a **note** (`NT`) — kept in the session, parsed like an RX line, never sent |
| `Ctrl`+`Enter` (`Cmd`+`Enter` also) | **Act.** No QSO open → open one from the line you have typed (empty field: a notice, nothing else). QSO open → add the line if there is one, then log the QSO |
| `Ctrl`+`1` … `Ctrl`+`8` | Send macro 1…8 |
| `F1` … `F8` | Aliases for the macros, for a full-size keyboard |
| `Ctrl`+`↑` / `Ctrl`+`↓` | Move the review cursor to the previous / next line, and play that line |
| `Ctrl`+`Space` | Play or pause the session audio continuously from the review cursor |
| `Ctrl`+`Shift`+`Space` | Correct the line under the review cursor (`RX` only; a toast on a TX or `NT` line) |
| `Esc` | Stop sending; with nothing sending, stop playback; with neither, clear the line |
| `Alt`+`1` … `Alt`+`5` | Operate / Sessions / Log / Settings / Diagnostics |

Rules that fall out of this:

- **No Tab.** Focus never leaves the input line while operating, so there is no traversal cost and no way to type into the wrong control. The correction editor is the single exception and is entered by an explicit chord, never by traversal.
- **`Ctrl` and `Cmd` are both accepted**, so a Mac keyboard works unchanged alongside a Windows or Linux one.
- **The entry box is always capitals.** Calls, refs, and reports are exchanged in capitals, so the field upper-cases what is typed the moment it lands — value and caret, not just styling — and a committed line carries exactly what the parser saw. There is no lower-case state to get into and no quiet mis-parse from `k-1234`.
- **Macros are on digits, not function keys.** A compact Bluetooth keyboard usually has no function row; every one has `Ctrl`. `F1`–`F8` remain aliases for full-size keyboards.
- **One modifier per action, one family per area.** `Ctrl` drives the operating loop; `Alt` leaves it. The one three-key chord is `Ctrl`+`Shift`+`Enter` for a note, and it exists because the alternatives do not survive a browser: `Alt` is the browser's own key (Chrome takes focus for their menu before the next keystroke reaches the page), and `Ctrl`+`N`/`Ctrl`+`M` are already spoken for. `Ctrl`+`Enter` still logs, so a note chord built on it can only ever be a deliberate extra key.
- **Direction is per line, not a mode.** The input pill reads `RX`, flips to `TX` while `Shift` is held, `NT` while `Ctrl`+`Shift` are held, and `QSO` while `Ctrl` alone is held in CQ mode — the line that would open a QSO. In QSO mode `Ctrl` leaves it at `RX`, because `Ctrl`+`Enter` now logs rather than opens. There is no TX/RX switch to forget.
- **Audio review is built the way the note chord is.** `Ctrl`+`Space` is the base and `Ctrl`+`Shift`+`Space` is the deliberate extra key, so a correction can never be a stray chord, and `Ctrl`+`↑`/`↓` is the only new cursor in the app — the review cursor, which never moves focus.
- **The pill follows held keys only.** It is reset when either modifier is released and when the window loses focus, so an alt-tab can never leave the line looking like a send.
- **Screens and macros are only live on the Operate screen, and only while a session is active**; `Alt`+`1`…`5` works from anywhere, so the operator can always get back. With no active session the operating keys are inert, `Ctrl`+`Enter` included. (The prototype handles the note chord in the composer, so it is Operate-only; see [Prototype deltas](#prototype-deltas).)

The prototype adds no keyboard aids beyond this table: the station-strip Keyer cell connects and disconnects the simulated Keyer, the audio cell pauses and resumes recording, and there is no paddle injection.

---

## One field, one gesture

A QSO starts by typing the other station's call followed by the report I am giving him, then pressing `Ctrl`+`Enter`:

```
N7TD DE KE5ABC KE5ABC K        Enter        line goes into the transcript as RX
KE5ABC 579                     Ctrl+Enter   QSO opens, 579 captured as RST sent
GA UR 449 TU BK                Enter        added to the QSO, 449 becomes RST rcvd
```

The same gesture ends it:

```
R 579 TU                       Ctrl+Enter   QSO logs, mode returns to CQ
```

- The line that opened the QSO stays in the transcript. It *is* the copy, not a form submission, and it is marked `QSO` in the gutter instead of `RX` so the transcript says which line carried the record.
- `Ctrl`+`Enter` on an empty field opens nothing. There is no "open with whatever is in the transcript": a QSO begins on the line I type, and the call shown in the bar is the call that opens it. A line already committed with `Enter` is copy and stays copy, even if it happens to hold a call and a report.
- **A refused open keeps the line.** `FOO BAR` + `Ctrl`+`Enter` commits `FOO BAR` as RX and toasts that no callsign was found; no QSO opens, so nothing is half-recorded. The line stays as copy and the operator types the call again.
- `Enter` alone never opens or closes a QSO. Nothing is inferred from `TU`, `73`, or silence; state changes only on `Ctrl`+`Enter`.
- `Ctrl`+`Enter` with a line typed while a QSO is open adds that line as RX **and** logs, so the final `R 579 TU` is both the last copy and the close. The log counts the lines it linked.

---

## Derived, not entered

Nothing in a QSO is typed into a form. The QSO bar is a view of the transcript; the window runs from the line that opened the QSO to the last line before logging, and the opening line is read the other way round:

| Field | In the opening line | In the rest of the window |
| --- | --- | --- |
| `call` | first callsign that is not my call | fixed once the QSO opens |
| `rstSent` | **the first RST in it** — `KK7BBE 559` + `Ctrl`+`Enter` means 559 is what I am giving him | first RST in a TX line — what was actually keyed |
| `rstRcvd` | nothing; a report here is mine, not his | first RST in an RX or `NT` line |
| `theirRefs` | every ref that is not mine, in the order copied, each tagged with the activity whose pattern it matches | same |
| `theirState` | nothing — the opening line is what I am sending, not their field | first US state code after the report on an RX line, or anywhere in an `NT` note |
| `theirGrid` | nothing — the opening line is what I am sending | first Maidenhead locator in an RX or `NT` line, 4 or 6 characters |

`rstSent` falls back to the contest default **`5NN`** when neither place has one.

### The bar itself

- **One row per field, not a line of values.** Rows are `Call`, `RST sent`, `RST rcvd`, `State`, `Grid`, then one row per their-ref. The bar grows downward; a park-to-summit contact pushes rows rather than squeezing a cell.
- **`RST sent` is the only row that is always present**, because it is the only field the record must carry. Every other row appears when its value is parsed, so the bar never shows a placeholder that could be mistaken for a value.
- **Every ref row is labelled `Ref` and tagged** with the activity whose pattern matched (`POTA`, `SOTA`), so a mixed park-and-summit list is readable at a glance.
- **The row list is capped and scrolls** once it is tall enough to crowd the transcript. Six-ish refs fit; a pathological list scrolls in place.
- **The header is `QSO <CALL>`** with a one-line hint (`Parsed from the transcript — nothing to fill in. Ctrl+Enter logs it.`).
- **The bar exists only while a QSO is open.** In CQ mode it is hidden entirely; there is no preview of a typed line and no empty bar.

### Field rules

- **The opening line is the only place a report is mine.** `KK7BBE 559` opened with `Ctrl`+`Enter` reads as the call plus my report to him, and it makes no difference whether that line was committed by the same keystroke or with `Enter` first and opened afterwards. Everything typed *after* the QSO opens is copy, so its first report is his.
- **The `5NN` default is the contest convention.** When the opening line carries no report, the bar seeds `5NN` and labels it `default`: that letter form is what operators send, while the record and every export carry `599`, because ADIF expects a digit. The bar therefore shows what was sent; the log stores what the format requires.
- **A note is copy for parsing purposes.** `Ctrl`+`Shift`+`Enter` files a line as `NT` instead of `RX`: it is not something I sent and not verbatim copy, but its call, ref, state, and report are read exactly as an RX line's are. That is where "spotted at K-1234" or "he says he is on the summit" goes, and the ref reaches the record without retyping it. A note never opens a QSO and never counts as `rstSent`.
- **His RST is just the first report-shaped token in any later RX or `NT` line.** `GA UR 449 TU BK`, `449 449 K`, `R 449 BK` all give `449`; `UR` is not required. The first such token wins, so a repeat or a confirmation cannot overwrite it.
- **`N` is a `9`.** A bug or a straight key sends `5NN`, so `5NN`, `57N` and `5N9` are accepted as reports. The transcript keeps the letters that were copied; the record and the export carry `599`.
- **First match, not last.** A later `R 599 TU` is the other station confirming *my* report and must not overwrite the `579` they gave. The same rule stops a repeat of their call from re-seeding the record.
- **My own call and refs are never candidates**, because both appear in the copy of almost every line (`N7TD DE …`, `CQ POTA K-1234`). A line can carry several refs — a park-to-summit contact gives one of each — and they are all kept: the field is a list, not a first match.
- **State comes after the report, not after a keyword.** Nobody sends `QTH WA`; they send `599 WA`. On an RX line the code therefore counts only after the RST, which is why `GA UR 449 TU` is not Georgia. The ambiguous two-letter tokens — `AR`, `DE`, `GA`, `HI`, `IN`, `ME`, `OK`, `OR`, `PA` — get no special case once that rule is met: a code after the report counts even when the same letters are an exchange word, so `599 OK` is Oklahoma. A note is different: it is operator-typed on purpose, so a state code anywhere in an `NT` line counts. First match wins, and the opening line is never read.
- **A grid is a grid.** A 4- or 6-character Maidenhead locator needs no marker and no position rule: two letters `A`-`R`, two digits, optionally two letters `A`-`X`. `CN97`, `CN97AR` and `cn97ar` all count, the stored value is upper-case, and a six-character code stays one field — it is not split into a main square and an extension. First match wins, and the opening line is never read.
- **Provenance is shown per row.** The note column carries the line and time the value came from (`RX 21:04:26`, `NT 21:05:10`, or `the opening line`), so a wrong record is diagnosable instead of mysterious. On a narrow screen the column moves under the value rather than being dropped, so the source stays visible on a phone.
- **Nothing is previewed.** With no QSO open the bar is gone, so a mistyped call is caught by reading the committed line — or by opening and correcting in the Log — not by a shadow record in the bar. That keeps the bar honest: everything in it is in the QSO.
- **Missing values warn, never block.** A QSO logged with no RST heard is still a QSO: the bar simply has no `RST rcvd` row, the transcript notice says `no RST heard`, and the Log row colours that cell. A missing report, state, grid, or ref never refuses a log; only a missing callsign does, because an unnamed record cannot be keyed back to a station.
- **The call is fixed once the QSO opens.** A mis-heard call is corrected in the Log afterwards (Edit on the row), not by refocusing a field mid-QSO. That is the tradeoff that keeps the single field honest: corrections are post-hoc and can use ordinary inputs and tabbing, because no station is waiting on them.
- **Parsing is not state inference.** Fields are derived; the QSO state is not. Only `Ctrl`+`Enter` opens or closes a QSO.

---

## Transcript rendering

- **Every line is a way into the audio.** A line with an offset is seekable; a line without one (`NT`, or a session with no recording) carries no marker and cannot be clicked into playback. There is no separate set of timestamps to read: the line's own time is the handle.
- **Corrections are visible as corrections.** A corrected line keeps its colour and gutter as an RX line and gains a small `corrected` marker, so the transcript never pretends the first read was the only read — and never hides that the record changed.
- **QSO membership is the background; direction is the text colour.** Lines inside a logged QSO share a warm background band with a top and bottom rule, so a contact reads as one block rather than a run of similarly coloured lines. `TX` text is blue, `RX` green, and `NT` muted italic; the opening line's gutter reads `QSO` in ink, not `RX`. Colour is never the only signal — the gutter label, the italic note style, and the QSO band carry the same information in daylight.
- **The palette is the operator's.** Four colours — QSO background, TX text, RX text, NT text — live in Settings, apply immediately as CSS custom properties, and are stored with the other settings. The defaults are `#F2ECDC`, `#1B4E97`, `#125837` and `#7B7361`; only a six-digit hex is accepted, and an invalid value falls back to the default rather than leaving the transcript unreadable.
- **Every traffic line carries its source**, small and muted after the text: `typed`, `macro`, `paddle`, or `keyed`. A copied line and a keyed one look different at a glance, and a macro's text is not mistaken for something the operator composed on the spot.
- **A TX line is posted before it is sent, and fills in as it goes.** The whole text goes into the transcript the moment it is queued, drawn grey, and each character turns black as the Keyer confirms it keyed that character. The transcript therefore shows the send happening, not text appearing after the fact, and it is the on-screen proof that the radio actually transmitted. A stopped or pre-empted send leaves the rest grey, with a notice line saying how many characters never went out; the line's stored text is only what the Keyer confirmed, so a half-sent line can never read as a completed one.
- Notes are kept in the session and in the transcript sidecar, and are never sent to the Keyer.
- Monospace, large enough to read at arm's length with the phone on a table. The transcript is the primary record, so it gets the screen space; the QSO bar is a compact block that appears only while a QSO is open.
- Non-traffic state changes — QSO opened, QSO logged, send stopped, paddle pre-emption, recording started, paused, resumed and stopped — are written into the transcript as an italic notice line ([`logger.md`](logger.md)). The record then explains itself without a dialog.
- **A notice looks like a comment, not a line of traffic.** Italic in the `NT` colour, with no gutter label and no source tag, and it is never uppercased. It has no audio, so the review cursor steps over it rather than playing a pause, and clicking it does nothing; it cannot be corrected, deleted or sent. What it says is fixed by the app, not edited by the operator.
- The list is virtualised with a capped render window. A long activation session runs to hundreds of thousands of lines and must not degrade typing latency. The prototype caps the render at the last 400 lines and marks the cut; the older lines stay in the store and in the sidecar.
- Autoscroll follows new lines unless the operator has scrolled up, in which case it stops until they return to the bottom. A **`Jump to latest`** button appears while they are scrolled up and returns them to the tail in one press, so catching up never requires finding the bottom by hand.

---

## Session audio

The session is recorded in takes ([`logger.md`](logger.md)): normally one long take, and a new one each time the operator pauses for a break. This section is how it is used: the loop is *arrow to the line, hear it, fix it* — which is the whole reason a new operator can operate in real time and fill in the gaps afterwards.

### The review cursor

- **A line at a time, moved with `Ctrl`+`↑`/`↓`.** The cursor is a visible outline on one line, distinct from the QSO bar's provenance column, and it does not move focus: the composer keeps the caret throughout.
- **Moving it plays.** Each move resolves the line's take, seeks to its `from` minus the line padding and plays to `to` plus the same padding, so holding the arrow key walks the audio line by line and the operator hears what was actually heard rather than only the moment they typed it — across a break, the cursor simply moves into the next take and the padding clamps to that take. Clicking a line does the same thing, which is why lines now have a click action instead of a pointer cursor with nothing behind it.
- **The padding is a setting, not a stored offset.** An RX span is what the operator typed, first keystroke to last; a TX span is what the Keyer actually keyed, first element to key-up. Hearing either needs a little either side — typing trails the signal by a few tenths of a second, and a transmitter takes a moment to drop and the receiver a moment to come back. `Line padding` in Settings (default 0.5 s, 0–2 s) is added by one resolver that every playback path and the clip export share, so the review cursor, `Ctrl`+`Space`, the editor's replay and a QSO clip all cover the same seconds — and changing it rewrites no record, only what is played.
- **A line with no audio is skipped, not silent.** `NT` lines and any line from a session with no recording are passed over rather than played as a pause, so the cursor never stops on something it cannot explain.
- **Not stored.** The cursor is screen state: it survives switching screens, and dies when the session does. Reopening a session puts it on the newest line.
- **Autoscroll is suspended while the cursor drives playback**, so the transcript does not run away from the operator's thumb; `Jump to latest` brings them back.

### Playback

- **`Ctrl`+`Space` is continuous, from the cursor line's padded start to the end of the session, chaining takes in order.** The bar reads `Take 2 of 4` beside the position, so a break is visible as a break rather than as a jump in the timeline. The `Line` / `Session` label in the bar says which of the two is playing, so a line clip and a listen-through are never mistaken for each other. Pressing it again pauses; `Esc` stops.
- **Listening back needs the recorder paused.** Playback is refused while a take is recording: the arrow keys still move the cursor, but nothing plays and the bar says `Pause recording to listen back`. The reason is physical — with the browser's speech processing off, the phone's speaker feeds its own microphone, so review audio played during a take would be captured into it for good. `Pause recording` is already a click away, ends the take, and is a break the transcript records. `Resume` stops any playback before its first sample, and the bar's elapsed time and clip lengths come from the take's own metadata, never from the player.
- **Starting a send stops playback.** A `Shift`+`Enter`, a macro, or paddle input cancels whatever is playing, because hearing last minute's audio over this minute's contact is worse than missing it.
- **Playback is never traffic.** It writes no transcript line, changes no QSO state, and cannot open or log anything. It is the only control on the screen that survives being pressed by accident.
- **Recording is visible without being loud**: the strip cell reads `REC 00:41` with elapsed time, and starting recording writes an italic notice line into the transcript (`Recording · session audio on`), so the record says which parts have audio. If recording fails or permission is refused, the cell reads `No audio` and the session carries on untouched.

### Breaks

A break is a pause in the recording, not a gap in the log. `Pause recording` and `Resume` are clicks on the audio cell (also `Pause recording` in the playback bar), and they stay pointers rather than chords on purpose: stopping is a deliberate act taken between contacts, never mid-keystroke, so it is the one consequential action the app does not demand a key for.

- **Pause ends the take, resume starts a new one.** Elapsed time in the strip starts again from zero, the bar's `Take n of m` increments, and the transcript gets an italic notice line either way — `Recording paused · 21:14`, `Recording · take 3` — so a break in the record is explained by the record.
- **An unasked stop is recorded as one.** A screen lock, an unplugged input, a browser crash or leaving the session ends the take with a reason the app can observe, and the transcript says so on the next line it can write: `Recording stopped · input lost`, `Recording stopped · phone slept`, or after a restart, `Recording stopped · app closed`. The wording says only what is known — a locked phone and a backgrounded app are the same evidence — so the notice never guesses at a cause. A gap with no notice is the thing that would make the audio untrustworthy.
- **Nothing about a break changes the log.** No line is rewritten, no offset is rebased, and a QSO opened before the break and logged after it is still one QSO. It simply gains a second audio part.
- **The transcript shows breaks only as notices.** No waveform, no divider, no silent block — a notice line is what a break is, and it reads the same in the sidecar months later.

### Correcting a line

`Ctrl`+`Shift`+`Space` opens an inline editor on the cursor's line — the one place in the app where focus leaves the composer, and it is deliberate:

- **The editor is unmistakable.** The composer greys out and the line grows a bordered field labelled `CORRECTING`, so there is no moment where the operator is typing into the wrong thing with a station waiting. It is refused while a send is in flight.
- **The recording stays in reach.** `Ctrl`+`Space` inside the editor replays the line, so the loop is *listen, type, listen again, save* without leaving the field.
- **The review cursor is frozen while the editor is open.** Arrow keys move the caret rather than the cursor, because typing has to win inside a text field; `Esc` or `Enter` closes the editor and hands the cursor back. `Tab` still does nothing, here or anywhere.
- **`Enter` writes the correction; `Esc` abandons it and returns the caret to the composer.** The correction is appended as a new record (`revises`), it keeps the original's `audio` span — same take, same offsets, even if the operator is now three takes later — and the transcript redraws the line with a small `corrected` marker.
- **The original is always one press away.** A `Corrected` marker in the line opens the earlier text underneath in muted type — what was heard, against what should have been. For a new operator that is the teaching, not an audit trail.
- **A logged QSO is never changed silently.** When the correction would change a derived field — `call`, `rstRcvd`, `theirState`, `theirGrid`, `theirRefs` — `Ctrl`+`Enter` saves the correction *and* applies that field change to the logged QSO, which is the ordinary Log-edit write. `Enter` alone corrects the transcript and leaves the record as it was.
- **While a QSO is open, the bar simply re-parses.** No second gesture, no form: the QSO bar already shows where every value came from, so a corrected call shows up there with its new provenance line.
- **RX only.** A TX line records what the Keyer confirmed it keyed, and a note is the operator's own annotation; the editor refuses both with a toast rather than let the record be falsified.

### On the Log screen

- **Every row plays its QSO.** `Play` seeks to the QSO's first span minus the line padding and plays its parts back to back, padded the same way the transcript does, so the clip and the row are the same audio; a QSO a break interrupted says `2 parts` next to the action rather than pretending to be one clip. With no audio the action is absent rather than disabled, and the `UTC` cell carries the clip's length — chunk-aligned, so a second or so longer than the line itself — so it is obvious the audio exists.
- **The session summary says what the audio is**: `Audio 41:12 · 6.2 MB`, or `No audio for this session`, next to the export line. Audio is a downloadable export like the ADIF, so its size belongs where the other export facts are.
- **Corrections can be reviewed from here too.** A `corrected` marker in the row opens the line's history in the same component, so a call fixed three hours ago can still be compared against the audio.

---

## Sessions

A session is one operating period at one location — an activation, or a chase session ([`logger.md`](logger.md)). This screen is the only place one is created or entered, and ordinary inputs and tabbing are allowed here, like the Log's edit form: no station is waiting on it.

- **Active session card.** The session Operate and Log belong to, marked `ACTIVE`: activities, my refs, `Started` (UTC), QSO count, and the export state — green `Exported 21:04`, or the same warn-coloured `No export yet for this session` the Log shows. Its actions are `Operate` and `Export`. Notes are edited inline, immediate like every other field in the app, because a session note is not a QSO comment and this is its only home.
- **`New session`** is an inline form, never a modal: my call (prefilled from Settings), activities, one or more refs with the format hint for each activity, and optional notes. `Start session` writes the session, makes it active, and switches to Operate; refs and activities are fixed from that moment, because moving to another ref is a new session rather than an edit.
- **Retiring is implicit.** Starting a new session leaves the old one as a row in the list; there is nothing to close, nothing is copied, and it exports exactly as it did before.
- **The export nudge.** If the outgoing session has no export, the form says so before the button is pressed — `K-1234 · 214 QSOs · no export`, with an `Export it first` link — and `Start session` still works. A warning that blocks would cost an activation; a warning that is invisible would cost the log.
- **Past sessions**, newest first: one row each with `Started` (UTC date and time), activities, my refs, QSO count, and export state. Row actions are `Enter`, `Export`, `Delete`.
- **`Enter` makes that session active.** It is the same session and the same transcript, never a copy; the screen switches to Operate and new lines and QSOs join it. The active session is device-local, so a log copied to another device starts with none and enters the session it is continuing — which is why entering a past session is a normal action, not an undo.
- **One active session at a time, and entry changes no ref.** An operator who has moved to another park starts a new session; entering an old one resumes that same operating period and does not rewrite where it happened.
- **A QSO or a send in flight blocks the change.** While a QSO is open or a send is running, `Start session` and `Enter` are refused with a toast naming what to finish first. A session change replaces the transcript's context and the Keyer's queue, so it must never happen under a half-typed exchange or a transmission.
- **`Delete`** soft-deletes the session and its QSOs behind a second click that names the QSO count; transcript lines stay, as they do for a deleted QSO, so the copy never develops holes.

---

## Log

The Log is the active session's QSO list, where a QSO is read and corrected after the fact. It is not part of the operating loop, which is why ordinary inputs and tabbing are allowed here. With no active session it shows only the shared empty state described under [Screens](#screens).

- **Session summary card** for the active session: activities, my refs, QSO count, and session start, with an export line underneath — warn-coloured "No export yet for this session…" until an export runs, green with the time afterwards. Export is the primary backup, so its state is visible rather than remembered.
- **Ref check is a nudge, never a block.** If any their-ref (or my ref) fails its activity's format pattern, a warn-coloured box lists the offenders and the ADIF export asks once, with `Export anyway`. A typo is worth flagging; it is not worth losing an activation over.
- **Search** matches call, ref, state, grid, band, frequency, RST and UTC date, case-insensitively.
- **Columns**: `UTC`, `Call`, `Band`, `Freq`, `RST`, `Their ref`, and the row actions. `RST` reads `sent / rcvd`; a missing received report colours the cell. When the QSO has audio, its clip length sits beside the `UTC` value — the same fact as its `Play` action, kept visible so a QSO with no recording is obvious rather than merely quiet. Refs are joined with `·` and coloured when they fail the pattern.
- **Edit** replaces the row with an inline form — call, RST sent, RST rcvd, state, grid, their refs, comment — saved with `Save`, abandoned with `Cancel` or `Esc`. A callsign is required. Reports are normalised on save (`5NN` → `599`), and refs are re-parsed from the text: whitespace or comma separated, each token tagged by the pattern it fits, with anything unmatched tagged as the current activity so the ref check will catch it instead of silently dropping it.
- **Delete is immediate** and removes only the QSO record; transcript lines stay, because the transcript is append-only — a correction is a new record, not an edit.
- **Three exports**: ADIF for the log, a transcript sidecar (`session`, `qsos`, `lines`) for everything else, and the session audio — or one clip per QSO. They download from the Log header, named with the UTC date and my ref; the `.zip` holds the first two, and audio is its own download because it is much the largest file.
- **Two empty states.** With no active session, the screen is the shared `No session` block and nothing else. With a session but no matching rows, the list says no QSOs match, every line is still there, and CQ chatter is never exported.

---

## Settings

Changes apply immediately; there is no Save button, because there is no modal in this app.

- **Session audio**: `Record session audio` on/off, the input device, `Line padding` (how much is heard either side of a line when it plays or is clipped — 0–2 s in 0.1 s steps, default 0.5 s; a review setting, never part of the record), a `Test` that records five seconds to a scratch buffer and plays it back — offered only while the recorder is paused, and it never joins the take list — the active session's audio size, and `Delete this session's audio` behind a second click. Underneath, the session's **takes** are listed newest first with start time, length, size, and why each ended (`paused`, `left session`, `input lost`, `phone slept`, `app closed`, `encoder error`), each with its own `Delete` — the record of where the audio is, in the place a person goes to fix it. Until microphone permission is granted the input list is not a list but an `Allow microphone to list inputs` action, because `enumerateDevices()` returns anonymous entries until then; a refused prompt leaves that action visibly unavailable rather than showing a list that looks broken, and plugging or unplugging refreshes it. The device list is the whole point of the setting: on a desktop the soundcard's line-in or stereo mix hears the radio, while the default microphone hears the room — and on a phone the microphone hears the speaker, which is muffled but readable. Whisper-quiet, not silent: a recording with nothing of the other station in it is the one failure this screen can prevent.
- **Station**: my call, band, frequency in kHz. My call is the default for the next session; an open session keeps the call it started with. Activity and refs are not here: they belong to the session, are chosen on the Sessions screen when it starts, and are never edited afterwards. The ref format hint (`K-1234, VE-5678` / `W7A/PE-001`) lives in that form, next to the field it constrains.
- **Transcript colours**: four colour pickers — QSO background, TX text, RX text, NT text — shown with their hex values, applied live through CSS custom properties, and stored with the other settings. `Reset to defaults` restores `#F2ECDC` / `#1B4E97` / `#125837` / `#7B7361`. A change affects presentation only: the text, direction, and QSO membership of a line are never altered.
- **Keyer**: port (a list, including `none (typing only)`), iambic mode A/B, speed (5–50 WPM), pitch (400–1000 Hz), volume (1–5), sidetone on/off. Volume is PWM duty at the keyer, so it is a real level, not a mute. Every change is pushed to the Keyer when it is connected.
- **Macros per activity**: eight inputs, labelled `F1`–`F8`, live-applied as they are typed. Tokens `<call> <mycall> <ref> <rst> <freq>` are resolved at send time; `<call>` is `?` until a call is known and `<rst>` falls back to the `5NN`/`599` default. A macro goes out as one `SEND` frame, so 119 tokens is the ceiling.

---

## Keyer connection state

The connection is visible at all times in the station strip, because a silent keyer must never be mistaken for a slow one:

- **Disconnected** — no port, or the adapter is unavailable on this platform (see the capability matrix in [`plan.md`](plan.md)).
- **Connecting** — port open, waiting for `READY` or answering `ID`, with a 2 s retry.
- **Ready** — `ID` seen; speed, mode, sidetone, and volume pushed to the Keyer so the device matches the app rather than remembering stale settings.
- **Sending** — a `SEND` is in flight; `Esc` is armed.
- **Error** — the last frame was an `ERR`; the raw frame is shown in Diagnostics, not in the Operate screen.

Sending while disconnected is refused with a visible notice rather than silently typed into the transcript as if it went out. The Keyer cell itself is a button: clicking it connects or disconnects, and its tooltip names the port and the state.

- **Paddle always wins.** Paddle input during an app-initiated send aborts that send and hands control to the paddle (standard keyer practice — an operator grabbing the paddle must never have to wait). The Keyer reports this as an `ABORT` with reason `0`, and the app surfaces it rather than silently dropping the buffer.

---

## Diagnostics

A raw line monitor with direction prefixes and a timestamp per line, plus the port name, baud, framing, and Keyer state. It exists because the first bring-up of any serial device fails silently: without it, "the keyer doesn't work" is unfalsifiable.

- **Hand commands**: the box at the bottom takes a frame by name and prints the reply — `ID`, `PING`, `CFG_GET`, `SPD 25` (1–255; only `0` is refused), `STOP`, `SEND <text>`. An opcode the Keyer does not know comes back as `ERR UNKNOWN_OP`, exactly as the device would answer it.
- It is also the loopback test: send `ID` by hand, watch `ID 1 1` come back, then `SEND TEST` and watch `TXAPP` events arrive while the radio is on a dummy load. The monitor keeps a capped buffer (roughly 400 lines) so a long session cannot grow without bound, and `Clear` empties it.
- `Connect` / `Disconnect` sits in the Diagnostics header, mirroring the station-strip cell.

---

## Not in this pass

Deliberately left out, so the single-field model stays small:

- **Command line.** A `/qsy 14063`, `/export`, `/speed 28` prefix on the input line would make band changes reachable without leaving Operate. Operator notes and comments stay in the Log for now.
- **Mode selection.** Every QSO logs as `CW` in the prototype; `mode` exists in the record and the export but has no control until a non-CW mode is supported.
- **Macro editing while operating.** Macros are edited in Settings between QSOs.
- **Editing the QSO bar.** The derived fields stay read-only while operating and are changed afterwards in the Log. RX *lines* can be corrected while a QSO is open — that is the case the audio creates — but the bar itself is never a form.
- **A waveform.** No waveform display, no zoom, no scrubbing by eye. The transcript plus per-line seeking is the navigation, and a second visual reading surface competes with the copy.
- **A recorder per QSO.** Recording follows the session and the operator's breaks, never the contact: a recorder started per contact misses the exchange that opens it, and a take that ended at `Log QSO` would cut off the closing roger.
- **Decoding.** The recording is played, never decoded. No audio-to-text, no tone detection, no "did you mean" — the operator's ears and the transcript are the system ([`plan.md`](plan.md)).
- **Session switching from the Operate screen.** No key starts or enters a session; `Alt`+`2` and the Sessions screen are the only way, because a session change replaces what the input line is recording and must never be a stray chord.

---

## Prototype deltas

`prototype/` is the current clickable reference, not the product: plain HTML/CSS/JS with no build step. The scripts under `prototype/js/` load in dependency order from `index.html`: helpers and storage first (`util.js`, `repository.js`, `state.js`), then the pure modules (`parse.js`, `export.js`), then one file per screen, with `app.js` last for navigation and boot. These are the places where it differs from this spec or from [`logger.md`](logger.md), so neither the prototype nor the doc is read as settled by accident.

- **Audio is real, with rough edges.** The prototype records through `getUserMedia` and `MediaRecorder` into its own IndexedDB database (`n7td-audio`), writes a take id and offsets on RX and TX lines, pauses into a new take, plays a line or the whole session with the padding setting, plays a QSO from the Log, and exports each take. It has no waveform, no byte-cut QSO clip (a QSO clip is played, not downloaded), no `.zip` and no import, and playback relies on the browser's own WebM seeking rather than a chunk grid. Its notice lines cover the recording lifecycle, a QSO opening and logging, and a stopped send; the rest of the notice vocabulary in [Session audio](#session-audio) is not written yet.
- **Corrections are append-only revisions.** The editor appends a record carrying `revises`, the transcript resolves the chain and marks the line `corrected`, and `Ctrl`+`Enter` re-derives the logged QSO's fields. The prototype still allows a transcript line to be deleted outright, which the spec does not.
- **The Keyer is a real serial link.** `src/serial.js` is the only place that touches `navigator.serial` and it carries the frame codec (`0x7E | OP | LEN | payload | CRC8`); `src/platform/keyer/protocol.js` names the opcodes, `src/platform/keyer/client.js` speaks [`keyer_protocol_v2.md`](keyer_protocol_v2.md) over it with no DOM, and `src/app/keyer-link.js` turns its events into transcript lines, and the simulated adapter decodes and answers the same frames `core/dispatch.cpp` does. Connect opens the port, waits for `READY`, retries `ID` every 2 s, and writes the saved `SPD`, `MODE`, `SIDE`, `TONE`, `VOL` and `FSPD` again on every boot. Sends carry an id and queue in the Keyer's 512-byte buffer, ink the transcript from `TXAPP` frames, split over the 119-token limit, and stop on `ABORT` (stop, paddle pre-emption, pulled cable). Paddle characters arrive as `TXKEY` and are collected into their own line; typing sends `MUTE_ON` and the line going quiet sends `MUTE_OFF`, with swallowed characters reported as `TXMUTED`. There is no `Alt`+`P` / `Alt`+`K` aid. The station-strip Keyer cell, the Settings port list and the Diagnostics `Connect` button all drive the same link.
- **No action row.** `Start QSO` / `Log QSO`, `Stop` and `Clear` are absent; `Ctrl`+`Enter`, `Esc` and the composer cover the same actions. Notice lines are written for recording start, pause, stop and an unexpected end, a QSO opened and logged, a stopped send and paddle pre-emption; opening and logging also raise a toast.
- **Exports are separate downloads, with no import.** ADIF (one file per my ref), the transcript sidecar and one audio file per take download individually; there is no `.zip`, no per-QSO cut file, and no sidecar import. Ref lint runs only on the Log's `Export ADIF` button, not on the Sessions `Export`, so that path can download a bad ref without warning. The ADIF writer emits `MODE` as stored (`CW`) and does not implement the `MODE` / `SUBMODE` resolution table.
- **Post-hoc edit covers state and grid**, but there are still no `NAME` / `QTH` fields, and the Log has no state or grid column.
- **No macro prosigns.** The five tokens `<call> <mycall> <ref> <rst> <freq>` resolve, but `<AR>`, `<SK>`, `<BT>`, `<KN>` and `<BK>` are left as typed text instead of being expanded for the Keyer.
- **Diagnostics is a real frame monitor.** Every frame in both directions is listed by name and fields, and the hand commands (`ID`, `PING`, `CFG`, `SPD 30`, `FSPD 15`, `STOP`, `SEND TEST`) are encoded through the same codec as a send. The last 400 lines are kept in `meta`, alongside export timestamps and the active session id.
