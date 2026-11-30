# N7TD Keyer — firmware

One rule decides the layout: **`core/` never includes an Arduino header.** Arduino serves both supported builds; the abstraction is what keeps two unrelated MCUs behind one `core/`, and what would let the framework be dropped later without a rewrite.

Wire behaviour is defined in [`keyer_protocol.md`](keyer_protocol.md). The circuit and timer/pin assignments are in [`keyerHW.md`](keyerHW.md).

---

## Layer structure

```
firmware/
  core/                iambic FSM · morse codec · protocol parser · dispatch
  hal/                 the interface only — no implementation, no Arduino types
  platform/nano328/    Rev A — ATmega328P, Arduino core
  platform/tiny1614/   Rev B — ATtiny1614, megaTinyCore
  platform/avr/        optional bare-metal backend, same HAL (Rev B only)
  main.cpp             constructs a platform, hands it to core
  test/                host tests: core/ + fake HAL, no hardware needed
```

---

## HAL contract

The columns are the two **MCUs**, not the two frameworks. That is deliberate: the timer difference between the builds is larger than the difference between Arduino and bare metal on either one, so splitting the platform layer by framework would put both timer backends in one directory behind `#ifdef`s.

| Service | Contract | Rev A — ATmega328P | Rev B — ATtiny1614 |
| --- | --- | --- | --- |
| Paddle input | `paddle_dot()`, `paddle_dash()` — debounced, active-low | `digitalRead` + `INPUT_PULLUP` | same — only the pin mapping differs |
| Button | `abort_pressed()` | `digitalRead` | same |
| Outputs | `key(bool)`, `led(LedState)` | `digitalWrite` | same |
| Time | `now_us()` → `uint32_t`, wrap-safe | `micros()`, **4 µs granularity** | `micros()`, 1 µs |
| Tone | `tone_on(hz, duty_pct)`, `tone_off()` | **Timer1** fast PWM: `ICR1` period, `OCR1A` duty | **TCA0** single-slope: `PER` period, `CMP` duty |
| Serial | `poll_line(buf, len)`, `emit_line(str)` | Hardware `USART`, interrupt-driven ring buffers | same |
| Config *(optional)* | `cfg_get()`, `cfg_set()` | `EEPROM` | `EEPROM` |

Volume is a duty-cycle argument rather than a separate call, because every platform has to do the same thing: change the compare value of the tone timer.

Two consequences worth stating because they are where a port goes wrong:

- **No platform calls the framework's `tone()`.** Both cores run a fixed 50 % duty and pick their own timer, and this design needs duty as volume. Each backend programs its timer directly, so the Arduino and bare-metal versions of `tone_on()` end up nearly identical — the framework never owned this peripheral anyway.
- **`now_us()` resolution is not portable.** Rev A's Arduino `micros()` ticks in 4 µs steps; Rev B's is finer. Nothing above the HAL may assume better than 4 µs. At 20 WPM that is 0.007 % of a dot, so the coarser build sets the floor and `core/` is written to it.

---

## Portability rules

These are review criteria, not aspirations — every one of them exists because breaking it turns the port into a rewrite.

- No `String`, no `new`/`malloc` after init, no STL. Fixed-size buffers throughout.
- No `delay()`. Every wait is a state machine on `now_us()`.
- No `tone()`, `millis()`, or any framework call that silently claims a timer, and no `#ifdef ARDUINO` in `core/` or `hal/`. Timer ownership is declared per platform and recorded in [`keyerHW.md`](keyerHW.md).
- Wrap-safe time arithmetic only: `(uint32_t)(now - started) >= duration`, never `now > started + duration`.
- No Arduino types in `core/` or `hal/` (`byte`, `boolean`, `word`) — `<stdint.h>` only.
- Pins are named by role in the HAL; pin numbers appear only under `platform/`.
- Budget: `core/` + HAL ≤ 10 KB flash and ≤ 500 B SRAM. That is 6 KB spare on Rev B's smaller part, and comfortable on Rev A's 32 KB. Budget against the smaller part, so a feature that runs on one build runs on both.
- Serial writes never busy-wait. `TX` events are emitted *while* keying, so transmission goes through an interrupt-driven ring buffer even though the USART is hardware.

---

## Build targets

| Target | Toolchain | Purpose |
| --- | --- | --- |
| `native` | host g++ | `core/` + fake HAL, unit tests, no hardware |
| `nano` | PlatformIO + Arduino core | Rev A — a supported release target |
| `attiny1614` | PlatformIO + **megaTinyCore** (ATtiny1614, internal clock, UPDI) | Rev B — a supported release target |
| `avr-bare` | `avr-gcc` + `avrdude`, no core library | Optional hardening for Rev B; never a release gate |

Both released builds run on Arduino, which is what lets them ship in parallel rather than one waiting on the other: megaTinyCore supplies `Serial` and `millis` for the ATtiny1614 the same way the AVR core supplies them for the 328P. Because both MCUs have a hardware USART, neither backend has a soft-serial path, so the platform layer stays small on both.

---

## Host tests

The iambic state machine is the part most likely to be subtly wrong and the part hardest to debug with a paddle in hand. `core/` compiles on the PC against a fake HAL that advances time by hand, so these run with no hardware:

- Element timing at 10, 20, 35, and 45 WPM against expected mark/space sequences.
- Iambic A vs B: the memory difference on squeeze release.
- Dot/dash memory across a squeeze; alternation with both paddles held.
- Morse encode/decode round-trip for every character and prosign.
- Paddle preemption aborting a `SEND` buffer mid-character, at a character boundary, and mid-word.
- Protocol parsing, unknown commands, oversized lines, `TX` event ordering, and sequence numbers: one per token, strictly increasing from 1, reset by the next `SEND`, `0` for paddle characters.
- The same `core/` passing every test under each platform's time base: `now_us()` faked at 4 µs for Rev A and 1 µs for Rev B. A test that only passes on the finer build is a leaked assumption.
- Buffer edges: longest legal line, one character over, zero-length `SEND`.

Hardware tests then cover what a fake HAL cannot: real debounce, opto rise/fall time, and keying the radio. Timing is verified on the KEY line with a logic analyser or scope, not by ear — on **both builds**, since the two tone timers are programmed independently and duty error is only visible on a scope.

---

## Keying behaviour

- Element unit = `1200 / wpm` ms: 1 unit mark, 1 unit space, 3 units between letters, 7 between words.
- Iambic A/B with dot/dash memory; squeeze handling; debounce ~5 ms.
- Paddle input **preempts** any host-initiated send: abort the buffer, hand over, report the abort.
- Character-level decode of paddle input goes through the same morse table used for sending, so both directions produce the same `TX` events.
- A `TX` event is emitted per **token** — one character, `SPACE`, or one prosign — after that token's last element is keyed, carrying its 1-based position in the current `SEND` (`0` for a paddle character). Emitted from the interrupt-driven ring buffer, so keying never waits on the serial link.
- Serial input parsed line-at-a-time into a **128-byte** buffer; over-long lines are discarded with `ERR LINE_TOO_LONG`.
