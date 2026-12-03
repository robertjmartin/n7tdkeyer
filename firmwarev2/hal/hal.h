// N7TD Keyer — hardware abstraction interface.
//
// This header is the whole contract between core/ and a platform. It declares
// services by role only: no port letters, no Arduino types, no timer names.
// Each platform/ directory implements it; test/ implements it with a fake.
//
// The serial contract is a byte pipe, not a frame pipe: core/frame.cpp owns the
// marker, the length rule and the CRC, because those are the parts worth
// testing on a host and a second copy in the HAL would be a second thing to get
// wrong. The HAL promises only that bytes come out one at a time and that a
// whole frame is written or dropped, never split.
#ifndef HAL_HAL_H
#define HAL_HAL_H

#include <stdint.h>

namespace hal {

enum class LedState : uint8_t {
    Idle,    // not keying
    Sending, // keying a host or paddle send
    Error,   // a protocol command was rejected
};

// Called once before any other function.
void init();

// Paddle contacts, active low: true when the contact is closed. These are raw
// reads; core/ debounces them against now_us() so the ~5 ms requirement is
// verified in the host tests along with the element timing that follows it.
bool paddle_dot();
bool paddle_dash();

// Reserved abort button (not populated).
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

// One received byte, or false when nothing is waiting. Never blocks.
bool read_byte(uint8_t* out);

// Hand over one complete frame (kMaxFrame bytes at most). Must never block: if
// the transmit queue cannot take the whole frame it is dropped, because half a
// frame costs the app its alignment until the next marker.
void write_bytes(const uint8_t* data, uint8_t n);

} // namespace hal

#endif // HAL_HAL_H
