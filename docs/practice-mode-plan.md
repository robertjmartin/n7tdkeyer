# Practice mode — simulated POTA/SOTA activation

Status: plan for review. No code in this pass.
Branch: `practice-mode`, cut from `harden`.
Scope: `prototype/` only. The firmware, the Keyer protocol and the stored
schema of existing logs are untouched.

Contract: [`logger.md`](../logger.md) and [`loggerUI.md`](../loggerUI.md) still
define the app's behaviour; [`behavior-checklist.md`](behavior-checklist.md)
must stay green. [`app-structure.md`](app-structure.md) decides where each new
module goes and
[`../prototype/AGENTS.md`](../prototype/AGENTS.md) decides how it may look and
be driven from the keyboard.

---

## 1. Goal

Let an operator rehearse a park or summit activation without a radio: send a
CQ, have one or more virtual operators answer, work them, and see exactly what
they mis-copied.

The feature is a **receive-side simulation**. The app never keys anything on
its own: the operator's TX still goes through the Keyer exactly as it does
today, and its sidetone is the TX audio. Every virtual reply is keyed out of
the browser instead — that tone is the RX the operator copies, and no line is
written for it. The operator types what they heard, and that line is an
ordinary RX line in the ordinary log. So practice produces no parallel
transcript, no parallel QSO derivation and no parallel export path: a practice
QSO is a real QSO record built from what the operator actually copied.

### In scope

- A pool of generated virtual operators with call, state, grid, name, QTH,
  report, sending speed and tone pitch, each drawn from a range set on the
  Practice screen. Most are hunters with no park of their own; only about 5%
  are at a park or summit and send a ref.
- A CQ brings one caller, or a pileup of up to six.
- A partial call (`KJ?`, `KJ5?`, `?5ABC`, or `?` alone) re-selects callers:
  only operators whose call matches the pattern answer, everyone else stays
  silent. A match sends again even if it is already waiting, and `?` alone
  asks the whole band. The pileup setting is the room in the pileup, so a
  query wakes waiting callers first and fills only the slots left over.
- Three QSO formats: `minimal`, `standard`, `chatty`.
- Replies keyed out of browser audio at the operator's speed and pitch; the
  operator's typed copy is the only RX line in the log.
- Callers that are not answered within a patience window leave the pileup.
- Copy checking after the operator commits an RX line, with the mistakes shown
  per token.
- A run score and a summary when the run stops.

### Out of scope

- Simulating QRM, QSB, fading, noise or a pileup that talks over itself.
- Simulating the operator's own sending errors.
- Voice, RTTY or any mode other than CW.
- Any network call, any runtime dependency, any change to the Keyer firmware.

---

## 2. What the operator does

1. `Alt+6` opens **Practice**. Choose activity, my call, my ref, format,
   pileup size, pool size, operator speed range, pitch range and patience,
   then **Start**.
2. Start creates a normal session (marked `practice: true`) and switches to
   Operate. The practice strip appears under the QSO bar and reads
   `Practice · ready`.
3. The operator sends the CQ macro. The strip reads `Practice · calling`.
4. One to six operators answer, staggered by their own keying time. Each reply
   is keyed out of the browser at that operator's speed and pitch — that tone
   is the RX, and no line is written for it while it can still be copied. A
   pileup is heard as several calls in a row, each at its own pitch, and the
   strip reads `Practice · 3 waiting · 18s` — the shortest patience clock in
   the pileup.
5. The operator answers one with their call and report. The script advances:
   they send their report line (with their ref if they are at a park, otherwise
   their state code, and name/QTH in `chatty`), the operator sends `TU 73`, and
   they close. A TX that does not match the turn
   gets `AGN?` and the turn repeats.
6. The operator types what they copied and commits it with `Enter`. The strip
   shows `Copy 8/9 tokens` and the mistakes, a missed token on the same blue
   chip it gets in the transcript; the committed line is marked in place — a
   mis-copy struck in red with the right token after it on that blue chip, an
   invented token struck in amber, a missed token in brackets where it belonged. `Ctrl+Enter` commits the copy and logs the QSO in one go,
   and the check still lands on the logged line.
   A reply that is never copied before the next TX, note or log is written
   back as an RX line: its text is what was sent, and the transcript draws
   every token as missed (§3.7).
7. Logging the QSO returns the strip to `Practice · N waiting · Ns` for the
   callers still heard and unworked, and the next CQ starts the next contact.
8. **Stop** on the Practice screen ends the run and shows the summary: QSOs
   worked, lines copied, tokens wrong, callers lost.

The strip is the only new chrome on Operate, it exists only while a run is
active, and it carries no instructions — the controls live on the Practice
screen.

---

## 3. Design decisions

### 3.1 Virtual replies are heard, not written — until they are missed

The reply is keyed out of the browser at the operator's speed and pitch
(`platform/audio/practice-tone.js`). It is not appended while it can still be
copied: if it were, the operator could read the answer instead of copying it,
and `deriveQso` would fill the QSO from the simulator's text rather than from
what was actually copied.

So the expected text lives in the run (`pending.expected`), and while a reply
is live the only RX line is the one the operator types. The one exception is
a reply the operator never copies: when the next TX, an `NT` note or a log
closes the chance, the engine writes it back as an RX line with
`missed: true` (§3.7). That line keeps the sent text, carries
`src: 'practice'`, and is skipped by `deriveQso`, so the simulator's text
still cannot fill a QSO. Consequences, all of them wanted:

- `deriveQso` reads the operator's copy, so a mis-copied call is a mis-copied
  QSO — which is the exercise.
- `logQso` writes a normal QSO record; ADIF and the sidecar need no change.
- Corrections, review and the render pipeline work unchanged; a `revises` line
  replaces the copy and is re-checked.
- The transcript stays the single source of truth for the log, and the run
  holds only what has not been copied yet (plus the missed lines it had to
  write back).

Only a missed reply carries the `src: 'practice'` marker; a line the operator
copied is ordinary traffic. The checked line is marked in the transcript,
ephemerally (P2).

### 3.2 Practice state is ephemeral and owned by one module

The run (pool, waiting and gone callers, pending reply, script step, last
check, score, timers) is not part of the log and is not persisted. It lives in
`app/practice.js` as a registered slice, the same way `app/keyer-link.js` owns
the Keyer and `audio.js` owns audio:

```js
registerSlice('practice', practiceState);
```

The pure transitions live in `domain/practice/` and take and return plain
data, so they run in Node. `app/practice.js` is the only place with a timer, a
store subscription and a repaint, exactly like the Keyer link. No new action
module is needed: the engine writes no log lines at all, only `updateSettings`
and the existing session actions.

### 3.3 The engine is driven by the log, not by the composer

`app/practice.js` subscribes to the store once at boot and remembers the last
line id it has seen, plus the TX line it is waiting on. A new line in the run's
session, or a TX line finishing, is the only log input; the patience clock
(§3.13) is the one internal event:

| Input | Engine does |
| --- | --- |
| `tx` line finishes (`text === queued`, not aborted) | advance the script, schedule the operator's reply |
| `tx` line is `AGN?` while a reply is pending | replay that reply, do not advance |
| `tx` naming a caller that has gone | no reply, strip `no answer` |
| `rx` committed while a reply is pending | check it against `pending.expected`, record the result |
| `rx` with `revises` on a checked line | re-check it, replacing the earlier score |
| `notice` | ignore |

A TX line is queued with `queued` set and `text` empty; `keyer-link.js` fills
`text` token by token and sets `endedAt` on every token, so `endedAt` is not a
completion marker. The engine waits for `text === queued` (or `aborted`),
which is what `onSendDone` writes, so a reply never starts while the operator
is still sending.

This keeps `composer.js` and `transcript.js` free of practice code, and it
means a line committed from review mode is checked the same way as one typed
into the composer.

### 3.4 A run is bound to one session

The run records `sessionId`. If the active session changes, or the session is
deleted, the run stops and its timers are cancelled. A practice run can never
write into a real activation.

### 3.5 Partial calls are patterns, not prefixes

`domain/practice/match.js` treats a token as a pattern when it contains `?`,
and `?` means "any characters", anchored at both ends:

| Sent | Matches |
| --- | --- |
| `KJ?` | every call starting `KJ` |
| `KJ5?` | every call starting `KJ5` |
| `?5ABC` | every call ending `5ABC` |
| `?` | every caller |
| `KJ5ABC` | that call only |

Tokens that are prosigns, `DE`, `K`, `CQ`, `POTA`, `SOTA`, the operator's own
call or a ref are ignored. Several patterns in one transmission are OR-ed. A
pattern that matches nobody produces no reply at all; the strip says
`Practice · no answer` until the next send. A pattern that matches operators
who have not called yet makes them call, and a pattern that matches a caller
already in the pileup makes that caller send its call again with a fresh
patience clock instead of a second one — that is how a partly copied call is
finished. `?` alone is the same query with the whole band as the pattern.
A full call without `?` while callers are waiting is an answer, not a query.
A caller that has gone (§3.13) is skipped by every pattern. The pileup
setting caps the pileup: a query selects the waiting matches first, then only
as many new callers as there are free slots, and a caller who would arrive
into a full pileup is never keyed.

### 3.6 Three formats, one script shape

A format is a list of turns. Each turn says who sends, what the operator must
send to advance, and what the virtual operator sends back.

| Format | Their first line | Their report line | Their close |
| --- | --- | --- | --- |
| `minimal` | `KJ5ABC` | `559 559 K-1234 BK` | `TU` |
| `standard` | `KJ5ABC` | `GA UR 559 559 K-1234 BK` | `TU 73` |
| `chatty` | `KJ5ABC` | `GA UR 559 559 K-1234 NAME BOB QTH DENVER CO BK` | `TU 73 DE KJ5ABC` |

A hunter with no park sends its state in the same slot, so `minimal` becomes
`559 559 CO BK`, `standard` becomes `GA UR 559 559 CO BK` and `chatty` drops
the ref but keeps `QTH DENVER CO`.

The turns are the same in every format: the operator sends the CQ, they answer
with a call, the operator sends the call and report, they send their report
line, the operator sends `TU 73`, they close. `minimal` is the contest shape;
the request's example, `GA UR 559 GA BK`, is the `standard` middle turn.
`chatty` adds name and QTH, which the QSO bar already has fields for (`name`,
`qth`) but `deriveQso` does not fill yet — the plan fills them from a
`NAME`/`QTH` pair, a small addition to `domain/parse.js` with its own test.
Most callers are hunters, not activators: only about one in twenty sends a park
or summit ref, and everyone else sends their state code. So `deriveQso` fills
`theirState` from most report lines and `theirRefs` from the occasional
activating caller, without a second exchange.

If the operator's TX does not match the turn's expectation, the virtual
operator sends `AGN?` and the turn repeats. The same word, sent by the
operator while a reply is waiting to be copied, replays that reply — they can
ask for a repeat instead of guessing. That is the only "wrong TX" feedback;
the request only asks for RX mistakes.

### 3.7 The checker compares tokens, not strings

`domain/practice/check.js` aligns the expected line and the received line with
a longest-common-subsequence over tokens, then classifies each difference by
the role of the expected token:

| Kind | Meaning |
| --- | --- |
| `missing` | a token the operator did not copy |
| `wrong` | a token copied as something else (call, report, ref, name, QTH) |
| `extra` | a token the operator invented |
| `prosign` | a courtesy word or prosign (`BK`, `GA`, `TU`, `73`) dropped or added |

`accuracy` is matched tokens over expected tokens. The result is
`{ ok, accuracy, mistakes: [{ kind, role, expected, got }], marks }`, where
`marks` is the same list placed on the received tokens — `at` is the token
index, or where a missed token belonged — so `ui/components/copy-ink.js` can
draw them in place on the line. It is pure, so
`test/domain/practice.test.mjs` pins every kind.

The checker only runs on a line the operator commits. If a reply is heard and
the operator sends a TX, commits a note or logs the QSO without typing it,
`app/practice.js` inserts an RX line where the reply belonged: `text` is what
was sent, `missed: true` says none of it was copied, and the transcript draws
every token in the missed style. The line is `src: 'practice'` and is skipped
by `deriveQso`, so an uncopied report, ref, name or call can never fill a QSO;
it is history, not evidence. The flag is stored with the line, so it survives
a reload without the ephemeral check map.

### 3.8 Timing is computed in the domain, scheduled in the app

`domain/practice/timing.js` turns text and WPM into milliseconds from
`MORSE_CODES` (dit = 1200 / WPM, dah = 3 dits, 1 dit inside a character, 3
between characters, 7 between words). A reply is scheduled at
`keyingMs(reply, operator.wpm) + gap`, where `gap` is 300–800 ms drawn from the
run's seeded RNG. In a pileup each caller starts after the previous reply's
keying time plus its own gap, so the calls queue instead of overlapping. The
same keying span is handed to the tone player, which schedules the oscillators
on the audio clock, so the reply is heard at exactly the speed the delay was
computed from. `app/practice.js` owns the `setTimeout` that marks the reply as
heard and cancels every pending timer on stop, session change and `pagehide`.
No timer moves focus, so `test/lint/focus.test.mjs` stays satisfied.

### 3.9 Determinism

`domain/practice/random.js` is a seeded `mulberry32`. A run is reproducible
from `{ seed, format, pileup, poolSize, activity, myCall, speed, pitch }` plus
the operator's TX lines. The test asserts that replaying the same inputs
produces the same replies, which is what makes the engine testable without a
browser. Patience is wall-clock, so a replay can differ only in which callers
timed out; the seed still fixes the pool, the order and the scripts.

### 3.10 Practice sessions are marked

`session.practice = true` is a stored field: default in `domain/model.js`,
normalised to a boolean, and shown as a `Practice` badge in Sessions and Log.
ADIF export of a practice session adds `COMMENT: simulated (practice mode)` so
a simulated contact can never be mistaken for a real one in a submitted log.
Everything else about the export is unchanged. A practice session also never
records (§3.12).

### 3.11 Speed and pitch are ranges, and the reply is browser audio

Every virtual operator draws its own sending speed and tone pitch from two
ranges set on the Practice screen:

| Setting | Default | Bounds | Meaning |
| --- | --- | --- | --- |
| `speedMin` / `speedMax` | 15 / 25 WPM | 5–40 | the pool's keying speed |
| `pitchMin` / `pitchMax` | 500 / 800 Hz | 300–1000 | the pool's tone |

The draw happens during seeded pool generation, so the same seed and the same
ranges produce the same operators. A range is normalised so `min <= max`; a
single value (`15`/`15`) pins every operator to one speed or one pitch, which
is what a beginner wants before adding variation.

Speed drives two things: the reply delay (§3.8) and the keying schedule of the
simulated signal. Pitch is the tone the operator hears. The player
(`platform/audio/practice-tone.js`) keys the reply at the operator's `wpm` and
`pitch` with the same dit/dah arithmetic as `timing.js`, so what the operator
hears and what the strip reports agree. It schedules the oscillators on the
`AudioContext` clock rather than with `setTimeout`, so a pileup's staggered
calls stay evenly spaced. The context is created on **Start** (a user gesture,
so autoplay policy is satisfied) and resumed if it was suspended; **Stop**, a
session change and `pagehide` cancel the scheduled tones. If the browser has
no `AudioContext`, Start refuses with a toast — with no RX there is nothing to
practise. Gain follows `settings.volume`, so one control sets both the Keyer
sidetone and the simulated RX.

The operator's own TX is never synthesised: it is the Keyer's sidetone, as
today. The strip shows the last heard call with its speed and pitch
(`KJ5ABC · 22 WPM · 700 Hz`) so the operator can match a fist to a call.

### 3.12 Practice sessions do not record

A practice session is marked `practice: true` (§3.10), and `audioStart` refuses
it — one guard next to the existing `recordAudio` check in `audio.js`. No take
starts, no spans are written, and the session audio export has nothing to
offer. The Settings recording toggle is left alone; it simply has no effect
while a practice session is active, and the next real session records as
before.

This is what makes browser audio safe: the simulated RX can never be captured
into session audio, and the operator can leave the speakers on.

### 3.13 Unanswered callers time out

A caller that is heard and not answered leaves the pileup. Each operator has a
patience, drawn once during pool generation from `settings.practice.patienceSec`
± 20% (default 20 s, bounds 5–120), so a pileup does not vanish in one go.

The clock starts when the caller's reply finishes keying — the operator cannot
answer a call they have not heard — and stops the moment the operator's TX is
queued with that call in it. It does not run while the QSO is in progress: once
the operator answers, the caller is `activeCall` and the copy can take as long
as it takes.

When it expires, the caller is removed from `waiting` and marked `gone`. A gone
caller never answers again, not even to a pattern that matches it, and it is
not counted as worked. The strip shows the shortest remaining clock
(`Practice · 2 waiting · 8s`); a departure replaces it with `W6XYZ gone` until
the next event, and `Practice · quiet` when nothing is left. The next CQ draws
from the operators that have not called yet; the ones still waiting keep their
clocks and do not answer it again.

`AGN?` replays the last reply but does not extend patience. If the operator
answers a caller that has just gone, there is no reply and the strip reads
`no answer` — the same as a pattern that matches nobody.

The clock is a `setTimeout` in `app/practice.js`, cancelled on answer, stop,
session change and `pagehide`, like every other practice timer.

---

## 4. Data

### Virtual operator (domain, plain data)

```js
{
  call: 'KJ5ABC',
  ref: { type: 'POTA', ref: 'K-1234' },  // their park or summit; null for most
  state: 'CO',
  grid: 'DM79',
  name: 'BOB',
  qth: 'DENVER',
  rst: '559',
  wpm: 22,
  pitch: 700,
  patienceMs: 21000,
  worked: false
}
```

Calls are generated from real-looking prefixes and suffixes, never from the
operator's own call and never a duplicate inside a pool. About one operator in
twenty is at a park; their ref is drawn from a small table per activity
(`K-####` for POTA, `W7A/PE-###` for SOTA). Everyone else has `ref: null` and
identifies by state code in the report line.

### Practice run (app, ephemeral)

```js
{
  sessionId,
  seed,
  format: 'minimal' | 'standard' | 'chatty',
  pileup: 1,                 // 1–6
  speed: { min: 15, max: 25 },
  pitch: { min: 500, max: 800 },
  patience: 20,              // seconds, from settings.practice.patienceSec
  pool: [VirtualOperator],   // default 8
  waiting: [{ call, until }],// heard, not yet worked; until = ms clock
  gone: ['W6XYZ'],           // timed out, never answers again
  activeCall: null,
  pending: { call, expected, wpm, pitch, at } | null,  // heard, not yet copied
  step: 'cq' | 'call' | 'report' | 'close' | 'done',
  lastCheck: { lineId, expected, received, accuracy, mistakes } | null,
  score: { qsos: 0, lines: 0, errors: 0 },
  timers: []
}
```

### Settings (stored)

```js
settings.practice = {
  format: 'standard',
  pileup: 1,
  poolSize: 8,
  speedMin: 15, speedMax: 25,
  pitchMin: 500, pitchMax: 800,
  patienceSec: 20
}
```

Default and normaliser in `domain/model.js`; written through
`updateSettings`; read by the Practice screen and by `app/practice.js`.

---

## 5. Module map

| File | Layer | Responsibility |
| --- | --- | --- |
| `domain/practice/random.js` | domain | seeded RNG, `pick`, `int` |
| `domain/practice/operators.js` | domain | `generatePool`, call/ref/name tables |
| `domain/practice/match.js` | domain | `partialPatterns`, `matchesCall`, `selectCallers` |
| `domain/practice/script.js` | domain | `FORMATS`, `nextTurn`, `advance` |
| `domain/practice/check.js` | domain | `checkCopy` (LCS diff, roles, accuracy) |
| `domain/practice/timing.js` | domain | `keyingMs`, `replyDelayMs`, `patienceMs` |
| `app/practice.js` | app | the run slice, store subscription, reply scheduling, copy checking, repaint |
| `platform/audio/practice-tone.js` | platform | the simulated RX tone, scheduled on the audio clock from `timing.js` |
| `ui/components/practice-strip.js` | ui | the Operate strip and the mistake chips |
| `ui/screens/practice/bind.js` | ui | the Practice screen's controls |
| `index.html` | entry | the Practice screen section and tab |
| `app.js` | entry | screen registration and navigation |
| `ui/shell/keyboard.js` | ui | `Alt+6` |
| `ui/shell/render.js` | ui | the `practice` container |
| `ui/shell/bind.js` | ui | install the Practice bindings |
| `styles.css` | ui | strip, chips, checked-line mark |
| `domain/parse.js` | domain | `NAME`/`QTH` extraction for `chatty` |
| `domain/model.js` | domain | `settings.practice`, `session.practice` |
| `domain/export/adif.js` | domain | `COMMENT` for a practice session |

No module outside `domain/practice/` imports it except `app/practice.js`, the
Practice screen's bind file and `platform/audio/practice-tone.js` (which reads
`timing.js`; platform may import domain), so the layer rule in
`eslint.config.mjs` needs no new exemption.

---

## 6. Work items

Each item is done when its acceptance line is true and the named tests pass.

### P0 — Domain engine (no UI)

1. `random.js`, `operators.js`: generate a deterministic pool.
   **Accept:** same seed and options produce the same pool; no call equals
   `myCall`; no duplicate call; every state is a real state code; a ref, when
   there is one, passes `isValidRef`, and only a small minority of operators
   have one; every `wpm` and `pitch` lies inside the requested range, and
   `min > max` is normalised; every `patienceMs` is within ±20% of
   `patienceSec`.
2. `match.js`: pattern parsing and caller selection.
   **Accept:** the table in §3.5 is a test; `KJ?` never selects `W6ABC`.
3. `script.js`: the three formats and turn advancement.
   **Accept:** a scripted TX sequence walks `call → report → close` for each
   format; a wrong TX yields `AGN?` and does not advance.
4. `check.js`: the copy checker.
   **Accept:** one test per mistake kind, plus a perfect copy scoring 1.0 and
   an empty copy scoring 0 with every token `missing`.
5. `timing.js`: keying time, reply delay and patience.
   **Accept:** `PARIS` at 20 WPM is 3,000 ms ± 1; delay is never below the
   keying time; `patienceMs` stays within ±20% of the setting and never below
   5 s.
6. `parse.js`: `NAME`/`QTH` extraction.
   **Accept:** `chatty` lines fill `name` and `qth`; a state token is never
   read as a name.

### P1 — App slice and scheduling

7. `app/practice.js`: start/stop, the store subscription, reply scheduling,
   timer cancellation, `registerSlice('practice', …)`.
   **Accept:** with the simulated Keyer, a CQ schedules one reply per caller
   after the computed delay and writes no line; the operator's next committed
   RX line is checked against it; a caller's patience clock is cancelled when
   its call is queued in a TX; stopping cancels every pending reply and clock;
   changing session stops the run.
8. `settings.practice` and `session.practice` in `domain/model.js`.
   **Accept:** `normalizeDb` is idempotent and clamps `pileup` to 1–6,
   `poolSize` to 1–24, speed to 5–40, pitch to 300–1000 with `min <= max`,
   and `patienceSec` to 5–120;
   an old log loads with the defaults; `audioStart` refuses a practice session.

### P2 — Practice screen and strip

9. The Practice screen: activity, my call, my ref, format, pileup, pool size,
   speed range, pitch range, patience, Start/Stop, summary.
   **Accept:** fully keyboard operable; Start creates a marked session and
   lands on Operate with the composer focused; Start refuses when the browser
   has no audio; Stop returns to the summary.
10. `ui/components/practice-strip.js` and the `practice` container.
    **Accept:** the strip exists only during a run; it shows waiting count,
    the shortest patience clock, the active call and the last check; a commit
    repaints the strip and the transcript, not the whole screen.
11. The checked line is marked in the transcript.
    **Accept:** the mark is ephemeral (no stored field), survives a repaint,
    and clears when the next line is checked.
12. `platform/audio/practice-tone.js`: the simulated RX.
    **Accept:** a reply is keyed at the operator's `wpm` and `pitch` on the
    audio clock; a pileup's calls are evenly staggered; Stop, a session change
    and `pagehide` silence it; no line is written for the reply.

### P3 — Pileup and partial calls

13. Pileup selection on CQ and re-selection on a pattern.
    **Accept:** `pileup: 3` produces three staggered replies; `KJ?` makes
    only matching operators call, including ones that have not called yet and
    those already waiting (once, with patience restarted); `?` makes every
    caller answer; a pattern matching nobody produces no reply and the strip
    reads `no answer`.
14. Patience: a waiting caller leaves when its clock runs out.
    **Accept:** a caller not answered within its patience is removed from
    `waiting`, marked `gone`, and never answers a later pattern; a caller
    already waiting does not answer a second CQ; answering cancels the clock.

### P4 — Score, summary and export marking

15. Score and summary.
    **Accept:** the summary counts QSOs, lines, wrong tokens and callers lost;
    a corrected copy replaces its earlier score rather than adding to it.
16. Practice badge and ADIF `COMMENT`.
    **Accept:** the golden ADIF test gains a practice fixture; a real session's
    output is byte-identical to today.

### P5 — Docs

17. `docs/behavior-checklist.md`: a Practice section with one row per rule
    above and the test that covers it.
18. `docs/app-structure.md`: `domain/practice/`, `app/practice.js` and the
    `practice` container in the tables.
19. `prototype/README.md`: the module list and how to drive a run headlessly
    through `window.__logger`.

---

## 7. Test plan

| Path | Covers |
| --- | --- |
| `test/domain/practice.test.mjs` | pool determinism, speed/pitch ranges, patience bounds, matching table, script walk, every mistake kind, timing, replay |
| `test/domain/parse.test.mjs` | `NAME`/`QTH` extraction |
| `test/domain/state.test.mjs` | `settings.practice` and `session.practice` normalising |
| `test/domain/export.test.mjs` | practice `COMMENT`, real output unchanged |
| `test/ui/practice.spec.js` | start a run, send a CQ over the simulated Keyer, see the replies scheduled (asserted through `window.__logger`, not heard), commit a wrong copy, see the mistakes, log the QSO, let a caller time out, stop and read the summary; no take starts |
| `test/ui/render.spec.js` | a checked commit repaints only the strip and the transcript |
| `test/lint/focus.test.mjs` | unchanged: reply timers never move focus |

The UI spec drives the page the way the existing suites do: `openApp`, the
simulated port, `Shift+Enter` for TX and `Enter` for RX. No new harness.

---

## 8. Risks and open questions

1. **Practice QSOs in a real log.** Marked sessions and an ADIF `COMMENT` are
   the recommended default. The alternative — refusing to export a practice
   session — is stricter but blocks the one thing a trainee wants to check.
2. **Operator speed and pitch.** Both are ranges, so a run can mix a 15 WPM
   fist with a 25 WPM one, and a 500 Hz tone with an 800 Hz one. The
   alternative — one speed for the whole pool — is a range with `min === max`,
   so no separate control is needed. Browser audio is the only RX, so a muted
   tab or a browser that blocks audio leaves the operator with no signal; Start
   refuses when there is no `AudioContext`, and the strip keeps the last heard
   call with its speed and pitch so a silent run is at least visible. A second
   audio path is not part of this plan.
3. **No Keyer, no practice.** TX lines only exist once a send is queued, so a
   run needs the Keyer link (the simulated adapter is enough). A "type TX
   without keying" fallback is a follow-up, not part of this plan.
4. **Mistakes do not block logging.** A QSO logs with whatever was copied;
   the score records the errors. Blocking would fight the existing
   "parsed from the transcript, nothing to fill in" model.
5. **`chatty` needs `NAME`/`QTH`.** That is the only change to `parse.js`, and
   it is additive: no existing derivation changes.
6. **The reply is not in the transcript until it is missed.** A reply that is
   still waiting for a copy leaves no line, which is the point. Once a TX, a
   note or a log closes the chance, the reply is written back as a missed RX
   line (§3.7), but only then: while it can still be typed, the transcript
   carries just what was copied. The run's `pending`/`lastCheck` and the strip
   carry the live copy.
7. **Patience versus typing time.** The clock runs while the operator types
   the answer, so a caller can leave mid-keystroke; it is cancelled when the
   TX is queued, not when it is typed. The default is generous and the strip
   shows the shortest clock, so the deadline is visible rather than a surprise.
   A caller that leaves is not lost silently: the strip names it, and the
   summary counts it.
