# N7TD Keyer — serial protocol (v1)

**Deprecated — never published, never deployed.** The wire is the published protocol, version `0x01`, in [`keyer_protocol_v2.md`](keyer_protocol_v2.md); this file is kept only as the record of the line protocol it replaced.

App-side data model: [`logger.md`](logger.md). Firmware: [`keyerFW.md`](keyerFW.md). Circuit: [`keyerHW.md`](keyerHW.md).

---

## Physical layer

**19200 baud**, 8N1, UTF-8, `\n` terminated, over a USB virtual COM port — the Nano's bridge on Rev A, the onboard CH340C on Rev B. ASCII only in v1 for keyed text.

The low baud is deliberate: a 20-character line is several seconds of keying, so bandwidth is irrelevant, and 19200 leaves a wide margin for running on an internal oscillator.

---

## Framing

One command or event per line.

- `>` prefix — command from app to Keyer.
- `<` prefix — event from Keyer to app.
- Unknown commands reply `ERR UNKNOWN_CMD <text>`. Unknown keys are ignored, not fatal.
- Every command may be acknowledged; only `SEND`, `STOP`, `ID`, `PING`, and `CFG` are required to be.

Line length is capped by the Keyer's 128-byte receive buffer. Over-long lines are discarded with `ERR LINE_TOO_LONG`, so the app splits any longer macro rather than letting it be silently truncated.

---

## Commands (app → Keyer)

| Line | Meaning |
| --- | --- |
| `> ID?` | Identify; Keyer replies `< ID N7TD-KEYER <fw> <proto>` |
| `> SPD <wpm>` | Set speed, 5–50 |
| `> MODE <A\|B>` | Iambic mode |
| `> SEND <text>` | Key text. Supports A–Z, 0–9, `.,?/-()=+:_"'@`, space, and `<AR> <SK> <BT> <KN>`. One `SEND` is in flight at a time; the app queues and waits for `DONE` or `ABORT` |
| `> STOP` | Abort current send, clear buffer |
| `> SIDE <on\|off>` | Sidetone enable |
| `> MUTE <on\|off>` | Stop the paddle from keying. On, the contacts are still read and decoded, but a character is reported as `MUTEPADDLE` instead of `PADDLE` and the radio is never keyed — the app can say what was ignored. A host `SEND` is unaffected and a muted paddle never pre-empts one. Either edge drops the character in flight, so a contact held across it counts as a fresh press |
| `> TONE <hz>` | Sidetone pitch, 400–1000 |
| `> VOL <1-5>` | Sidetone volume, 1 = quietest. Five steps mapped to 10–50 % duty |
| `> CFG?` | Dump current config: `< CFG SPD <wpm> MODE <A\|B> SIDE <on\|off> TONE <hz> VOL <1-5> MUTE <on\|off>` |
| `> PING` | Keepalive; `< PONG` |

Errors: `NO_SPACE`, `LINE_TOO_LONG`, `UNKNOWN_CMD`, `BAD_ARG`.

---

## Events (Keyer → app)

| Line | Meaning |
| --- | --- |
| `< READY <fw>` | Boot complete |
| `< ID N7TD-KEYER <fw> <proto>` | Response to `ID?` |
| `< TX <seq> <token> <src>` | A token was keyed. `<token>` is one character, `SPACE` for a word gap, or a prosign name (`AR`, `SK`, `BT`, `KN`). `<seq>` is its 1-based position in the `SEND` in flight, or `0` for a paddle character. `src` = `APP`, `PADDLE`, or `MUTEPADDLE` (decoded while muted: nothing went out) |
| `< DONE` | Send buffer finished |
| `< ABORT <reason>` | Send interrupted (`PADDLE`, `STOP`, `ERR`) |
| `< SPD <wpm>` | Speed changed |
| `< ERR <code> <msg>` | `NO_SPACE`, `LINE_TOO_LONG`, `UNKNOWN_CMD`, `BAD_ARG` |
| `< PONG` | Keepalive reply |

---

## Example exchange

```
< READY 0.1.0
> ID?
< ID N7TD-KEYER 0.1.0 1
> SPD 25
> SEND CQ POTA DE N7TD K
< TX 1 C APP
< TX 2 Q APP
< TX 3 SPACE APP
...
< TX 17 K APP
< DONE
```

Paddle sending while idle produces standalone `TX 0 K PADDLE`-style events with no preceding `SEND`, which is how the app learns about paddle-originated text. While muted the same presses arrive as `TX 0 K MUTEPADDLE`: decoded, never keyed, and not transcript text.

---

## Send progress

The app writes the whole `SEND` text into the transcript the moment it queues it, drawn grey, and each `TX` event inks one more token black. That is how the screen says *this went out* instead of *this was typed and handed over*.

- **A token is what the operator sees.** One character, `SPACE`, or one prosign — the same unit the transcript renders, so `<AR>` inks as a block and a word gap inks as one step.
- **`seq` is counted from the start of the current `SEND`**, so a lost or out-of-order event moves one token instead of silently shifting everything after it.
- **One `SEND` in flight.** The app waits for `DONE` or `ABORT` before it queues the next, which is why `seq` needs no send id to be unique. Paddle characters interleave with `seq 0` and never advance the count.
- **`ABORT` freezes the line.** Whatever had no `TX` event stays grey — stopped, paddle-pre-empted, or port pulled. The line's stored text is the confirmed prefix, so the record and the sidecar carry what actually went out.
- **A macro over the 128-byte line limit is split**, and each split `SEND` starts its own `seq` and its own transcript line. Two lines that read continuously are the honest rendering of two commands.
- **No event, no claim.** Silence leaves the text grey; the app never assumes a character was sent because it was queued.

---

## Design notes

- **Character-level, not element-level.** The Keyer already decodes paddle elements into characters to send them correctly, so reporting characters gives the transcript what it actually needs and keeps line rates trivial (20 lines/s at 40 WPM worst case).
- **The sequence number is the only addition this costs.** One integer per event, and the app can place the ink cursor by position rather than by counting arrivals — a lost event then costs one token, not the rest of the line.
- **No timestamps in the protocol.** The app stamps on arrival; USB latency is a few milliseconds and irrelevant to a log.
- **`src` matters** because paddle input can interleave with app sends; the app must not attribute a hand-sent character to its own buffer.
- **The app owns `MUTE`.** The logger mutes while the operator has text in an editor, or when they mute the paddle by hand from the top row — typing is clearly not hand sending, and a bumped paddle must not key mid-word. The Keyer holds the state, reports it in `CFG?`, and keeps reporting the presses it swallowed, so the mute hides nothing from the operator. It does not decide when to mute.
- **Idempotent re-sync**: after any error the app sends `STOP` then `CFG?` and continues. No session teardown.
- **Reset on port open must be harmless.** Opening the port resets the Nano on Rev A; the app tolerates ~2 s of boot silence and retries `ID?`. Rev B can disable auto-reset entirely with a jumper, and has no bootloader, so there is no timing game either way.
