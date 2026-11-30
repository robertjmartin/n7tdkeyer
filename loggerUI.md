# N7TD Logger — user interface

The Operate screen is used for about 90% of the time, outdoors, with one hand on a paddle and the other on the keyboard. Everything here follows from that.

**Keyboard first, always.** Every operating action is a key press on **one text field**. The operator never tabs between fields, never reaches for the screen, and never touches a mouse — with a Bluetooth keyboard on an iPhone exactly as on a desktop. Touch and mouse work, but they are never required and never the intended path.

Data model, storage, and export are in [`logger.md`](logger.md). Keyer wire behaviour is in [`keyer_protocol.md`](keyer_protocol.md).

---

## Screens

1. **Operate** (default, 90% of time here)
   - Mode banner: `CQ` · `QSO` with a sending indicator, and the one gesture that matters: `Ctrl+Enter` → open/log.
   - Station strip: my call, my ref, band, frequency, Keyer connection status, sync status.
   - Transcript: scrolling log, direction-coloured, timestamped, monospace, large text for outdoor use.
   - **QSO bar** — read-only: call, RST sent, RST received, their ref, each labelled with the line and time it was parsed from.
   - Macro bar: eight macros, `Ctrl+1` … `Ctrl+8`.
   - Action row: `Start QSO` / `Log QSO` (the same action as `Ctrl+Enter`), `Stop` (`Esc`), `Clear`. These are touch fallbacks for a phone without a keyboard, not the operating path.
   - **The input line**, always focused — the only editable control on the screen.
2. **Log**: sessions, QSO list, search by call/ref/date, post-hoc edit, delete, export.
3. **Settings**: first an **account** block (email, password, create/sign in, sign out, sync status, devices, delete account), then my call, my refs, macros per activity, keyer port, WPM, sidetone on/off, pitch, volume, iambic mode A/B, sync options (sync transcript text, sync over cellular, server URL). Configuration, not part of the QSO loop.
4. **Diagnostics**: raw serial monitor (see every line in both directions) plus the last sync result, clock offset and any conflicts, for the loopback test and for "why is my other device missing a QSO".

No modal, and no second field on the Operate screen: a field that can take focus mid-QSO is how the operator ends up typing into the wrong place with the other station waiting.

---

## Keyboard model

| Key | Action |
| --- | --- |
| `Enter` | Commit the line to the transcript as RX |
| `Shift`+`Enter` | Send the line through the Keyer as TX (refused, with a notice, when the Keyer is not ready) |
| `Ctrl`+`Shift`+`Enter` | Commit the line to the transcript as a **note** (`NT`) — kept in the session, parsed like an RX line, never sent |
| `Ctrl`+`Enter` (`Cmd`+`Enter` also) | **Act.** No QSO open → open one from the line you have typed (empty field: a notice, nothing else). QSO open → log it |
| `Ctrl`+`1` … `Ctrl`+`8` | Send macro 1…8 |
| `Esc` | Stop sending; with nothing sending, clear the line |
| `Alt`+`1` … `Alt`+`4` | Operate / Log / Settings / Diagnostics |

Rules that fall out of this:

- **No Tab.** Focus never leaves the input line while operating, so there is no traversal cost and no way to type into the wrong control.
- **`Ctrl` and `Cmd` are both accepted**, so a Mac or iPad keyboard works unchanged.
- **The entry box is always capitals.** Calls, refs, and reports are exchanged in capitals, so the field upper-cases what is typed the moment it lands — value and caret, not just styling — and a committed line carries exactly what the parser saw. There is no lower-case state to get into and no quiet mis-parse from `k-1234`.
- **Macros are on digits, not function keys.** An iPhone-size Bluetooth keyboard usually has no function row; every one has `Ctrl`. `F1`–`F8` remain aliases for full-size keyboards.
- **One modifier per action, one family per area.** `Ctrl` drives the operating loop; `Alt` leaves it. The one three-key chord is `Ctrl`+`Shift`+`Enter` for a note, and it exists because the alternatives do not survive a browser: `Alt` is the browser's own key (Chrome and Firefox take focus for their menu before the next keystroke reaches the page), and `Ctrl`+`N`/`Ctrl`+`M` are already spoken for. `Ctrl`+`Enter` still logs, so a note chord built on it can only ever be a deliberate extra key.
- **Direction is per line, not a mode.** The input pill reads `RX`, flips to `TX` while `Shift` is held, and flips to `NT` while `Ctrl`+`Shift` are held, so the kind of line is visible before it is committed. There is no TX/RX switch to forget.
- **Signing in has no key, on purpose.** The account is configuration: it is set up once, in Settings, with ordinary fields where tabbing is allowed (the same exception as the Log screen's post-hoc edit). No keystroke on the Operate screen reaches the sync engine, because the one thing a mid-QSO key press must never do is open a form.

The mockup adds two keyboard aids that will not exist in the app: `Alt`+`P` injects a paddle character and `Alt`+`K` connects or drops the simulated Keyer.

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
- `Enter` alone never opens or closes a QSO. Nothing is inferred from `TU`, `73`, or silence; state changes only on `Ctrl`+`Enter`.

---

## Derived, not entered

The QSO bar is a view of the transcript, so there is nothing to fill in. The window runs from the line that opened the QSO to the last line before logging, and the opening line is read the other way round:

| Field | In the opening line | In the rest of the window |
| --- | --- | --- |
| `call` | first callsign that is not my call | fixed once the QSO opens |
| `rstSent` | **the first RST in it** — `KK7BBE 559` + `Ctrl`+`Enter` means 559 is what I am giving him | first RST in a TX line — what was actually keyed |
| `rstRcvd` | nothing; a report here is mine, not his | first RST in an RX or `NT` line |
| `theirRef` | first ref matching the activity's pattern that is not my ref | first ref matching the activity's pattern that is not my ref |

`rstSent` falls back to `599` when neither place has one.

- **The opening line is the only place a report is mine.** `KK7BBE 559` opened with `Ctrl`+`Enter` reads as the call plus my report to him, and it makes no difference whether that line was committed by the same keystroke or with `Enter` first and opened afterwards. Everything typed *after* the QSO opens is copy, so its first report is his.
- **A note is copy for parsing purposes.** `Ctrl`+`Shift`+`Enter` files a line as `NT` instead of `RX`: it is not something I sent and not verbatim copy, but its call, ref, and report are read exactly as an RX line's are. That is where "spotted at K-1234" or "he says he is on the summit" goes, and the ref reaches the record without retyping it. A note never opens a QSO and never counts as `rstSent`.
- **His RST is just the first report-shaped token in any later RX or `NT` line.** `GA UR 449 TU BK`, `449 449 K`, `R 449 BK` all give `449`; `UR` is not required. The first such token wins, so a repeat or a confirmation cannot overwrite it.
- **`N` is a `9`.** A bug or a straight key sends `5NN`, so `5NN`, `57N` and `5N9` are accepted as reports. The transcript keeps the letters that were copied; the record and the export carry `599`, because ADIF and every other logger expect a digit there.
- **First match, not last.** A later `R 599 TU` is the other station confirming *my* report and must not overwrite the `579` they gave. The same rule stops a repeat of their call from re-seeding the record.
- **My own call and ref are never candidates**, because both appear in the copy of almost every line (`N7TD DE …`, `CQ POTA K-1234`).
- **Provenance is shown.** Each cell carries the line and time it came from (`RX 21:04:26`, `NT 21:05:10`, or `the opening line`), so a wrong record is diagnosable instead of mysterious.
- **Preview before commit, from the typed line only, and empty until then.** Before a QSO opens the bar shows what the line in the field would parse to, so a mistyped call is caught before the QSO exists rather than in the log afterwards. It reads nothing out of the transcript — an idle field means an empty bar, even when the last thing copied contains a call. A cell with nothing parsed stays empty too: no `599`, no "waiting" text, so nothing in the preview can be mistaken for a value someone entered. The `599` default appears only once the QSO is open, where it is what the record will actually carry.
- **Missing values warn, never block.** A QSO logged with no RST heard is still a QSO: the warning is a notice in the transcript and a warn-coloured gap in the Log row.
- **The call is fixed once the QSO opens.** A mis-heard call is corrected in the Log afterwards (Edit on the row), not by refocusing a field mid-QSO. That is the tradeoff that keeps the single field honest: corrections are post-hoc and can use ordinary inputs and tabbing, because no station is waiting on them.
- **Parsing is not state inference.** Fields are derived; the QSO state is not. Only `Ctrl`+`Enter` opens or closes a QSO.

---

## Transcript rendering

- Direction is colour plus a left gutter mark, never colour alone — daylight readability on a phone screen is poor and colour is the first thing to fail. `TX` is solid blue, `RX` solid green, `NT` a dashed grey edge: a note must not read as traffic when the transcript is skimmed later.
- **A TX line is posted before it is sent, and fills in as it goes.** The whole text goes into the transcript the moment it is queued, drawn grey, and each character turns black as the Keyer confirms it keyed that character. The transcript therefore shows the send happening, not text appearing after the fact, and it is the on-screen proof that the radio actually transmitted. A stopped or pre-empted send leaves the rest grey, with a notice line saying how many characters never went out; the line's stored text is only what the Keyer confirmed, so a half-sent line can never read as a completed one.
- Notes are kept in the session and in the transcript sidecar, and are never sent to the Keyer.
- Monospace, large enough to read at arm's length with the phone on a table. The transcript is the primary record, so it gets the screen space; the QSO bar is one line of derived values.
- Non-traffic state changes — QSO opened, QSO logged, paddle pre-emption — are written into the transcript as a notice line. The record then explains itself without a dialog.
- The list is virtualised with a capped render window. A long activation session runs to hundreds of thousands of lines and must not degrade typing latency.
- Autoscroll follows new lines unless the operator has scrolled up, in which case it stops until they return to the bottom.

---

## Keyer connection state

The connection is visible at all times in the station strip, because a silent keyer must never be mistaken for a slow one:

- **Disconnected** — no port, or the adapter is unavailable on this platform (see the capability matrix in [`plan.md`](plan.md)).
- **Connecting** — port open, waiting for `< READY` or answering `ID?`, with a 2 s retry.
- **Ready** — `ID` seen; speed, mode, sidetone, and volume pushed to the Keyer so the device matches the app rather than remembering stale settings.
- **Sending** — a `SEND` is in flight; `Esc` is armed.
- **Error** — the last line was an `ERR`; the raw text is shown in Diagnostics, not in the Operate screen.

Sending while disconnected is refused with a visible notice rather than silently typed into the transcript as if it went out.

- **Paddle always wins.** Paddle input during an app-initiated send aborts that send and hands control to the paddle (standard keyer practice — an operator grabbing the paddle must never have to wait). The Keyer reports this as `< ABORT PADDLE`, and the app surfaces it rather than silently dropping the buffer.

---

## Sync state

Sync is background, so it gets one small line in the station strip and nothing else:

| State | Reads |
| --- | --- |
| No account | `Sign in` |
| Up to date | `Synced 2m` |
| Working | `Syncing 12` |
| Offline, queue growing | `Offline · 12 waiting` |
| Needs a person | `Sign in again` |

- **Never a modal, never a transcript line.** The transcript is traffic; a network event is not traffic, and a log that fills with "synced 5 records" stops being readable. Detail goes to Diagnostics.
- **Never blocks.** Typing, sending and logging do not wait for it, and a sync that fails during a QSO is invisible until the operator looks at the strip.
- **The queue depth is always visible** when sync is off or failing, so switching sync off — or a dead network — is a visible choice rather than silent data loss.
- **Signing in on an empty device shows a restore**, not a blank log: the transcript fills in with a `Restoring…` marker until the last batch lands, and the app is usable the whole time.
- **The status line is the only control.** Signed out, clicking it opens Settings at the account form; signed in, it syncs now. There is no separate sync button on the Operate screen, and no keyboard shortcut: a network action does not deserve one of the operator's keys.

---

## Diagnostics

A raw line monitor with direction prefixes and a timestamp per line, plus the port name and baud. It exists because the first bring-up of any serial device fails silently: without it, "the keyer doesn't work" is unfalsifiable.

It is also the loopback test: send `> ID?` by hand, watch `< ID ...` come back, then `> SEND TEST` and watch `TX` events arrive while the radio is on a dummy load.

The lower half of the screen is the sync log: the last push and pull, counts, the clock offset against the server, and any record a conflict or a validation error dropped. "My other device is missing a QSO" has to be answerable without a debugger.

---

## Not in this pass

Deliberately left out, so the single-field model stays small:

- **Command line.** A `/qsy 14063`, `/export`, `/speed 28` prefix on the input line would make band changes reachable without leaving Operate. Operator notes and comments stay in the Log for now.
- **Macro editing while operating.** Macros are edited in Settings between QSOs.
- **Any sync control on the Operate screen.** No manual sync button, no account banner, no "last synced" toast during a QSO. The status line in the station strip is the whole interface while operating.
- **In-QSO correction.** Editing the call, RSTs, or ref mid-QSO would mean a second input or a focus change; corrections are post-hoc (above).
