# N7TD Logger — core structure

The Logger is the browser/Android application. This file covers what the app *is*: its operating states, data model, storage, export, activity rules, and macros.

Screen layout and keybindings are in [`loggerUI.md`](loggerUI.md). Everything that crosses the USB cable is in [`keyer_protocol.md`](keyer_protocol.md). Project scope and decisions are in [`plan.md`](plan.md).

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
  band?: string;
  freqKhz?: number;
};
```

Characteristics:

- Lines are never rewritten once committed. Corrections are new lines (`AGN?` is part of the record).
- A TX line is written when the text is queued, with `queued` holding the whole string, and `text` grows by one token each time the Keyer reports that token keyed. The difference is what the UI draws grey: a send that is stopped, pre-empted by the paddle, or cut off by an unplugged port leaves `text` at exactly what went out. `queued` is kept so the transcript can still show what was intended, but only `text` is parsed for derived fields — a report that never left the keyer is not a report sent.
- `dir: 'nt'` is the operator's own note — a ref read off a spot, where the other station says he is, a name. It is parsed like an RX line for the derived fields but is never transmitted, never counted as a report sent, and never opens a QSO. Notes live in the session and in the transcript sidecar; ADIF stays clean.
- During `CQ` mode, lines carry `qsoId: null` and are kept in the session but never exported to ADIF.
- When `Log QSO` fires, the lines since `Start QSO` are linked to the new QSO id. Nothing is copied or moved.
- Because the log is append-only with UUIDs, sync merges without renumbering and a transcript line is never rewritten on another device.

`src: 'paddle'` and `'keyed'` both come from the Keyer's `TX` events; the app maps `PADDLE` to `paddle` and `APP` to `keyed`. See [`keyer_protocol.md`](keyer_protocol.md).

---

## QSO record

```ts
// Nothing here is typed during the QSO: call, RSTs and refs are parsed out of
// the transcript. Only the post-hoc Log edit writes these fields by hand.
type Qso = {
  id: string;                 // uuid, sync-safe
  sessionId: string;
  call: string;
  rstSent: string;            // default '599'; "N" is stored as 9 ("5NN" -> 599)
  rstRcvd: string;
  dateUtc: string;            // YYYY-MM-DD
  timeOnUtc: string;          // HHMMSS
  timeOffUtc: string | null;
  freqKhz: number | null;
  band: string | null;
  mode: 'CW';
  myCall: string;
  activity: 'POTA' | 'SOTA';  // copied from the session at log time
  myRef: string | null;
  theirRef: string | null;
  name: string | null;
  qth: string | null;
  comment: string | null;     // operator-entered note, not the transcript (Log edit only)
  createdAt: string;
  updatedAt: string;          // last local edit; what sync compares
  deletedAt: string | null;   // tombstone: synced as a delete, never unlinked
};
```

---

## Session

```ts
type Session = {
  id: string;
  activity: 'POTA' | 'SOTA';
  myCall: string;
  myRef: string | null;
  startedAt: string;
  endedAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};
```

A deleted QSO or session is soft-deleted: `deletedAt` is set, the row stays, and sync propagates the tombstone. Nothing is unlinked — a transcript line belonging to a deleted QSO stays where it is, so the copy never develops holes. Transcript lines themselves are immutable and have no tombstone.

A session is one operating period at one location — an activation, or a chase session. Sessions group QSOs for export and keep CQ-mode chatter out of the ADIF.

---

## Storage

**IndexedDB via Dexie** for v1, behind a small repository interface (`getQso`, `putQso`, `listTranscript`, `search`, `exportSession`). Stores: `sessions`, `qsos`, `lines`, `settings`, plus the sync bookkeeping — `outbox` (one row per changed record) and `meta` (`deviceId`, session, pull cursor, clock offset).

- Works in every target WebView with no special response headers, no WASM download, no origin-isolation requirements.
- Volume is trivial: a heavy activation year is a few thousand QSOs and a few hundred thousand transcript lines — well within IndexedDB.
- SQLite (WASM + OPFS, or Capacitor SQLite on Android) is the escape hatch if query complexity grows; the repository interface means it is a swap, not a rewrite.
- Call `navigator.storage.persist()` on first run so the browser does not evict the log under storage pressure.
- **Backup discipline is a feature, not a setting**: export is one tap, and the app nudges on session close if no export exists for that session.
- **Every write is also an outbox write, in the same transaction.** That is the whole coupling between the log and sync; if a record can reach the log without reaching the outbox, the server silently misses data.
- The account, the sync loop, conflict rules and the server live in [`sync.md`](sync.md). Storage stays local-first: signing out, having no account, or a dead server leaves this section describing a complete app.

---

## Export

Two artefacts per session:

1. **`n7td-YYYYMMDD-<ref>.adif`** — ADIF 3.1.4, one record per logged QSO, no transcript payload. Clean enough to upload anywhere.
2. **`n7td-YYYYMMDD-<ref>.transcript.json`** — session metadata, every QSO record, and every transcript line with timestamps, direction, and source.

Both are available together as a `.zip`, and separately for the common case (upload the ADIF, archive the JSON). The transcript file carries a `schemaVersion` and imports back into the app, reconstructing sessions and QSO links. The same file is what `GET /v1/account/export` returns from the server, so an account holder can always get everything back without the app.

**ADIF field mapping:**

| ADIF field | Source |
| --- | --- |
| `CALL` | `qso.call` |
| `QSO_DATE`, `TIME_ON`, `QSO_DATE_OFF`, `TIME_OFF` | QSO UTC fields |
| `MODE` | `CW` |
| `BAND`, `FREQ` | band, `freqKhz / 1000` MHz |
| `RST_SENT`, `RST_RCVD` | QSO fields |
| `STATION_CALLSIGN`, `OPERATOR` | `myCall` |
| `MY_SIG` = activity value (`POTA` / `SOTA`), `MY_SIG_INFO` = `K-1234` / `W7A/PE-001` | my ref |
| `SIG` = same activity value, `SIG_INFO` = their ref | their ref, ref-to-ref only |
| `NAME`, `QTH` | QSO fields |
| `COMMENT` | operator comment only |
| `PROGRAMID` = `N7TDL` | header |

Header written as `ADIF_VER 3.1.4`, `PROGRAMID`, `CREATED_TIMESTAMP`.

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
- **Per-activity validators**: POTA `K-1234` / `VE-5678`; SOTA `ASSOC/REGION-NNN`, e.g. `W7A/PE-001`. Validation and labelling sit behind an `Activity` interface, so a new activity is one validator plus one macro set — not a change to the QSO model, the transcript, or the export.
- **Validation never blocks.** A ref that does not match the pattern is accepted with a warning; a ref typo must never cost a QSO. The cost of format-only checking is that `W7A/XX-999` looks valid, so the **export step lints**: it lists any ref in the session that fails its pattern, and warns before the ADIF is handed over for upload.
- **My ref** is set once per session, not per QSO.
- **Their ref** is optional and only matters for ref-to-ref contacts.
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

Macro text supports tokens (`<call>`, `<mycall>`, `<ref>`, `<rst>`) resolved at send time, and prosigns (`<AR>`, `<SK>`, `<BT>`, `<KN>`). A macro is sent as one `> SEND <text>` line; the Keyer's 128-byte line buffer is the ceiling.

---

## Accounts and sync (v1)

Optional account, local log authoritative. The full design — server schema, push/pull, conflicts, tombstones, clock skew, privacy, self-hosting — is in [`sync.md`](sync.md). The parts that constrain this file:

- All ids are UUIDs; no auto-increment keys anywhere.
- Every record carries `createdAt` / `updatedAt`; last-write-wins per record, with `deviceId` as the tie-break. Transcript lines are immutable, so they never conflict.
- The repository interface is the only write path, and every write appends to `outbox` in the same transaction.
- Deletes are `deletedAt` tombstones, not row removals.
- Sync never touches the QSO loop: no write waits for the network, and sync state is reported in the station strip, not in the transcript.

**Stack:** a small self-hostable Node/TypeScript API (Better Auth) over Postgres, Resend for verification and reset mail. No single-vendor backend exists that covers managed Postgres + accounts + per-user authorization, so three replaceable pieces are used instead. Detail and the reasoning are in [`sync.md`](sync.md).
