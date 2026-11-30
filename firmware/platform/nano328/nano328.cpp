// Rev A — Arduino Nano, ATmega328P, Arduino core.
//
// Pin contract for this build (keyerHW.md):
//
//   D0 / D1   USART0 RX / TX — the Nano's USB bridge, 19200 8N1
//   D2        dot paddle      input, pull-up, pressed = LOW
//   D3        dash paddle     input, pull-up, pressed = LOW
//   D4        abort button    reserved, not populated in v1
//   D5        KEY opto drive  output, HIGH closes the key line
//   D9        sidetone        Timer1 OC1A — fast PWM, ICR1 period, OCR1A duty
//   D13       status LED      the Nano's own LED, plus any external one
//
// Two constraints are the Nano's, not the design's: the USART is D0/D1 and the
// sidetone must be OC1A or OC1B (D9/D10) because Timer1 drives it. Picking
// another pin for the tone gives a silent build, which is why they are listed
// here and in the build guide.
//
// Timer ownership on this build: Timer0 belongs to the core (micros/millis),
// Timer1 to the sidetone, Timer2 is left alone (the core's tone() would claim
// it, and this firmware never calls tone()).
#include <Arduino.h>
#include <string.h>

#include "hal/hal.h"

namespace {

constexpr uint8_t kPinDot = 2;
constexpr uint8_t kPinDash = 3;
constexpr uint8_t kPinAbort = 4;
constexpr uint8_t kPinKey = 5;
constexpr uint8_t kPinTone = 9;
constexpr uint8_t kPinLed = 13;

constexpr uint32_t kBaud = 19200;

// The Nano's bridge auto-resets when the port is opened; the app tolerates the
// boot silence, so nothing here has to.
char g_line[128];
uint8_t g_line_len = 0;
bool g_overflow = false;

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

    Serial.begin(kBaud);
}

bool paddle_dot() { return digitalRead(kPinDot) == LOW; }

bool paddle_dash() { return digitalRead(kPinDash) == LOW; }

bool abort_pressed() { return digitalRead(kPinAbort) == LOW; }

void key(bool down) { digitalWrite(kPinKey, down ? HIGH : LOW); }

void led(LedState state) {
    // One LED, three meanings: off when idle, on while sending, and on for half
    // a second for a rejected command (core::Keyer times that out). The ERR
    // line on the port is the authoritative error channel.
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
    // hz 400..1000 keeps ICR1 under 40000, so prescaler 1 fits the 16-bit timer.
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

LineStatus poll_line(char* buf, uint8_t cap) {
    while (Serial.available() > 0) {
        const char c = (char)Serial.read();
        if (c == '\n' || c == '\r') {
            if (g_overflow) {
                g_overflow = false;
                g_line_len = 0;
                return LineStatus::TooLong;
            }
            if (g_line_len == 0) {
                continue; // stray terminator
            }
            uint8_t n = g_line_len;
            g_line_len = 0;
            if (n > cap) {
                n = cap;
            }
            for (uint8_t i = 0; i < n; i++) {
                buf[i] = g_line[i];
            }
            buf[n] = '\0';
            return LineStatus::Ready;
        }
        if (g_line_len >= (uint8_t)(sizeof g_line - 1)) {
            g_overflow = true; // discard the rest of this line
            continue;
        }
        g_line[g_line_len] = c;
        g_line_len = (uint8_t)(g_line_len + 1);
    }
    return LineStatus::None;
}

void emit_line(const char* line) {
    const uint16_t n = (uint16_t)strlen(line);
    // Never busy-wait: if the whole line will not fit in the transmit queue the
    // line is dropped rather than stalling the keyer mid-element.
    if ((int)(n + 1) > Serial.availableForWrite()) {
        return;
    }
    Serial.write((const uint8_t*)line, n);
    Serial.write('\n');
}

} // namespace hal
