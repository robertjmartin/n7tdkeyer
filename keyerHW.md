# N7TD Keyer — hardware

Two supported builds share one circuit and one firmware. Neither is a prototype or a stepping stone: the **Nano build** is a permanent option for anyone who already owns a Nano or does not want to solder SMD, and the **PCB build** is the finished article for a kit.

A third, optional variant — **Rev C** — adds a USB 2.0 hub to the PCB build for phones with a single USB port. It is a nice-to-have, built only after Rev B is validated, and it changes no firmware, pin, or protocol. A fourth, **Rev D**, drops the bridge for an **AVR32DU14** with native USB; it is a candidate after Rev B rather than a supported build, and it changes the firmware's USB stack but not the wire protocol.

The serial contract is in [`keyer_protocol_v2.md`](keyer_protocol_v2.md); the software that runs on this is in [`keyerFW.md`](keyerFW.md).

---

## Design constraints

- One circuit, two MCUs, both supported long-term. **Rev A** is an ATmega328P on an Arduino Nano; **Rev B** is an ATtiny3224 on a custom board.
- **Rev C** is the Rev B circuit plus a USB 2.0 hub, for a phone or tablet with one USB port. It is optional, gated on Rev B working, and adds no MCU pin, timer, or protocol change.
- Rev B is an **ATtiny3224** (SOIC-14, 5 V): 32 KB flash, 3 KB SRAM, 256 B EEPROM, 12 I/O, **hardware USART**, and a factory-calibrated internal oscillator — no crystal. It is a tinyAVR 2-series part in the same 14-pin footprint as the ATtiny1614 it replaced, with the same PORT pins and the same USART0 and TCA0 outputs, so the circuit, the pin contract, and the timer assignment below do not change.
- Rev A is an **ATmega328P** on a Nano: 32 KB flash, 2 KB SRAM, 23 I/O, hardware USART, and a 16 MHz crystal on the board. Ample for this project, and no SMD work to get there.
- Both have a hardware USART, so there is no bit-banged serial on either build. That is what lets one firmware serve both.
- Neither part has wireless, so no BLE
- Must key the radio **without** a ground loop or a shared ground with the host PC. Opto-isolation on the key line.
- Electrically the keyer is interchangeable with a straight key: one signal line that closes to ground. The radio is configured for a straight key and handles its own transmit switching.
- Timing-critical: element timing must never depend on USB latency. The host sends text; the Keyer owns all timing.
- On Rev C, the hub is bus-powered from the phone: **100 mA per downstream port**, and the phone cannot charge while it is the host. Charge-through is out of scope.
- No pin may exist only for Arduino convenience — the pin contract has to survive leaving the framework.

---

## Which build

| | Rev A — Nano build | Rev B — PCB build | Rev C — hub variant |
| --- | --- | --- | --- |
| For | A Nano already in the drawer; a first build; anyone avoiding SMD | A finished, small, single-cable device | A phone/tablet with one USB port and a USB keyboard; one cable, no dongle |
| Assembly | Breadboard, protoboard or stripboard — through-hole only | SMD kit; MCU and bridge are SOIC/SOP | Rev B plus a hub section; another 0.635 mm QSOP part; pre-solder it |
| Single-unit cost | ~$3–5 for a Nano clone, bridge included | Parts plus PCB; the ATtiny3224 itself is about $1 | Rev B parts plus ~$2–3.50 for the hub section |
| Wins on | Cost of entry, buildable tonight, reuses a spare board | Size, one cable, no auto-reset, no bootloader, no EOL part | Keyboard and keyer on one phone port; also a 2-port hub on a PC |
| Loses on | Auto-reset on connect, bulk, Arduino pin names | SMD assembly, needs a UPDI adapter | Size, 100 mA/port, no phone charging, a phone compatibility matrix |

They are electrically interchangeable and speak the same protocol, so the app cannot tell them apart: `ID` reports the protocol version and the firmware build, never the board. That is the point: a builder picks by what is in their parts box, not by what the project is willing to support. Rev C is the same keyer behind a hub: the protocol is identical, but the app's USB layer must tolerate the extra enumeration step. Rev D is the same keyer with the bridge folded into the MCU: identical on the wire too, but the port is a CDC device with its own VID/PID, and it is a candidate rather than a supported build.

---

## Board revisions

### Rev A — Nano build

A Nano with the opto and jacks wired off-board, on a breadboard, protoboard, or a scrap of stripboard. The Nano's own USB-serial bridge provides the COM port, so there is nothing to program beyond the bootloader it ships with. This build is permanently supported: no SMD tools, no UPDI adapter, no PCB order, and the Nano can go back in the drawer afterwards for something else. Two accepted compromises: it resets when the port is opened, and the pin labels are the Arduino's, not the chip's.

### Rev B — PCB build

Bare ATtiny3224, no Arduino board, same firmware. This is an **SMD kit**: DIP was dropped because the USB-C receptacle and bridge chip were SMD regardless, so a fully through-hole board was never achievable. Everything is 1.27 mm pitch or coarser except the USB-C connector (Rev C adds one 0.635 mm hub part).

- **MCU**: ATtiny3224 in **SOIC-14**, hand-solderable at 1.27 mm pitch. Same footprint and pinout as the ATtiny1614 it replaces, with 32 KB flash, 3 KB SRAM, and 256 B EEPROM — so the firmware's 10 KB / 800 B budget is comfortable. The EEPROM stays spare: the config lives in RAM and the app writes it on every connect, so no setting costs a flash cycle. No socket, so a damaged chip is rework rather than a swap — include spares in the kit.
- **Clock**: none. The internal oscillator is factory-calibrated and comfortably tight for a hardware UART at 19200. If field units ever show framing errors a crystal footprint can be added later; the design does not depend on one.
- **Power**: USB-C receptacle with 5.1 kΩ on CC1/CC2, 500 mA polyfuse, TVS diode. 5 V straight from VBUS: the part runs down to 1.8 V but needs ≥4.5 V for its top clock speeds, and there is nothing to regulate anyway.
- **USB bridge**: onboard **CH340C** (SOP-16, internal oscillator — no 12 MHz crystal) driving **USART0**. One USB-C cable supplies power and the COM port.
- **Kit difficulty**: resistors, capacitors, the opto, the piezo, and the jacks are through-hole; the MCU and CH340C are SOIC/SOP at 1.27 mm; the USB-C receptacle is the one fine-pitch part. Offer a pre-soldered option for those three.
- **Programming**: **UPDI**, a single pin. A 3-pin header (UPDI, 5 V, GND) takes a SerialUPDI adapter or a dedicated UPDI programmer. **No bootloader** — which also removes every DTR/bootloader timing game from the app's connect path, and UPDI is hard to lock out by accident, which matters now that the chip is soldered down.
- **Auto-reset jumper**: a 2-pin jumper in the DTR→RESET line, so reset-on-connect can be switched off. With no bootloader this is pure convenience.
- **Support**: 100 nF per supply pin (ATtiny VDD, CH340C VCC), **plus one on the CH340C V3 pin** (its internal 3.3 V regulator output) and **one in the DTR→RESET path**, without which the auto-reset jumper does nothing; 10 µF bulk, 10 kΩ reset pull-up, 4.7 kΩ pull-up on UPDI.
- **Test points** on KEY, sidetone, and UART TX/RX. A **2-pin jumper in series with the opto LED**, labelled *drive isolate*, so the drive can be opened for a current measurement or substituted with an external driver. It is deliberately **not** a bypass across the phototransistor: that would short the key line and hold the transmitter on.
- **Mechanical**: 3.5 mm jacks on the panel edges (paddle, key, phones), a 12 mm hole or grille over the piezo, mounting holes, silkscreen labels on every pin.
- **Design**: 2-layer, 1.6 mm, KiCad, fabricated at a common low-volume fab service.

### Rev C — hub variant *(optional, after Rev B is validated)*

Rev C is **not a third circuit**. It is the Rev B board plus a USB 2.0 hub, for the phone-with-one-port case: the phone's only USB-C port goes to the keyer, and the keyboard plugs into the keyer. It is a nice-to-have, gated on Rev B working — validate Rev B's ATtiny3224, CH340C, USB-C, opto, sidetone, and UPDI first. Do not design Rev C before Rev B is proven, and do not let Rev C become a prerequisite for Rev B.

**Architecture.** Phone (host) → USB-C → hub upstream → port 1: CH340C → USART0; port 2: USB-A keyboard; port 3: USB-A spare (unpopulated or fitted). The MCU, firmware, pin contract, and serial protocol are unchanged.

**Hub IC.** **CH334R** in QSOP-16 (0.635 mm): 4-port USB 2.0 high-speed, MTT, 5 V input with internal 3.3 V LDO, 12 MHz crystal with internal load caps, internal upstream pull-up and downstream pull-downs, GANG or per-port power/overcurrent. Populate two downstream ports. Avoid CH334X (24 MHz, no GANG, 3.3 V-only) and CH334P (3.3 V-only, QFN); CH334S/X/Q/L are not recommended for new designs. USB2512B is the Digi-Key-friendly alternative but is QFN-36, needs a 24 MHz crystal and configuration, and costs 3–5× more. SL2.1A is cheaper (~$0.12–0.25) but the documentation and temperature range are weaker; not the kit part.

**Upstream port.** The existing USB-C receptacle and its 5.1 kΩ CC1/CC2 pulldowns are already a UFP, exactly what a hub upstream port presents. No change. Silkscreen it **PHONE/PC**.

**Downstream ports.** Two **USB-A** receptacles for ports 2 and 3. USB-A avoids USB-C Rp/CC and orientation muxing for a kit, and a keyboard cable just plugs in. Port 1 is the CH340C, permanently attached; port 2 is the keyboard. If you want USB-C downstream instead, add 56 kΩ Rp on CC1/CC2 to VBUS and tie A6/B6 and A7/B7 for USB 2.0-only — a few parts, but more ways to get it wrong.

**Power.** Bus-powered from the phone. USB 2.0 gives a bus-powered hub 500 mA total and only **100 mA per downstream port**. Configure the hub as bus-powered (PSELF/EEPROM) so the host budgets it correctly. The budget:

| Load | Current |
| --- | --- |
| CH334R | ~85 mA max |
| CH340C | ~20 mA |
| ATtiny3224 + LED | ~13 mA |
| Two downstream ports | 100 mA each |
| **Total** | **~320 mA of 500 mA** |

A normal keyboard (<100 mA) is fine; a backlit/gaming keyboard or a 2.5" HDD that asks for 500 mA will be refused or fail to enumerate. Keep the existing 500 mA polyfuse, add 220 µF bulk on the 5 V rail and a soft-start/GANG load switch so downstream hot-plug does not trip the phone's OTG current limit. The phone cannot charge while it is the host; charge-through needs USB PD role swap and is out of scope.

**Compound device.** The CH340C is permanently attached to downstream port 1, so the hub should report itself as a compound device with that port non-removable. CH334 can do this with an external 24C02 EEPROM (or factory configuration). Without it the host treats the CH340 as removable; usually harmless, but it is a spec-correctness issue and one more "safely eject" annoyance. Optional $0.05 EEPROM and two resistors.

**CH340C supply.** Keep the CH340C on **5 V**, as in Rev B. At 5 V its USB pins are 3.3 V-compatible, so it talks to the hub directly. Do **not** move it to the hub's 3.3 V rail unless the UART is level-shifted; its RX would then see 5 V from the ATtiny TX.

**Clock.** Use the 12 MHz crystal. CH334 can run crystal-free from an internal RC, but only 0–70 °C and with deviations from the USB spec; a field keyer in winter is at the edge. The crystal is ~$0.10.

**ESD.** The CH334 has 6 kV ESD on the USB pins (Class 3A); add a USBLC6-2 per exposed downstream port as cheap insurance.

**Layout.** This is the first 480 Mbps pair on the board. Route the upstream and downstream pairs as 90 Ω differential, matched, over a solid ground, with no stubs or layer swaps; keep the crystal close to the hub and away from the USB pairs and the opto/key line. 2-layer is possible at these short lengths but a 4-layer board is easier and better for EMI; the cost delta is small at low volume. Keep the hub section away from the key line, and be ready to add a ferrite on the upstream cable if RFI shows up near the receiver.

**Mechanical.** Two USB-A cutouts and ~15–25 mm more board on one edge. The keyer stops being a tiny inline device and becomes a small dock; that is the product decision, not a BOM line. Label the ports **PHONE/PC** and **KEYBOARD**.

**Kit difficulty.** The CH334R is QSOP-16 at 0.635 mm, finer than the Rev B 1.27 mm claim. Offer it pre-soldered with the MCU, CH340C, and USB-C. The BOM adds ~15–20 parts.

**App/protocol impact.** None on the wire; the protocol is unchanged by the hub. Junk emitted while the hub enumerates costs nothing, because the receiver discards everything before the first `0x7E` marker: the frame, not a quiet line, establishes alignment. But the CH340 now appears **after** the hub enumerates, so the port shows up in Chrome's picker a moment later — the desktop app cannot scan for it, only the user can pick it — and an Android plugin that enumerates must look for the CH340 (1A86:7523) rather than the hub's WCH VID/PID. If the keyboard is hot-plugged mid-send and the hub resets, the app sees the port drop; it should auto-reconnect after the protocol's "port pulled" handling. The 2 s `READY`/`ID` tolerance already covers the extra enumeration time. Verify the chosen Android USB-serial plugin lists devices behind a hub (`UsbManager.getDeviceList()` does).

**Cost.** At LCSC prices:

| Item | Part / note | ~1–10 qty | ~500 qty |
| --- | --- | --- | --- |
| Hub IC | CH334R, QSOP-16 | $0.46–0.57 | $0.30 |
| Clock | 12 MHz 3225 crystal | $0.10 | $0.06 |
| Passives | 0.1 µF ×2, 1 µF, 10 µF, 220 µF, resistors | $0.15 | $0.08 |
| Downstream | 2× USB-A receptacles | $0.20–0.40 | $0.15 |
| Port power | load switch or P-FET + resistors | $0.15–0.40 | $0.10 |
| ESD | 2× USBLC6-2 | $0.30 | $0.15 |
| Optional EEPROM | 24C02 + 2 resistors | $0.06 | $0.04 |
| PCB | +~400–800 mm²; 2-layer possible, 4-layer recommended | $0.50–1.50 | $0.30 |
| **Total** | | **~$1.90–3.50** | **~$1.20–1.60** |

Add ~$1–2 if the assembler places the hub; kit price adder ~$5–10. A commodity USB-C hub dongle is $8–20, so integrated wins on UX and long-run cost, not on first-unit cost.

**Complexity.**

| Area | Effort | Why |
| --- | --- | --- |
| Schematic | Low | Reference design; ~15–20 added parts |
| Layout | Moderate | First 480 Mbps pairs: 90 Ω, matched, solid ground, crystal placement |
| Bring-up | Moderate | Enumeration, port power, hot-plug, phone quirks |
| Firmware | None | Hub is autonomous; no new pins |
| App | Small | CH340 appears after the hub; re-scan and target the right device |
| Mechanical | Small–moderate | Two USB-A cutouts, board grows, clear labels |
| Overall | **3/5** | ~20–40 hours plus a phone test matrix |

**Risks.**

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Phone does not support hubs | Keyer invisible behind the hub | Test two or three phones before the PCB; Rev B remains the fallback |
| Phone supplies only 100 mA in host mode | Rail droops, ATtiny resets | Most phones supply 500 mA; test; self-powered option later |
| Keyboard asks for >100 mA | Device refused or fails to enumerate | Document low-power keyboards; self-powered hub for high-power devices |
| Inrush trips the phone's OTG limit | Hub fails to enumerate | Soft-start load switch, 220 µF after the switch, test |
| Hub resets on hot-plug | CH340 drops mid-send | App reconnects; protocol's "port pulled" handling; test |
| 480 Mbps layout / RFI | Enumeration errors, receiver noise | 90 Ω pairs, solid ground, 4-layer, crystal placement, ferrite |
| No charging while host | Phone battery drains in the field | Power bank; PD charge-through is out of scope |
| 0.635 mm QSOP | Kit difficulty | Pre-solder the hub |

**Before committing the PCB.** Test the target phones, a plain keyboard, a backlit keyboard, hot-plug during a send, a USB flash drive, charger-only into the upstream port, and RFI near the radio. Check the phone's OTG current budget: a battery-powered host is allowed to supply only 100 mA, and the hub + CH340 + ATtiny baseline is already ~118 mA before any keyboard. Most Android phones supply 500 mA; test the ones you care about.

**Alternatives.** A commodity USB-C hub dongle ($8–20, zero design); a Bluetooth keyboard (zero hardware, keeps the single port free, but not a mechanical USB keyboard); or a separate "dock" board with the hub and USB-A ports that the keyer plugs into (no 0 Ω mux, preserves the small Rev B). A self-powered hub (external 5 V input, ORing diode/ideal diode, hub strapped self-powered) lifts the 100 mA/port limit but adds a connector and power path; charge-through to the phone needs PD role swap and is a much bigger design, so do not promise it in v1.

**Gating.** Build Rev C only after Rev B is validated on real hardware: ATtiny3224 fuses/UPDI, CH340C enumeration, USB-C, opto, sidetone, and the auto-reset jumper. Rev B remains the supported baseline; Rev C is an optional expansion.

**Impact on other documents.** `keyer_protocol_v2.md` is unchanged. `plan.md` records Rev C as an optional variant and carries a risk row for phone hub compatibility and 100 mA/port; `logger.md`/`loggerUI.md` need the "hub present, serial device not yet enumerated" state and a re-scan; `keyerFW.md` is unchanged.

---

### Rev D — native USB *(candidate, after Rev B)*

The **AVR32DU14** puts USB 2.0 full-speed on dedicated D+/D− pins, so the CH340C, its 3.3 V decoupling, the DTR path and the auto-reset jumper all go. Its 3.3 V USB regulator runs from the same 5 V rail with a 470 nF capacitor on `VUSB`, and the pair gets an ESD array. Programming is UPDI on PF7 exactly as Rev B. Seven usable I/O (PA0, PA1, PC3, PD4–PD7) against the ATtiny3224's twelve: enough, but with no spare — the serial pair stops being a host link and becomes a debug tap on PA0/PA1, and the reserved abort button stays unpopulated. Rev D also drops the **phones jack**: the more common station is phones into the rig with the rig's own sidetone, so the piezo is driven straight from PC3 through its 4.7 kΩ base resistor and the switched-jack routing with its two 470 Ω / 10 µF pairs goes away. Every resistor and capacitor on Rev D is **0805 SMD** (1/8 W thick film, 50 V X7R except the 10 µF at 16 V X5R), so the only through-hole parts left are the jacks, the headers, the fuse, the LED, the piezo, and the opto. The pin map, the C++ USB stack, and the toolchain gap are in [`keyerFW.md`](keyerFW.md#native-usb--the-avr32du14-build).

Rev D is **not Rev B**: Rev B's toolchain and pin contract exist today, and the DU needs an avr-libc 2.3 build plus a CDC stack first.

---

## Block diagram

```
                ┌──────────────────────────────────┐
   paddle ──────┤ dot / dash       iambic FSM       │
   (dot/dash)   │                                  │
                │ morse codec · frame parser       │
   USB   ───────┤ bridge → USART0 (hardware)       │
   (5 V too)    │                                  │
                │ key drive → opto → key line out  │
                │ sidetone ← timer output          │
                └──────────────────────────────────┘
```

Rev C adds a hub between the USB-C port and the bridge; the MCU side is unchanged:

```
  phone ── USB-C ──► CH334R hub ──┬─ port 1: CH340C → USART0 (ATtiny3224)
  (host)            (upstream UFP)├─ port 2: USB-A  (keyboard)
                                  └─ port 3: USB-A  (spare)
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
| Sidetone | output | 1 | **Must be a PWM-capable timer output** — TCA0 on Rev B, Timer1 on Rev A. Volume is duty cycle. Phones need no pin: on Rev B the jack switches them, and Rev A has no phones jack at all |
| Serial TX / RX | output / input | 2 | USART0 |
| UPDI | — | 1 | PA0, reserved from day one |
| Spare | — | 3 | Broken out to pads |

Rev C adds no roles. The hub, the CH340C, and the downstream ports are outside the MCU; the ATtiny still sees only USART0.

Nine roles are used. On Rev B's 14-pin part that leaves three spares; Rev A has pins to burn. Spending one on the buzzer would buy software selection at the cost of a PNP high-side switch and two resistors, and the MCU still could not tell whether a plug was inserted without a sense pin on the jack's switch contact — so the software state could still be wrong. The switched jack cannot be wrong. On a native-USB part the serial pair stops being a host link, which is what makes the AVR32DU14's seven I/O exactly enough — with the abort button unpopulated and not one spare to spend.

Two assignments are fixed by silicon and constrain the layout: **sidetone** wherever a timer output lands, and on Rev B **UPDI** on PA0. Everything else is free.

On Rev A the constraints are the Nano's own: the USART is D0/D1, and the sidetone has to be an `OC1A`/`OC1B` pin (D9 or D10) because Timer1 is what drives it. Those are worth stating in the build guide, since a breadboarder will otherwise pick a pin by convenience and discover the tone is silent.

Paddle jack: tip = dot, ring = dash, sleeve = common ground. Both contacts read against ground with internal pull-ups; pressed = LOW.

### Timer allocation

Part of the pin contract, and the part that differs most between the two builds. The two chips' timers have nothing in common — different names, different modes, different registers — so this table is what `platform/` has to hide.

| Role | Rev A — ATmega328P | Rev B — ATtiny3224 |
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

- **Sidetone**: timer-output pin → 4.7 kΩ → 2N3904 base, with 10 kΩ base-to-ground so the buzzer stays silent while the MCU is in reset. Its TO-92 pinout is E-B-C, and the Rev A schematic and the Rev D footprint and net map are wired for that. Emitter to ground; collector → 100 Ω → passive 12 mm piezo disc → 5 V. The piezo is a capacitor, not a load, so it draws current only on the switching edges — the series resistor tames those spikes and the transistor keeps them off the MCU pin entirely.
- **Volume is set in software**, by the duty cycle of the tone timer rather than a pot: 50 % duty is full, and shorter pulses move the disc less. The transistor does **not** add level by itself — at 5 V the disc's output is set by the supply. A real increase means a resonant cavity behind the disc in the enclosure, or a bridge-tied drive; what the transistor buys is drive capability and a clean edge.
- **Phones jack**: a 3.5 mm **switched** (break-contact) jack does the routing mechanically. The tone signal goes to the jack's common contact; the normally-closed contact feeds the piezo driver, and the plug's tip and ring get the signal through 470 Ω + 10 µF (tip and ring tied together, dual mono). Plugging in physically disconnects the buzzer — **no GPIO, no parts, no software, and no way for the state to disagree with reality**. The 10 µF cap is not optional: phones would otherwise sit at 2.5 V DC. The 470 Ω sets the level and makes the cap's corner frequency inaudible at 3 kHz, and holds peak current to a few mA. **Rev A and Rev D omit this jack**: the piezo is the only sound output, driven from the sidetone pin through the 4.7 kΩ / 10 kΩ base stage above, and the two 470 Ω / 10 µF pairs go with it.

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
| 1 | Passive piezo disc (12 mm) | Built-in sidetone — the build's only sound output |
| 1 | 2N3904 NPN (TO-92) | Piezo driver, E-B-C pinout |
| 1 | 4.7 kΩ resistor | Base resistor |
| 1 | 10 kΩ resistor | Base pull-down, keeps it silent during reset |
| 1 | 100 Ω resistor | Piezo series resistor |
| 1 | Enclosure | Project box |
| — | USB cable | Host to Keyer |

### Rev B — PCB build

| Qty | Part | Notes |
| --- | --- | --- |
| 1 | ATtiny3224 (SOIC-14) | Pre-flash with a UPDI adapter before assembly |
| 1 | 4.7 kΩ resistor | UPDI pull-up |
| 1 | CH340C (SOP-16) | USB-serial bridge, internal oscillator, no crystal |
| 1 | USB-C receptacle (16-pin SMD) | The one awkward part; pre-solder for kits |
| 2 | 5.1 kΩ resistor | CC1/CC2 sink pull-downs |
| 1 | 500 mA polyfuse + TVS diode | VBUS protection |
| 5 | 100 nF capacitor | ATtiny VDD, CH340C VCC and V3, DTR→RESET coupling, one spare |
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
| 2 | 2-pin header + shunt | DTR auto-reset disable; opto LED drive isolate (not a bypass) |
| 1 | LED + 1 kΩ | Status |
| 1 | PCB | 2-layer, 1.6 mm, KiCad |

### Rev C — hub variant (additions to Rev B)

| Qty | Part | Notes |
| --- | --- | --- |
| 1 | CH334R (QSOP-16, 0.635 mm) | 4-port USB 2.0 hub; 5 V with internal 3.3 V LDO; 12 MHz crystal; MTT |
| 1 | 12 MHz crystal (3225) | Internal load caps; do not use crystal-free mode |
| 2 | 100 nF capacitor | Hub V5/VDD33 decoupling |
| 1 | 1 µF capacitor | Hub V5 |
| 1 | 10 µF capacitor | Hub VDD33 bulk |
| 1 | 220 µF capacitor | 5 V bulk for downstream hot-plug |
| 2 | USB-A receptacle | Keyboard and spare; port 1 is the onboard CH340C |
| 1 | Load switch or P-FET + resistors | GANG port power, soft-start |
| 2 | USBLC6-2 | ESD on exposed downstream ports |
| 1 | 24C02 EEPROM + 2 resistors (optional) | Compound device / non-removable port 1; custom VID/PID |
| — | PCB | Rev B board with the hub section; 2-layer possible, 4-layer recommended; +15–25 mm |

The CH340C, USB-C receptacle, MCU, and the rest of the Rev B BOM are unchanged. The CH340C moves from the USB-C pair to hub downstream port 1.
