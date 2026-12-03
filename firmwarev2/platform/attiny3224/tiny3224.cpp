// Rev B — ATtiny3224 (SOIC-14, 5 V), megaTinyCore.
//
// The pin contract is by role (keyerHW.md); the port assignments live here and
// nowhere else. This is the 14-pin package's real pin set (PA1-PA7, PB0-PB3,
// with PA0 on UPDI) and its real peripheral defaults, as the variant header and
// the device header define them:
//
//   PB2 / PB3   USART0 TX / RX — default mux, the CH340C link, 19200 8N1
//   PB0         sidetone        TCA0 WO0, its default output
//   PA4         dot paddle      input, pull-up, pressed = LOW
//   PA5         dash paddle     input, pull-up, pressed = LOW
//   PA3         abort button    reserved, not populated
//   PA6         KEY opto drive  output, HIGH closes the key line
//   PA7         status LED      output
//   PA0         UPDI, reserved from day one
//   PA1, PA2, PB1  spares
//
// The 14-pin part muxes each TCA0 output to its own pin (WO0 default PB0, ALT1
// PB3; WO1 PB1; WO2 PB2; WO3 PA3; WO4 PA4; WO5 PA5) rather than routing a whole
// port group, and it has no PORTC at all. So the sidetone is PB0 at the default
// mux: PORTMUX.TCAROUTEA stays at its reset value and is never written. Only
// CMP0 is enabled, so PA3/PA4/PA5 behave as ordinary GPIO even though they are
// alternative WO3/WO4/WO5 outputs.
//
// The board file is the authority on the schematic; if it lands differently,
// this file is the only one that changes.
//
// Timer ownership on this build: TCB0 is the core's time base, TCA0 is the
// sidetone, TCB1 is free, USART0 is hardware.
#include "hal/hal.h"

#if !defined(__AVR_ATtiny3224__)
#error "platform/attiny3224 is built for the ATtiny3224 only"
#endif

#include <Arduino.h>

namespace {

constexpr uint32_t kBaud = 19200;
constexpr uint8_t kDutyMin = 10;

inline uint8_t duty_clamp(uint8_t duty_pct) {
    return duty_pct < kDutyMin ? kDutyMin : duty_pct;
}

} // namespace

namespace hal {

void init() {
    PORTA.DIRCLR = PIN4_bm | PIN5_bm | PIN3_bm;
    PORTA.PIN4CTRL = PORT_PULLUPEN_bm;
    PORTA.PIN5CTRL = PORT_PULLUPEN_bm;
    PORTA.PIN3CTRL = PORT_PULLUPEN_bm;

    PORTA.DIRSET = PIN6_bm | PIN7_bm;
    PORTA.OUTCLR = PIN6_bm | PIN7_bm;

    // TCA0 WO0 is PB0 at the default mux, so the sidetone pin needs nothing
    // from PORTMUX.
    PORTB.DIRSET = PIN0_bm;
    PORTB.OUTCLR = PIN0_bm;

    Serial.begin(kBaud);
}

bool paddle_dot() { return (PORTA.IN & PIN4_bm) == 0; }

bool paddle_dash() { return (PORTA.IN & PIN5_bm) == 0; }

bool abort_pressed() { return (PORTA.IN & PIN3_bm) == 0; }

void key(bool down) {
    if (down) {
        PORTA.OUTSET = PIN6_bm;
    } else {
        PORTA.OUTCLR = PIN6_bm;
    }
}

void led(LedState state) {
    if (state == LedState::Idle) {
        PORTA.OUTCLR = PIN7_bm;
    } else {
        PORTA.OUTSET = PIN7_bm;
    }
}

uint32_t now_us() { return (uint32_t)micros(); }

void tone_on(uint16_t hz, uint8_t duty_pct) {
    if (hz < 100) {
        hz = 100;
    }
    // Single-slope: PER sets the period, CMP0 the duty. At 16 MHz and 400 Hz
    // the period is 40000 counts, so no prescaler is needed.
    const uint16_t per = (uint16_t)((F_CPU / (uint32_t)hz) - 1u);
    uint16_t cmp = (uint16_t)(((uint32_t)(per + 1) * duty_clamp(duty_pct)) / 100u);
    if (cmp < 1) {
        cmp = 1;
    } else if (cmp >= per) {
        cmp = (uint16_t)(per - 1u);
    }

    TCA0.SINGLE.CTRLA = 0;
    TCA0.SINGLE.PER = per;
    TCA0.SINGLE.CMP0 = cmp;
    TCA0.SINGLE.CTRLB = (uint8_t)(TCA_SINGLE_WGMODE_SINGLESLOPE_gc | TCA_SINGLE_CMP0EN_bm);
    TCA0.SINGLE.CTRLA = (uint8_t)(TCA_SINGLE_CLKSEL_DIV1_gc | TCA_SINGLE_ENABLE_bm);
}

void tone_off() {
    TCA0.SINGLE.CTRLA = 0;
    TCA0.SINGLE.CTRLB = 0;
    PORTB.OUTCLR = PIN0_bm;
}

bool read_byte(uint8_t* out) {
    if (Serial.available() <= 0) {
        return false;
    }
    *out = (uint8_t)Serial.read();
    return true;
}

void write_bytes(const uint8_t* data, uint8_t n) {
    if ((int)n > Serial.availableForWrite()) {
        return;
    }
    Serial.write(data, n);
}

} // namespace hal
