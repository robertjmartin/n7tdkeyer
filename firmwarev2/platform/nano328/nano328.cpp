// Rev A — Arduino Nano, ATmega328P, Arduino core.
//
// Pin contract for this build (keyerHW.md):
//
//   D0 / D1   USART0 RX / TX — the Nano's USB bridge, 19200 8N1
//   D2        dot paddle      input, pull-up, pressed = LOW
//   D3        dash paddle     input, pull-up, pressed = LOW
//   D4        abort button    reserved, not populated
//   D5        KEY opto drive  output, HIGH closes the key line
//   D9        sidetone        Timer1 OC1A — fast PWM, ICR1 period, OCR1A duty
//   D13       status LED      the Nano's own LED, plus any external one
//
// Two constraints are the Nano's, not the design's: the USART is D0/D1 and the
// sidetone must be OC1A or OC1B (D9/D10) because Timer1 drives it. Picking
// another pin for the tone gives a silent build.
//
// Timer ownership on this build: Timer0 belongs to the core (micros/millis),
// Timer1 to the sidetone, Timer2 is left alone (the core's tone() would claim
// it, and this firmware never calls tone()).
#include <Arduino.h>

#include "hal/hal.h"

namespace {

constexpr uint8_t kPinDot = 2;
constexpr uint8_t kPinDash = 3;
constexpr uint8_t kPinAbort = 4;
constexpr uint8_t kPinKey = 5;
constexpr uint8_t kPinTone = 9;
constexpr uint8_t kPinLed = 13;

constexpr uint32_t kBaud = 19200;

} // namespace

namespace hal {

void init() {
    pinMode(kPinDot, INPUT_PULLUP);
    pinMode(kPinDash, INPUT_PULLUP);
    pinMode(kPinAbort, INPUT_PULLUP);

    pinMode(kPinKey, OUTPUT);
    digitalWrite(kPinKey, LOW);
    pinMode(kPinTone, OUTPUT);
    digitalWrite(kPinTone, LOW);
    pinMode(kPinLed, OUTPUT);
    digitalWrite(kPinLed, LOW);

    // The Nano's bridge auto-resets when the port is opened; the app tolerates
    // the boot silence by retrying ID, so nothing here has to.
    Serial.begin(kBaud);
}

bool paddle_dot() { return digitalRead(kPinDot) == LOW; }

bool paddle_dash() { return digitalRead(kPinDash) == LOW; }

bool abort_pressed() { return digitalRead(kPinAbort) == LOW; }

void key(bool down) { digitalWrite(kPinKey, down ? HIGH : LOW); }

void led(LedState state) {
    // One LED, three meanings: off when idle, on while keying, and on for half
    // a second for a rejected command (core::Keyer times that out). The ERR
    // frame on the port is the authoritative error channel.
    digitalWrite(kPinLed, state == LedState::Idle ? LOW : HIGH);
}

uint32_t now_us() { return (uint32_t)micros(); }

void tone_on(uint16_t hz, uint8_t duty_pct) {
    if (hz < 100) {
        hz = 100;
    }
    uint16_t top = (uint16_t)((F_CPU / (uint32_t)hz) - 1u);
    if (top < 100) {
        top = 100;
    }
    uint16_t compare = (uint16_t)(((uint32_t)(top + 1) * duty_pct) / 100u);
    if (compare < 1) {
        compare = 1;
    } else if (compare > top) {
        compare = top;
    }

    // Fast PWM, mode 14: TOP = ICR1, non-inverting on OC1A, prescaler 1.
    // hz 400..1000 keeps ICR1 under 40000, so prescaler 1 fits the 16-bit
    // timer. Volume is the duty cycle, not a separate gain.
    TCCR1A = 0;
    TCCR1B = 0;
    ICR1 = top;
    OCR1A = compare;
    TCCR1A = (uint8_t)(_BV(COM1A1) | _BV(WGM11));
    TCCR1B = (uint8_t)(_BV(WGM13) | _BV(WGM12) | _BV(CS10));
}

void tone_off() {
    TCCR1A = 0;
    TCCR1B = 0;
    digitalWrite(kPinTone, LOW);
}

bool read_byte(uint8_t* out) {
    if (Serial.available() <= 0) {
        return false;
    }
    *out = (uint8_t)Serial.read();
    return true;
}

void write_bytes(const uint8_t* data, uint8_t n) {
    // Never busy-wait: if the whole frame will not fit in the transmit queue it
    // is dropped rather than stalling the keyer mid-element.
    if ((int)n > Serial.availableForWrite()) {
        return;
    }
    Serial.write(data, n);
}

} // namespace hal
