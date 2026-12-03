#include "core/dispatch.h"

#include "core/events.h"
#include "core/opcodes.h"

namespace core {
namespace {

bool length_ok(Keyer& keyer, uint8_t got, uint8_t want, uint8_t op, uint32_t now) {
    if (got == want) {
        return true;
    }
    events::err(err::kBadLength, op);
    keyer.error(now);
    return false;
}

void fail(Keyer& keyer, uint32_t now, uint8_t code, uint8_t op) {
    events::err(code, op);
    keyer.error(now);
}

} // namespace

void dispatch(Keyer& keyer, uint8_t op, const uint8_t* p, uint8_t len, uint32_t now) {
    switch (op) {
    case op::kPing:
        if (length_ok(keyer, len, 0, op, now)) {
            events::pong();
        }
        return;

    case op::kId:
        if (length_ok(keyer, len, 0, op, now)) {
            events::id();
        }
        return;

    case op::kCfgGet:
        if (length_ok(keyer, len, 0, op, now)) {
            events::cfg(keyer.config());
        }
        return;

    // On/off is never an argument: each edge is its own opcode, so it cannot be
    // half-applied and there is no value for a corrupted byte to land on.
    case op::kModeA:
        if (length_ok(keyer, len, 0, op, now)) {
            keyer.set_mode(IambicMode::A);
        }
        return;

    case op::kModeB:
        if (length_ok(keyer, len, 0, op, now)) {
            keyer.set_mode(IambicMode::B);
        }
        return;

    case op::kSideOn:
        if (length_ok(keyer, len, 0, op, now)) {
            keyer.set_side(true);
        }
        return;

    case op::kSideOff:
        if (length_ok(keyer, len, 0, op, now)) {
            keyer.set_side(false);
        }
        return;

    case op::kMuteOn:
        if (length_ok(keyer, len, 0, op, now)) {
            keyer.set_mute(true);
        }
        return;

    case op::kMuteOff:
        if (length_ok(keyer, len, 0, op, now)) {
            keyer.set_mute(false);
        }
        return;

    case op::kPreemptOn:
        if (length_ok(keyer, len, 0, op, now)) {
            keyer.set_preempt(true);
        }
        return;

    case op::kPreemptOff:
        if (length_ok(keyer, len, 0, op, now)) {
            keyer.set_preempt(false);
        }
        return;

    case op::kSpd:
        if (!length_ok(keyer, len, 1, op, now)) {
            return;
        }
        // 0 is the only value refused: every other byte is a speed the keyer
        // can execute.
        if (p[0] == 0 || !keyer.set_speed(p[0])) {
            fail(keyer, now, err::kBadArg, op);
            return;
        }
        events::spd(keyer.config().wpm);
        return;

    case op::kTone:
        if (!length_ok(keyer, len, 1, op, now)) {
            return;
        }
        // Hz/10, and 400-1000 Hz is what the sidetone is specified for even
        // though the byte reaches 2550 Hz.
        if (p[0] < 40 || p[0] > 100 || !keyer.set_tone((uint16_t)(p[0] * 10u))) {
            fail(keyer, now, err::kBadArg, op);
        }
        return;

    case op::kVol:
        if (!length_ok(keyer, len, 1, op, now)) {
            return;
        }
        if (!keyer.set_volume(p[0])) {
            fail(keyer, now, err::kBadArg, op);
        }
        return;

    case op::kFspd:
        if (!length_ok(keyer, len, 1, op, now)) {
            return;
        }
        if (!keyer.set_farnsworth(p[0])) {
            fail(keyer, now, err::kBadArg, op);
            return;
        }
        // FSPD answers with CFG: the keying timing changed, and the full
        // config is what the app can act on.
        events::cfg(keyer.config());
        return;

    case op::kSend: {
        // id and at least one token. An empty SEND is BAD_ARG, not BAD_LENGTH:
        // the length is legal, but nothing would key and no completion could be
        // reported.
        if (len < 1) {
            fail(keyer, now, err::kBadLength, op);
            return;
        }
        switch (keyer.send(p[0], p + 1, (uint8_t)(len - 1))) {
        case SendResult::Accepted:
            return;
        case SendResult::BadArg:
            fail(keyer, now, err::kBadArg, op);
            return;
        case SendResult::IdInUse:
            fail(keyer, now, err::kIdInUse, op);
            return;
        case SendResult::NoSpace:
            fail(keyer, now, err::kNoSpace, op);
            return;
        }
        return;
    }

    case op::kStop:
        if (length_ok(keyer, len, 0, op, now)) {
            keyer.stop();
        }
        return;

    default:
        // A well-formed frame, so it is answered; the opcode byte is what the
        // app gets back.
        fail(keyer, now, err::kUnknownOp, op);
        return;
    }
}

} // namespace core
