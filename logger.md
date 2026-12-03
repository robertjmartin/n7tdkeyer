# N7TD Logger — core structure

The Logger is the browser/Android application. This file covers what the app *is*: its operating states, session audio, data model, storage, export, activity rules, and macros.

Screen layout and keybindings are in [`loggerUI.md`](loggerUI.md). Everything that crosses the USB cable is in [`keyer_protocol_v2.md`](keyer_protocol_v2.md). Project scope and decisions are in [`plan.md`](plan.md).

---

## Operating states

Three states, from the original three-mode design. One refinement: **TX and RX are a line direction, not a log state.** Treating them as modes forces a mode switch before every transmission, which is exactly the field-fumbling this app exists to remove.

```
                     start QSO (call + RST)
        ┌──────────┐ ────────────────────────┐
        │    CQ    │                          ▼
        │ (no QSO) │ ◄──────────┐    ┌──────────────┐
        └──────────┘            │    │  QSO ACTIVE  │
             ▲                  │    │  lines are   │
             │   log QSO        │    │  tx or rx    │
             │  (Ctrl+Enter)    └────│  per line    │
             │                       └──────────────┘
             └─── log QSO from QSO ACTIVE returns to CQ
```

- **`CQ`** — not in a QSO. Transmitting to anyone: `CQ POTA CQ POTA DE N7TD`, `CQ SOTA CQ SOTA`, `QSL?`, partial calls `N7?`. Everything is transcribed. The operator copies the callsign and RST into the transcript and opens the QSO from it; the record's fields are parsed from that copy, never typed into a form, with a report on the line that opens the QSO counting as the report given rather than received (see [`loggerUI.md`](loggerUI.md)).
- **`QSO ACTIVE`** — a QSO is open. TX lines go out through the Keyer or paddle; RX lines are typed. Ends with an explicit **Log QSO** (`Ctrl`+`Enter`).

State transitions are explicit; nothing is inferred from text in v1. Auto-detecting `73`/`TU` is a future option, not v1 behaviour.

---

## Transcript model

The transcript is a flat, append-only list of lines belonging to a session, each optionally linked to a QSO.

```ts
type TranscriptLine = {
  id: string;            // uuid
  sessionId: string;
  qsoId: string | null;  // null during CQ mode
  ts: string;            // ISO 8601 UTC, ms precision
  dir: 'tx' | 'rx' | 'nt';   // 'nt' = note: parsed like rx, never sent
  src: 'typed' | 'macro' | 'paddle' | 'keyed';
  text: string;           // on a TX line: what the Keyer confirmed it keyed
  queued?: string;        // on a TX line: the whole text handed to the Keyer
  audio?: AudioSpan;      // which take, and where in it
  revises?: string;       // id of the line this correction supersedes
  band?: string;
  freqKhz?: number;
};

type AudioSpan = {
  take: string;   // id of an AudioTake: which recording
  from: number;   // ms from that take's first sample: first keystroke
  to: number;     // ms from that take's first sample: last keystroke / TX event
};
```

Characteristics:

- Lines are never rewritten once committed, and correcting one does not change that: a correction is a new record carrying `revises`, resolved at read time (see [Corrections](#corrections)). `AGN?` and repeats are their own lines — they are part of the record, not an edit.
- **`audio` is a pointer into one take, not a timestamp.** `take` names the recording and `from`/`to` are milliseconds from that take's first sample: the first and last keystroke on a typed line, or the first and last Keyer `TXAPP`/`TXKEY` event on a paddle, macro or keyed line — what actually went out. A take id with an offset is self-contained, which is what makes stopping and restarting the recorder free: a new take is a new id and its own zero, and no earlier line is rebased or renumbered. The wall-clock `ts` is unchanged and is what sync compares; offsets never leave the device.
- **`NT` lines carry no `audio`.** A note is the operator's own annotation — a ref read off a spot, a name — not something that was heard or sent, so it has nothing in the audio to point at. Pointing a note at the moment it was typed would invite the reader to play audio that cannot explain it.
- A TX line is written when the text is queued, with `queued` holding the whole string, and `text` grows by one token each time the Keyer reports that token keyed. The difference is what the UI draws grey: a send that is stopped, pre-empted by the paddle, or cut off by an unplugged port leaves `text` at exactly what went out. `queued` is kept so the transcript can still show what was intended, but only `text` is parsed for derived fields — a report that never left the keyer is not a report sent.
- `dir: 'nt'` is the operator's own note — a ref read off a spot, where the other station says he is, a name. It is parsed like an RX line for the derived fields but is never transmitted, never counted as a report sent, and never opens a QSO. Notes live in the session and in the transcript sidecar; ADIF stays clean.
- During `CQ` mode, lines carry `qsoId: null` and are kept in the session but never exported to ADIF.
- When `Log QSO` fires, the lines since `Start QSO` are linked to the new QSO id. Nothing is copied or moved.
- Because the log is append-only with UUIDs, sync merges without renumbering and a transcript line is never rewritten on another device.

`src: 'paddle'` and `'keyed'` both come from the Keyer, which reports paddle text and app sends with different opcodes: `TXKEY` is a paddle character, `TXAPP` a token of a send. See [`keyer_protocol_v2.md`](keyer_protocol_v2.md).

### Corrections

An RX line can be wrong — the operator copied what they could and the rest went into QSB. That is the case the recording exists for, so a line has a correction path:

- **A correction is a new line.** It carries `revises: <line id>` plus the same `sessionId`, `qsoId`, `dir`, `ts` and `audio` span as the line it corrects, and is committed append-only like everything else. The original record is never modified, so sync still merges without rewriting, a second device converges on the newest record in the chain, and nothing has to be renumbered.
- **The reader resolves the chain.** Newest record wins by `createdAt`, with `deviceId` as the tie-break — the same conflict rule every record uses. Every read path goes through the resolution: the transcript, the parser, the sidecar export. A corrected line is therefore what later parsing sees.
- **The corrected span is the original's.** A correction keeps the original `audio` span — same take, same offsets — because those point at the audio that was heard, not at the typing that fixed it. A correction made three takes later still plays the earlier take.
- **The transcript shows the corrected text with a `corrected` marker**, and the original is one press away. For a new operator that history is the point: it shows what they heard against what they should have heard.
- **Only RX lines are correctable.** A TX line's `text` is what the Keyer confirmed it keyed, and a note is the operator's own annotation; rewriting either would falsify the record. A send that went out wrong is fixed by sending it again, which is its own line.
- **A correction never rewrites a logged QSO behind the operator's back.** If the QSO is still open, the bar re-parses. If it is logged, the correction offers the field it would change — `call`, `rstRcvd`, `theirState`, `theirGrid`, `theirRefs` — as a separate press that writes through the ordinary Log-edit path, so it syncs as an edit with its own `updatedAt` rather than riding along with the line. A corrected transcript must not silently change a record that has already been exported or uploaded.

---

## QSO record

```ts
// Nothing here is typed during the QSO: call, RSTs and refs are parsed out of
// the transcript. Only the post-hoc Log edit writes these fields by hand.
type ActivityId = 'POTA' | 'SOTA';   // one per Activity; extended, never branched on

type Ref = {
  type: ActivityId;   // decides the validation pattern and the ADIF signature
  ref: string;        // 'K-1234', 'W7A/KG-141'
};

type Qso = {
  id: string;                 // uuid, sync-safe
  sessionId: string;          // my call, my refs and my activities live here
  call: string;
  rstSent: string;            // default '599'; "N" is stored as 9 ("5NN" -> 599)
  rstRcvd: string;
  dateUtc: string;            // YYYY-MM-DD
  timeOnUtc: string;          // HHMMSS
  timeOffUtc: string | null;
  audio: AudioSpan[];         // where this QSO is in the takes: usually one
                              // span, more when a break fell inside the QSO
  freqKhz: number | null;
  band: string | null;
  mode: string;               // free text, not a union: 'CW', 'SSB', 'USB', 'FM', 'FT8'
  theirRefs: Ref[];           // every ref the other station sent, one entry each
                              // and any mix of types, in the order copied
  theirState: string | null;  // US state code copied from the exchange, e.g. 'WA'
  theirGrid: string | null;   // 4- or 6-character Maidenhead locator: 'CN97', 'CN97AR'
  name: string | null;
  qth: string | null;
  comment: string | null;     // operator-entered note, not the transcript (Log edit only)
  createdAt: string;
  updatedAt: string;          // last local edit; what sync compares
  deletedAt: string | null;   // tombstone: synced as a delete, never unlinked
};
```

My side is deliberately absent from the record. Call, activities and refs belong to the session, and a QSO points at them through `sessionId`; the record carries only what is particular to that contact — who, when, band, reports, their refs, state and grid, the operator's note. There is no per-QSO ref either, because the session's refs are fixed for its whole duration: moving to another ref, or adding or removing one, starts a new session. That is also why the QSO has no activity field — the session already says what is being activated.

`theirRefs` is the only list that varies per QSO, because the other station's side can be plural: a summit inside a park, or two parks at once. Nothing downstream may assume one ref.

`theirState` is copied from the exchange the same way a ref is: a US state code (the 50 states plus `DC`) in an RX or `NT` line, never inferred from the call or the ref. Position does the disambiguating, because no one sends a `QTH` or `STATE` marker in a CW exchange: on an RX line the code counts only after the report, so `GA UR 449 TU` is not Georgia, while a note (`NT`) is typed on purpose and counts a state code anywhere. The ambiguous two-letter tokens — `AR`, `DE`, `GA`, `HI`, `IN`, `ME`, `OK`, `OR`, `PA` — get no special case once the position rule is met: a code after the report counts even when the same letters are an exchange word, so `599 OK` is Oklahoma, and a note counts a code wherever it appears. First match wins, like the reports.

`theirGrid` is the same idea with a stricter shape: a 4- or 6-character Maidenhead locator — two letters `A`-`R`, two digits, optionally two more letters `A`-`X` (`CN97`, `CN97AR`). That pattern is distinctive enough that it needs no position rule at all: any token in an RX or `NT` line that fits it is the other station's grid, stored upper-case, first match wins. A six-character locator is not split at export: `GRIDSQUARE` takes 2, 4, 6 or 8 characters, and `GRIDSQUARE_EXT` exists only for 10- and 12-character locators.

`audio` is a list of marks into the recordings, not copies of them: the span for the take the QSO opened in, plus another span for every later take it carried on in, in order. Usually it is a single span, and it is empty for a session with no audio. The list rather than two numbers is what makes a break mid-QSO harmless: an operator who stops for ten minutes and comes back to the same caller gets a QSO whose audio is two parts, and nothing has to be stitched to keep the record honest. The open end of a span is simply where the take ended — logging the QSO closes it, and a QSO logged while recording is paused ends at the last sample recorded.

`mode` is a free string rather than a union. The app is built around CW — the Keyer path, the macros, the `599` default and the QSO bar are all CW behaviour — but a contact made on another mode still has to be loggable without an app update, and enumerating every mode a logger might meet is a maintenance tax for no gain. Nothing in the app branches on the value; only the ADIF writer interprets it, mapping it onto ADIF's mode and submode enumerations and refusing a value that is in neither.

---

## Session

```ts
type Session = {
  id: string;
  activities: ActivityId[];   // one or more: a summit inside a park is both
  myCall: string;
  myRefs: Ref[];              // one or more per activity; empty for a chase session
  startedAt: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};
```

A deleted QSO or session is soft-deleted: `deletedAt` is set, the row stays, and sync propagates the tombstone. Nothing is unlinked — a transcript line belonging to a deleted QSO stays where it is, so the copy never develops holes. Transcript lines themselves are never rewritten and have no tombstone; a correction is an additional record in the chain, not a change to an existing one.

A session is one operating period at one location — an activation, or a chase session. Its `activities` and `myRefs` are chosen when it starts and never edited: moving to a new ref, or adding or removing one, is a new session, not an edit. Every ref in `myRefs` is therefore simultaneous for the whole session, which is what the one-file-per-ref export relies on.

There is no end marker. A session is the current one until the next one is started, and its extent is just its QSOs and lines; `startedAt` orders sessions, and the newest transcript or QSO timestamp says when the operator stopped, if that ever matters. Nothing has to be wound down, and a forgotten session costs nothing.

A chase session carries `activities` but an empty `myRefs`, because a chaser transmits no ref; the refs in its QSOs are the other station's. Sessions group QSOs for export and keep CQ-mode chatter out of the ADIF.

The session record deliberately says nothing about audio. A take is a **local record in its own store**, created and ended by the recorder, never written to the outbox and never synced: it has no `updatedAt` that could turn a pause into network traffic, a restored device cannot be handed a take it does not have, and deleting a session's audio is a local delete rather than a sync event. What a reader needs is in the lines and QSOs — a take id — and a take id that does not resolve is simply a line with no playable audio.

---

## Session audio

The session is recorded in **takes** — usually one long take, more when the operator stops for a break — and never as a file per QSO. A per-QSO recorder has to start and stop a capture device dozens of times an hour, begins after the callsign has already been heard, and puts audio state on the operating path. A take has one clock, one failure mode, and is cut into clips afterwards, when it is known which parts mattered.

### Takes and breaks

```ts
type AudioTake = {
  id: string;          // referenced by every AudioSpan
  sessionId: string;
  mimeType: string;    // 'audio/webm;codecs=opus' — what the browser negotiated
  sampleRate: number;  // the encoder's real rate, not the one requested
  startedAt: string;   // UTC of the first sample: the origin for its offsets
  durationMs: number;  // end of the last flushed chunk
  endedAt: string | null;
  endReason: 'manual' | 'session-left' | 'app-closed' | 'error' | null;
};
```

An activation can run four hours, and an operator eats, answers a phone call, and walks to the next summit. `Pause recording` ends the current take; `Resume` starts a new one with a new id and its own zero. That is the whole model of a break: two files, nothing stitched, and every line written after the break points at the new take. Takes also end unasked — leaving the session, closing the app, a dead or unplugged input, a phone that locked — and `endReason` records which, so a gap in the audio is explainable months later rather than mysterious.

Re-entering a session starts a fresh take rather than pretending to resume an old one. The log is one story across takes; the audio is several. Nothing is lost by that: a line's `audio` span says exactly which take and where, so playback and export never have to guess.

**Format.** Opus, 8 kHz mono, 8–10 kbps. CW sits at 400–1000 Hz, so narrowband loses nothing audible that matters, and the envelope survives: a 25 WPM dot is about 48 ms against 10 ms Opus frames. Thirty minutes is roughly 2 MB, a four-hour activation about 14–18 MB.

**Capture.** `getUserMedia` with `echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`. This is not a preference: the browser's speech processing treats a keyed tone as noise, gating the gaps between elements and pumping the level, which destroys exactly the rhythm the recording exists to preserve. The stream feeds `MediaRecorder` with `audioBitsPerSecond` as a hint; whatever was actually negotiated is stored in `audio.mimeType` and `audio.sampleRate`, so playback and export read the truth rather than the request.

**Chunks and offsets.** `MediaRecorder.start(5000)` yields a chunk every few seconds. Each chunk is stored against its take id as it arrives, with cumulative `fromMs`/`toMs` taken from the recording's own sample count and anchored to `performance.now()` at the flush. Offsets are the device's audio clock, not the wall clock, so no drift accumulates inside a take, and a browser crash costs at most the chunk in flight — never a QSO, and never the earlier takes.

**Lines and marks.** Every TX and RX line's `audio` span, and every QSO's span list, are written from the origin of the take that was recording at the time (see [Transcript model](#transcript-model) and [QSO record](#qso-record)). Nothing in the audio pipeline computes a timestamp; it only ever reports a take and an offset.

**Playback.** Chunks concatenate into one blob per take, and a seek resolves the take first, then the chunk inside it. **Continuous playback chains takes in `startedAt` order**, so listening to the session walks through the breaks without inventing silence: the parts are simply consecutive, and the bar says which take is playing. Playback is a review control only: it never focuses a field, never writes a transcript line, and never changes QSO state. A line whose take has been deleted or never existed on this device has no playback and says so, rather than seeking somewhere arbitrary.

**Cuts.** A QSO clip is the chunk list trimmed to its spans, with the containing take's header chunk prepended so the clip plays standalone. A QSO a break interrupts exports as **one file per take**, suffixed `-p1`, `-p2`: two takes are two containers, and remuxing them is a job the browser does not offer and the log does not need. A single-span QSO exports as one file. The takes themselves are never re-encoded and never shortened by making a clip.

**Failure is quiet and non-blocking.** If permission is refused, the input disappears, or the encoder fails, the session logs and keys normally, the transcript gains a notice line, and the station strip reads `No audio`. Nothing in the operating path asks the recorder whether it is ready.

**Limits, stated rather than discovered.** Recording is foreground only: a backgrounded or screen-locked WebView phone stops capturing, the take ends with `endReason` saying so, and resuming starts a new take where the operator left off. Desktop background tabs keep recording. A foreground service in the Android shell is the post-v1 route to closing that gap.

**Privacy.** Takes are local, are never uploaded, and are not part of the transcript sidecar. A notice line is written into the transcript whenever a take starts or ends, so a log read months later says which parts have audio and where the breaks were. `Delete this session's audio` and per-take delete live in Settings. Deleting a QSO leaves the takes alone — the recording is continuous where it exists, and audibly editing it would cost more than it buys; the QSO's spans go with the record. This is a dictaphone for checking copy: it is never decoded, and the no-decode rule in [`plan.md`](plan.md) stands.

---

## Storage

**IndexedDB** for v1, behind a small repository in `prototype/js/repository.js` (`open`, `load`, `save(snapshot)`, `flush`). The working copy stays in memory; each save is diffed against the last write and only changed records are committed, all stores in one transaction, with one `outbox` row per changed syncable record. Stores: `sessions`, `qsos`, `lines`, `settings`, plus the sync bookkeeping — `outbox` (one row per changed record) and `meta` (`activeSessionId`, export timestamps and the diagnostic log in the prototype; `deviceId`, pull cursor and clock offset in v1). Audio chunks live in their own database, not in the log's.

- Works in every target WebView with no special response headers, no WASM download, no origin-isolation requirements.
- Volume is trivial: a heavy activation year is a few thousand QSOs and a few hundred thousand transcript lines — well within IndexedDB.
- Local-only state lives in `meta` beside the sync bookkeeping: the active session id, per-session export timestamps, and the last 400 Diagnostics lines. None of it is a log record, none of it enters the outbox, and losing it costs a re-open or a re-export, not a QSO.
- **Audio is the one thing that is not part of the log**, in two separate databases: `takes` (metadata, one row per take) and `audio` (chunks, keyed by take id and sequence). They can be deleted, pruned or evicted without touching a record, so storage pressure reaches recordings before it reaches transcripts, and a take is never in the outbox — audio produces no sync traffic at all. Chunk writes are handed to a worker: a slow or failed audio write must never hold a transcript write, and the two never share a transaction.
- SQLite (WASM + OPFS, or Capacitor SQLite on Android) is the escape hatch if query complexity grows; the repository interface means it is a swap, not a rewrite.
- Call `navigator.storage.persist()` on first run so the browser does not evict the log under storage pressure.
- **Backup discipline is a feature, not a setting**: export is one tap, and starting a new session nudges if the previous one has no export.
- **Every write is also an outbox write, in the same transaction.** That is the whole coupling between the log and sync; if a record can reach the log without reaching the outbox, the server silently misses data.
- The account, the sync loop, conflict rules and the server live in [`sync.md`](sync.md). Storage stays local-first: signing out, having no account, or a dead server leaves this section describing a complete app.

---

## Export

One transcript per session, and **one ADIF per entry in `session.myRefs`**:

1. **`n7td-YYYYMMDD-<ref>.adif`** — ADIF 3.1.4, one record per logged QSO, no transcript payload. Clean enough to upload anywhere. `<ref>` is the single ref that file covers, because that is what both programs accept: one log, one park or one summit. A session that is a park and a summit at once, or sits in two parks, therefore produces one file per ref, and each file carries every QSO in the session — the refs are simultaneous by definition, so no QSO can belong to one and not another. A chase session, with no `myRefs`, exports one ADIF with no `MY_SIG` at all.
2. **`n7td-YYYYMMDD-<ref>.transcript.json`** — session metadata, every QSO record, and every transcript line with timestamps, direction, source, and its audio span (take id and offsets, never audio bytes). One file for the whole session, named for its first ref.

3. **`n7td-YYYYMMDD-<ref>.opus`** — one file per take (`…-t1.opus`, `…-t2.opus`), or one `.opus` per QSO as a clip cut between its spans (with `-p1`/`-p2` when a break interrupted it). Offered but never in the default `.zip`: it is the largest artefact by an order of magnitude and the least portable. The take ids and offsets that make it searchable travel in the transcript sidecar; the bytes never do.

They are available together as a `.zip`, and separately for the common case (upload the ADIFs, archive the JSON). The ZIP holds the ADIFs and the transcript and stays small; audio is a separate download. The transcript file carries a `schemaVersion` and imports back into the app, reconstructing sessions and QSO links. The same file is what `GET /v1/account/export` returns from the server, so an account holder can always get everything back without the app.

**ADIF field mapping:**

| ADIF field | Source |
| --- | --- |
| `CALL` | `qso.call` |
| `QSO_DATE`, `TIME_ON`, `QSO_DATE_OFF`, `TIME_OFF` | QSO UTC fields |
| `MODE`, `SUBMODE` | `qso.mode`; a value that ADIF lists as a submode (`USB`, `LSB`, `PSK31`, `FT4`, …) writes as its parent `MODE` plus `SUBMODE`, a value that is itself a mode goes straight into `MODE` |
| `BAND`, `FREQ` | band, `freqKhz / 1000` MHz |
| `RST_SENT`, `RST_RCVD` | QSO fields |
| `STATION_CALLSIGN`, `OPERATOR` | `session.myCall` |
| `MY_SIG` = the ref's type (`POTA` / `SOTA`), `MY_SIG_INFO` = that ref; `MY_POTA_REF` / `MY_SOTA_REF` alongside | the one `session.myRefs` entry this file covers |
| `SIG` = activity value, `SIG_INFO` = their ref; `SOTA_REF` alongside for SOTA | one pair per entry in `qso.theirRefs`, ref-to-ref only |
| `STATE` | `qso.theirState`; written only when parsed, with no DXCC inference |
| `GRIDSQUARE` | `qso.theirGrid`; a 6-character locator stays whole, since `GRIDSQUARE_EXT` is only for 10/12-character locators |
| `NAME`, `QTH` | QSO fields |
| `COMMENT` | operator comment only |
| `PROGRAMID` = `N7TDL` | header |

Header written as `ADIF_VER 3.1.4`, `PROGRAMID`, `CREATED_TIMESTAMP`.

ADIF's mode surface is two enumerations, not one: `MODE` (46 current values in 3.1.4 — `CW`, `SSB`, `FM`, `AM`, `RTTY`, `FT8`, `DIGITALVOICE`, `DYNAMIC` and so on) and `SUBMODE`, a much longer table that names one parent mode per entry (`USB` and `LSB` → `SSB`, `PSK31` → `PSK`, `FT4` → `MFSK`, `C4FM` / `DMR` / `DSTAR` → `DIGITALVOICE`). The writer carries both tables and resolves each QSO's single string, case-insensitively and trimmed:

- **a current `MODE` value** goes into `MODE` as written (`FM`, `CW`, `SSB`, …);
- **a `SUBMODE` value** writes its parent into `MODE` and the value into `SUBMODE`. This is also how the import-only mode names resolve: every one of them (`C4FM`, `DSTAR`, `PSK31`, `PCW` …) is a submode of a current mode, and none of them may ever be emitted as `MODE` — they are accepted only so a value typed that way still exports correctly;
- **anything else fails the export.** The error names the offending QSO (call, date, time) and the rejected string, no ADIF is written, and the transcript sidecar still exports. This is the one field where the warn-never-block rule does not apply: a ref is free text the operator owns, but a mode is a closed list with a defined mapping, and writing a value outside the enumeration produces a log an uploader can reject. Fix it in the Log edit and export again.

Splitting on my refs is what keeps `MY_SIG` unambiguous: the file for `K-1234` says `POTA` and nothing else, and the file for `W7A/KG-141` says `SOTA`. Their side can still be plural inside one file, because a record has only one `SIG`:

- **Two refs from the other station of the same activity** (a 2fer) become two records that differ only in `SIG_INFO`, which is the POTA convention for the case. Identical records with different refs are what its parser expects, and nothing else about the QSO changes.
- **A park ref and a summit ref from the other station** stay in one record: `SIG`/`SIG_INFO` for the park and `SOTA_REF` for the summit, so the park log and the summit log each carry the contact correctly.

The ADIF files are the upload artefacts: the park file goes to POTA, the summit file to SOTA, and no second export pass is needed.

---

## Activity specifics: POTA and SOTA

These two activities are the same exchange with different ref syntax, so they share one model. A **ref** is a location reference; the activity only decides how it is validated, labelled, and written to ADIF. Nothing in the QSO schema is park- or summit-specific, which is what makes the third activity cheap to add later.

| | POTA | SOTA |
| --- | --- | --- |
| Ref example | `K-1234`, `VE-5678` | `W7A/PE-001` (association / region-number) |
| ADIF signature | `MY_SIG` = `POTA` | `MY_SIG` = `SOTA` |
| Ref-to-ref contact | Park-to-park | Summit-to-summit (S2S) |
| Typical exchange | call, RST, park ref | call, RST, summit ref, often S2S |
| Field condition | often no signal | usually no signal |

- **Format-only validation.** No bundled park or summit lists, no name lookup, no download step. A ref is checked against its activity's pattern and nothing else. This removes the whole offline-database problem (sizes, refresh cadence, partial bundles) and keeps the app small.
- **Per-activity validators**: POTA `K-1234` / `VE-5678`; SOTA `ASSOC/REGION-NNN`, e.g. `W7A/PE-001`. Every ref carries its `type`, so validation, labelling and ADIF mapping run per entry. That work sits behind an `Activity` interface, so a new activity is one validator plus one macro set — not a change to the QSO model, the transcript, or the export.
- **Validation never blocks.** A ref that does not match the pattern is accepted with a warning; a ref typo must never cost a QSO. The cost of format-only checking is that `W7A/XX-999` looks valid, so the **export step lints**: it lists any ref in the session that fails its pattern, and warns before the ADIF is handed over for upload.
- **My refs** are set once per session, not per QSO — at least one per active activity, and more when the spot overlaps (two parks, or a summit inside a park). Each one exports its own ADIF, and adding or dropping one starts a new session.
- **Their refs** are optional and only matter for ref-to-ref contacts. The list holds any mix of types, so `[{type: 'POTA', ref: 'K-1234'}, {type: 'SOTA', ref: 'W7A/KG-141'}]` records a park-to-summit contact in one QSO, and two entries of the same type record a 2fer.
- **Upload**: both activities accept ADIF, so export-and-upload on a later connection is the workflow.

---

## Macros

App-owned, per activity, editable without reflashing. Default POTA set — the SOTA set is the same, with `CQ SOTA` and a summit ref:

| Key | Text | Use |
| --- | --- | --- |
| F1 | `CQ POTA CQ POTA DE N7TD N7TD K` | Call |
| F2 | `<call> 599 599 BK` | Reply to hunter |
| F3 | `TU 73 DE N7TD QRZ` | Close, next caller |
| F4 | `TU 73` | Close, no run |
| F5 | `QRL? QSY?` | Before calling |
| F6 | `AGN? AGN?` | Repeat request |
| F7 | `QRS PSE` | Slow down |
| F8 | `PSE QSY <freq>` | Ask to move |

Macro text supports tokens (`<call>`, `<mycall>`, `<ref>`, `<rst>`, `<freq>`) resolved at send time, and prosigns (`<AR>`, `<SK>`, `<BT>`, `<KN>`, `<BK>`). The prototype resolves the five tokens but leaves prosign placeholders as typed text; expanding them belongs to the Keyer path. A macro is sent as one `SEND` frame; 119 tokens is the ceiling, so a longer macro is split into several sends.

---

## Accounts and sync (v1)

Optional account, local log authoritative. The full design — server schema, push/pull, conflicts, tombstones, clock skew, privacy, self-hosting — is in [`sync.md`](sync.md). The parts that constrain this file:

- All ids are UUIDs; no auto-increment keys anywhere.
- Every record carries `createdAt` / `updatedAt`; last-write-wins per record, with `deviceId` as the tie-break. Transcript lines are never rewritten, so they never conflict; a correction is a new record carrying `revises`, and two corrections of the same line resolve by the same rule as a QSO edit.
- The repository interface is the only write path, and every write appends to `outbox` in the same transaction.
- Deletes are `deletedAt` tombstones, not row removals.
- Sync never touches the QSO loop: no write waits for the network, and sync state is reported in the station strip, not in the transcript.
- **Audio is never synced, in either direction.** It is local to the device that recorded it, it is not in the sidecar, and a session's `updatedAt` says nothing about it. A device restored from the account gets the log and no recording, and an offset without a recording is simply ignored by every reader.

**Stack:** a small self-hostable Node/TypeScript API (Better Auth) over Postgres, Resend for verification and reset mail. No single-vendor backend exists that covers managed Postgres + accounts + per-user authorization, so three replaceable pieces are used instead. Detail and the reasoning are in [`sync.md`](sync.md).
