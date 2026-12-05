# N7TD Logger / Keyer

A fully transcribing logging system for CW (morse code) radio operation. Two parts:

- **N7TD Logger** — a PC/phone/tablet application. Runs in the browser on desktop, inside a mobile shell on Android.
- **N7TD Keyer** — a small AVR hardware project that sends morse automatically, accepts an iambic paddle, and reports every character it keys back to the Logger. Built two ways from one circuit and one firmware: a **Nano build** (ATmega328P, assembled on a breadboard or protoboard from a Nano already in the parts box) and a **PCB build** (ATtiny3224 on a custom board). Both are supported long-term; neither replaces the other.

The Logger can be used alone (typing only). The Keyer can be used alone as a standalone iambic keyer with sidetone. Together they produce a complete transcript of both sides of every contact, which is the thing no existing logger does.

An optional account syncs the log to a server, so the log survives a lost phone or a wiped browser profile and follows the operator to a second device. The local log stays authoritative; sync is a background copy, never a place a QSO has to pass through.

---

## Documents

| File | Contents | Read it when |
| --- | --- | --- |
| `plan.md` | This file — scope, decisions, architecture, milestones, risks | Starting anything |
| [`logger.md`](logger.md) | Operating states, data model, storage, export, POTA/SOTA rules, macros | Working on the app |
| [`loggerUI.md`](loggerUI.md) | Screens, keybindings, transcript rendering, connection state | Working on the app's interface |
| [`sync.md`](sync.md) | Accounts, sync protocol, conflict rules, server model, privacy, self-hosting | Working on accounts or sync |
| [`keyer_protocol_v2.md`](keyer_protocol_v2.md) | The serial contract: framing, commands, events | Touching either end of the cable |
| [`keyerHW.md`](keyerHW.md) | Circuit, pin contract, timers, BOM, mechanical | Building or laying out the board |
| [`keyerFW.md`](keyerFW.md) | Layers, HAL, portability rules, build targets, tests | Writing keyer code |
| [`prototype/`](prototype/index.html) | Clickable prototype: plain HTML/CSS/JS with no build step. Sessions, transcript, QSO bar, Log, Settings and Diagnostics; the Keyer over WebSerial (or a simulated adapter behind the same interface), sync simulated | Seeing the interface before building it |

Two rules keep the split honest:

- **`keyer_protocol_v2.md` is the only definition of wire behaviour.** Both sides link to it; neither restates it. A change there is a change to the contract.
- **Decisions live here.** The tables below are the single tracker. Detail documents explain *how*, not *whether*.

---

## Overview

The primary use is to log short QSOs. The operator uses a keyboard (physical or on-screen) to transcribe what they hear, typing continuously in one place instead of hopping between RST, ref, and notes fields. Other logging apps split a contact across fields, which makes it difficult to navigate and impossible to capture a real transcript. Here the transcript *is* the primary record; structured fields are derived from it or captured alongside it.

Sending is captured by the Keyer device. Three physical connections:

1. **Iambic paddle** input (3.5 mm TRS)
2. **Radio** output — a single key line (3.5 mm), wired exactly as a straight key is
3. **USB serial** connection to the Logger app

The operator can send four ways, and all four land in the transcript:

| Method | Path | Transcript source tag |
| --- | --- | --- |
| Iambic paddle | Paddle → Keyer → radio, echoed to app | `paddle` |
| Typing into the app | App → Keyer → radio | `typed` |
| Macro / canned message | App → Keyer → radio | `macro` |
| Received CW | Typed by the operator | `typed` (`dir: rx`) |

Activity-specific messages (POTA and SOTA) are macros owned by the app, so they can change per activity without reflashing the Keyer.

---

## Confirmed decisions

| Area | Decision |
| --- | --- |
| Logger stack | HTML / CSS / TypeScript core interface, single codebase |
| Logger targets | Desktop browsers + Android; wrapped in a mobile app shell later |
| Prototype stack | Plain HTML/CSS/JS with no build step and raw IndexedDB; a clickable design reference, distinct from the TypeScript app |
| Local storage | Local-first, offline-complete — **the local log is the record, the server is a copy** |
| Accounts | Optional in v1: email + password, one account per operator, no sharing |
| Cloud sync | **V1 feature.** QSOs, sessions, transcript lines, and station settings sync to a server so the log survives a lost device and follows the operator. Never on the operating path — see [`sync.md`](sync.md) |
| Sync stack | A small self-hostable Node/TypeScript API (Better Auth) over Postgres (Neon hosted, or any Postgres when self-hosted); Resend for verification and reset email. No single-vendor backend |
| Sync conflicts | Last-write-wins per record, `device_id` as deterministic tie-break, append-only transcript lines never conflict (an RX correction is an appended revision, resolved like any other record), deletes are tombstones. No field-level merge, no E2E encryption in v1 |
| V1 activity | POTA and SOTA — same exchange, one shared QSO model; other activities later |
| Received CW input | Manual typing only in v1; no audio decode |
| Keyer link | USB serial, binary framed protocol, wire version `0x01` — the line-based ASCII draft was never released |
| Keyer builds | **Two supported builds from one circuit and one firmware.** Rev A is not a stepping stone to Rev B; both are released and maintained |
| Keyer MCU — Rev A | **ATmega328P** on an Arduino Nano: 32 KB flash, 2 KB SRAM, hardware USART, onboard 16 MHz crystal |
| Keyer MCU — Rev B | **ATtiny3224** on a custom board: SOIC-14, 32 KB flash, 3 KB SRAM, 256 B EEPROM, hardware USART, internal oscillator. Same footprint and pinout as the 1614, so the circuit and pin contract did not change |
| Rev A assembly | Breadboard, protoboard or stripboard. **No SMD anywhere** — the build for anyone who already owns a Nano or has no reflow setup |
| Rev B assembly | **SMD kit.** DIP was dropped once it was clear USB-C and the bridge chip made a through-hole board impossible anyway |
| Programming — Rev A | The Nano's bootloader over USB, or ISP. No adapter to buy |
| Programming — Rev B | **UPDI**, one pin, no bootloader |
| Keyer USB — Rev A | The Nano's own bridge and connector |
| Keyer USB — Rev B | Onboard **USB-C receptacle + CH340C** bridge — one cable for power and the COM port |
| Keyer builds — Rev C *(optional)* | **Hub variant:** the Rev B board plus a CH334R USB 2.0 hub, so a phone with one port carries the keyer and a USB keyboard. Adds no MCU pin, timer, or protocol change, and is gated on Rev B validation; Rev B stays the supported baseline. Detail in [`keyerHW.md`](keyerHW.md) |
| Keyer USB — Rev D *(candidate)* | **AVR32DU14** native USB: the bridge, the DTR path and the auto-reset jumper go, and the firmware carries a CDC device stack. Its seven I/O carry the contract with USART0 demoted to a debug tap and the abort button unpopulated. Follows Rev B, does not replace it |
| Keyer serial speed | 19200 baud, 8N1 on both builds — several seconds per 20-character line, so bandwidth is irrelevant, and it leaves margin for Rev B's internal oscillator |
| Keyer firmware | One C++ codebase behind a hardware abstraction layer, running on both builds. Arduino framework on both; the bare `avr-gcc` port is optional hardening, not a release gate |
| Macro ownership | App owns all macros; Keyer keys text and reports paddle characters |
| Keyer extras | Built-in sidetone. The PCB build (Rev B) adds a switched phones jack; Rev A and Rev D are piezo-only. No speed pot, no mode switch in v1 |
| Radio interface | One key line, like a straight key — the radio does its own transmit switching (break-in, semi break-in, or VOX); no PTT line |
| Location reference | One generic ref field — "my ref" and "their ref"; **format-only validation**, no bundled lists, no name lookup |
| Frequency | Manual band/frequency entry; no CAT |
| QSO commit | Explicit "Log QSO" action only; no auto-detection of end of QSO |
| Operating input | **One text field, keyboard first.** No tabbing and no second input field on the Operate screen — the RX correction editor is the one transient exception, entered by chord, never by traversal; call, RSTs and ref are parsed from the transcript — the RST typed with `KK7BBE 559` + `Ctrl+Enter` is the report sent, later RX lines carry the report received, and `N` counts as `9` (`5NN` is kept in the transcript, stored and exported as `599`) — and `Ctrl+Enter` both opens and logs the QSO. `Ctrl`+`Shift`+`Enter` files a line as a note (`NT`), parsed like RX for the ref and report but never sent |
| Transcript export | Sidecar file; ADIF stays clean and standard |
| Session audio | **V1, and the headline feature.** Narrowband takes (8 kHz mono Opus, 8–10 kbps — roughly 2 MB per half hour), captured with browser DSP disabled, chunked and indexed for seeking. Recording can be paused and resumed: each pause ends a take and each resume starts a new one, so a break costs nothing and no offset is rebased. QSO marks and every TX and RX line's first and last keystroke are stored as a take id plus offsets from that take's start, never as wall-clock deltas. `NT` lines are notes and carry no audio offset. RX corrections are appended revisions, never rewrites. Local-only: never synced; exportable per session and per QSO. A dictaphone for checking copy, never an audio decoder |
| Build audience | Open-source DIY project — BOM, schematic, KiCad board files, Gerbers, documented firmware |

---

## Goals and non-goals

### V1 goals

- Type freely, in one continuous transcript, with timestamps and direction.
- **Hear it back.** The session recorded in takes — one long take, or a new one each time the operator pauses for a break — with every TX and RX line seekable to its take and the moment it was typed or keyed, so bad copy can be filled in or fixed after the fact — the feature a new CW operator learns on, and the one this app can offer that a field-and-form logger cannot.
- Key text from the app through the Keyer to the radio, with the sent text echoed into the transcript.
- Capture paddle sending as text, character by character.
- Run a POTA or SOTA activation: CQ calls, ref-to-ref contacts (park-to-park, summit-to-summit), hunt replies, RST exchange, log and move to the next caller.
- Produce a clean ADIF 3.1.4 file uploadable to POTA or SOTA, plus a sidecar transcript that round-trips back into the app.
- Create an account and sync the log, so a lost phone or a wiped browser profile does not lose an activation, and a second device picks up where the first stopped.
- Work with no internet connection anywhere in the flow — including signed out, mid-sync, and with sync switched off.
- Be buildable by another ham either way: from a parts list and a Nano they already own, or from the published BOM, schematic, KiCad board files and Gerbers for the custom PCB.

### Explicit non-goals for v1

- Automatic CW decoding from received audio.
- CAT / rig control, or reading frequency from the radio.
- Contest operation, serial numbers, Cabrillo export.
- Field Day, contest, or general ragchew-specific macros.
- Sharing a logbook between accounts, team or club logs, invitations, live multi-device collaboration (devices converge on the next sync, not in real time).
- Web dashboard, leaderboards, or any server-side view of the log beyond a restore and an export.
- Social or passwordless sign-in, passkeys, MFA.
- Syncing anything to POTA or SOTA: the server stores the log, it never uploads it onward.
- Keyer support on iOS.
- Shortwave-listener or SWL logging modes.
- Assembled or sold hardware. Board files are published; builders order and assemble their own.
- Spotting of any kind, and any network call to POTA or SOTA — no self-spotting, no spot feeds, no SOTA API. The optional account sync is the only network traffic the app generates, and it only ever talks to the log's own server.

---

## System architecture

```
            ┌──────────────────────────────────────────┐
            │  Logger app (HTML/CSS/TS, offline)       │
            │                                          │
  keyboard→ │  Transcript engine ── QSO record model   │
  (typed)   │        │                    │            │
            │        │              Local store         │
            │        │           (IndexedDB, UUIDs)    │
            │   Macro engine              │            │
            │        │              Export: ADIF +     │
            │        │              transcript sidecar │
            └────────┼─────────────────────────────────┘
                     │  Serial abstraction
        ┌────────────┴────────────┐
        │                         │
   WebSerial (desktop Chromium)   Capacitor USB host (Android)
        │                         │
        └────────────┬────────────┘
                     │ USB virtual COM, 19200 8N1, binary frames
            ┌────────┴─────────┐
            │  N7TD Keyer      │
            │  328P or 3224    │
            │                  │
 paddle ────┤ dot/dash in      │── key line (opto) ──→ radio KEY
            │ morse codec      │── sidetone ──→ piezo buzzer
            └──────────────────┘
```

The sync service sits beside the app and outside every operating path. Local logging never waits for it:

```
  Logger app ──HTTPS, gzipped batches──►  Sync API (Node/TS + Better Auth)  ──►  Postgres
      ▲                                        │
      └──── pull: records newer than cursor ◄──┘        deployed by the maintainer, or self-hosted
```

A device with no account, no network, or a dead server is a complete logging app. The contract is in [`sync.md`](sync.md).

The serial abstraction is the important seam: the app's protocol layer never touches `navigator.serial` directly. Two adapters implement one interface (`open`, `write`, `onFrame`, `close`):

1. **WebSerialAdapter** — desktop Chromium only (Chrome, Edge, Opera). Chrome on Android also supports WebSerial, but it is not offered in v1.
2. **CapacitorUsbSerialAdapter** — Android shell, native USB host via a Capacitor/Cordova USB-serial plugin wrapping `usb-serial-for-android`.

`navigator.serial` is unavailable in Firefox and Safari and on iOS under every browser engine. That is the entire reason for the adapter layer, and the reason iOS is typing-only. What travels over the cable is specified in [`keyer_protocol_v2.md`](keyer_protocol_v2.md).

### Platform capability matrix

| Platform | Typing | Keyer (serial) | Local log | ADIF export | Account + sync | Session audio |
| --- | --- | --- | --- | --- | --- | --- |
| Desktop Chrome/Edge | Yes | Yes (WebSerial) | Yes | Yes | Yes | Yes |
| Desktop Firefox/Safari | Yes | No | Yes | Yes | Yes | Yes |
| Android (installed shell) | Yes | Yes (USB host, OTG cable) | Yes | Yes | Yes | Yes (foreground) |
| Android (browser) | Yes | Not in v1 | Yes | Yes | Yes | Yes (foreground) |
| iOS / iPadOS | Yes | No | Yes | Yes | Yes | Yes (foreground) |

Sync is a plain HTTPS client, so it is the one cross-platform feature that costs nothing per platform — including iOS, which never gets the Keyer. Session audio costs nothing per platform either: it is `getUserMedia` and `MediaRecorder` inside the same WebView, and the only real difference is that mobile recording is tied to the app being in the foreground.

---

## Milestones

**M0 — Nano build (hardware truth first)**
Nano on protoboard + paddle jack + opto + sidetone. Keys the radio, sidetone audible. This is the hardware's first *release*, not a testbed: the circuit, opto and pin contract it proves are shared with the PCB, and the build stays supported afterwards for anyone with a Nano in the drawer.

**M1 — Firmware core + HAL**
Iambic A/B, morse codec, frame protocol, `TXAPP`/`TXKEY` events, paddle preemption, with `core/` passing the host tests. Verified with a serial terminal and a dummy load; no app needed.

**M2 — Logger core**
Transcript engine, modes, QSO parsing, IndexedDB repository, macro sending over WebSerial. Verified by loopback: Keyer into a dummy load or sidetone only.

**M3 — Export**
ADIF 3.1.4 + transcript sidecar, round-trip import. Validated against an ADIF checker and against POTA's and SOTA's upload paths with a small test file.

**M4 — PCB build**
KiCad schematic and layout for the ATtiny3224 board, then bring-up on the Arduino build via megaTinyCore: fuses, UPDI, CH340C and USB-C, opto, sidetone, auto-reset jumper. Order five boards — the first spin will have errata. This adds the second supported build; it does not retire the first.

**M5 — Android shell**
Capacitor wrapper, USB host serial adapter, both runtime permission flows (USB and microphone), OTG cable test on a real phone.

**M6 — Accounts and sync**
Account creation, verification, sign-in and restore; the outbox and the push/pull loop; tombstones, clock skew, and the cellular switch; `docker compose` self-hosting and server-side export. Success criterion: the convergence test passes with random disconnects, and a QSO logged on a phone appears on a desktop with no export involved. The app must behave identically with no account. Design in [`sync.md`](sync.md).

**M7 — Session audio**
Recording in takes: Opus at 8 kHz mono and 8–10 kbps (~2 MB per half hour), captured through `MediaRecorder` with echo cancellation, noise suppression and AGC all switched off — the browser's speech DSP gates between elements and pumps on a keyed tone — and chunked every few seconds into IndexedDB behind a cumulative offset index. `Pause recording` ends the current take and `Resume` starts a new one with its own zero, so an operator can break for lunch or move to the next summit without stitching anything; an unexpected stop records why it ended. Every TX and RX line records an `audio` span — a take id plus first and last keystroke, or the first and last Keyer `TXAPP`/`TXKEY` event on a paddle or macro line; `NT` lines carry none — and a QSO carries a list of spans, so a break inside a contact produces two parts rather than a hole. Clicking a line seeks into its take and plays its span; a Log row action plays the whole QSO, chaining takes if the QSO straddled a break. RX lines gain a correction path for fixing mis-copied text, stored as an appended revision with the original retrievable. Audio never sits on the operating path: no keystroke, transcript write or QSO action waits on it, and the app is complete with recording switched off. Dictaphone, not decoder — the no-audio-decode rule stands. Success criterion: fix a real mis-copied callsign by listening to its line, and 30 minutes of session audio under 2.5 MB on the target phone. Both come from one real 30-minute take: its byte count is read back from IndexedDB and from the exported `.opus`, not estimated, because `audioBitsPerSecond` is only a hint and container overhead is real. A take that lands over sends the 8–10 kbps target down until it fits. Detail in [`logger.md`](logger.md) (model, storage) and [`loggerUI.md`](loggerUI.md) (playback and correction).

**M8 — Field test**
A real POTA or SOTA activation using only this app and keyer. Measure: contacts per minute vs. a normal logger, how often the operator had to look away from the transcript, and whether listening back caught a mis-copied call without breaking the run. Also: log the activation with no signal, then let it sync from the car.

**M9 — Bare-metal port (optional)**
Add `platform/avr` alongside the Arduino backends: same HAL, same `core/`, same host tests green. This is hardening, not a release gate — both supported builds ship on Arduino. Success criterion: protocol behaviour is byte-identical to the Arduino backend on the same board. If it is not, the abstraction leaked and the interface — not `core/` — gets fixed.

**M10 — Open-source release**
Schematic, BOM, KiCad files, Gerbers, enclosure notes, firmware, a build guide for each build, flashing and fuse instructions per build, protocol spec, sync server with a one-command deploy.

---

## Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Board resets on serial connect (DTR) — Rev A | App sees a silent port on every connect | `READY`/`ID` handshake with 2 s retry. A permanent property of the Nano build, not a bug to fix; Rev B has a jumper that disables auto-reset |
| CH340C driver support varies by OS | Users can't connect at all | It is the best-supported cheap bridge on Windows and Linux; macOS may need a driver. Document install links, and keep the optional UART header so a different dongle works without a respin |
| Bad fuse bits brick the chip | A builder's board won't boot | Chip is soldered, so this is rework: fuse values documented and scripted, UPDI header always fitted, spares in the kit |
| Rev B first spin has errata | Rework or a second order | 0 Ω jumpers on the opto drives, test points, spare GPIO broken out, five boards ordered |
| Internal oscillator tolerance vs UART — Rev B | Framing errors, dropped characters | 19200 leaves a wide margin; Rev A has a crystal and cannot show this. Verify Rev B over temperature; a crystal footprint can be added later with no firmware change |
| SMD kit is harder to build — Rev B | Fewer people finish it | Largely answered by Rev A existing as the no-SMD path. On the PCB: 1.27 mm pitch throughout except the USB-C connector; offer the three SMD parts pre-soldered; document soldering with photos |
| Framework idioms leak into `core/` | The port becomes a rewrite and the two builds diverge | The `native` target is the gate: `core/` must compile against g++ with no Arduino headers, checked in CI |
| Timer peripherals differ between the two MCUs | Same firmware behaves differently per build, or works on only one | Each platform owns its tone timer and time base, no framework `tone()` is called, and `core/` may not assume finer than 4 µs. See the timer table in [`keyerHW.md`](keyerHW.md) |
| 5 V rail droop on a weak USB port | AVR misbehaves, keying glitches | Direct VBUS with polyfuse; specify ≥4.5 V in the build guide; test on a bus-powered hub |
| Phone will not drive a hub, or supplies only 100 mA per port — Rev C | Keyer is invisible behind the hub, or the rail droops and the ATtiny resets | Rev C is optional and Rev B remains the fallback; test two or three target phones and a low-power keyboard before ordering the PCB |
| Sidetone timer conflicts after the port | Silent keyer or broken element timing | Timer allocation is part of the pin contract, and the tone pin is fixed at schematic time |
| Low-duty tone is spiky | Key clicks, RFI near the receiver | Volume floor at 10 % duty, series resistor stays, full duty is the default |
| Sidetone/ground loop noise | Annoying at best, RF at worst | Opto isolation on the key line, short leads, ferrite if needed |
| Paddle preemption mid-send feels wrong | Operator fights the keyer | Abort-and-hand-over is standard; make the abort visible (LED + `ABORT`) |
| Rig has no break-in or VOX | Key line closes but the transmitter never keys | Document the rig menu setting; the keyer behaves like a straight key, so any rig that works with a straight key works here |
| Android USB permission/OTG quirks per device | M5 slips | Test on at least two phones, one cheap one; keep desktop primary |
| iOS never gets keyer support | Phone field use is typing-only | Accepted; typing-only is a complete logging app |
| IndexedDB eviction / lost log | Lost activation | `persist()`, export nudge, sidecar is a backup by default |
| Transcript volume | UI jank on long sessions | Virtualize the transcript list; cap render window |
| Audio/log clock drift | Clicking a line plays the wrong second, and the error grows through a long session | Line offsets come from the recording's own sample count, anchored to `performance.now()` at every chunk flush, and are stored in milliseconds from audio start — never as an absolute timestamp |
| WebView recording dies when backgrounded or the screen sleeps | A four-hour activation loses its audio after the screen locks | Audio records in the foreground only, with a visible indicator and a take that ends with a recorded reason; the operator resumes into a new take and a notice line explains the gap. If field use demands more, the escape hatch is a foreground service in the Android shell, not a native rewrite |
| Audio bloat and eviction pressure | Recordings evict the log, or stall it, by sharing one quota | Audio lives in its own object store outside the synced record set, is flushed off the main thread in short chunks, never blocks a transcript write, and can be pruned per session |
| Editing an RX line breaks transcript immutability | A correction conflicts with append-only lines, or loses the copy the operator actually made | Corrections are appended revision records that supersede a line, with the original kept and retrievable, so `sync.md`'s rule that a transcript line's stored copy is never rewritten still holds |
| The mic does not hear the receiver | Audio exists but cannot deliver on the feature — muffled speaker-through-the-table copy is not enough to check a callsign | Device selection on desktop (line-in or stereo mix), documented phone placement, and verified on real hardware at M7 |
| Recording other operators' transmissions | Third-party audio, consent questions, and a shared-shack concern | Local-only, never synced, one-tap delete of a session's audio, and a notice line written into the transcript whenever recording starts |
| ADIF non-conformance | POTA or SOTA rejects the upload | Validate against the spec + real upload test in M3 |
| Format-only refs let a bad ref through | Upload rejected, or the log is wrong | Warning at entry, lint at export, never a block |
| Losing the log in a server-side bug | Account holders lose an activation and the trust the feature exists to earn | The server is never the only copy: local data survives every server action, deletes are tombstones, convergence tests run in CI, export and server-side export stay available |
| Sync merging a wrong edit | A wrong call or RST in the log | Last-write-wins is deterministic and the loser is logged in Diagnostics; transcript lines are immutable so the copy is never rewritten |
| Device clock skew | A newer edit looks older and loses | Server `Date` offset applied per device, ±2 min threshold; the residue is documented, not hidden |
| Account becomes the only copy | The operator stops exporting and trusts a hobby server | Export nudge stays, server-side export exists, and the UI never calls the account a backup |
| Email deliverability (verification, reset) | Users cannot verify or recover an account | Dedicated sending domain with SPF/DKIM/DMARC, Resend, and a documented manual-verification path for the maintainer |
| Privacy of transcripts on a server | Names, QTHs and notes stored where the operator cannot see | Plain notice at sign-up, a `Sync transcript text` switch, at-rest encryption by the provider, deletion and export on demand; no E2E in v1 is stated as a limitation |
| Running a service, not only an app | Uptime, backups, abuse, cost and support land on a single maintainer | Small API with one job, managed Postgres backups, per-user rate limits, a free tier that covers hobby volume, and a documented self-hosting path |
| Backend dependency creep | The offline app slowly turns into a client of the server | Signed-out behaviour is in the test suite, and no write path waits on the network |

---

## Proposals open for sign-off

These are additions made while filling out the plan. Cut anything that is scope creep.

1. **TX/RX as a line direction rather than a mode.** Keeps the three original modes as UI banners but removes a mode switch before every transmission.
2. **`Shift`+`Enter` sends the typed line, `Esc` stops or clears, `Ctrl`+`1`–`8` are macros, `Alt`+`1`–`5` are screens.** `Ctrl`+`Enter` open/log is settled; the rest still needs a field test on an iPhone-size Bluetooth keyboard, mainly whether `Ctrl`-digit is comfortable one-handed and whether typed TX (rather than only macros) earns its key.
3. **Session as a first-class object.** Lets CQ-mode chatter live somewhere without polluting ADIF, and makes exports per-activation.
4. **Duplicate-call warning within the current session.** Cheap (a lookup) and common in POTA/SOTA runs. Not in the original plan.
5. **Raw serial monitor screen.** Makes the loopback test and every future debugging session possible.
6. **Export nudge when a new session starts.** Protects against the browser eating the log.
7. **TX is posted grey and inked by the Keyer's own events.** The line appears whole when queued and each character goes black as the device reports it keyed, so the transcript shows what actually went out — a stopped send is visibly half-grey. Costs an id and a per-token sequence number on the wire; the protocol already carries both.
8. **Accounts and sync in v1, with the local log as the record.** One small self-hostable API over Postgres rather than a BaaS, a single `records` table with a `jsonb` payload and a `bigserial` pull cursor, last-write-wins with a `device_id` tie-break, tombstones for deletes, an outbox written in the same transaction as every local write, and sync status in the station strip rather than in the transcript. Detail in [`sync.md`](sync.md).

---

## Open decisions

| Decision | Why it is open | When it must be settled |
| --- | --- | --- |
| Hosting for the sync API | A small always-on Node service plus managed Postgres; the choice is cost and operational taste, and the app does not depend on it | M6 |
| End-to-end encryption of synced transcripts | Would protect notes from the server operator, but breaks password reset and server-side restore, which are two of the three reasons the account exists | post-v1, revisit with real users |
| `Sync transcript text` default | On gives full restore; off is safer and much smaller. Proposed default: on, with the switch prominent at sign-up | M6 |
| Android USB-serial plugin | Community plugins vary in quality and maintenance | M5 |
| Storage engine (IndexedDB vs SQLite/WASM) | IndexedDB recommended for v1; revisit at volume | M2, revisit post-v1 |
| Prosign set (`AR`, `SK`, `BT`, `KN`, `BK`, others) | Those five are specified in the protocol; `0x06–0x1F` stays reserved for more | M1 |
| Whether Keyer should also emit raw paddle element events | Would help future audio/timing analysis, adds protocol noise | M1 |
| Operator name/QTH entry | Useful for POTA/SOTA but adds typing during a run | M2 |
| Spotting | Cut from v1 by decision. If it returns: POTA is viable but its spot auth is unverified; SOTA denies API write access to new apps and requires an approved, non-AI-generated client | Post-v1 |
| ATtiny3224 vs 3226 / 3227 | Same family, toolchain, and 32 KB flash; 3226 and 3227 add pins only. Revisit only if the build runs short of spares or pins | M4 |
| Native USB (AVR32DU14) instead of the CH340C | Removes a part, a driver install, and the auto-reset jumper, and the 14-pin part's seven I/O do fit once USART0 becomes a debug tap — and avr-libc 2.3 links the part (2.3.2 built from source against avr-gcc 14.2), so the open question is the CDC stack, not pins or compilers. Pin map and stack options are in [`keyerFW.md`](keyerFW.md) | post-Rev B (Rev D) |
| Rev D USB identity | **pid.codes VID `0x1209`** with a PID requested once the firmware is released; CDC-ACM is a class driver on Linux, macOS and Windows 10+, so no INF and no CH340 driver. The WebSerial app never sees the ID — Chrome's picker is the discovery — so only the Android plugin must learn the new one | Rev D |
| UPDI programming route | A 3-pin header works with a $5 SerialUPDI adapter, but builders may prefer the onboard CH340C switched to UPDI with a jumper | M4 |
| Pre-soldered SMD option for kits | USB-C and CH340C are the only SMD parts, so this decides how beginner-friendly the kit is | M4 |
| Software phones routing | The switched jack decides mechanically. A GPIO plus a PNP switch would allow software selection and both-at-once, at the cost of a pin and three parts | post-v1 |
| Louder sidetone | The transistor adds drive, not level — 5 V sets the ceiling. A resonant cavity behind the disc, or a bridge-tied drive at the same supply, are the routes up | post-v1 |
| Keyer config persistence | **Not in EEPROM.** The app rewrites `SPD`/`MODE`/`SIDE`/`TONE`/`VOL` after every `READY`, so the Keyer is configured on each connect; a 100k-cycle NVM behind a settings slider is wear for state the app already owns | Decided — not in v1 |
| Whether to do the bare-metal port at all | Arduino now serves both builds. The port buys timer clarity and vendor independence, at the cost of a third backend to maintain | M9 |
| RX line correction model | Appended revisions keep the append-only rule in [`sync.md`](sync.md) and preserve what the operator originally copied — which is the point for a new operator — at the cost of a read path that resolves supersessions; in-place edits are simpler and rewrite synced records. Proposed: revisions | M7 |
| Audio bitrate and format | 8 kHz mono Opus at 8–10 kbps is the target — 10 kbps is what keeps 30 minutes under 2.5 MB once container overhead is added — but `audioBitsPerSecond` is only a hint in Chromium; the real floor has to be measured on the target phone | M7 |
| `Record session audio` default | On makes it the feature it is sold as; off is safer for third-party audio. The notice line in the transcript makes either defensible. Proposed: on | M7 |
| Recording while backgrounded or screen off | Foreground-only is accepted for v1; a foreground service in the Android shell lifts it later, at the cost of native code in the shell and a second recorder implementation to keep honest | post-v1 |
| Retention of non-QSO audio | Whole-session audio is cheap (about 14–18 MB for four hours), so pruning CQ and idle spans saves little but discards audio the operator may still want. Proposed: keep everything, delete per session | post-v1 |
