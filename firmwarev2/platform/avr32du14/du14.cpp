// Rev D — AVR32DU14, native USB. Candidate, not a release target.
//
// Seven I/O exist (PA0, PA1, PC3, PD4-PD7), so the assignment has no spare
// (keyerFW.md, "Native USB"):
//
//   PA0 / PA1   USART0 TX / RX — debug tap only, not the host link
//   PC3         sidetone        TCA0 WO3, PORTMUX.TCAROUTEA = PORTC
//   PD4         dot paddle      input, pull-up, pressed = LOW
//   PD5         dash paddle     input, pull-up, pressed = LOW
//   PD6         KEY opto drive  output, HIGH closes the key line
//   PD7         status LED      output
//
// The abort button has no pin on this part and stays unpopulated, as it is on
// every other build.
//
// Two things are deliberately missing rather than half-written:
//
//   1. The USB CDC stack. read_byte()/write_bytes() are the seam a stack is
//      driven through: the stack fills the receive ring, and a frame is queued
//      whole or dropped. Until a stack is linked, the link is silent and the
//      keyer still keys from the paddles, which is what the keying path must do
//      regardless of the state of the host link.
//   2. The toolchain. avr-gcc knows -mmcu=avr32du14, but no crtavr32du14.o or
//      libavr32du14.a exists before avr-libc 2.3, and there is no Arduino core
//      for the DU. That is why there is no [env:du14] in platformio.ini.
#include "hal/hal.h"

#if !defined(__AVR_AVR32DU14__)
#error "platform/avr32du14 is built for the AVR32DU14 only"
#endif

#include <avr/io.h>

namespace {

constexpr uint8_t kDutyMin = 10;

inline uint8_t duty_clamp(uint8_t duty_pct) {
    return duty_pct < kDutyMin ? kDutyMin : duty_pct;
}

} // namespace

namespace hal {

void init() {
    PORTD.DIRCLR = PIN4_bm | PIN5_bm;
    PORTD.PIN4CTRL = PORT_PULLUPEN_bm;
    PORTD.PIN5CTRL = PORT_PULLUPEN_bm;

    PORTD.DIRSET = PIN6_bm | PIN7_bm;
    PORTD.OUTCLR = PIN6_bm | PIN7_bm;

    PORTC.DIRSET = PIN3_bm;
    PORTC.OUTCLR = PIN3_bm;

    PORTMUX.TCAROUTEA = PORTMUX_TCA0_PORTC_gc;

    // TCB0 free-runs at CLK_PER and is read for now_us(); it is not the
    // sidetone timer. Nothing here claims TCA0 for anything but the tone.
    TCB0.CTRLA = 0;
    TCB0.CNT = 0;
    TCB0.CTRLA = TCB_CLKSEL_DIV1_gc;
}

bool paddle_dot() { return (PORTD.IN & PIN4_bm) == 0; }

bool paddle_dash() { return (PORTD.IN & PIN5_bm) == 0; }

bool abort_pressed() { return false; } // no pin on this part

void key(bool down) {
    if (down) {
        PORTD.OUTSET = PIN6_bm;
    } else {
        PORTD.OUTCLR = PIN6_bm;
    }
}

void led(LedState state) {
    if (state == LedState::Idle) {
        PORTD.OUTCLR = PIN7_bm;
    } else {
        PORTD.OUTSET = PIN7_bm;
    }
}

uint32_t now_us() {
    // 24 MHz: a 16-bit TCB wraps every 2.7 ms, so software extends it. The
    // accumulator is only touched from the main loop, like every other timing
    // read in this firmware.
    static uint16_t last = 0;
    static uint32_t high = 0;
    const uint16_t count = TCB0.CNT;
    if (count < last) {
        high = (uint32_t)(high + 0x10000UL);
    }
    last = count;
    return (uint32_t)(((high + count) * 1000000UL) / (F_CPU / 1000000UL));
}

void tone_on(uint16_t hz, uint8_t duty_pct) {
    if (hz < 100) {
        hz = 100;
    }
    const uint16_t per = (uint16_t)((F_CPU / (uint32_t)hz) - 1u);
    uint16_t cmp = (uint16_t)(((uint32_t)(per + 1) * duty_clamp(duty_pct)) / 100u);
    if (cmp < 1) {
        cmp = 1;
    } else if (cmp >= per) {
        cmp = (uint16_t)(per - 1u);
    }

    TCA0.SINGLE.CTRLA = 0;
    TCA0.SINGLE.PER = per;
    TCA0.SINGLE.CMP3 = cmp;
    TCA0.SINGLE.CTRLB = (uint8_t)(TCA_SINGLE_WGMODE_SINGLESLOPE_gc | TCA_SINGLE_CMP3EN_bm);
    TCA0.SINGLE.CTRLA = (uint8_t)(TCA_SINGLE_CLKSEL_DIV1_gc | TCA_SINGLE_ENABLE_bm);
}

void tone_off() {
    TCA0.SINGLE.CTRLA = 0;
    TCA0.SINGLE.CTRLB = 0;
    PORTC.OUTCLR = PIN3_bm;
}

bool read_byte(uint8_t* out) {
    // Seam for the CDC stack's receive ring.
    (void)out;
    return false;
}

void write_bytes(const uint8_t* data, uint8_t n) {
    // Seam for the CDC stack's transmit ring: queue the frame whole, or drop it.
    (void)data;
    (void)n;
}

} // namespace hal
