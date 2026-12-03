# N7TD Keyer — serial protocol

This is the first published version of the protocol, so `READY` and `ID` report
version `0x01`. The line protocol in [`keyer_protocol.md`](keyer_protocol.md) was
never published or deployed and is deprecated; it is kept only as a record. The
`_v2` in this file's name marks the second revision of the document, not a
second wire version.

It keeps the line protocol's model of *when* things happen — text is queued,
keyed a token at a time, and reported as it goes — and changes *how they are
encoded*: one byte per opcode, one byte per argument, one byte per token. Three
behaviours are new rather than re-encoded: sends carry an id and queue instead
of one being in flight, `FSPD` adds Farnsworth spacing, and `PADDLE_PREEMPT`
can be turned off.

App-side data model: [`logger.md`](logger.md). Firmware: [`keyerFW.md`](keyerFW.md).
Circuit: [`keyerHW.md`](keyerHW.md).

---

## Why binary

The line protocol spends variable-width decimal text on every field:

| line protocol | bytes | frame | bytes |
| --- | --- | --- | --- |
| `<TX 17 K APP` | 12 | `7E 90 04 00 11 4B 00 xx` | 8 |
| `<CFG SPD 25 MODE B SIDE on TONE 600 VOL 3 MUTE off` | 50 | `7E 83 06 19 01 05 3C 03 FF xx` | 10 |
| seq `17` | 2 | seq `0x11` | 1 |
| `<AR>` in a `SEND` | 4 | `0x01` | 1 |
| `< DONE` | 6 | `rem 0` on the last `TXAPP` | 0 |

The savings are irrelevant at 19200 baud — this is not a bandwidth argument. The
point is that a one-byte token and a one-byte sequence number need no parse:
the receiver reads a fixed offset, and there is no "is that digit the tens place
or the start of the next field" to get wrong. The firmware's line parser, its
`strtol` calls, and its case-insensitive keyword matching all disappear; what
replaces them is a byte switch.

The operator's characters are still characters, one byte each. What changes is
that a prosign, which was never a character, stops being spelled and becomes the
byte it always was.

---

## Physical layer

Unchanged: **19200 baud**, 8N1, over the USB virtual COM port. The port is now
8-bit clean rather than ASCII-only; the baud is still chosen for oscillator
margin, not throughput.

---

## Framing

```
 0x7E   OP     LEN    PAYLOAD (LEN bytes)   CRC8
 start  opcode length 0…120 bytes           checksum
```

- **`0x7E` start marker.** Every frame begins with it and nothing else does; it
  is the frame's only delimiter. `LEN` says where the payload ends, so there is
  no terminator and no byte stuffing.
- **`LEN` ≤ 120.** 124 bytes on the wire at most, which is exactly the Keyer's
  124-byte frame buffer. `0` is legal for opcodes that take no argument.
- **`CRC8` is mandatory.** Every frame carries one: CRC-8/ATM (poly `0x07`,
  init `0x00`, no reflection, no final XOR) over `OP`, `LEN` and the payload,
  not over the start marker. There is no checksum-off mode — a frame whose CRC
  does not match is discarded.
  ```c
  uint8_t crc8(const uint8_t *p, uint8_t n) {
    uint8_t c = 0;
    while (n--) {
      c ^= *p++;
      for (uint8_t i = 0; i < 8; i++)
        c = (c & 0x80) ? (uint8_t)((c << 1) ^ 0x07) : (uint8_t)(c << 1);
    }
    return c;
  }
  ```
- **Fixed lengths are checked.** Each opcode declares its payload length; a
  frame whose `LEN` disagrees with its opcode is `BAD_LENGTH` and is dropped
  even with a good CRC.

### Where the start marker goes

It is the first byte on the wire, in front of `OP`, once per frame:

```
 7E | 02 | 00 | 2A            7E | 81 | 02 | 01 | 01 | E3
 ^                             ^
 marker of ID                  marker of the ID reply, one byte after the CRC above
```

It is not part of `OP`, it is not counted by `LEN`, and it is not covered by the
CRC. A frame is therefore marker, `OP`, `LEN`, `LEN` payload bytes, `CRC8` —
`LEN + 4` bytes on the wire, 124 at worst.

Frames need no gap between them: the marker of the next frame is also the
separator of the previous one. A marker that arrives while the receiver is
already hunting is just another marker, so an idle line that wanders into `7E`,
or a `7E 7E` pair, costs nothing.

The marker is **not** reserved inside a payload: any CRC byte may be `7E`, and
so may a payload byte in a frame that is already corrupt. That is safe because
the receiver only looks for a marker while hunting: once it has read `OP` and
`LEN` it counts bytes without inspecting them, so a payload `7E` is just another
payload byte.

**Why have it at all?** Without a marker the receiver must assume the first
byte it sees is an opcode, and that assumption is false after boot, after a line
glitch, and after any frame whose `LEN` was corrupted — and nothing in a
`LEN`-led frame says where the alignment went wrong. The marker answers exactly
one question, "may a frame start here?", so the receiver can throw bytes away at
boot and after every error and still be aligned the moment it sees one. It is
not there to delimit the payload; `LEN` does that. It is there to restore
alignment.

That is the trade taken here: **`0x7E` with no stuffing**. A marker inside a
payload only matters once the stream is already corrupt, and the CRC bounds what
that costs. HDLC-style escaping (`0x7E` becomes `0x7D 0x5E`) would make the
marker unambiguous even in a corrupt stream, but it puts escaping in every
sender and receiver and buys a harder guarantee, not a cheaper one — no byte is
free of payload collisions without it.

### Receiving and resync

The receiver is a five-state machine: hunt for `0x7E`, read `OP`, read `LEN`,
read `LEN` bytes, read `CRC8`. A frame is only dispatched after the CRC
matches. Everything before the first marker is discarded, which is how boot and
reconnect alignment solve themselves.

On a bad CRC, or a `LEN` over 120, the frame is discarded **silently** — the
bytes that would name the opcode cannot be trusted, so there is nothing to
answer — and the machine returns to hunting for `0x7E`, resuming at the next
unread byte. An unknown opcode is different: the frame is well formed, so it is
answered `ERR UNKNOWN_OP` and otherwise ignored. A corrupted `LEN` can swallow
the following frame's bytes, so recovery is "next frame, not this one"; the app
does not retry `SEND` automatically (the line simply stays grey), and only
retries the commands that are idempotent (`ID`, `CFG_GET`, the settings).

Because a payload can hold `0x7E` itself, a resync may land on one rather than on
a real boundary. The frame that follows is then junk, which the CRC rejects, and
the hunt continues — a false start that happens to pass the CRC has the same
odds as any other one-in-256 corruption and is corrected by the next marker. So
the cost of a corrupted frame is the frames already lost, never a frame that is
believed but wrong.

The receiver counts consecutive frames it had to discard. Discards are already
silent; after three in a row it stops answering even the frames it can read, so
an unrecognised opcode draws no `UNKNOWN_OP` until a frame passes the CRC and is
executed, which clears the count. A stream of garbage must not turn into a
stream of error replies, and a command that cannot be trusted must not key
anything.

---

## Tokens

A token is one character, one word gap, or one prosign, and it is one byte in
both directions: the same table encodes a `SEND` payload and decodes a `TXAPP`,
`TXKEY` or `TXMUTED` event.

| Byte | Token |
| --- | --- |
| `0x00` | word gap (`SPACE`) |
| `0x01` | `<AR>` |
| `0x02` | `<SK>` |
| `0x03` | `<BT>` |
| `0x04` | `<KN>` |
| `0x05` | `<BK>` |
| `0x06–0x1F` | reserved for further prosigns |
| `0x20` | invalid — a space is `0x00` |
| `0x21–0x7E` | that literal ASCII character |
| `0x7F–0xFF` | invalid |

The split is ASCII's own: `0x00–0x1F` are the control codes, so they hold the
symbols, and every printable code but `0x20` stays a character. That is why the
symbols sit in the control band rather than at `0x80` and up — the high half of
the table reads as an extended character set and buys nothing here, since far
fewer than 31 prosigns exist. It also keeps every payload byte 7-bit ASCII (only
the CRC can set the high bit), so a hex dump of a `SEND` still reads as the text
it is.
`<BK>` is not an official prosign; it is here because operators ask for it, and
in this encoding it costs one byte.

Because a prosign is a symbol and not spelling, `<AR>` is `0x01` on the wire and
never the four bytes `<AR>`. Nothing printable is syntax any more: a `<` is an
ordinary character byte like any other, which the Keyer carries in a payload and
then refuses for want of a pattern. That is still an improvement on v1, where
`<` opened a prosign and swallowed whatever followed it.

---

## Opcodes

Reserved ranges are not to be reused: `0x00` is invalid, `0x04–0x0F`,
`0x1C–0x1F`, `0x22–0x2F`, `0x30–0x7F`, `0x85–0x8F`, `0x94–0x9F` and
`0xA1–0xFF` are future expansion, and a firmware that does not know an opcode
replies `UNKNOWN_OP` and otherwise ignores it.

### Commands (app → Keyer)

| Code | Name | Payload | Meaning |
| --- | --- | --- | --- |
| `0x01` | `PING` | — | Keepalive |
| `0x02` | `ID` | — | Identify |
| `0x03` | `CFG_GET` | — | Dump config |
| `0x10` | `SPD` | `u8` wpm 1–255 | Set speed |
| `0x11` | `MODE_A` | — | Iambic mode A |
| `0x12` | `MODE_B` | — | Iambic mode B |
| `0x13` | `SIDE_ON` | — | Sidetone on |
| `0x14` | `SIDE_OFF` | — | Sidetone off |
| `0x15` | `MUTE_ON` | — | Paddle mute on |
| `0x16` | `MUTE_OFF` | — | Paddle mute off |
| `0x17` | `TONE` | `u8` Hz/10, 40–100 | Sidetone pitch |
| `0x18` | `VOL` | `u8` 1–5 | Sidetone volume |
| `0x19` | `PADDLE_PREEMPT_ON` | — | Paddle pre-empts a send |
| `0x1A` | `PADDLE_PREEMPT_OFF` | — | Paddle inert while sending |
| `0x1B` | `FSPD` | `u8` wpm 1–255, `FF` = off | Farnsworth speed |
| `0x20` | `SEND` | `u8` id, tokens | Queue text under an id |
| `0x21` | `STOP` | — | Abort every send, empty the queue |

On/off is never an argument. Each edge of a two-state setting is its own
opcode, so the `MODE_A`/`MODE_B`, `SIDE_ON`/`SIDE_OFF`, `MUTE_ON`/`MUTE_OFF` and
`PADDLE_PREEMPT_ON`/`PADDLE_PREEMPT_OFF` pairs cost three bytes on the wire and
cannot be half-applied: there is no value for a corrupted byte to land on and no
"which state did they mean" to get backwards. The settings with a range carry a
value, one byte each: `SPD` in whole wpm, `FSPD` likewise, `VOL` in steps 1–5,
`TONE` in tens of hertz (600 Hz is `3C`). `SPD` and `FSPD` take the whole byte:
`0` is the only value refused in either, because it is not a speed, and no upper
limit is declared because every value above the useful range still has a meaning
the Keyer can execute — `SPD` just keys faster, and `FSPD` above `SPD` means no
stretching at all. `FF` is what the app writes for "Farnsworth off", which needs
no special case to work. `VOL` and `TONE` keep declared ranges because those are
hardware limits rather than taste: 1–5 steps the duty cycle, and 400–1000 Hz is
what the sidetone is specified for even though the byte reaches 2550 Hz. A value
outside a declared range is `BAD_ARG` and changes nothing.

#### `PADDLE_PREEMPT`

On by default, and the default is what the line protocol does: a paddle press during a send
aborts it, finishing the mark already on the air. Cleared, the paddles are
**inert while a send is in progress**: a contact does nothing — no pre-empt, no
`TXKEY`, no `TXMUTED`, no element memory carried across the send, and a paddle
already held when the send starts produces nothing until it ends. The paddle is
untouched while the Keyer is idle, so hand sending between macros works as
before, and `STOP` is then the only way to end a send early, emptying the queue
as it always does.

Turning pre-empt off is for the operator with something to lose. A sleeve
brushing the paddle mid-macro aborts the rest of a call and hands the
transmitter to a contact that was never meant to key; with pre-empt off that
brush costs nothing. The cost is real and belongs in the app's UI rather than the
wire: with pre-empt off a paddle cannot rescue a mistyped macro, so stopping a
send is a deliberate act and the stop control has to be reachable without
looking.

Mute and pre-empt answer different questions. Mute says the paddle is never
keyed, in either direction of traffic, and a swallowed press still comes back as
`TXMUTED`. Pre-empt off says the paddle is not consulted at all while a send is
on the air, so there is nothing to report — including a muted press. Unmuted with
pre-empt on is v1.

#### `FSPD`

Farnsworth speed: `01–FF` in whole wpm, with `FF` — the default — meaning off.
`0` is the only value refused, since it is the one byte that is not a speed, and
`FF` needs no special case to be off: it is never below a legal `SPD`, so it
falls in the "not slower than the characters" case that already means no
stretching — at `SPD 255` the two coincide, and no stretching is what you would
get either way. Set lower than `SPD`, characters keep their `SPD` elements while
the gaps *between* them stretch, so the code goes out at the character speed the
operator can key and the text arrives at the slower rate a learner can copy.

The arithmetic, from the `SPD` unit `T = 1200 / SPD` ms and the gap unit
`G = 1200 / FSPD` ms:

| Interval | Standard | Farnsworth |
| --- | --- | --- |
| Mark, intra-character space | `T` | `T` — unchanged |
| Between characters | `3 T` | `3 G` |
| Between words | `7 T` | `7 G` |

So the slower unit replaces the *gap* unit and nothing else, and the 3 : 7 ratio
holds — which is what the app's word-gap rule and the ear both expect. `FSPD` at
or above `SPD` leaves the gaps at `3 T` and `7 T`: the value is accepted rather
than refused, because "no slower than the characters" has one obvious meaning and
an error would only make the app clamp the same arithmetic twice. Everything from
`SPD` upwards is that case, `FF` included — which is how off costs the timing
code nothing, and why the app writes `FF` for it rather than some value just
above `SPD`: a config dump then reads as off, not as a speed someone chose by
accident.

Farnsworth is playback only. A paddle character uses the `SPD` element timing and
the operator's own spacing — the gaps are the human's — so the paddle word-gap
window of 400 ms–2 s is unaffected, and a paddle send is never stretched.
Changing either speed re-derives both units, so lowering `SPD` past `FSPD`
simply ends the stretching.

`FSPD` answers with `CFG` rather than an event of its own: the keying timing
changed, which the app should acknowledge, and the full config is what it can act
on.

#### `SEND` payload

`u8 id`, then `LEN - 1` token bytes from the table in [Tokens](#tokens), no
terminator, no NUL. The app uppercases first, so lowercase never reaches the
wire. Every token byte must be `0x00–0x05` or `0x21–0x7E`; an undefined
prosign, a space sent as `0x20`, `0x7F`, or anything above it is `BAD_ARG` and
the whole `SEND` is refused — a half-keyed line is worse than a refused one. A
printable the firmware has no pattern for is refused the same way; the pattern
table is v1's `A–Z 0–9 .,?/-()=+:_"'@`, and `<`, `>` and `~` are among the
printables that have none.

`id` is the app's handle on the send, `0x00–0xFF`. The app takes the next id it
is not already using — usually a counter that wraps — so no send is given an id
that is still queued or on the air. A `SEND` whose id is in use is `ID_IN_USE`
and is refused; the app renumbers and retries once.

Sends **queue**. The Keyer holds them in one buffer of 512 fixed bytes, keys
them in submission order one at a time, and charges each send its token count
plus a byte or two of bookkeeping. A queued send starts three gap units after
the previous send's last element — the letter gap, in the Farnsworth gap unit
when `FSPD` is set — so two presses queued back to back do not run together.
Capacity is therefore in **bytes, not sends**: 512 bytes holds four full-length
sends, or around twenty-five short ones, and short ones are the shape real
traffic takes — Enter pressed early, then the rest of the line typed on top of
it, every press its own send. A `SEND` that does not
fit is `NO_SPACE`, and the app waits for a completion before trying again. An id
is free again the moment its send is finished — the `TXAPP` with `rem 0`, or an
`ABORT` — so the next send may reuse it.

That also means the app should not size its id allocation from the number of
sends it might queue: a wrapping counter is enough, and `ID_IN_USE` is the one
case that makes it pick again. 512 bytes of queue makes 256 tiny sends
possible in principle, but the queue drains a token every 600 ms or so at 20
WPM, far faster than a human presses Enter, so reaching the id wall means the
app stopped handling completions, not that it queued too much.

Tokens are one byte each, so `LEN - 1` is the token count: `<AR> <AR> K` is
five tokens, where v1 spelled the same send in eleven bytes. `LEN` is capped at
120, so a send is at most 119 tokens, and that cap is why `seq` and `rem` fit a
byte. A macro longer than one send is split before it reaches the wire.

Every accepted `SEND` ends exactly once: with the `TXAPP` carrying `rem 0` and
its id, or with an `ABORT` carrying its id. An empty `SEND` — id and no tokens —
is `BAD_ARG`, since nothing would key and no completion could be reported.

### Events (Keyer → app)

| Code | Name | Payload | Meaning |
| --- | --- | --- | --- |
| `0x80` | `READY` | `u8` version | Boot complete |
| `0x81` | `ID` | `u8` version, `u8` fw | Reply to `ID` |
| `0x82` | `PONG` | — | Reply to `PING` |
| `0x83` | `CFG` | `u8` wpm, `u8` mode, `u8` flags, `u8` tone/10, `u8` vol, `u8` fspd | Current config; `flags` bit 0 sidetone, bit 1 mute, bit 2 pre-empt; `fspd` `FF` = off |
| `0x84` | `SPD` | `u8` wpm | Speed changed |
| `0x90` | `TXAPP` | `u8` id, `u8` seq, `u8` token, `u8` rem | A token keyed for send `id` |
| `0x91` | `TXKEY` | `u8` token | A paddle character, keyed |
| `0x92` | `TXMUTED` | `u8` token | A paddle character decoded while muted, never keyed |
| `0x93` | `ABORT` | `u8` id, `u8` reason | Send `id` ended early |
| `0xA0` | `ERR` | `u8` code, `u8` detail | Command refused |

- **`READY`** carries one version byte, `1` for this version. **`ID`** carries
  that byte and then the firmware build number. The protocol byte is what the
  app refuses on: a build it cannot speak is disconnected, not guessed at. The
  build number is what an operator reports — the device name is gone from the
  wire, because it is fixed hardware and the app never used it, but "which
  firmware is this?" has to be answerable without a UPDI adapter. `fw` is a
  build counter, `1` for the first published build, not a semantic version
  string; it needs only a byte because it has to be unique per release, nothing
  more. The line protocol it replaced was never released, so it has no number on
  the wire and `1` is the first version an app can ever see.
- **`CFG` flags**: bit 0 sidetone, bit 1 mute, bit 2 `PADDLE_PREEMPT` (set by
  default), bits 3–7 zero. Mode is its own byte rather than a bit so it reads
  the same as the mode opcodes: `0` = A, `1` = B. Tone is in tens of hertz like
  `TONE`, so the app multiplies by 10 and nothing on the wire has a byte order.
  `fspd` is the Farnsworth speed in whole wpm, `FF` for off, and it is the last
  byte so every field before it keeps its offset. The Keyer holds the config in
  RAM only: `begin()` starts from the defaults and the app writes its saved
  settings after every `READY`/`ID`, so a Keyer is configured by the logger on
  each connect and `CFG_GET` is a read-back of what it actually holds. Nothing
  is written to EEPROM — there is no 100k-cycle NVM behind a settings slider,
  and no stored copy on the device that can drift from the app's own settings.
- **`TXAPP`** is four bytes, fixed: `id`, `seq`, `token`, and `rem`, the number
  of tokens still to be keyed after this one in that send. `rem 0` is the last
  token, so a send is over when a frame with its `id` says nothing follows —
  there is no separate `DONE`. `seq` and `rem` are positions inside one send, so
  several sends can be outstanding without the app losing track of which line a
  token belongs to.
- **`SPD`** acknowledges an `SPD` command and carries the speed the Keyer now
  holds, so the app reads the setting back from the device rather than trusting
  what it wrote.
- **`TXKEY` / `TXMUTED`** carry the token and nothing else. Paddle text has no
  position in a `SEND`, so there is no `seq` to send, and the two opcodes are
  what v1's `src` byte used to say.
- **`ABORT`** names the send it ends and the reason: `0` paddle pre-empted, `1`
  stop, `2` error. Reason `0` cannot occur while `PADDLE_PREEMPT` is cleared:
  then `STOP` is the only early exit, and reason `1` is the only one a stopped
  send can carry. Stopping or a paddle pre-empt empties the queue, so it emits
  one `ABORT` per queued send in queue order, the one on the air first. Reason
  `2` covers a single send: the one whose tokens could not be keyed.
- **`ERR` code**: `0x01` `NO_SPACE`, `0x03` `UNKNOWN_OP`, `0x04` `BAD_ARG`,
  `0x06` `BAD_LENGTH`, `0x07` `ID_IN_USE`. Two numbers are retired rather than
  reassigned, so that nothing after them moves: `0x02` `TOO_LONG`, because `LEN`
  caps a payload at 120 bytes and a longer frame is discarded before there is
  anything to answer, and `0x05`, because a frame whose CRC cannot be trusted is
  discarded the same way. `detail` is the opcode being refused, which is always
  trustworthy here — a frame that gets an answer at all passed the CRC. No send
  id is carried: commands are answered one at a time, so the app already knows
  which `SEND` a `NO_SPACE` or `ID_IN_USE` belongs to.

#### Token codes

The `token` byte is the table in [Tokens](#tokens) — the same byte the `SEND`
payload carried, so the app compares what went out with what it asked for
without a translation step. An invalid token byte drops the event.

`seq` is the token's 1-based position in send `id` and `rem` is how many tokens
follow it in that send, so together they state its length: `seq + rem` is its
token count. Both fit a byte because a `SEND` carries at most 119 tokens. An
event with `seq` or `rem` above 120 is dropped, and so is one whose `id` the app
is not tracking.

`rem` also makes a gap visible. If an event arrives with a `rem` lower than the
one before it for the same `id` by more than one, the missing tokens were
dropped, and the app leaves exactly those grey rather than shifting the ink
after them.

---

## Example exchange

Checksums below are computed with the CRC above, so they can be pasted into a
loopback test.

```
Keyer → app   7E 80 01 01 19               READY, protocol 1
app → Keyer   7E 02 00 2A                  ID
Keyer → app   7E 81 02 01 01 E3            ID protocol 1, firmware build 1
app → Keyer   7E 10 01 19 F8               SPD 25
Keyer → app   7E 84 01 19 FA               SPD 25
app → Keyer   7E 20 12 00 43 51 00 50 4F   SEND id 0 "CQ POTA DE N7TD K"
                 54 41 00 44 45 00 4E 37
                 54 44 00 4B 9F
app → Keyer   7E 20 05 01 44 45 00 4B 3D   SEND id 1 "DE K", queued behind
Keyer → app   7E 90 04 00 01 43 10 82      TXAPP id 0 seq 1 'C' rem 16
Keyer → app   7E 90 04 00 02 51 0F 1F      TXAPP id 0 seq 2 'Q' rem 15
Keyer → app   7E 90 04 00 03 00 0E 6A      TXAPP id 0 seq 3 SPACE rem 14
...
Keyer → app   7E 90 04 00 11 4B 00 F8      TXAPP id 0 seq 17 'K' rem 0
Keyer → app   7E 90 04 01 01 44 02 81      TXAPP id 1 seq 1 'D' rem 2
Keyer → app   7E 90 04 01 02 45 01 20      TXAPP id 1 seq 2 'E' rem 1
Keyer → app   7E 90 04 01 03 00 01 51      TXAPP id 1 seq 3 SPACE rem 1
Keyer → app   7E 90 04 01 04 4B 00 8C      TXAPP id 1 seq 4 'K' rem 0
```

A prosign is one byte, and `<` is a character rather than the opening of one —
with no pattern, so it is refused:

```
app → Keyer   7E 20 02 00 3C AC            SEND id 0 "<"
Keyer → app   7E A0 02 04 20 9D            ERR BAD_ARG SEND
app → Keyer   7E 20 03 00 4B 01 95         SEND id 0 "K<AR>"
app → Keyer   7E 20 02 00 05 03            SEND id 0 "<BK>"
```

Settings round trip:

```
app → Keyer   7E 03 00 3F                     CFG_GET
Keyer → app   7E 83 06 19 01 07 3C 03 FF 69   SPD 25 MODE B SIDE on
                                              TONE 600 VOL 3 MUTE on
                                              FSPD off
app → Keyer   7E 12 00 7D                     MODE_B
app → Keyer   7E 13 00 68                     SIDE_ON
app → Keyer   7E 17 01 3C 15                  TONE 600
app → Keyer   7E 16 00 29                     MUTE_OFF
app → Keyer   7E 1A 00 D5                     PADDLE_PREEMPT_OFF
app → Keyer   7E 1B 01 0F 76                  FSPD 15
Keyer → app   7E 83 06 19 01 01 3C 03 0F C3   flags 01, Farnsworth 15
```

Paddle, then a muted paddle:

```
Keyer → app   7E 91 01 4B 21               TXKEY 'K'
Keyer → app   7E 91 01 00 D7               TXKEY SPACE
Keyer → app   7E 92 01 4B 9C               TXMUTED 'K'
```

Stop, and a refused value:

```
app → Keyer   7E 21 00 BB                  STOP
Keyer → app   7E 93 02 00 01 BD            ABORT id 0 stop
Keyer → app   7E 93 02 01 01 A8            ABORT id 1 stop
app → Keyer   7E 10 01 00 B7               SPD 0
Keyer → app   7E A0 02 04 10 0D            ERR BAD_ARG SPD
app → Keyer   7E 1B 01 00 5B               FSPD 0
Keyer → app   7E A0 02 04 1B 3C            ERR BAD_ARG FSPD
```

An id still in use is refused rather than queued twice:

```
app → Keyer   7E 20 05 01 44 45 00 4B 3D   SEND id 1 "DE K" again
Keyer → app   7E A0 02 07 20 A2            ERR ID_IN_USE SEND
```

---

## What stays from the line protocol

Everything that is about behaviour rather than encoding, unchanged:

- 19200 baud, one command or event at a time, and one send on the air at a
  time — the queue changes how many are waiting, not how many are keying.
- Token granularity: one character, one word gap, one prosign.
- `seq` counted from the start of the current `SEND`, with `rem` counting down
  to it. The app still places ink by position, so a lost event costs one token.
- Text is queued grey and inked black per `TXAPP`; the frame with `rem 0`
  completes it; `ABORT` freezes the confirmed prefix, so the stored line is what
  actually went out.
- Macros over the chunk limit are split, each split `SEND` starting its own
  `id`, its own `seq` and its own transcript line.
- Paddle input pre-empts a host send, finishing the mark already on the air
  before the handover. That is still the default; `PADDLE_PREEMPT_OFF` is the
  opt-out, and the only new behaviour in this list.
- Paddle word gap: 400 ms–2 s inside a character stream, longer ends the line.
- Typing mutes the paddle; the app owns the decision, the Keyer holds the state,
  and swallowed presses still come back as `TXMUTED`.
- The app's resync after an error is still `STOP` then `CFG_GET`.

## Diagnostics

The raw monitor prints a frame as its name plus its fields, not as text:

```
> SEND   len 18  id 0  "CQ POTA DE N7TD K"
< TXAPP  id 0  seq 2  'Q'  rem 15
< TXKEY  'K'
< ERR    BAD_ARG  SPD  value 0
```

A plain hex tail is available for a frame the monitor does not recognise, which
is the one place v1's raw line had the advantage.
