# N7TD Logger — accounts and sync (deferred)

> **Deferred, not in scope.** Accounts and sync were removed from the plan so the on-device product can be finished and field-tested first. Nothing in this file constrains [`logger.md`](logger.md) or [`loggerUI.md`](loggerUI.md) any more, and [`plan.md`](plan.md) no longer lists it as a document or a milestone. The design is kept here so the work is not lost — pick it up again when the device-only app has been through a real activation.

An optional account that would keep the log on a server so it survives a lost phone or a wiped browser profile and follows the operator to a second device.

Data model and local storage are in [`logger.md`](logger.md). Scope and the decision tracker are in [`plan.md`](plan.md). The screens this design once described have been removed from [`loggerUI.md`](loggerUI.md) along with the rest of sync.

---

## The one rule

**The local log is the record; the server is a copy.** Every write lands in IndexedDB first and stays there whether or not the network, the account, or the server exists. Sync is a background task that reconciles two replicas, never a place a QSO passes through.

Consequences, all of which are requirements:

- No account, no problem. The app is fully usable signed out, exactly as before.
- A failed sync is invisible during a QSO. It never blocks a keystroke, never opens a modal, never writes into the transcript.
- Signing out does not delete anything locally. Signing in on a second device does not replace anything locally — it merges.
- Export stays the primary backup path. Sync makes it less urgent, not unnecessary. A user who trusts a server they do not control more than a file they do has that backwards, and the app should not encourage it.

---

## What syncs

| Record | Synced | Notes |
| --- | --- | --- |
| `session` | Yes | Including notes |
| `qso` | Yes | Including post-hoc Log edits and deletes (tombstones) |
| transcript `line` (tx / rx / nt) | Yes | Append-only; ~90% of the bytes |
| `settings` — my call, refs, macros, activity | Yes | Station identity is the same everywhere |
| Keyer port name, screen, scroll, follow state | **No** | Device-local. A phone and a laptop do not share a COM port |

Transcript text is the bulk of the upload. A heavy activation year is a few thousand QSOs and a few hundred thousand lines — tens of megabytes, once.

---

## Account

- **Email and password.** No social login, no passwordless in v1: both add a provider dependency and neither helps an operator with gloves on. Minimum 8 characters, no composition rules, no security questions.
- **Verification gates sync, not the app.** A new account can log immediately; the first upload waits until the email is verified. A typo in the address then costs a verification email, not an activation.
- **Password reset by emailed single-use link**, valid 30 minutes. Reset never touches local data.
- **One account, one log.** No sharing, no team logbook, no invitations in v1. A second operator gets a second account.
- **Sign out** keeps the local log and remembers the email. **Sign in** re-authenticates and resumes sync.
- **Delete account** removes the server copy and its records; the local log stays, and the app offers an export first. Deletion is immediate on the server and cannot be undone — so it needs the password, not just a tap.

The account is configuration, not operation: it is set up once, like the Keyer port, and lives in Settings.

---

## Server model

One small TypeScript API and one Postgres database. Not a backend-as-a-service: no candidate in the service index offers managed Postgres with built-in accounts and per-row authorization, and a single vendor would also be the thing that makes self-hosting hard for an open-source project.

```sql
-- users, sessions, verification tokens: owned by the auth library (Better Auth)

create table devices (
  id          uuid primary key,
  user_id     uuid not null references users(id) on delete cascade,
  name        text not null,            -- "Pixel 7", "work laptop"
  platform    text not null,            -- web | android
  created_at  timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table records (
  user_id     uuid not null references users(id) on delete cascade,
  kind        text not null check (kind in ('session','qso','line','settings')),
  id          uuid not null,
  updated_at  timestamptz not null,     -- client clock; what last-write-wins compares
  device_id   uuid not null,            -- deterministic tie-break
  deleted     boolean not null default false,
  payload     jsonb not null,           -- the record as the app stores it
  server_seq  bigserial not null,       -- assignment order; the pull cursor
  primary key (user_id, kind, id)
);

create index records_pull on records (user_id, server_seq);
```

Why one table with a `jsonb` payload instead of `qsos`, `sessions`, `lines`:

- The server only ever does two things — accept a batch, hand back everything newer than a cursor. That is one index scan, not a relational model.
- A change to the local record shape does not become a server migration. The app validates on read; the server never parses the payload.
- Per-kind tables can be added later as database views if a web dashboard ever exists. They are not needed for sync.

`server_seq` is a `bigserial`, so it is monotonic per database, not per user; that is fine because a cursor is only ever compared within one user's rows. Rows are never updated in place from the client's point of view — a push is always an upsert of the whole record plus a fresh `server_seq`.

Authorization is one rule, enforced in the API and backed by Postgres row-level security: `user_id = current_user`. There is no path that reads another account's rows, including the export endpoint.

---

## Sync algorithm

Two endpoints. No websockets, no realtime, no presence: devices converge on their next cycle, and nothing in the app assumes otherwise.

```
POST /v1/sync/push    { deviceId, records: [...] }
                   →  { accepted: [ids], conflicts: [records], serverSeq }

GET  /v1/sync/pull?since=<cursor>&limit=500
                   →  { records: [...], serverSeq, more: bool }
```

**Push.** The client drains a local outbox in batches of at most 200 records or 1 MB, gzipped. Each record carries `kind`, `id`, `updatedAt`, `deviceId`, `deleted`, `payload`. The server applies the per-record rule below and answers with the winning version of anything it rejected, so the client can adopt it without a second round trip.

**Pull.** `since` is the highest `server_seq` the device has committed. The client applies the batch in one IndexedDB transaction and only then moves the cursor — a crash mid-batch re-fetches rather than skipping records. It repeats while `more` is true.

**Per-record rule, applied identically on both sides** (this is what makes them converge):

| Case | Result |
| --- | --- |
| Unknown `(kind, id)` | Insert |
| Incoming `updated_at` newer | Replace |
| Incoming `updated_at` older | Keep local; the older version is re-pushed in the next batch |
| Equal `updated_at` | Higher `device_id` wins (string compare) |
| `line` with a different payload for an existing id | First write wins; the second is dropped and logged in Diagnostics |

Last-write-wins per record, not per field. Two devices editing different fields of the same QSO means one edit is lost. That is accepted: a QSO edit is a rare, deliberate act in the Log screen after a contact, and a field-level merge would need per-field timestamps or a CRDT for a case that happens a few times a year on one operator's two devices. The losing version is not merged and the app does not pretend it was — the Diagnostics log records the conflict with both timestamps.

Transcript lines never conflict because they are never rewritten and carry UUIDs; the append-only design was already sync-shaped. An RX correction is a new line carrying `revises` for the line it supersedes, so it merges as an insert like any other line, and two corrections of the same line resolve by the same `created_at` / `device_id` rule as a QSO edit. A reader resolves a chain to its newest record.

**Tombstones.** A delete writes `deleted: true` with a fresh `updated_at` and is synced like any other change, so a delete on the phone reaches the laptop. Tombstones are kept for a year, then vacuumed; a device offline longer than that may resurrect a record — accepted, and the sync status line says how long it has been since the last sync.

**Clock skew.** `updated_at` is a client clock, and a wrong one makes a new edit look old. On every sync response the client compares the server's `Date` header with its own clock; a difference over 2 minutes is stored as an offset and applied to the timestamps it writes (and shown in Diagnostics). This fixes the common case — a phone with the wrong timezone or a flat battery — without pretending it is a distributed clock. A device that is offline for days and then writes with a badly wrong clock can still lose that edit; documented, not hidden.

---

## The local side

```ts
// added to the local store in logger.md
type OutboxEntry = {
  kind: 'session' | 'qso' | 'line' | 'settings';
  id: string;
  updatedAt: string;
  deleted: boolean;
};                       // one row per record, replaced on re-write

type SyncMeta = {
  deviceId: string;      // uuid, created on first run, never changes
  userId: string | null;
  email: string | null;
  lastServerSeq: number; // the pull cursor
  clockOffsetMs: number;
  lastSyncAt: string | null;
  pending: number;       // outbox depth, for the status line
};
```

- Settings are one record (`kind: 'settings'`, `id: 'station'`), not a row per field, so a settings change is one outbox entry and one last-write-wins comparison.
- Every repository write appends or replaces the outbox row for that record in the **same transaction** as the write. A log entry that exists locally but not in the outbox is data the server will never see, and that is the one failure mode this design must not have.
- The outbox is a set, not a log: a record written five times before the next sync uploads once, at its latest state. Transcript lines are the exception in practice — they are written once.
- Nothing else in the app writes to IndexedDB directly. The repository interface is the only write path, which is what makes the outbox reliable.

### When it runs

- After sign-in, and after each logged QSO (cheap, keeps the important records off the device fast).
- On app focus, and every 60 s while open and online.
- On demand from the sync status line.

Retries back off 2 s, 4 s, 8 s … capped at 5 minutes. Failures are counted, not announced.

### Cellular

Field operation is the worst case for a bulk upload: a summit, one bar, a phone in airplane mode. One setting, **Sync over cellular**, default **off**:

- Off: sync waits for Wi-Fi, except batches under 256 KB, which still go — so a day's QSOs leave the phone even if the transcripts wait.
- On: everything syncs whenever there is signal.

The status line always shows how much is waiting, so "off" is visibly a choice rather than a silent failure.

---

## What the operator sees

Nothing, until they look at the station strip. Sync state is a second line next to the Keyer state:

| State | Reads |
| --- | --- |
| Signed out | `Sign in` (Settings has the account) |
| Synced | `Synced 2m` |
| Working | `Syncing 12` |
| Offline with a queue | `Offline · 12 waiting` |
| Needs a human | `Sign in again` / `Sync blocked` |

- **Sync never writes a transcript line.** The transcript is traffic; a background network event is not traffic, and putting it there is how a transcript stops being readable. Notices go to the status line; detail goes to Diagnostics.
- **Restoring a new device is visible.** Signing in on an empty device pulls the whole log; the transcript fills in with a `Restoring…` marker in place of the empty state. The app is usable immediately — typing during a restore is normal, and the merge rule means it is safe.
- **A first upload is chunked and resumable**, with progress on the status line, because the worst first impression is a one-shot 40 MB POST that dies at a summit.

---

## Privacy and security

Written plainly at sign-up, because a transcript is more personal than an ADIF file: it can contain names, QTHs, and the operator's own notes.

- **What leaves the device**: QSO records, sessions, and — unless turned off — the transcript lines, including notes.
- **A switch, "Sync transcript text"**, default on. Off, only QSOs, sessions, and settings sync; notes and transcript lines stay on that device. The switch is per device and does not delete what the server already has.
- **TLS in both directions.** No plaintext endpoint, including for self-hosters; the app refuses an `http://` server URL unless it is `localhost`.
- **Passwords** are hashed by the auth library with a memory-hard function and never logged. **Access tokens** last 15 minutes; **refresh tokens** rotate on use and can be revoked per device from Settings ("sign out other devices").
- **On Android** tokens live in the Keystore through the shell's secure storage. **In a browser** they live in IndexedDB, which is readable by any script on the origin — mitigated with a strict CSP, no third-party scripts, and no analytics, and stated as a limitation rather than solved.
- **At rest** the server relies on the provider's disk encryption. **No end-to-end encryption in v1**: a key derived from the password breaks password reset and server-side restore, which are two of the three reasons the account exists. Recorded as an open decision, not as done.
- **No telemetry. No analytics. No error reporting service.** The only network calls are the sync API and the auth emails.
- **Server-side export** (`GET /v1/account/export`) returns the same transcript JSON the app exports, so an account holder can always get everything back without the app. Hard requirement: an account must never become the only copy.

---

## Self-hosting

The server is a small package in the repository (`server/`), not a hosted product with an API key:

- `docker compose up` brings Postgres and the API up together; migrations run on boot.
- Configuration is `DATABASE_URL`, `JWT_SECRET`, `PUBLIC_URL`, and SMTP settings for the auth emails.
- The app's server URL defaults to the hosted instance and can be overridden in Settings (or at build time), so a club or a builder runs their own. A `localhost` URL is allowed without TLS.
- The sync protocol is documented here rather than in the client, so a third-party server is possible without reading the app.

---

## Reference stack

| Piece | Choice | Why |
| --- | --- | --- |
| API + auth | **Better Auth** on Node/TypeScript | Open source, self-hostable, email+password with verification and reset built in. Keeps the backend in the same language as the app, and the repo can ship it |
| Database | **Neon** (hosted) or any Postgres | Managed Postgres with a free tier and branching for testing; plain Postgres when self-hosted. Server code is standard SQL |
| Email | **Resend** | Verification and reset links only — a few dozen messages a month. A thin `sendMail()` wrapper keeps it swappable; the service index's email recommendation (Knock) only orchestrates and still needs a sender |
| Hosting | **Open** — see [`plan.md`](plan.md) | A small always-on Node service plus a managed database. Not chosen yet, and the app does not depend on the choice |

The service index offers no single service with managed Postgres, built-in accounts, and per-user authorization, so naming a BaaS would have meant inventing one. Three small, replaceable pieces cost more wiring but keep self-hosting real.

---

## Failure modes

| Failure | What happens | What the operator sees |
| --- | --- | --- |
| Server down or no network | Outbox grows; local logging unaffected | `Offline · 12 waiting` |
| Access token expired | Refresh, retried once | Nothing |
| Refresh token rejected (password changed, device revoked) | Sync pauses, local data intact | `Sign in again` |
| Account deleted elsewhere | All calls 401; app keeps the log and offers a new account | `Sign in again` |
| Two devices edit one QSO | Last writer wins, deterministically | Diagnostics records it |
| Bad device clock | Offset applied from the server date | Diagnostics shows the offset |
| Crash mid-pull | Cursor not advanced; batch re-fetched | `Syncing` continues |
| Huge first upload | Chunked, resumable, gated by the cellular setting | `Syncing 3/41` |
| Record references a session not yet pulled | Held until the next batch brings it, then linked | Record shows as unattached for a moment |
| App killed on iOS/Android | Sync resumes on next foreground | `Synced 2m` (stale) |
| Server bug writes a bad record | App validates on read, skips the record, logs in Diagnostics | Nothing, plus a Diagnostics entry |

---

## Testing

- **Convergence property, on a simulated server**: two fake clients write random sessions, QSOs, edits and deletes in random order, with random disconnects; after sync, both replicas must be byte-identical. This is the test that makes the conflict rules trustworthy, and it runs in CI without a database.
- **Outbox completeness**: kill the sync after every N writes, replay, assert nothing from the local log is missing on the server.
- **Clock skew**: ±10 minutes on one client, both directions.
- **Pull volume**: 50 000 records into IndexedDB, measured time and memory, since a new-device restore is the worst case.
- **Auth paths**: verification, reset, revoked refresh, deleted account, wrong password rate limit.
- **Real devices**: one Android phone and one desktop, alternate edits, verify the merge by inspection.

## V1 acceptance

- An account can be created, verified, and signed in on two devices.
- A QSO logged on the phone appears on the laptop without an export.
- Killing the network mid-batch loses nothing and duplicates nothing.
- Signing in on an empty device restores sessions, QSOs, and transcripts.
- Signing out, and deleting the account, leave the local log intact.
- The app is unchanged in behaviour with no account.
