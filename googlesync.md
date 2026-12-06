# N7TD Logger — Google Drive sync (draft)

> **Draft, and deferred.** This is the design for optional backup through the operator's own Google Drive, written now and built **after M7** — the field test has to prove the device-only app before sync is allowed to complicate it. Nothing here constrains [`logger.md`](logger.md) or [`loggerUI.md`](loggerUI.md) yet, and [`plan.md`](plan.md) does not list it as a milestone.
>
> [`sync.md`](sync.md) is the superseded approach: a hosted server with accounts we run. That is what this file replaces — no server, no accounts, no database, nothing of ours in the path.

The log stays on the device. Signing in to Google Drive adds a copy the operator owns, in an account they already have, so a lost phone costs an activation only if nobody exported and nobody synced. The app is complete and fully offline with nobody signed in; the sign-in is offered, never required.

---

## Summary

**The local log is the record; Drive is a byte bucket.** Every write lands in IndexedDB first and stays there whether or not there is a network, an account, or a Drive. IndexedDB is the only query engine; Drive is never read to answer a question, only to reconcile.

The unit of sync is **a session**, and a session is a few small files rather than one blob:

```
N7TD/
  sessions/<id>.json          session record + its QSOs, ~1-20 KB
  sessions/<id>.lines.json    transcript lines, the bulk of the bytes
  sessions/<id>/audio/<take>  one file per take, own retention
  settings.json               station identity, macros, activity
```

**The folder listing is the index.** A new device learns about every session from one `files.list` — date, band, mode, QSO count and duration travel in each file's `appProperties` — so the main screen fills from a single request and stays filled offline, because the same fields are mirrored into IndexedDB. A transcript is downloaded only when that session is opened, and not again unless its `version` moved. Audio is a file per take so a retention policy can prune it without rewriting a transcript.

One document per record, written by whichever device has something to add. Two devices writing the same file at the same moment can lose one write until the loser syncs again; that window is accepted rather than engineered away, and *The race we accept* below states exactly what it costs.

The two documents together are the shape `buildTranscript()` already produces in [`prototype/js/export.js`](prototype/js/export.js) — `{ schemaVersion, exportedAt, session, qsos, lines }` — split at the `lines` boundary, each half wrapped in the same versioned envelope so a downloaded pair is still the file the import path already understands:

```json
{ "v": 1, "alg": "none", "payload": { "schemaVersion": 1, "exportedAt": "…",
  "session": {…}, "qsos": […], "lines": [], "deleted": false } }

{ "v": 1, "alg": "none", "payload": { "schemaVersion": 1, "exportedAt": "…",
  "sessionId": "<uuid>", "lines": […] } }
```

`lines` is the only seam, because it is where 90% of the bytes live; everything else about a session is small enough to arrive with the logbook row. An export still writes one combined file per session, so the operator's understanding of a "session file" does not change because sync learned to split it.

`alg` is always `"none"` in this milestone. It exists so end-to-end encryption can be added later as a flag rather than a format break. Encryption was considered and dropped: with no server of ours, the owner has nothing to protect, and the threat it would address — the operator's own Google account, or plaintext scanned by the provider — is the operator's call to make, not a default we impose.

The loop is **pull, merge, push**. Drive has no cross-file transaction and no conditional write — v3 dropped `etag` from the file resource, and `If-Match` on a media upload is undocumented and unenforced — so there is no compare-and-swap to lean on. Correctness therefore rests on the merge being idempotent and per record, which is what makes a device that has been offline for a month safe to reconnect. A push that loses a race is a push whose records are still local; it re-sends them on its next cycle.

---

## Decisions

| Decision | Choice | Why |
| --- | --- | --- |
| Provider | **Google Drive only** | One mechanism to build, test, document and support. Android is the main target and the account already exists on the phone |
| Scope | `drive.file` (+ `openid email` for display) | Per-file access, non-sensitive: no security assessment, no CASA. Files live in a visible `N7TD/` folder the operator can open, copy or delete |
| Rejected scope | `drive.appdata` | Hidden from the operator, unshareable, untrashable, and **deleted when the app is uninstalled from My Drive** — a privacy-motivated disconnect would destroy the only copy |
| Rejected provider | Dropbox App Folder | Its `rev` CAS is genuinely better, but it saves one request per push and the merge is needed either way. Not worth a second adapter, a second review, a 50-user production clock, and a 2 GB quota |
| Sign-in | Optional; the app never requires it | An operator in a park with no signal is the normal case. Anything that gates logging behind a network is a regression |
| Fake copy of the app | Structural scope plus a published identity; not code signing | There is no credential of ours to steal, and `drive.file` is per client, so a copy cannot read the existing folder. Stopping a lookalike that registers its own client would need a signed package or a token server — both rejected elsewhere. See *Someone else's copy of the app* |
| OAuth client | **Web application** + PKCE, no secret | The same client serves the PWA, the desktop browser and Android via redirect. An Android client binds to a signing-key SHA-1 and breaks on any sideloaded or differently-signed build |
| Store of record | IndexedDB | Already the repository's job; Drive is never queried for UI |
| Layout | **A file per record group**, not one blob per session: session+QSOs, transcript, and one file per audio take | A cold start is one listing plus one download for the session actually opened. A lost write costs the file it touched, not the session, and audio can expire on its own schedule |
| Session index | **The folder listing**, with display fields in `appProperties` | A `sessions.json` index would be a document every device writes — the lost-update race moved to the one file that matters most, and a stale index would hide real sessions. The listing cannot be clobbered and is already one request |
| Conflict rule | Per-record `updatedAt` LWW, `deviceId` tiebreak, tombstones | Copied verbatim from [`sync.md`](sync.md). The rules are right; only the transport changes |
| Write-write race | **Accepted**, not engineered away | A few files per session is far simpler than a file set per writer. A simultaneous push loses the loser's newest records until its next cycle — rare for one operator with two devices, and visible in Diagnostics. See *The race we accept* |
| Locking | **None.** A lock cannot be authoritative on Drive | Check-then-create is the same read-then-write race, and a folder may hold several files with one name, so the second create does not fail. A stale lock stops sync until a file is deleted by hand — a worse failure than the lost push it would prevent |
| Audio | **Not in this milestone**, but laid out as one file per take | Tens of MB per activation against a 15 GB shared quota, and the takes are already exportable per session. A file per take is what lets a shorter retention prune audio without rewriting transcripts, so the space is reserved now and the policy waits for measurement |
| Accounts | None of ours | No email, no password, no user table, no verification mail. The Google account is the identity |

---

## What syncs

| Record | Synced | Notes |
| --- | --- | --- |
| `session` | Yes | Including notes, in `<id>.json` with a session-level tombstone |
| `qso` | Yes | Including post-hoc edits and deletes. Small enough to live beside the session |
| transcript `line` (tx / rx / nt) | Yes | Append-only; ~90% of the bytes, so it gets its own file and its own download |
| `settings` — my call, refs, macros, activity | Yes | Station identity is the same everywhere |
| Keyer port name, screen, scroll, follow state | **No** | Device-local. A phone and a laptop do not share a COM port |
| `audio` takes and chunks | **Not yet** | One file per take, so a retention policy can delete audio without rewriting a transcript. Policy waits for measurement |

Volume: a heavy activation year is tens of megabytes of transcript text, but almost none of it is needed to see the logbook. A new device is **one listing** — a few hundred sessions in one response — plus one session document when someone opens one. Restoring a whole account is then N+2 requests over 4–6 concurrent connections, seconds rather than minutes, and it is a deliberate action rather than the default. Incremental cycles touch only the files whose `version` moved.

---

## Drive layout

**Folder.** One `N7TD` folder, created on first push, held by id in `meta`. The id is a convenience, not a dependency — the folder may be renamed or moved and everything still works, because every file is found by id or by marker, never by path.

**Finding files.** File ids are the real key; names are only for the operator's benefit. Every file carries:

```json
"appProperties": { "n7td": "session", "sessionId": "<uuid>", "deviceId": "<uuid>",
                   "startedAt": "2026-12-06T14:02Z", "band": "20m", "mode": "CW",
                   "qsos": "142", "transcript": "<fileId>" }
```

so discovery is one query rather than a folder walk, and survives a rename:

```
q: "appProperties has { key='n7td' and value='session' } and trashed = false"
fields: files(id,name,version,modifiedTime,size,appProperties),nextPageToken
pageSize: 1000
```

App properties are the one part of a Drive file that `files.list` returns for every file at once, which is why the main screen is one request. Values are strings capped at 124 bytes each, with 100 properties per file — ample for scalars, and `startedAt` sorts as text because it is ISO-8601. The transcript's id is stored so a session can be opened without guessing at a filename.

**The index.** There is no `sessions.json`. The listing is the index, it is ordered by `startedAt` locally, and it cannot be corrupted by a write. A session missing from a stale local cache is repaired by the next listing; a session the operator deletes is a tombstone, not a gap.

**Has it changed.** Compare `version` (a monotonic per-file counter) with the version recorded in `meta` after the last push. `modifiedTime` is second-resolution and reflects the uploader's clock, so it is for display only. Do not compare content hashes by downloading — that defeats the point.

**Writing.** `files.create` with `uploadType=multipart` the first time and `files.update` with `uploadType=multipart` afterwards, so content and `appProperties` land in the same request — `uploadType=media` cannot carry metadata and would make every push a two-step. Always `fields=id,version`. There is no conditional write, so an update overwrites whatever is there; the merge below is what makes that survivable.

**Order matters twice.** A push sends the transcript **before** the session document, so the metadata never claims more QSOs than the lines behind them support; a crash in between leaves a session that under-reports and re-pushes. A delete sends the session tombstone **before** trashing the transcript, so a crash leaves an orphaned transcript that nothing reads and a reaper can find by marker.

**Reading.** `files.get?alt=media`. Refuse a document whose `schemaVersion` is higher than the app knows, and say so, rather than guessing at its contents. The session document is fetched with the listing on first sync; the transcript only when the session is opened, or when the operator asks to keep everything on this device.

**Change feed, later.** `changes.list` with a stored `startPageToken` would replace the listing with a cursor. Not needed at a few hundred files; noted so nobody re-derives it.

---

## The loop

```
tick:
  list()                        → [{id, version, appProperties}]
  mirror names and appProperties into the local session index (no downloads)
  for each session document with version != meta.versions[id]:
      get(id)                   → merge into IndexedDB (one transaction per document)
  for each open or requested session whose transcript moved:
      get(linesId)              → merge lines
  for each session with local records newer than its files:
      compose and hash; if hash != meta.syncedHash[id]:
          push transcript, then session document
```

Each file merges on its own: a session document arriving without its transcript is a valid state (the logbook row exists, the transcript is `not downloaded`), not a half-merged record.

**Merge, record by record**, in one IndexedDB transaction per document, with the rules from [`sync.md`](sync.md):

| Case | Result |
| --- | --- |
| Unknown `(kind, id)` | Insert |
| Incoming `updated_at` newer | Replace |
| Incoming `updated_at` older | Keep local; the local version is re-pushed next cycle |
| Equal `updated_at` | Higher `device_id` wins (string compare) |
| `line` with a different payload for an existing id | First write wins; logged in Diagnostics |

The push is **not** a replacement of the remote document with local state. It is the local state after the merge, so a document that was just pulled and merged pushes back byte-identical and the hash check skips it. That is what stops two devices from trading the same document forever.

**Deletes** write `deleted: true` with a fresh `updated_at` and sync like any other change. A session tombstone is a session document with `deleted: true` and no QSOs, followed by trashing its transcript; the tombstone wins or loses by the same `updatedAt` rule as anything else. Tombstones are pruned after a year, same as `sync.md`; a device offline longer than that may resurrect a session, and the status line says how stale it is.

**Clock skew** is the one rule that cannot be copied unchanged — `sync.md` corrected it from the server's `Date` header, and there is no server. Drive responses do not carry a trustworthy clock, so: store the offset once at sign-in against the token endpoint's `Date`, keep it in `meta`, and show it in Diagnostics when it exceeds two minutes. A phone with a flat battery and a wrong clock can still lose an edit; documented, not hidden.

---

## The race we accept

A single file can lose a write, and this is the whole of that failure. It is written down so nobody rediscovers it in the field and concludes the log is corrupt.

Two devices, one file — the transcript — both up to date at version 5:

| Time | Device A | Device B | Drive |
| --- | --- | --- | --- |
| t0 | pull → v5 | pull → v5 | v5 |
| t1 | logs QSO `q1`, merges | logs QSO `q2`, merges | v5 |
| t2 | push → v6, contains `q1` | | v6 |
| t3 | | push → v7, contains `q2` only | v7 |

`q1` now exists in no Drive copy. Nothing rejected the write, nothing warned, and the file looks perfectly valid — it is a transcript with one QSO in it. This is the failure that makes "the merge is idempotent" insufficient as an argument.

What actually recovers it is the losing device returning: A's stored version is 6, the listing says 7, so A downloads, merges `q1` back in, sees its document hash no longer matches `syncedHash`, and pushes v8. Convergence is **eventual**, and only while A still exists. If A was a phone pushed once and then lost, wiped, or uninstalled before its next cycle, `q1` is gone. The window is one sync interval in the good case and unbounded in the bad one, and no amount of care in the merge closes it, because the information is not on the server to merge.

**Accepted, with the loss bounded.** What is lost is the records the losing device contributed between its last successful push and the clobber — one activation's worth at worst, usually one QSO — and it becomes permanent only if that device never syncs again: lost, wiped, uninstalled. Otherwise this is not corruption. `q1` still exists on A, and A's next cycle adds it back.

Why that is a reasonable trade: one operator, at most a phone and a desktop, rarely open at once — the phone logs in the field, the desktop opens afterwards. Sync runs on focus and on session close rather than continuously on both. Against that, per-writer files would multiply the file count for sessions touched twice, turn a session-level delete into a cross-file ordering problem, and make the folder unreadable to a human. And the exposure is smaller than it looks: the layout splits the session, so the write that loses contends over one file — usually the transcript — rather than the whole session, and the session document and the index are only written when metadata actually changes.

**A torn session is the more likely failure, and it is orderly.** Two files can disagree for one cycle: the transcript contains a QSO the session document does not count yet, or the reverse. That is why the transcript is pushed first. Neither file is ever half-written — each upload is atomic — so the worst state is a session that reports 141 QSOs while its transcript holds 142, and the next cycle's hash check re-pushes the one that is behind.

Two things matter instead of a redesign, and both are already here:

- The status line shows the last successful sync, so a device that has not synced in weeks is visible rather than silent.
- Diagnostics records both versions on a clash, so a missing QSO can be explained rather than guessed at.

If the case ever turns out to be common — two operators sharing an account, or a shell that syncs continuously — the escape hatch is one file per writer, and the merge rules do not change. That is a layout change, not a protocol change.

What the split costs elsewhere is worth stating, because it is the bill for the fast first screen: **an undownloaded session's transcript cannot be searched.** Full-text search therefore covers what is on the device, the logbook screen marks the rest as `not downloaded`, and one Settings action — *Keep every session on this device* — prefetches the lot for operators who want the old behaviour. That is a deliberate trade: the common case is reading the logbook, and the common device is a phone with a limited data plan.

What is **not** done: a read-back after push to see whether the write survived. It narrows the window to a single round trip without closing it, and it costs a request on every push to guard a case decided against.

### Why not a lock file

The obvious repair — upload `lock.json`, check nobody else holds one, sync, delete it — reintroduces the exact race it was meant to remove. Checking that no lock exists and then creating one is a read followed by a write with a gap in the middle: the t0–t3 sequence, with a smaller payload. Drive makes it worse than a real filesystem, because files are identified by id and **a folder may hold several files with the same name**, so the second `create` does not fail. It succeeds, quietly, and now there are two locks and two devices that both believe they hold one.

Making it correct is possible and not worth it:

- **A bakery-style lock** — each device writes an intent ticket to its own file, reads every participant's ticket, and proceeds only on the lowest — is provably correct over atomic registers, and Drive's per-file read and whole-object write are atomic, so the theory applies. It costs an extra write, a full listing and a read of every participant before each cycle: more traffic than the merge it would protect, and it assumes a participant that crashes mid-section eventually has its ticket cleared by someone.
- **A lease with a TTL** is best-effort and needs a clock. The device most likely to leave a stale lock is the same one with the wrong clock or the flat battery.
- **Either way a crashed participant blocks the rest**, and the block is silent — sync stops until somebody notices and deletes a file. That is a worse field failure than the one it prevents, and the critical section is exactly the window where a phone dies: a tunnel, a dead battery, a screen lock.

And what it would guard is a write the merge already reconciles. The lock cannot make that write atomic — there is no precondition to fail — so all it can do is make the clash rarer, in exchange for a failure mode where sync stops everywhere until someone deletes a file.

A lock *is* the right tool for the rare operations that touch everything — a schema migration, a compaction rewrite, an explicit "reconcile all" — and even there it should be a lease with a TTL that expires into *proceed anyway and log it* in Diagnostics, never a gate that can wedge.

One thing worth taking from the idea: `files.create` accepts a **pre-generated file id**, and a create whose id already exists returns `409 Conflict` instead of making a duplicate. Generate a random id at a session's first push, keep it in `meta`, and reuse it on retry — a timed-out upload then cannot fork one session into two files, which is a different and much likelier bug than the race above. That is documented retry behaviour, not a mutual-exclusion primitive, and it is the only place Drive hands back a 409.

---

## Testing without Drive

The loop's correctness does not depend on Google Drive. It depends on a four-method contract, and everything the loop does — merge, hash check, dirty flag, scheduling, backoff — sits above that contract and never names Google. So put the contract behind an interface and the whole design becomes testable offline, in seconds, with no account and no network. This is the same shape the Keyer link already uses: one interface, a real adapter, and a simulated one that speaks the same protocol, which is why the app can be exercised without hardware.

**The seam.** Four operations, and nothing else:

```ts
type Stored = { id: string; version: string; size: number;
                appProperties: Record<string, string> };

interface Store {
  list(): Promise<Stored[]>;                            // every live file, one call
  get(id: string): Promise<{ bytes: Uint8Array; version: string }>;
  put(id: string, bytes: Uint8Array, props: Record<string, string>,
      version: string | null): Promise<{ version: string }>;  // null = create
  trash(id: string): Promise<void>;
}
```

`put(id, …, null)` is a create and must fail `conflict` if the id exists; `put` with a version is an overwrite and must fail `notFound` if it does not. Those two rules are the entire Drive dependency the loop has, and the reason pre-generated file ids are worth the trouble.

**One injection point.** `js/sync.js` exports `setStore(store)`. A test calls it from `Runtime.evaluate` before the first tick. Production never calls it and `index.html` never references the test client, so nothing test-only ships in the page — no `?store=` parameter, no `if (hostname === 'localhost')` branch, no flag that some future change turns on by accident.

**Three implementations, three different jobs:**

| Adapter | Lives in | Proves |
| --- | --- | --- |
| `DriveStore` | `js/drive.js`, shipped | `fetch`, bearer token, multipart, `appProperties`, 409. The only file that knows Google exists |
| `MemoryStore` | `test/memory-store.js` | Unit and property tests: instant, no clock, no I/O, failures injectable at any call |
| `FsStore` | `test/fs-store.js` + `test/syncfs-server.js` | End-to-end: a directory two browsers share, and a human can `diff -r` afterwards |

**One contract suite, run against all three.** `test/store-contract.js` asserts the rules a simulator would otherwise get subtly wrong: 409 on duplicate create, `notFound` on update of a missing id, `version` strictly increasing and never repeating, `list` returning `appProperties` and excluding trashed files, `get` on a trashed id returning 404, `list` costing exactly one call. `MemoryStore` and `FsStore` must pass it on every run; `DriveStore` must pass it once, by hand, and the result recorded. **A simulator that is wrong the same way as the code is worse than no test at all**, so that manual run is a gate, not a nice-to-have, and it belongs in the real-Drive milestone rather than the day after the harness is written.

**`FsStore` is what buys the end-to-end run.** `node test/syncfs-server.js --dir /tmp/drive --log /tmp/drive.log --fail-after 7` serves a temp directory as the contract over plain `node:http`, writes one JSONL line per operation, and kills the next request. A file is `<id>.json` with a sidecar of `version` and `appProperties`; `trash` renames to `.trashed`, so a mistake is visible rather than gone. Then:

- Two Chromium instances with separate `--user-data-dir` are two devices with separate IndexedDB, which is exactly what the harness in [`prototype/README.md`](prototype/README.md) already does. No npm package, no build step, Node 22 and the DevTools endpoint.
- Both point at one directory. Alternating edits, then compare the profiles' `db.sessions`, `db.qsos` and `db.lines`, and `diff -r` the two views of the store.
- `--fail-after` is how "the app died between the transcript push and the session push" gets tested without killing anything.
- The request log is the assertion surface for questions that the database cannot answer: did we download a transcript nobody opened (count `get`), is there a push loop (count `put`), did a signed-out profile make **any** request (the log is empty).

**What the matrix has to prove.** Each row asserts on the local database *and* on the request log, because either alone can pass while the other is badly wrong:

| Scenario | Setup | Must show |
| --- | --- | --- |
| Cold restore | Empty profile, 200 sessions in the store | Logbook rows after one `list` and zero `get`; opening one session costs exactly one `get`; export is byte-identical to the source export |
| Convergence | Alternating edits, pulling between | Identical `db` on both sides, no duplicate ids, bounded `put` count |
| The accepted race | Both push before either pulls | Loser's QSO returns on its next cycle, and Diagnostics records the clash with both versions |
| Torn session | `--fail-after` between the two pushes | Next cycle converges; no QSO lost; the session under-reports rather than over-reports in between |
| Delete | Tombstone then trash, with a failure between | Next device does not resurrect the session; the orphan transcript is reaped by marker |
| Failures | 429, 403, 404, quota, truncated body | Backoff follows the schedule, no local write is lost, the status line matches the failure |
| Restore over data | Signing in on a device that already has sessions | Union only; nothing local is replaced or reordered |
| Revoked access | Token rejected mid-cycle | `Sign in again`, local log unchanged |
| Signed out | Default build, boot, log, close a session | **Zero requests.** The regression test for the promise that the app is offline-complete |

The byte-identical export is the strongest single assertion in the set, because `buildTranscript()` already defines what a session is. If restore, merge and re-export round-trip to the same bytes, sync invented no field and dropped none.

**Determinism is not optional here.** Inject `now()` and the `deviceId` seed, and seed the PRNG for property tests. Two runs of "random edits from two replicas" have to produce the same schedule to be diagnostic; a suite that flakes on `updated_at` ties gets muted within a month, which is the same as deleting it.

---

## The local side

Hooks into [`prototype/js/repository.js`](prototype/js/repository.js), which is already the only write path:

```ts
type SyncMeta = {                 // one record, meta store
  deviceId: string;               // uuid, created on first run, never changes
  googleSub: string | null;       // which account is connected
  googleEmail: string | null;     // shown in Settings
  folderId: string | null;
  versions: Record<string,string>;   // sessionId → Drive file version last seen
  syncedHash: Record<string,string>; // sessionId → hash of the document last pushed
  lastSyncAt: string | null;
  dirtySessions: string[];        // a set; deduplicated
  dirtySettings: boolean;
  clockOffsetMs: number;
  status: 'off' | 'signed-out' | 'idle' | 'working' | 'error';
  error: string | null;           // last failure, for the status line
}
```

- **Dirty flag.** After `_persist()`'s transaction `oncomplete`, take the distinct `sessionId`s out of the existing `diff()` result and add them to `meta.dirtySessions`. That is the whole hook — no change to the read path, no per-record timestamps written on the hot path.
- **Backstop.** A crash between the log commit and the meta write loses the flag, so a push would be skipped. The periodic sweep on app focus compares each session's document hash against `syncedHash` and catches it. The flag is the fast path; the hash is the truth. Same hashing `diff()` already does.
- **When it runs.** Not during a QSO. On app focus, on session close, on a manual tap, and at most every 60 s while open and online. A failed sync never blocks a keystroke, never opens a modal, and never writes into the transcript.
- **Backoff** 2 s, 4 s, 8 s … capped at 5 minutes. Failures are counted, not announced.
- **Cellular.** One setting, default off: sync waits for Wi-Fi except documents under 256 KB, which still go — a day's QSOs leave the phone even when the transcripts wait.

---

## Auth

1. Full-page redirect to `accounts.google.com/o/oauth2/v2/auth`, `response_type=code`, `code_challenge_method=S256`, `access_type=offline`, `prompt=consent` once, `include_granted_scopes=true`, scope `drive.file openid email`, redirect `https://<origin>/oauth/callback.html`.
2. Exchange at `oauth2.googleapis.com/token` with the verifier. No client secret ships, because a secret in a static page is a public secret; what protects the code is PKCE plus the one registered redirect URI, not the absence of a secret.
3. Store the refresh token in the `meta` record; access tokens are minted per cycle and never persisted.
4. Display the account with `about.get?fields=user(displayName,emailAddress)` so the operator can see *which* Google account is connected — the failure that looks like data loss is a second account with an empty folder.
5. **Sign out** revokes (`oauth2.googleapis.com/revoke`), clears the tokens from `meta`, and leaves every file in Drive. Nothing is deleted on either side without the operator asking twice.

Two constraints worth writing down because they are not obvious from the docs:

- **The consent screen must be Published, not Testing.** Testing caps at 100 users and issues **7-day refresh tokens**, which would silently sign everyone out weekly. Published with only non-sensitive scopes needs no security assessment and no CASA, but it does need basic brand verification: an owned domain, a homepage, and a privacy policy. Those are the same three things a Chromium-only PWA needs anyway.
- **Never authenticate inside a WebView.** Google refuses it (`disallowed_useragent`). A full-page redirect or Custom Tabs on Android; no iframe, no embedded shell.

**Token storage is the limitation.** A refresh token in IndexedDB is readable by any script on the origin. That is mitigated the way [`sync.md`](sync.md) proposed — strict CSP, no third-party scripts, no analytics, nothing loaded from a CDN — and stated plainly rather than solved. The `accounts.google.com/gsi/client` script is loaded lazily on the first sync action and never on page load, so the default build still makes no network calls at all.

---

## Someone else's copy of the app

**The attack.** A lookalike URL, or a zip of these files mailed to an operator, plus a plausible reason to sign in. The operator grants a copy of the app access to their Drive, or types a Google password into something that is not Google, and the log follows. This is the largest risk in the design, because it is the one that needs no bug in the code.

**There is no credential of ours to take.** No server, no account of ours, no database, no API key. The password is typed only on `accounts.google.com`, in Google's page, on Google's origin; this app renders no password field and accepts no pasted token. Write that down as a product rule in [`prototype/AGENTS.md`](prototype/AGENTS.md), so a later "paste your token here" convenience cannot be added quietly: **no input in this app ever holds a Google password or an access token.** The connect copy says the same thing in one line — *you will only ever type your password on google.com* — because a page that asks is the tell.

**A copy can quote our client id — it is public, and the code still is not.** The client id ships in the page and Google treats it as public; nothing stops a copy from using it, and the copy brings its own PKCE pair, so PKCE is not what stops it. What it cannot do is *receive* the result: Google delivers the authorization code to the redirect URI exactly as registered, and nowhere else. A flow started on `logger.example.evil` therefore ends on `https://<canonical>/oauth/callback.html` — a page the attacker neither owns nor can read, in a tab whose `sessionStorage` is not theirs — and a flow that names its own redirect dies on Google's page with `redirect_uri_mismatch` before consent is even asked. That one registered URI is load-bearing: register the production origin and nothing else (a dev loopback or a staging domain left registered is a code sink), and the callback page must neither echo nor forward its query — `history.replaceState` it away, `Referrer-Policy: no-referrer`, and refuse a code whose `state` is not the one this tab stored. PKCE's job is the other half: a code that leaks out of the real flow cannot be redeemed by whoever caught it.

**The name is borrowed even when the token is not.** A copy quoting our client id triggers *our* consent screen — verified name, verified domain, no warning — because that screen describes the client, not the page that sent you there. So the check the operator has to make is the origin in the address bar before signing in, and the connect copy and README have to say it in exactly those words, because the dialog will not.

**A copy with its own client cannot read our folder.** `drive.file` grants are scoped to the OAuth client that created the files, so a lookalike that registers its own client sees nothing of the existing backup. What it can reach is the files it creates itself, in the victim's Drive, under its own namespace. The archive stays out of reach. What the operator types into the lookalike does not, and that is bad enough.

**Identity is a string, and the operator is the one who checks it.** One canonical origin, spelled identically in the README, the privacy policy and the consent screen's homepage. Publish the consent screen and pass brand verification: verification requires owning the domain in the name, so an independent app calling itself by our name fails review, and an unverified client shows *Google hasn't verified this app* — an ugly screen that is also a signal. That is a trademark control, it costs nothing at runtime, and it does not cover a copy that quotes our client id and inherits the verified screen for free. Which leaves the origin in the address bar as the only thing a copy cannot borrow, so that is what the docs point at.

**Recovery, in the one place it works.** `myaccount.google.com/permissions` lists every app with access to the account and when it was granted. Sign-out revokes, and the docs say: if that list holds something unfamiliar, revoke it there. It is the only lever that still works after the mistake.

**Cheap checks that do a different job.** They harden the official origin against being bent; they do not defend a copy against being written:

- Verify the ID token rather than the userinfo response: `iss` is Google, `aud` is our client id, `email_verified`, and `sub` comes from the token. Accepting a token minted for another client is the one confused-deputy failure a public client id leaves reachable.
- If a popup flow is ever used, `postMessage` only to `location.origin`, after checking `event.origin` and `event.source`. A token posted to `*` is a token handed to whoever opened the tab.
- CSP — `default-src 'self'`, `connect-src` and `frame-src` only the Google OAuth and API hosts, `form-action 'none'`, no inline script — plus HSTS and no third-party script on the origin. The refresh token in IndexedDB is only as private as the origin serving the page.

### On Android

The shell is a TWA, not a WebView, and that moves the trust anchor from an address bar to a signing key. Digital Asset Links bind both ways: the canonical origin publishes the APK's signing certificate, and Chrome refuses to render that origin without browser chrome unless the APK that asked is on the list. So a repackaged build signed with a different key cannot present the canonical origin as a full-screen app — it opens in a Custom Tab with the URL bar showing, a visible downgrade rather than a silent forgery. This is the only code signing anywhere in the design, and it costs one JSON file plus the Play listing.

What it does not buy: a sideloaded APK that never claims to be a TWA, wrapping a lookalike origin. Asset Links has nothing to verify, because the shell never said "I am the origin". There the anchor is the installer — Play App Signing means the certificate in `assetlinks.json` is Google's, and the listing is what the operator checks — which is why the README says install from the Play listing and not from a link someone sent. Keep the production `assetlinks.json` to the Play signing certificate alone; adding a local test key re-opens exactly the hole the file closes.

Sign-in stays in Chrome. A TWA *is* a Custom Tab, so the OAuth page renders in the browser, the token lands in Chrome's storage for the origin, and the loop runs in the page: the shell never holds a token and there is no handoff to intercept. That matters more on Android than anywhere else, because **any app can register a custom scheme** — a `com.n7td.logger:/oauth` redirect is a code handed to whichever app claimed the scheme first. If a handoff ever becomes unavoidable it is an `https` App Link verified in the same `assetlinks.json`, plus PKCE, never a custom scheme. And the rejected Android OAuth client stays rejected: its SHA-1 binding would break exactly the sideloaded, differently-signed builds this section is about, while buying nothing the browser flow lacks.

Out of reach, and worth saying once: an installed app with accessibility or screen-overlay permission can read and fake anything on the screen, and no OAuth decision touches that. On Android the last line is the same as everywhere — the log is only as safe as the device it runs on.

**The limit, plainly.** A modified copy on a lookalike domain, with its own OAuth client, works end to end. A browser has no code signing, the client id is public by construction, and the redirect rule protects our identity, not the operator's judgment. Preventing that needs a signed package from an app store, which is the distribution model this design exists to avoid and which, as *On Android* says, only moves the check from an address bar to a store listing — or a server that mints the tokens, which is the thing this file was written to not have. So: nothing secret to steal, a blast radius that stops at the archive, one origin to check — an address bar in a browser, a store listing on a phone — one page to revoke from, and the honest sentence in the README that a copy from anywhere but the canonical origin is not this app.

---

## Signed out by default

The app does not get worse by having this feature.

- First run: no Google anything. Logging, audio, export and the Keyer are exactly as they are today.
- Settings has one row — `Back up to Google Drive` — and the station strip says `Sign in to back up` when idle, in the same quiet register as the Keyer state.
- The existing export nudge remains the primary backup path and does not become a nag about signing in. Sync makes export less urgent; it does not replace it, and the app must not tell the operator that a copy in their own Drive is as safe as a file on their own disk.
- A signed-out device that later signs in pulls and merges. Nothing local is replaced.
- Restoring a new device is visible: signing in on an empty device fills the transcript with a `Restoring…` marker in place of the empty state, and typing during a restore is safe because the merge is idempotent.

---

## Failure modes

| Failure | What happens | What the operator sees |
| --- | --- | --- |
| No network, or Drive unreachable | Nothing local changes; the dirty set grows | `Offline` in the strip, or nothing at all |
| Access token expired | Refreshed, retried once | Nothing |
| Refresh token rejected (access revoked in the Google account) | Sync pauses; local log intact; tokens cleared | `Sign in again` |
| Wrong Google account connected | Pull returns nothing; nothing local is deleted | The account email in Settings, plus an empty-folder warning |
| Folder renamed or moved in Drive | Files are found by marker and id, so nothing breaks | Nothing |
| File trashed or deleted by the operator | That session's local copy is intact and is re-pushed on the next cycle | Nothing, unless a whole folder went |
| Two devices push the same session at once | One wins; the loser's records stay local and re-push next cycle. Lost only if that device never syncs again | Diagnostics records both versions |
| Transcript pushed, session document not (or the reverse) | Valid intermediate: one file is current, the other is behind | The session opens; its QSO count catches up next cycle |
| Session tombstoned, transcript left behind | Nothing reads it; the reaper deletes it by marker | Nothing |
| Session document present, transcript never downloaded | Logbook row exists, transcript is empty | `Download transcript` on the session, plus the bulk action in Settings |
| Document with a higher `schemaVersion` | Refused, not parsed, and reported | `Update the app to sync this session` |
| Drive quota full | Push fails with a clear error; retries back off | `Drive is full` |
| Clock wrong by more than two minutes | Offset applied from the sign-in response; stale edits can still lose | Diagnostics shows the offset |
| App killed mid-pull | The document transaction is atomic; the version is only stored after commit | Sync resumes on next foreground |
| A user emails an exported JSON for support | It is data in our inbox, whatever the design says | Not a code problem — see Privacy below |

---

## Privacy

- **What leaves the device:** the same records listed under *What syncs*, into the operator's own Drive. Nothing reaches us.
- **What we operate:** one OAuth client in one Cloud project. It is the only piece of infrastructure this design still owns, and deleting or losing it stops every user's sync. Say so in the docs rather than discovering it in year three.
- **Policy.** Even holding nothing, the project needs a privacy policy, and Google's Limited Use disclosure applies to `drive.file`: data obtained through the scope is used only to provide the feature, not for advertising, not sold, not transferred. The consent screen asks for it by name.
- **Support.** A transcript pasted into an issue makes us a data controller for it. The contributing guide should say: don't, send a redacted sample instead.

---

## Not in scope

Dropbox or any second provider. `drive.appdata`. End-to-end encryption. A signed or packaged distribution — nothing a static page can do proves it is the official copy, so see *Someone else's copy of the app* for what is left. Audio upload in this milestone — the layout reserves a file per take, and the retention policy waits for real measurements rather than a guess. A server, accounts, or a database. Sharing a logbook between operators. Live collaboration. Anything that runs during a QSO.

---

## Todo

Ordered. Each step is done when its check passes, not when the code exists. Steps 1–4 and 7 need no Google account.

**1. Settle the last questions on paper**
- [ ] Decide whether `settings.json` ships in the first slice or after sessions are proven. Proposed: first, because station identity is the thing that hurts to retype.
- [ ] Fix the document envelope and its `v`/`alg` fields, and write the one-paragraph rationale next to the type so nobody removes `alg` as dead weight.
- [ ] Decide tombstone pruning (proposed: one year, matching `sync.md`).

**2. Local plumbing, no network**
- [ ] Add `SyncMeta` to the `meta` store with `deviceId` generated once on first run.
- [ ] Add the dirty-flag hook after `_persist()`'s `oncomplete`, using the existing `diff()`.
- [ ] Add the document hash to `meta.syncedHash` bookkeeping. *Check:* a fake writer marks the right sessions dirty, and a simulated lost flag is caught by the sweep.

**3. Documents and merge, pure functions**
- [ ] `sessionToDocument()` / `documentToRecords()` for the session and its QSOs, reusing `buildTranscript()`'s shape, with `updatedAt` and `deviceId` per record.
- [ ] `linesToDocument()` for the transcript, in the same envelope and with the same per-record fields.
- [ ] `mergeDocument()` implementing the LWW, tiebreak, tombstone and first-write-wins rules, unchanged by which file the records arrived in.
- [ ] Property test: two replicas writing random sessions, edits and deletes in random order converge to identical local state. This is the test that makes the whole design trustworthy, and it runs with no Drive client.
- [ ] Round-trip test: export → session document + transcript document → merge → export is byte-identical.

**4. Drive client, behind an interface**
- [ ] `listFiles()` returning `{ id, version, appProperties }` and populating the local session index from it — no per-session request.
- [ ] `getDocument()` / `putDocument()` with a `{ id, version }` return, over `fetch` with a bearer token, `multipart` on every write.
- [ ] Pre-generate a random file id at each file's first push, keep it in `meta`, reuse it on retry, and treat `409 Conflict` as "already written" rather than as an error.
- [ ] Write `appProperties` — marker, `startedAt`, `band`, `mode`, `qsos`, `transcript` id — in the same request as the content, and assert the 124-byte value limit in a test.
- [ ] Push ordering: transcript before session document, tombstone before trashing a transcript.
- [ ] `version` comparison so an unchanged file is never downloaded.
- [ ] `DriveStore` implements the `Store` interface, and no module above it imports anything Drive-shaped. *Check:* swapping in `MemoryStore` compiles and runs the loop with no other change.

**5. Auth**
- [ ] PKCE redirect flow with `/oauth/callback.html` excluded from the service worker's navigate fallback so the code parameter is not swallowed.
- [ ] Token store in `meta`, refresh on 401 once, revoke on sign out.
- [ ] `about.get` for the connected email; show it in Settings.
- [ ] Verify the ID token — `iss`, `aud` equal to our client id, `email_verified` — and take `sub` from it, not from the userinfo response.
- [ ] CSP and HSTS at the origin: `default-src 'self'`, `connect-src` and `frame-src` only Google's OAuth and API hosts, `form-action 'none'`, no inline script.
- [ ] Callback page: refuse a `state` this tab did not store, strip the query with `history.replaceState`, send `Referrer-Policy: no-referrer`, and never forward `code` or `error` to another URL.
- [ ] Android: sign in inside the TWA/Custom Tab so the token stays in Chrome's storage for the origin — no deep-link handoff. If one is ever needed, an `https` App Link verified in `assetlinks.json`, never a custom scheme.
- [ ] *Check:* sign in, close the tab for an hour, reopen, sync without a prompt.

**6. The loop**
- [ ] Pull → merge → hash → push, one transaction per file, with the transcript fetched lazily for the opened session.
- [ ] Scheduling: focus, session close, manual, and the 60 s timer; never during a QSO.
- [ ] Backoff, the cellular setting, and the sub-256 KB exception.
- [ ] *Check:* two browser profiles against one Drive account converge after alternating edits, with no duplicated record and no push loop. Then force the bad order — both push before either pulls — and confirm the loser's QSO comes back on its next cycle and is reported in Diagnostics. That second run documents the accepted window; it does not close it.

**7. Test harness, no Google account**
- [ ] `MemoryStore` and `FsStore`, plus `test/store-contract.js` passing against both. Run the suite by hand against `DriveStore` once and record the result.
- [ ] `test/syncfs-server.js` over a temp directory: JSONL request log, `--fail-after N`, trashed files renamed rather than deleted.
- [ ] Two-profile harness: two Chromium instances on one `FsStore`, scripted through the DevTools endpoint, dumping both IndexedDBs.
- [ ] The nine scenarios in the table above, each asserting on the local database and the request log.
- [ ] Injected clock, seeded `deviceId`, seeded PRNG.
- [ ] *Check:* the whole suite runs with no Google account, no network, and the signed-out scenario records zero requests.

**8. Interface**
- [ ] One Settings row: connected account, session count, last sync, and what disconnecting does.
- [ ] *Keep every session on this device*, with progress and a size estimate, for operators who want full offline search.
- [ ] Station-strip states: `Sign in to back up`, `Backed up 2m`, `Backing up 12`, `Offline`, `Sign in again`, `Drive is full`.
- [ ] `Restoring…` empty state on a fresh device.
- [ ] *Check:* every state above is reachable in the prototype and none of them can be produced during a QSO.

**9. Hardening**
- [ ] Refuse a newer `schemaVersion` and say why.
- [ ] Handle a renamed/moved folder and a deleted file without losing a record.
- [ ] Clock offset at sign-in, shown in Diagnostics when large.
- [ ] Diagnostics entries for every conflict and refusal, with both timestamps.
- [ ] The no-password, no-token rule written into `prototype/AGENTS.md`, and the one-line version in the connect copy.

**10. Verification**
- [ ] Two-device test on one real account: phone and desktop, alternating edits, verify by inspection.
- [ ] Rename the folder and a file in the Drive web UI, then sync. Nothing may be lost or duplicated.
- [ ] Revoke access in the Google account, reopen the app, confirm `Sign in again` and an intact local log.
- [ ] Install the Play build and a locally signed build of the same code: the local one must show a URL bar because Asset Links fails, and sign-in must still work inside the tab.
- [ ] Cold restore with a few hundred sessions: measure requests, bytes and time rather than estimating.
- [ ] Sign out and confirm the folder is still in Drive and the local log is untouched.

**11. Ship**
- [ ] Publish the consent screen, submit brand verification with the domain, homepage and privacy policy.
- [ ] Privacy policy and Limited Use statement, linked from the consent screen.
- [ ] Settings copy that names the account and states plainly what disconnecting leaves behind.
- [ ] A paragraph in the README: what is uploaded, where it lands, and that deleting the Cloud project stops sync for everyone.
- [ ] One canonical origin string in the README, the privacy policy and the consent screen's homepage; revocation instructions where the operator will look for them.
- [ ] Register the production redirect URI only, and delete any dev loopback or staging redirect before publishing.

---

## Open questions

| Question | Why it is open | When |
| --- | --- | --- |
| Is `appProperties` enough for the main screen, or is a separate index file needed after all? | One listing returns every file's properties, so there is nothing an index file can add that is not a liability. The risk is a field outgrowing 124 bytes — unlikely for date, band, mode, a count and a duration. Proposed: listing only, and an index file only if a measurement says otherwise | step 4 |
| Does the transcript get re-uploaded whole on every append? | A 100 KB session is one request either way; delta uploads need a second format and a base version to apply against. Proposed: whole transcript, as now | step 3 |
| Audio retention: how long, and is it opt-in per activation? | The split layout makes it a simple delete-by-marker, so the policy is decoupled from the format. Needs a measurement of real take sizes first — tens of MB per activation against a 15 GB quota | post-M7 |
| Does `settings.json` merge per field or as one record? | One record matches `sync.md` and makes a settings change a single LWW comparison; per field would preserve two devices' edits to different settings. As one record the newest wins whole, so a device that changes one macro can revert another device's change to a different field. Proposed: one record | step 3 |
| Is a sync-status line enough, or does a stale backup deserve a nudge like export? | Silence is right during an activation and wrong for three months. Proposed: the strip only, and let the export nudge do the nagging | step 8 |
| Should the folder contain a `readme.txt` for whoever finds it in Drive? | One file, explains what the JSON is and that deleting it loses the backup. Cheap, but it is a file the app then has to ignore | step 4 |
