# N7TD Keyer — hardware

Two supported builds share one circuit and one firmware. Neither is a prototype or a stepping stone: the **Nano build** is a permanent option for anyone who already owns a Nano or does not want to solder SMD, and the **PCB build** is the finished article for a kit.

The serial contract is in [`keyer_protocol.md`](keyer_protocol.md); the software that runs on this is in [`keyerFW.md`](keyerFW.md).

---

## Design constraints

- One circuit, two MCUs, both supported long-term. **Rev A** is an ATmega328P on an Arduino Nano; **Rev B** is an ATtiny1614 on a custom board.
- Rev B is an **ATtiny1614** (SOIC-14, 5 V): 16 KB flash, 2 KB SRAM, 12 I/O, **hardware USART**, and a factory-calibrated internal oscillator — no crystal.
- Rev A is an **ATmega328P** on a Nano: 32 KB flash, 2 KB SRAM, 23 I/O, hardware USART, and a 16 MHz crystal on the board. More of everything than this project needs, and no SMD work to get there.
- Both have a hardware USART, so there is no bit-banged serial on either build. That is what lets one firmware serve both.
- Neither part has wireless, so no BLE
- Must key the radio **without** a ground loop or a shared ground with the host PC. Opto-isolation on the key line.
- Electrically the keyer is interchangeable with a straight key: one signal line that closes to ground. The radio is configured for a straight key and handles its own transmit switching.
- Timing-critical: element timing must never depend on USB latency. The host sends text; the Keyer owns all timing.
- No pin may exist only for Arduino convenience — the pin contract has to survive leaving the framework.

---

## Which build

| | Rev A — Nano build | Rev B — PCB build |
| --- | --- | --- |
| For | A Nano already in the drawer; a first build; anyone avoiding SMD | A finished, small, single-cable device |
| Assembly | Breadboard, protoboard or stripboard — through-hole only | SMD kit; MCU and bridge are SOIC/SOP |
| Single-unit cost | ~$3–5 for a Nano clone, bridge included | Parts plus PCB; the ATtiny1614 itself is about $0.90 |
| Wins on | Cost of entry, buildable tonight, reuses a spare board | Size, one cable, no auto-reset, no bootloader, no EOL part |
| Loses on | Auto-reset on connect, bulk, Arduino pin names | SMD assembly, needs a UPDI adapter, Rev B's 16 KB vs 32 KB |

They are electrically interchangeable and speak the same protocol, so the app cannot tell them apart. That is the point: a builder picks by what is in their parts box, not by what the project is willing to support.

---

## Board revisions

### Rev A — Nano build

A Nano with the opto and jacks wired off-board, on a breadboard, protoboard, or a scrap of stripboard. The Nano's own USB-serial bridge provides the COM port, so there is nothing to program beyond the bootloader it ships with. This build is permanently supported: no SMD tools, no UPDI adapter, no PCB order, and the Nano can go back in the drawer afterwards for something else. Two accepted compromises: it resets when the port is opened, and the pin labels are the Arduino's, not the chip's.

### Rev B — PCB build

Bare ATtiny1614, no Arduino board, same firmware. This is an **SMD kit**: DIP was dropped because the USB-C receptacle and bridge chip were SMD regardless, so a fully through-hole board was never achievable. Everything is 1.27 mm pitch or coarser except the USB-C connector.

- **MCU**: ATtiny1614 in **SOIC-14**, hand-solderable at 1.27 mm pitch. No socket, so a damaged chip is rework rather than a swap — include spares in the kit.
- **Clock**: none. The internal oscillator is factory-calibrated and comfortably tight for a hardware UART at 19200. If field units ever show framing errors a crystal footprint can be added later; the design does not depend on one.
- **Power**: USB-C receptacle with 5.1 kΩ on CC1/CC2, 500 mA polyfuse, TVS diode. 5 V straight from VBUS: the part runs down to 1.8 V but needs ≥4.5 V for its top clock speeds, and there is nothing to regulate anyway.
- **USB bridge**: onboard **CH340C** (SOP-16, internal oscillator — no 12 MHz crystal) driving **USART0**. One USB-C cable supplies power and the COM port.
- **Kit difficulty**: resistors, capacitors, the opto, the piezo, and the jacks are through-hole; the MCU and CH340C are SOIC/SOP at 1.27 mm; the USB-C receptacle is the one fine-pitch part. Offer a pre-soldered option for those three.
- **Programming**: **UPDI**, a single pin. A 3-pin header (UPDI, 5 V, GND) takes a SerialUPDI adapter or a dedicated UPDI programmer. **No bootloader** — which also removes every DTR/bootloader timing game from the app's connect path, and UPDI is hard to lock out by accident, which matters now that the chip is soldered down.
- **Auto-reset jumper**: a 2-pin jumper in the DTR→RESET line, so reset-on-connect can be switched off. With no bootloader this is pure convenience.
- **Support**: 100 nF per VCC pin, 10 µF bulk, 10 kΩ reset pull-up, 4.7 kΩ pull-up on UPDI.
- **Test points** on KEY, sidetone, and UART TX/RX. A **0 Ω jumper** in series with the opto drive, so a dead opto can be bypassed while debugging.
- **Mechanical**: 3.5 mm jacks on the panel edges (paddle, key, phones), a 12 mm hole or grille over the piezo, mounting holes, silkscreen labels on every pin.
- **Design**: 2-layer, 1.6 mm, KiCad, fabricated at a common low-volume fab service.

---

## Block diagram

```
                ┌──────────────────────────────────┐
   paddle ──────┤ dot / dash       iambic FSM       │
   (dot/dash)   │                                  │
                │ morse codec · line parser        │
   USB   ───────┤ bridge → USART0 (hardware)       │
   (5 V too)    │                                  │
                │ key drive → opto → key line out  │
                │ sidetone ← timer output          │
                └──────────────────────────────────┘
```

---

## Pin contract

The contract is by **role**. Port assignments are chosen in the schematic and recorded only in `platform/`; `core/` never sees a port letter.

| Role | Direction | Pins | Notes |
| --- | --- | --- | --- |
| Dot paddle | input, pull-up | 1 | Interrupt-capable preferred |
| Dash paddle | input, pull-up | 1 | |
| Abort button *(reserved)* | input, pull-up | 1 | Not populated in v1 |
| Key opto drive | output | 1 | |
| Status LED | output | 1 | Sending / stopped / error |
| Sidetone | output | 1 | **Must be a PWM-capable timer output** — TCA0 on Rev B, Timer1 on Rev A. Volume is duty cycle. Phones need no pin: the jack switches them |
| Serial TX / RX | output / input | 2 | USART0 |
| UPDI | — | 1 | PA0, reserved from day one |
| Spare | — | 3 | Broken out to pads |

Nine roles are used. On Rev B's 14-pin part that leaves three spares; Rev A has pins to burn. Spending one on the buzzer would buy software selection at the cost of a PNP high-side switch and two resistors, and the MCU still could not tell whether a plug was inserted without a sense pin on the jack's switch contact — so the software state could still be wrong. The switched jack cannot be wrong.

Two assignments are fixed by silicon and constrain the layout: **sidetone** wherever a timer output lands, and on Rev B **UPDI** on PA0. Everything else is free.

On Rev A the constraints are the Nano's own: the USART is D0/D1, and the sidetone has to be an `OC1A`/`OC1B` pin (D9 or D10) because Timer1 is what drives it. Those are worth stating in the build guide, since a breadboarder will otherwise pick a pin by convenience and discover the tone is silent.

Paddle jack: tip = dot, ring = dash, sleeve = common ground. Both contacts read against ground with internal pull-ups; pressed = LOW.

### Timer allocation

Part of the pin contract, and the part that differs most between the two builds. The two chips' timers have nothing in common — different names, different modes, different registers — so this table is what `platform/` has to hide.

| Role | Rev A — ATmega328P | Rev B — ATtiny1614 |
| --- | --- | --- |
| Time base (`millis`/`micros`) | Timer0, as the Arduino core configures it | TCB0 |
| Sidetone PWM | **Timer1**: fast PWM, `ICR1` sets period, `OCR1A` sets duty | **TCA0**: single-slope, `PER` sets period, `CMP` sets duty |
| Spare | Timer2 — treated as reserved, because the AVR core's `tone()` claims it | TCB1 — free for the bare-metal port or a later feature |
| Serial | USART0, hardware | USART0, hardware |

The consequence for the firmware is one rule: **no platform calls the framework's `tone()`.** The AVR core's `tone()` takes Timer2 and runs a fixed 50 % duty; the megaTinyCore equivalent is also fixed-duty, on whichever timer that core chooses. Neither gives the duty control this design needs for volume, and depending on a core's internal timer choice is exactly the kind of assumption that breaks on a toolchain upgrade. So both Arduino backends program their own timer directly, and `tone_on(hz, duty)` is the only thing above the HAL that knows a tone exists.

The upside of having both builds is that this difference gets exercised continuously rather than at port time: any leak of 328P timing assumptions into `core/` shows up as a failed test on the Rev B target, and vice versa.

---

## Radio interface

- **KEY line**: key-drive pin → 330 Ω → PC817 (or 4N35) LED; phototransistor collector/emitter across the radio's key jack. Sleeve to radio ground, tip to key. Keying is a short to ground through the phototransistor, which matches nearly every transceiver. Two conductors (key + ground return), one control signal.
- **No PTT line.** Because the radio is set up as if a straight key were plugged in, it derives transmit switching from the key line itself — via break-in/QSK, semi break-in, or VOX. The keyer never has to tell the radio when to transmit; it just closes the line. A rig with no break-in at all (some older radios) needs its own VOX or an outboard PTT interface, which is outside this project's scope.
- **Never** connect the MCU ground to the radio's key jack. The whole point of the opto is that the PC's USB ground never touches the radio's chassis ground.

### Sidetone and phones

- **Sidetone**: timer-output pin → 4.7 kΩ → BC547 base, with 10 kΩ base-to-ground so the buzzer stays silent while the MCU is in reset. Emitter to ground; collector → 100 Ω → passive 12 mm piezo disc → 5 V. The piezo is a capacitor, not a load, so it draws current only on the switching edges — the series resistor tames those spikes and the transistor keeps them off the MCU pin entirely.
- **Volume is set in software**, by the duty cycle of the tone timer rather than a pot: 50 % duty is full, and shorter pulses move the disc less. The transistor does **not** add level by itself — at 5 V the disc's output is set by the supply. A real increase means a resonant cavity behind the disc in the enclosure, or a bridge-tied drive; what the transistor buys is drive capability and a clean edge.
- **Phones jack**: a 3.5 mm **switched** (break-contact) jack does the routing mechanically. The tone signal goes to the jack's common contact; the normally-closed contact feeds the piezo driver, and the plug's tip and ring get the signal through 470 Ω + 10 µF (tip and ring tied together, dual mono). Plugging in physically disconnects the buzzer — **no GPIO, no parts, no software, and no way for the state to disagree with reality**. The 10 µF cap is not optional: phones would otherwise sit at 2.5 V DC. The 470 Ω sets the level and makes the cap's corner frequency inaudible at 3 kHz, and holds peak current to a few mA.

---

## Bill of materials

### Rev A — Nano build

| Qty | Part | Notes |
| --- | --- | --- |
| 1 | Arduino Nano (ATmega328P, 5 V, USB-C clone preferred) | Micro-USB connectors fail; prefer USB-C or a panel-mount cable |
| 1 | Perfboard / breadboard | |
| 1 | PC817 optocoupler | Key line isolation |
| 1 | 330 Ω resistor | Opto LED current limit |
| 1 | 3.5 mm mono jack | Radio key line |
| 1 | 3.5 mm stereo jack | Paddle input |
| 1 | Passive piezo disc (12 mm) | Built-in sidetone |
| 1 | BC547 NPN | Piezo driver |
| 1 | 4.7 kΩ resistor | Base resistor |
| 1 | 10 kΩ resistor | Base pull-down, keeps it silent during reset |
| 1 | 100 Ω resistor | Piezo series resistor |
| 1 | 3.5 mm stereo jack, switched | Phones, dual mono; disconnects the buzzer |
| 2 | 470 Ω resistor | Phones level, one per channel |
| 2 | 10 µF capacitor | Phones DC block, one per channel |
| 1 | Enclosure | Project box |
| — | USB cable | Host to Keyer |

### Rev B — PCB build

| Qty | Part | Notes |
| --- | --- | --- |
| 1 | ATtiny1614 (SOIC-14) | Pre-flash with a UPDI adapter before assembly |
| 1 | 4.7 kΩ resistor | UPDI pull-up |
| 1 | CH340C (SOP-16) | USB-serial bridge, internal oscillator, no crystal |
| 1 | USB-C receptacle (16-pin SMD) | The one awkward part; pre-solder for kits |
| 2 | 5.1 kΩ resistor | CC1/CC2 sink pull-downs |
| 1 | 500 mA polyfuse + TVS diode | VBUS protection |
| 5 | 100 nF capacitor | VCC decoupling (MCU and CH340C) |
| 1 | 10 µF capacitor | Bulk |
| 1 | 10 kΩ resistor | RESET pull-up |
| 1 | PC817 optocoupler | Key line isolation |
| 1 | 330 Ω resistor | Opto LED current limit |
| 3 | 3.5 mm jack | Paddle in, key out, phones (switched) |
| 1 | Passive piezo disc (12 mm) | Built-in sidetone; needs a case opening |
| 1 | BC547 NPN (TO-92) | Piezo driver |
| 1 | 4.7 kΩ resistor | Base resistor |
| 1 | 10 kΩ resistor | Base pull-down, keeps it silent during reset |
| 1 | 100 Ω resistor | Piezo series resistor |
| 2 | 470 Ω resistor | Phones level, one per channel |
| 2 | 10 µF capacitor | Phones DC block, one per channel |
| 1 | 1×3 UPDI header | UPDI, 5 V, GND — always fitted |
| 1 | 1×4 UART header (optional pads) | Debug tap only; the CH340C handles normal use |
| 2 | 2-pin jumper | DTR auto-reset disable, 0 Ω opto bypass |
| 1 | LED + 1 kΩ | Status |
| 1 | PCB | 2-layer, 1.6 mm, KiCad |
