#include "core/protocol.h"

#include <string.h>

#include "core/events.h"
#include "core/strbuf.h"
#include "hal/hal.h"

namespace core {
namespace protocol {
namespace {

bool eq(const char* a, const char* b) {
    while (*a != '\0' && *a == *b) {
        a++;
        b++;
    }
    return *a == *b;
}

bool parse_uint(const char* s, uint16_t* out) {
    if (s == nullptr || *s == '\0') {
        return false;
    }
    uint16_t v = 0;
    uint8_t digits = 0;
    while (*s != '\0') {
        if (*s < '0' || *s > '9') {
            return false;
        }
        v = (uint16_t)(v * 10u + (uint16_t)(*s - '0'));
        digits = (uint8_t)(digits + 1);
        if (digits > 5) {
            return false;
        }
        s++;
    }
    *out = v;
    return true;
}

void fail(Keyer& keyer, uint32_t now, const char* code, const char* msg) {
    ev_err(code, msg);
    keyer.error(now);
}

// Trim trailing spaces so "CQ " does not queue a trailing word gap.
void trim(char* s) {
    uint8_t n = (uint8_t)strlen(s);
    while (n > 0 && s[n - 1] == ' ') {
        n = (uint8_t)(n - 1);
        s[n] = '\0';
    }
}

void emit_cfg(const Keyer& keyer) {
    const Config& c = keyer.config();
    char buf[64];
    StrBuf b(buf, sizeof buf);
    b.add("< CFG SPD ");
    b.add_uint(c.wpm);
    b.add(" MODE ");
    b.add(c.mode == IambicMode::A ? "A" : "B");
    b.add(" SIDE ");
    b.add(c.side ? "on" : "off");
    b.add(" TONE ");
    b.add_uint(c.tone_hz);
    b.add(" VOL ");
    b.add_uint(c.vol);
    b.add(" MUTE ");
    b.add(c.mute ? "on" : "off");
    hal::emit_line(b.c_str());
}

} // namespace

void handle(Keyer& keyer, char* line, uint32_t now) {
    char* p = line;
    while (*p == ' ') {
        p++;
    }
    if (*p == '>') {
        p++;
        while (*p == ' ') {
            p++;
        }
    }
    if (*p == '\0') {
        return; // blank line: nothing to answer
    }

    char* name = p;
    while (*p != '\0' && *p != ' ') {
        p++;
    }
    char* arg = nullptr;
    if (*p == ' ') {
        *p = '\0';
        arg = p + 1;
        trim(arg);
    }

    if (eq(name, "ID?")) {
        ev_id();
    } else if (eq(name, "PING")) {
        ev_pong();
    } else if (eq(name, "SPD")) {
        uint16_t v = 0;
        if (!parse_uint(arg, &v) || v < 5 || v > 50) {
            fail(keyer, now, "BAD_ARG", name);
            return;
        }
        keyer.set_speed((uint8_t)v);
        ev_spd((uint8_t)v);
    } else if (eq(name, "MODE")) {
        if (arg != nullptr && eq(arg, "A")) {
            keyer.set_mode(IambicMode::A);
        } else if (arg != nullptr && eq(arg, "B")) {
            keyer.set_mode(IambicMode::B);
        } else {
            fail(keyer, now, "BAD_ARG", name);
        }
    } else if (eq(name, "SIDE")) {
        if (arg != nullptr && eq(arg, "on")) {
            keyer.set_side(true);
        } else if (arg != nullptr && eq(arg, "off")) {
            keyer.set_side(false);
        } else {
            fail(keyer, now, "BAD_ARG", name);
        }
    } else if (eq(name, "MUTE")) {
        if (arg != nullptr && eq(arg, "on")) {
            keyer.set_mute(true);
        } else if (arg != nullptr && eq(arg, "off")) {
            keyer.set_mute(false);
        } else {
            fail(keyer, now, "BAD_ARG", name);
        }
    } else if (eq(name, "TONE")) {
        uint16_t v = 0;
        if (!parse_uint(arg, &v) || v < 400 || v > 1000) {
            fail(keyer, now, "BAD_ARG", name);
            return;
        }
        keyer.set_tone(v);
    } else if (eq(name, "VOL")) {
        uint16_t v = 0;
        if (!parse_uint(arg, &v) || v < 1 || v > 5) {
            fail(keyer, now, "BAD_ARG", name);
            return;
        }
        keyer.set_volume((uint8_t)v);
    } else if (eq(name, "CFG?")) {
        emit_cfg(keyer);
    } else if (eq(name, "STOP")) {
        keyer.stop();
    } else if (eq(name, "SEND")) {
        const char* text = arg != nullptr ? arg : "";
        const SendResult r = keyer.send(text, (uint8_t)strlen(text));
        if (r == SendResult::Busy) {
            fail(keyer, now, "NO_SPACE", name);
        } else if (r == SendResult::BadText) {
            fail(keyer, now, "BAD_ARG", name);
        }
    } else {
        fail(keyer, now, "UNKNOWN_CMD", name);
    }
}

} // namespace protocol
} // namespace core
