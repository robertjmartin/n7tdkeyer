#include "core/events.h"

#include "core/frame.h"
#include "core/opcodes.h"
#include "core/version.h"

namespace core {
namespace events {
namespace {

bool g_quiet = false;

// CFG flags: bit 0 sidetone, bit 1 mute, bit 2 PADDLE_PREEMPT, bits 3-7 zero.
uint8_t flags(const Config& c) {
    uint8_t f = 0;
    if (c.side) {
        f = (uint8_t)(f | 0x01u);
    }
    if (c.mute) {
        f = (uint8_t)(f | 0x02u);
    }
    if (c.preempt) {
        f = (uint8_t)(f | 0x04u);
    }
    return f;
}

} // namespace

void set_quiet(bool quiet) { g_quiet = quiet; }

void ready() {
    if (g_quiet) {
        return;
    }
    const uint8_t p[1] = {version::kProtocol};
    emit_frame(op::kReady, p, 1);
}

void id() {
    if (g_quiet) {
        return;
    }
    const uint8_t p[2] = {version::kProtocol, version::kFirmware};
    emit_frame(op::kIdReply, p, 2);
}

void pong() {
    if (g_quiet) {
        return;
    }
    emit_frame(op::kPong, nullptr, 0);
}

void cfg(const Config& c) {
    if (g_quiet) {
        return;
    }
    const uint8_t p[6] = {
        c.wpm,
        (uint8_t)(c.mode == IambicMode::A ? 0 : 1),
        flags(c),
        (uint8_t)(c.tone_hz / 10u),
        c.vol,
        c.fspd,
    };
    emit_frame(op::kCfg, p, 6);
}

void spd(uint8_t wpm) {
    if (g_quiet) {
        return;
    }
    const uint8_t p[1] = {wpm};
    emit_frame(op::kSpdEvent, p, 1);
}

void txapp(uint8_t id, uint8_t seq, uint8_t token, uint8_t rem) {
    if (g_quiet) {
        return;
    }
    const uint8_t p[4] = {id, seq, token, rem};
    emit_frame(op::kTxApp, p, 4);
}

void txkey(uint8_t token) {
    if (g_quiet) {
        return;
    }
    const uint8_t p[1] = {token};
    emit_frame(op::kTxKey, p, 1);
}

void txmuted(uint8_t token) {
    if (g_quiet) {
        return;
    }
    const uint8_t p[1] = {token};
    emit_frame(op::kTxMuted, p, 1);
}

void abort(uint8_t id, uint8_t reason) {
    if (g_quiet) {
        return;
    }
    const uint8_t p[2] = {id, reason};
    emit_frame(op::kAbort, p, 2);
}

void err(uint8_t code, uint8_t detail) {
    if (g_quiet) {
        return;
    }
    const uint8_t p[2] = {code, detail};
    emit_frame(op::kErr, p, 2);
}

} // namespace events
} // namespace core
