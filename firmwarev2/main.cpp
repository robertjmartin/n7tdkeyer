// Entry point: bring up the platform, hand it to core/, and loop.
//
// Nothing in this file knows which MCU it is running on — the Arduino core
// calls setup()/loop(), and every pin and timer lives behind hal/.
#include <Arduino.h>

#include "core/events.h"
#include "core/keyer.h"
#include "core/link.h"
#include "hal/hal.h"

namespace {

core::Keyer g_keyer;
core::Link g_link;

// A 120-byte SEND is 62 ms on the wire at 19200. Reading the whole frame before
// the next tick would stretch a mark, so the loop spends a few bytes between
// ticks instead: bytes arrive every 520 us, far slower than this loop turns.
constexpr uint8_t kBytesPerPass = 8;

} // namespace

void setup() {
    hal::init();
    g_keyer.begin(hal::now_us());
    core::events::ready();
}

void loop() {
    const uint32_t now = hal::now_us();
    g_keyer.tick(now);

    uint8_t byte = 0;
    for (uint8_t i = 0; i < kBytesPerPass; i++) {
        if (!hal::read_byte(&byte)) {
            break;
        }
        g_link.feed(g_keyer, byte, now);
    }
}
