# N7TD Keyer — firmware

One rule decides the layout: **`core/` never includes an Arduino header.** Arduino serves both supported builds; the abstraction is what keeps two unrelated MCUs behind one `core/`, and what would let the framework be dropped later without a rewrite.

Wire behaviour is defined in [`keyer_protocol_v2.md`](keyer_protocol_v2.md). The circuit and timer/pin assignments are in [`keyerHW.md`](keyerHW.md).

---

## Layer structure

```
firmware/
  core/                iambic FSM · morse codec · protocol parser · dispatch
  hal/                 the interface only — no implementation, no Arduino types
  platform/nano328/    Rev A — ATmega328P, Arduino core
  platform/tiny3224/   Rev B — ATtiny3224, megaTinyCore
  platform/avr/        optional bare-metal backend, same HAL (Rev B only)
  main.cpp             constructs a platform, hands it to core
  test/                host tests: core/ + fake HAL, no hardware needed
```

---

## HAL contract

The columns are the two **MCUs**, not the two frameworks. That is deliberate: the timer difference between the builds is larger than the difference between Arduino and bare metal on either one, so splitting the platform layer by framework would put both timer backends in one directory behind `#ifdef`s.

| Service | Contract | Rev A — ATmega328P | Rev B — ATtiny3224 |
| --- | --- | --- | --- |
| Paddle input | `paddle_dot()`, `paddle_dash()` — debounced, active-low | `digitalRead` + `INPUT_PULLUP` | same — only the pin mapping differs |
| Button | `abort_pressed()` | `digitalRead` | same |
| Outputs | `key(bool)`, `led(LedState)` | `digitalWrite` | same |
| Time | `now_us()` → `uint32_t`, wrap-safe | `micros()`, **4 µs granularity** | `micros()`, 1 µs |
| Tone | `tone_on(hz, duty_pct)`, `tone_off()` | **Timer1** fast PWM: `ICR1` period, `OCR1A` duty | **TCA0** single-slope: `PER` period, `CMP` duty |
| Serial | `poll_frame(buf, cap)`, `emit_frame(op, payload, len)` — a frame is handed over whole or dropped whole | Hardware `USART`, interrupt-driven ring buffers | same |

There is no **Config** service in the HAL. The Keyer holds its settings in RAM and `Keyer::begin()` sets the defaults, because the app writes its saved settings after every `READY`/`ID`: a keyer is configured by the logger on each connect. Nothing is stored in EEPROM, which is why a settings write is one protocol frame and not a flash cycle. A 100k-cycle NVM behind a speed slider is wear for state the app already owns, and a Keyer that stored its own copy could come back disagreeing with the app that is about to drive it; opening the Rev A port resets the board anyway, so the boot path is the same whether the keyer was idle for a second or unplugged for a month.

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
- Budget: `core/` + HAL ≤ 10 KB flash and ≤ 800 B SRAM. The SRAM figure is the send queue made real: 512 bytes of token buffer, one 124-byte frame buffer in place of v1's 128-byte line buffer, and the keyer's own state. That is under a third of Rev B's 3 KB and under half of Rev A's 2 KB, so a feature that runs on one build runs on both. Flash does not grow: the CRC and the token table cost less than the string builders and the line parser they replace.
- Serial writes never busy-wait. `TXAPP` is emitted *while* keying, so transmission goes through an interrupt-driven ring buffer even though the USART is hardware. A frame is built in one buffer and handed over complete: if it does not fit the transmit queue it is dropped, never split, because half a frame costs the app its alignment until the next marker.

---

## Build targets

| Target | Toolchain | Purpose |
| --- | --- | --- |
| `native` | host g++ | `core/` + fake HAL, unit tests, no hardware |
| `nano` | PlatformIO + Arduino core | Rev A — a supported release target |
| `attiny3224` | PlatformIO + **megaTinyCore** (ATtiny3224, internal clock, UPDI) | Rev B — a supported release target |
| `du14` | Microchip `avr8-gnu-toolchain` + a USB device stack | Candidate Rev D — native USB, not a release target |
| `avr-bare` | `avr-gcc` + `avrdude`, no core library | Optional hardening for Rev B; never a release gate |

Both released builds run on Arduino, which is what lets them ship in parallel rather than one waiting on the other: megaTinyCore supplies `Serial` and `millis` for the ATtiny3224 the same way the AVR core supplies them for the 328P. Because both MCUs have a hardware USART, neither backend has a soft-serial path, so the platform layer stays small on both.

---

## Native USB — the AVR32DU14 build

Status: **candidate** (Rev D), not a release target. Rev B is the build that exists
and compiles today; this records what a single-chip build costs in the C++ tree,
now that the pin count is settled. 

### What changes on the board

Nothing in `core/` and nothing in the protocol. D+/D− move from the CH340C to
dedicated MCU pins, `VUSB` gets a 470 nF capacitor, and the CH340C, its 3.3 V
decoupling, the DTR path and the auto-reset jumper all go. `USART0` stops being
the host link and becomes a debug tap.

### Pins

Seven I/O exist — PA0, PA1, PC3, PD4–PD7. `UPDI` is PF7 and `RESET` is PF6, both
outside that count, so programming does not cost a role.

| Pin | Role | Why this pin |
| --- | --- | --- |
| PA0 | `USART0` TX | default mux — debug tap, not the host link |
| PA1 | `USART0` RX | default mux, same |
| PC3 | Sidetone | `TCA0` WO3, `PORTMUX.TCAROUTEA = PORTC` |
| PD4 | Dot paddle | |
| PD5 | Dash paddle | |
| PD6 | Key drive | |
| PD7 | Status LED | |

That is seven of seven. Rev B's twelve pins carry nine roles and three spares;
here the serial pair stops being a host link and the abort button — reserved and
unpopulated in v1 — has no pin at all. **Seven is enough, but only just**: there
is no spare, and the assignment is not free. `TCA0` routes by port group, so PC3
takes the sidetone because PA0/PA1 are the debug UART and PORTD is the paddles and
key; `PORTMUX.TCAROUTEA` is written once at init, before `TCA0` is enabled, and
never moved at runtime.

### USB identity and drivers

The device declares **CDC-ACM**: `bDeviceClass 0x02` on the device, a communication
interface (`0x02/0x02/0x01`, ACM) and a data interface (`0x0A`). That is the whole
point of picking the class — no vendor driver, no INF, no signed package.

| Field | Value |
| --- | --- |
| VID | `0x1209` — [pid.codes](https://pid.codes), the VID for open-source hardware |
| PID | a pid.codes PID, requested before the first board; `0x1209:0x0001` is a test PID, bench use only — its entry forbids shipped devices |
| Manufacturer | `N7TD` |
| Product | `N7TD Keyer` |
| Serial | the 16 bytes at `SIGROW.SERNUM0`–`SERNUM15`, so two units on one host get different ports |

Under that VID, `0x0000–0x0FFF` is reserved for test and generic CDC PIDs and
`0x1000–0x1FFF` belongs to the VID's original owner, so the request goes in from
`0x2000` up. A PID is permanent once assigned and pid.codes only allocates to
projects under a recognised open-source licence, which is why the request belongs
with the first firmware release rather than the first board order.

| Host | Driver | Port |
| --- | --- | --- |
| Linux | `cdc_acm`, in-tree | `/dev/ttyACM0` (needs `dialout`/`uucp`) |
| macOS | `AppleUSBCDC`, built in | `/dev/cu.usbmodem<serial>` |
| Windows 10/11 | `usbser.sys`, in-box, binds on the compatible ID `USB\Class_02&SubClass_02&Prot_01` | "USB Serial Device (COMx)" |
| Windows 8.1 and older | needs an INF | not supported |
| Android | `usb-serial-for-android`, `CdcAcmSerialDriver` | that plugin does enumerate, so it needs the new VID/PID |

What the identity does **not** do is change the desktop app. The app is a WebSerial
page: Chrome's picker is the discovery step, the grant is remembered per origin, and
the page never sees a vendor or product ID. `requestPort()` may be given a
`usbVendorId`/`usbProductId` filter to narrow that list, but the prototype passes
none, and filtering by one VID would hide whichever build is not in front of the
user — CH340 on Rev A and Rev B, CDC on Rev D. So the PID serves the OS, the Android
plugin, and a human running `lsusb`, not the app.

What does bite is the chooser entry. Windows calls a CDC device "USB Serial Device
(COMx)" and a CH340 "USB-SERIAL CH340 (COMx)", so a bench holding both is
unambiguous only by COM number; macOS puts the serial number in the port name. That
is the second reason the serial number has to be real. `SET_LINE_CODING` must be
accepted and ignored rather than stalled, because Chrome still opens at 19200. And
the port exists only after the host enumerates, so the connect path stays a picker
plus the protocol's existing 2 s `READY`/`ID` tolerance — never a scan.

### Toolchain

Measured here on avr-gcc 14.2.0 and avr-libc 2.2.1:

- `-mmcu=avr32du14` is a known device (`__AVR_ARCH__ 103`, the same `avr:103` tag
  as the tinyAVR 2-series), so the compiler itself is ready.
- avr-libc 2.2.1 is not: it ships no `ioavr32du14.h`, no `crtavr32du14.o` and no
  `libavr32du14.a` — only the 64 KB DU28/DU32. `<avr/io.h>` warns *device type not
  defined*, `PORTA` is undeclared, and a link fails on the missing crt.
- **avr-libc 2.3.x closes it, and it builds here today.** 2.3.2 configured
  `--host=avr` against avr-gcc 14.2 and installed to a prefix produced
  `crtavr32du14.o` and `libavr32du14.a`; a file touching `PORTA`, `USB0.CTRLA`,
  `USB0.ADDR` and `PORTMUX.TCAROUTEA` compiles and links to a 208-byte `avr:103`
  ELF. The release tarball ships `configure`, so no autoconf is needed.
- Microchip's 4.0.0.52 toolchain does **not** close it by itself: it carries GCC
  15.1.0's `specs-avr32du14` and `ioavr32du14.h`, but no `crtavr32du14.o` or
  `libavr32du14.a` — its avr-libc is still 2.2.1. The same avr-libc source build,
  or a distribution package of 2.3+, is needed with either compiler.
- Flashing is a second gap: avrdude 7.1 (Debian's) has no `avr32du14` in its part
  table — it does have `attiny3224` — while avrdude's current tree defines
  `AVR32DU14` and `AVR16DU14`. Build 8.x or add the part entry.
- The Arduino path ends here either way — megaTinyCore does not target the DU, and
  DxCore, which does, has no USB support yet.

### USB stack

| Option | What you get | Cost |
| --- | --- | --- |
| MCC Melody USB Device Stack (AN5792) | CDC-ACM with descriptors and the `usb0` HAL, generated by MCC | a generated tree beside the firmware; the build moves to MPLAB's makefiles |
| Microchip TinyUSB port | CDC (and composite) examples for the AVR DU | new support, still an MPLAB project |
| askn37 multix-zinnia SDK | an Arduino core with `SerialUSB` CDC for AVR-DU | a third-party core in place of DxCore/megaTinyCore |

Any of them has to be driven from `main()`, run without blocking, and expose bytes
in both directions. The platform layer is the only new code:

```
platform/du14/   usb_cdc.cpp   stack glue, endpoint ring buffers, bus events
                 usart0.cpp    as tiny3224 — debug only
                 tca0.cpp      the same timer code, one different PORTMUX value
```

What stays: `core/`, the frame parser, the CRC, the queue, `tone_on(hz, duty)` and
`now_us()`. What changes is the host link. `poll_frame` drains the CDC receive
buffer, `emit_frame` writes a whole frame into the transmit buffer or drops it —
the existing "whole or not at all" rule, unchanged, because half a frame costs the
app its alignment.

A CDC link is a byte stream: 19200 baud is meaningless, `SET_LINE_CODING` can be
ignored, and there is no DTR to reset the board. That removes the auto-reset jumper
and the macOS CH340 driver install, and swaps the `1A86:7523` entry for the
firmware's own ID — which the WebSerial app never reads, because Chrome's picker
is the discovery step. Suspend, bus reset and a stall are new failure modes;
a bus reset interrupts a send, and the app already handles a port that drops because a pulled cable killed power before. The config is not stored on the Keyer at all — the app writes it again on the next connect — so nothing is lost either way.

Flash fits: the CDC stack is a few KB against 32 KB, and 4 KB of SRAM is more room
than Rev B's 3 KB for endpoint ring buffers plus the 512-byte queue. Measure with
`avr-size`; the 10 KB / 800 B discipline stays, because it is what keeps one `core/`
on every build.

### CPU cost

The CPU never touches a bit or a packet. The DU's USB block has the transceiver
on-chip, 16 endpoint addresses, **DMA into SRAM** for the endpoint tables and data
buffers, and **multi-packet transfer**, which moves a payload larger than the
maximum packet size without an interrupt per packet. So the work left to software
is one buffered copy per direction and one event per completed transfer — not the
V-USB situation, where software clocks the bus and the CPU budget is the product.

Two numbers, both measured here rather than assumed:

- **11 cycles per byte** for the copy, compiled with avr-gcc 14.2 `-Os` for
  `avr32du14` and counted from the disassembly (`lds` 2 + `st` 2 + `rjmp` 2, plus
  the 5-cycle loop test). At 24 MHz that is 0.46 µs/byte; a hand-written pointer
  loop is about half.
- **Under 1 % of the CPU for this traffic.** A `TXAPP` frame is 8 bytes on the wire
  and the character rate at 45 WPM is 3.75/s, so the keyer emits ~30 B/s; allow
  200 B/s with the app's `SEND` bursts and it is ~2,200 cycles/s, **0.01 % of
  24 MHz**. Even 1 kB/s stays under 0.05 %.

Interrupts are the larger share but still small: one per completed transfer, so
even a pathological 1,000 transfers/s at ~120 cycles of entry, dispatch and ring
update is ~0.5 %. What is *not* small is polling: Microchip's CDC example runs the
stack from the main loop by default, and a handler called at 50–200 kHz costs
6–25 % of the CPU doing nothing. Use MCC's interrupt mode; the stack is documented
as non-blocking either way.

Timing is unaffected. At 45 WPM a dot is 26.7 ms, and the longest USB interrupt —
enumeration's descriptor copy — is tens of microseconds, so under 0.1 % of an
element, with `TCB0` keeping time regardless. The rule that already governs the
serial path holds here too: keying never waits on the link, and a stalled or
de-enumerated host must not delay an element.

### Effort and gates

| Item | Effort | Why |
| --- | --- | --- |
| Toolchain | Low | one avr-libc 2.3 source build; keep avr-gcc for the other builds |
| USB stack bring-up | Moderate–high | enumeration and descriptors with no console until they work |
| Board change | Low | fewer parts, one new capacitor, an ESD array on the pair |
| Firmware | Moderate | one new backend; no `core/` change |
| Overall | **3/5** | all of the risk is in one peripheral |

Gates: enumerate on Windows, macOS and Linux with no driver; Chrome's picker lists
it and the handshake completes; the protocol's golden frames pass over CDC; element timing on KEY holds
at 20 WPM **while** the debug UART prints; `avrdude -c serialupdi -p avr32du14`
(8.x) programs the part; and keying continues when the host stalls or the device
re-enumerates — the keyer must not depend on the USB stack being happy.

The verdict: worth building as **Rev D**, not as a change to Rev B. Rev B's parts,
toolchain and pin contract all exist today; the DU needs an avr-libc 2.3 build and a
CDC stack before the first board, and a board with no console is a poor place to
debug enumeration. The protocol is unchanged; only the port identity is.

---

## Host tests

The iambic state machine is the part most likely to be subtly wrong and the part hardest to debug with a paddle in hand. `core/` compiles on the PC against a fake HAL that advances time by hand, so these run with no hardware:

- Element timing at 10, 20, 35, and 45 WPM against expected mark/space sequences, and Farnsworth spacing — marks unchanged, only the gaps grow — at each of those character speeds with a slower `FSPD`.
- Iambic A vs B: the memory difference on squeeze release.
- Dot/dash memory across a squeeze; alternation with both paddles held.
- Paddle preemption aborting a `SEND` buffer mid-character, at a character boundary, and mid-word.
- Frame handling: CRC accept and reject, a `0x7E` inside a payload, a `LEN` over 120, a `LEN` that disagrees with its opcode, resync after a corrupt header, and the silence that follows three discarded frames.
- Dispatch: every opcode, an unknown opcode, an out-of-range argument changing nothing, and each on/off pair applied without a value.
- The queue: ids, `ID_IN_USE`, `NO_SPACE` measured in bytes, several sends outstanding at once, `seq`/`rem` within one send, and one `ABORT` per queued send on `STOP` and on pre-empt.
- Tokens: round-trip for every character in the pattern table, all five prosigns and the word gap, and refusal of `0x06–0x1F`, `0x20`, `0x7F` and above.
- Farnsworth: mark and gap arithmetic at each character speed, `FSPD` at or above `SPD`, `FSPD` off, and paddle sending left unstretched.
- `PADDLE_PREEMPT` cleared: no pre-empt, no `TXKEY`, no `TXMUTED`, and no element memory carried across a send.
- Defaults and RAM-only config: `begin()` yields the documented six values, a settings write changes RAM and is visible in the next `CFG_GET`, and no code path writes NVM.
- The same `core/` passing every test under each platform's time base: `now_us()` faked at 4 µs for Rev A and 1 µs for Rev B. A test that only passes on the finer build is a leaked assumption.
- Buffer edges: a 119-token send (the longest that fits a frame), a 120-token line the app has to split, a full queue, and an empty `SEND`.

Hardware tests then cover what a fake HAL cannot: real debounce, opto rise/fall time, and keying the radio. Timing is verified on the KEY line with a logic analyser or scope, not by ear — on **both builds**, since the two tone timers are programmed independently and duty error is only visible on a scope.

---

## Keying behaviour

- Element unit = `1200 / wpm` ms: 1 unit mark, 1 unit space, 3 units between letters, 7 between words. `SPD` is 1–255 wpm and only `0` is refused; nothing clamps a value the protocol accepts.
- Farnsworth (`FSPD`): marks and intra-character spaces keep the `SPD` unit, while the gaps between characters and words use the `1200 / FSPD` unit instead, so a slower Farnsworth speed lengthens gaps rather than elements. `FSPD` off (`FF`), or at or above `SPD`, is standard timing; only `0` is `BAD_ARG`, and `FF` is the value the app writes for off. Farnsworth never stretches paddle sending.
- Iambic A/B with dot/dash memory; squeeze handling; debounce ~5 ms.
- Paddle input **preempts** any host-initiated send: abort the buffer, hand over, report the abort. Unless `PADDLE_PREEMPT` is cleared, in which case the paddles are not read at all while a send is in progress and `STOP` is the only abort — the setting is a `CFG` flag, not a compile-time option. A contact held across that change produces nothing until the send ends.
- Character-level decode of paddle input goes through the same morse table used for sending, so a paddle character is reported with the same byte a `SEND` would have carried: `TXKEY`, or `TXMUTED` while muted.
- A `TXAPP` is emitted per **token** — one character, the word gap, or one prosign — after that token's last element is keyed, carrying the send's `id`, its 1-based `seq`, the token byte, and `rem`, the number of tokens still to follow. `rem 0` is the last token, so there is no separate `DONE`. Emitted from the interrupt-driven ring buffer, so keying never waits on the serial link.
- Sends queue in one 512-byte buffer and key one at a time; capacity is bytes, not sends, and a send that does not fit is `NO_SPACE` with the queue left alone. An id is free again at `rem 0` or at the `ABORT` that ends it. A queued send starts three gap units after the previous one's last element.
- `STOP`, a paddle pre-empt, and an error each end sends with an `ABORT` carrying the send's `id` and reason: `0` pre-empt, `1` stop, `2` error. Stopping or pre-empting empties the queue, so every queued send gets its own `ABORT` in queue order.
- An empty `SEND` is `BAD_ARG`: nothing would key and no completion could be reported.
- Serial input is parsed as frames — `0x7E`, opcode, length, payload, CRC-8. Bytes before the first marker are discarded, which is how boot and reconnect align themselves. A frame that fails the CRC, or declares a length over 120, is dropped silently: the receiver only answers frames it could trust.
