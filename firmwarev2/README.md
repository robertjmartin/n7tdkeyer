# N7TD Keyer — firmware v2

The keyer firmware for the binary protocol in [`../keyer_protocol_v2.md`](../keyer_protocol_v2.md),
laid out as [`../keyerFW.md`](../keyerFW.md) describes and pinned out from
[`../keyerHW.md`](../keyerHW.md). It replaces the `../firmware/` tree, which
speaks the never-released line protocol.

**The release target is `nano`** (Rev A, ATmega328P, Arduino core). Rev B
(`attiny3224`) compiles against megaTinyCore but has not been on hardware; Rev D
(`avr32du14`) is a candidate that needs avr-libc 2.3 and a USB device stack, and
is organised but not buildable here — see [Targets](#targets).

## Build, flash, test

```sh
pio run -e nano                 # build
pio run -e nano -t upload       # flash a Nano (Rev A)
pio device monitor -b 19200     # bytes, not lines: use the app's monitor
make -C test                    # host unit tests, no hardware
```

The tests are a plain g++ build rather than `pio test`: they own `main()`, and
the Unity runner PlatformIO injects for a test environment expects to own it
too. `make -C test` needs no toolchain beyond a C++ compiler.

PlatformIO lives in `.venv/` in this directory (`./.venv/bin/pio run -e nano`),
so nothing is installed system-wide.

No setting is stored on the device: the config lives in RAM, `begin()` sets the
defaults, and the app writes its saved settings after every `READY`/`ID`. A
Keyer is therefore configured by the logger on each connect and `CFG_GET` is a
read-back of what it actually holds.

Measured on the Nano build with `avr-size` and `avr-nm`: **9428 B flash and
1135 B RAM** of 30720 / 2048. Of the RAM, `core/` is 823 B — the 512-byte send
queue, a 124-byte transmit frame buffer and a 120-byte receive frame buffer —
and the rest is the Arduino core's serial rings and time base. That is 23 B
over the 800 B figure in `keyerFW.md`, which counted one frame buffer; two are
needed because a frame can be emitted while one is only half received.

## Layout

```
core/     iambic FSM · morse codec · frame codec · queue · dispatch · events
hal/      the interface only — no implementation, no Arduino types
platform/nano328/      Rev A — ATmega328P, Arduino core        (release target)
platform/attiny3224/   Rev B — ATtiny3224, megaTinyCore        (builds)
platform/avr32du14/    Rev D — AVR32DU14, native USB           (candidate)
main.cpp               constructs a platform, hands it to core
test/                  host tests: core/ + fake HAL, no hardware
```

`core/` never includes an Arduino header, uses no `String`, no `new`, no STL,
and no `delay()`: every wait is a state machine on `now_us()`. Pin numbers
appear only under `platform/`, and both released builds run on Arduino, which
is what keeps one `core/` behind two unrelated MCUs.

### One deviation from `keyerFW.md`

`keyerFW.md` sketches a HAL with `poll_frame(buf, cap)` / `emit_frame(...)`.
Here the HAL is a byte pipe — `read_byte` / `write_bytes` — and the marker, the
length rule and the CRC live in `core/frame.cpp`. The reason is the host tests:
`keyer_protocol_v2.md` asks for CRC accept/reject, a `0x7E` inside a payload, a
`LEN` over 120 and resync after a corrupt header, and a HAL that owned framing
would need a second copy of it in `test/`, leaving the firmware's own copy
untested. The HAL still keeps the one rule that matters to timing: a frame is
handed over whole or dropped, never split.

## The wire, in one screen

```
7E  OP  LEN  PAYLOAD (LEN bytes)  CRC8      LEN <= 120, CRC-8/ATM over OP, LEN, payload
```

| Command | | | Command | |
| --- | --- | --- | --- | --- |
| `0x01` PING | `0x02` ID | `0x03` CFG_GET | `0x10` SPD | u8 wpm, 1–255 |
| `0x11` MODE_A | `0x12` MODE_B | `0x13` SIDE_ON | `0x14` SIDE_OFF |
| `0x15` MUTE_ON | `0x16` MUTE_OFF | `0x17` TONE | u8 Hz/10, 40–100 |
| `0x18` VOL | u8 1–5 | `0x19` PREEMPT_ON | `0x1A` PREEMPT_OFF |
| `0x1B` FSPD | u8 wpm, `FF` off | `0x20` SEND | u8 id + tokens |
| `0x21` STOP | | | |

| Event | | | Event | |
| --- | --- | --- | --- | --- |
| `0x80` READY | u8 protocol | `0x81` ID | u8 protocol, u8 build |
| `0x82` PONG | — | `0x83` CFG | wpm, mode, flags, tone/10, vol, fspd |
| `0x84` SPD | u8 wpm | `0x90` TXAPP | id, seq, token, rem |
| `0x91` TXKEY | token | `0x92` TXMUTED | token |
| `0x93` ABORT | id, reason | `0xA0` ERR | code, opcode |

Tokens are one byte each: `0x00` word gap, `0x01`–`0x05` AR, SK, BT, KN, BK,
`0x21`–`0x7E` the literal printable, everything else refused.

Behaviour worth knowing when reading `core/keyer.cpp`:

- **Sends queue.** 512 bytes of records `[id][count][tokens…]`; capacity is
  bytes, not sends (four 119-token sends, or about twenty-five short ones). An
  id is free at its `rem 0` `TXAPP` or at the `ABORT` that ends it.
- **`rem 0` is the end of a send.** There is no `DONE` opcode; the last token
  carries `rem 0`.
- **Farnsworth replaces the gap unit only.** Marks and intra-character spaces
  keep `1200 / SPD`; letter and word gaps use `1200 / FSPD`. `FF` is off, and
  any `FSPD >= SPD` is standard timing with no clamping.
- **Pre-empt is a `CFG` flag, not a build option.** Cleared, the paddles are not
  consulted at all while a send is on the air: no pre-empt, no `TXKEY`, no
  `TXMUTED`, no element memory carried across.
- **Mute is not pre-empt.** A muted paddle still decodes and reports
  (`TXMUTED`) but never keys and never pre-empts a host send.
- **A refused `SEND` keys nothing.** Every token is validated before the record
  is queued, so a half-keyed line cannot happen.
- **Discards are silent.** Three discarded frames in a row and the receiver
  stops answering even the frames it can read; the frame that passes its CRC
  and is executed clears the count.

## Targets

| Env | Board | Toolchain | Status |
| --- | --- | --- | --- |
| `nano` | ATmega328P, Nano | PlatformIO + Arduino | **release target**, built and tested here |
| `attiny3224` | ATtiny3224, Rev B | PlatformIO + megaTinyCore | builds; not hardware-verified |
| *(none)* | AVR32DU14, Rev D | avr-gcc + avr-libc 2.3 + CDC stack | candidate; `platform/avr32du14/` is the port |

### Nano (Rev A) pins

| Nano | Role |
| --- | --- |
| D0 / D1 | USART0 RX / TX, 19200 8N1 |
| D2 | dot paddle, pull-up, pressed = LOW |
| D3 | dash paddle, pull-up, pressed = LOW |
| D4 | abort button, reserved, not populated |
| D5 | KEY opto drive |
| D9 | sidetone — Timer1 OC1A, fast PWM, `ICR1` period, `OCR1A` duty |
| D13 | status LED |

Timer ownership: Timer0 is the core's time base, Timer1 the sidetone, Timer2
left alone. No platform calls the framework's `tone()` — volume is duty cycle,
and the framework's version is fixed at 50 %.

### ATtiny3224 (Rev B) pins — provisional

`PB2/PB3` USART0 (the part's default mux), `PB0` sidetone (TCA0 WO0, also its
default output), `PA4` dot, `PA5` dash, `PA3` abort (reserved), `PA6` KEY,
`PA7` LED, `PA0` UPDI, `PA1`/`PA2`/`PB1` spare.

The 14-pin package has no PORTC and muxes each TCA0 output to its own pin
rather than routing a port group, which is why the sidetone is PB0 and
`PORTMUX.TCAROUTEA` is never written. Port assignments are a schematic
decision: `platform/attiny3224/` is the only place to change them.

### AVR32DU14 (Rev D) pins

`PA0/PA1` USART0 (debug tap), `PC3` sidetone (TCA0 WO3), `PD4` dot, `PD5` dash,
`PD6` KEY, `PD7` LED. Seven I/O, no spare, and no abort pin — the same
unpopulated reservation as every other build. `read_byte`/`write_bytes` are the
seam a CDC stack is driven through; until one is linked, the link is silent and
the paddles still key, which is the property that matters.

## Tests

`test/` runs `core/` against a fake HAL that advances time by hand and records
the KEY line, the tone edges, and every frame the core emits. The fake decodes
frames with its own CRC, so a mistake in `core/frame.cpp` cannot hide behind the
same mistake in the test. 639 checks:

- **Framing** — every example frame in the protocol document as a CRC golden
  vector, the exact bytes of a reply, a `0x7E` in a payload, `LEN` over 120,
  repeated markers, a corrupt CRC, resync, 120-byte payloads.
- **Tokens** — all 50 characters round trip, all five prosigns including the
  seven-element BK, the word gap, and refusal of `0x06–0x1F`, `0x20`, `0x7F`
  and above, plus printables with no pattern.
- **Dispatch** — every opcode, both edges of every on/off pair, out-of-range
  `SPD`/`TONE`/`VOL`/`FSPD` changing nothing, `BAD_LENGTH`, `UNKNOWN_OP`, and
  the silence after three discards (which still executes the frame that clears
  it).
- **Timing** — 10, 20, 35, 45 and 1 WPM against the expected mark and gap
  sequences, Farnsworth with marks unchanged and gaps grown, `FSPD` at and above
  `SPD`, `FF` off, and paddle sending left unstretched.
- **Paddle** — iambic A vs B on squeeze release, dot memory, alternation, the
  decoded character, mute mid-mark, and pre-empt both ways including the held
  contact across a send.
- **Queue** — order, `seq`/`rem`, `ID_IN_USE`, an id freed at `rem 0`,
  `NO_SPACE` measured in bytes, and one `ABORT` per queued send on `STOP` and on
  pre-empt.
- **Clock** — wrap-safe arithmetic at 2^32, the Rev A 4 µs time base, and 1 WPM
  where a dot is 1.2 s.

Hardware still has to cover what a fake cannot: real debounce, opto rise and
fall, and element timing on the KEY line with a scope — on both released builds,
since the two tone timers are programmed independently.
