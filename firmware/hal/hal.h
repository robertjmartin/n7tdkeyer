// N7TD Keyer — hardware abstraction interface.
//
// This header is the whole contract between core/ and a platform. It declares
// services by role only: no port letters, no Arduino types, no timer names.
// Each platform/ directory implements it; test/ implements it with a fake.
#ifndef HAL_HAL_H
#define HAL_HAL_H

#include <stdint.h>

namespace hal {

// Result of polling the serial line assembler.
enum class LineStatus : uint8_t {
    None,     // no complete line pending
    Ready,    // buf holds one line, NUL-terminated, without CR or LF
    TooLong,  // a line arrived that does not fit; it was discarded
};

enum class LedState : uint8_t {
    Idle,     // not keying
    Sending,  // keying a host or paddle send
    Error,    // a protocol command was rejected
};

// Called once before any other function.
void init();

// Paddle contacts, active low: true when the contact is closed. These are raw
// reads; core/ debounces them against now_us() so the ~5 ms requirement is
// verified in the host tests along with the element timing that follows it.
bool paddle_dot();
bool paddle_dash();

// Reserved abort button (not populated in v1).
bool abort_pressed();

// KEY line drive. true closes the radio's key line (opto LED on).
void key(bool down);

void led(LedState state);

// Monotonic microseconds. Wraps at 2^32; all arithmetic above this is
// wrap-safe. Rev A ticks in 4 us steps, so nothing may assume better.
uint32_t now_us();

// Sidetone: hz 400..1000, duty_pct 10..50 (volume). No platform may call the
// framework's tone(): this design needs duty control and owns its timer.
void tone_on(uint16_t hz, uint8_t duty_pct);
void tone_off();

// Serial, 19200 8N1. poll_line copies at most cap bytes and always
// NUL-terminates. emit_line appends '\n' and must never block: if the
// transmit queue cannot take the whole line, the line is dropped.
LineStatus poll_line(char* buf, uint8_t cap);
void emit_line(const char* line);

} // namespace hal

#endif // HAL_HAL_H
