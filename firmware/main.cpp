// Entry point: bring up the platform, hand it to core/, and loop.
//
// Nothing in this file knows which MCU it is running on — the Arduino core
// calls setup()/loop(), and every pin and timer lives behind hal/.
#include <Arduino.h>
#include "core/events.h"
#include "core/keyer.h"
#include "core/protocol.h"
#include "hal/hal.h"

namespace {

core::Keyer g_keyer;

// The protocol's 128-byte receive buffer: one line, plus the terminator.
char g_line[128];

} // namespace

void setup() {
    hal::init();
    g_keyer.begin(hal::now_us());
    core::ev_ready();
}

void loop() {
    const uint32_t now = hal::now_us();
    g_keyer.tick(now);

    switch (hal::poll_line(g_line, (uint8_t)(sizeof g_line - 1))) {
    case hal::LineStatus::Ready:
        core::protocol::handle(g_keyer, g_line, now);
        break;
    case hal::LineStatus::TooLong:
        core::ev_err("LINE_TOO_LONG", "line");
        g_keyer.error(now);
        break;
    case hal::LineStatus::None:
        break;
    }
}
