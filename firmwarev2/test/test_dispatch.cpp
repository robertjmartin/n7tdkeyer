// Dispatch: every opcode, the length rule, out-of-range arguments, and the
// receiver's silence after three discarded frames.
#include "harness.h"

namespace test {
namespace {

bool cfg(const Rig& r, uint8_t wpm, uint8_t mode, uint8_t flags, uint8_t tone10, uint8_t vol,
         uint8_t fspd) {
    const uint8_t p[6] = {wpm, mode, flags, tone10, vol, fspd};
    return r.has_frame(core::op::kCfg, p, 6);
}

} // namespace

void dispatch_tests() {
    Rig r;

    begin("dispatch.ping_id");
    {
        r.reset();
        r.frame(core::op::kPing);
        CHECK_EQ("one frame", (int)fake::frames.size(), 1);
        if (!fake::frames.empty()) {
            CHECK_EQ("PONG", fake::frames[0].op, core::op::kPong);
            CHECK_EQ("no payload", fake::frames[0].len, 0);
        }

        r.clear();
        r.frame(core::op::kId);
        const uint8_t p[2] = {1, 1}; // protocol 1, firmware build 1
        CHECK(r.has_frame(core::op::kIdReply, p, 2));
    }

    begin("dispatch.cfg_defaults");
    {
        r.reset();
        r.frame(core::op::kCfgGet);
        // 20 WPM, mode B, sidetone on, mute off, pre-empt on, 600 Hz, vol 3,
        // Farnsworth off.
        CHECK_TRUE(cfg(r, 20, 1, 0x05, 60, 3, 0xFF), "default CFG");
    }

    begin("dispatch.settings");
    {
        r.reset();
        r.frame(core::op::kModeA);
        CHECK_TRUE(r.silent(), "MODE_A is not acknowledged");
        r.frame(core::op::kCfgGet);
        CHECK_TRUE(cfg(r, 20, 0, 0x05, 60, 3, 0xFF), "mode A");

        r.clear();
        r.frame(core::op::kModeB);
        r.frame(core::op::kCfgGet);
        CHECK_TRUE(cfg(r, 20, 1, 0x05, 60, 3, 0xFF), "mode B");

        r.clear();
        r.frame(core::op::kSideOff);
        CHECK_TRUE(r.silent(), "SIDE_OFF is not acknowledged");
        r.frame(core::op::kSideOn);
        CHECK_TRUE(r.silent(), "SIDE_ON is not acknowledged");
        r.frame(core::op::kCfgGet);
        CHECK_TRUE(cfg(r, 20, 1, 0x05, 60, 3, 0xFF), "sidetone back on");

        r.clear();
        r.frame(core::op::kMuteOn);
        r.frame(core::op::kCfgGet);
        CHECK_TRUE(cfg(r, 20, 1, 0x07, 60, 3, 0xFF), "mute on");

        r.clear();
        r.frame(core::op::kMuteOff);
        r.frame(core::op::kPreemptOff);
        r.frame(core::op::kCfgGet);
        CHECK_TRUE(cfg(r, 20, 1, 0x01, 60, 3, 0xFF), "mute and pre-empt off");

        r.clear();
        r.frame(core::op::kPreemptOn);
        r.frame(core::op::kCfgGet);
        CHECK_TRUE(cfg(r, 20, 1, 0x05, 60, 3, 0xFF), "pre-empt back on");
    }

    begin("dispatch.spd");
    {
        r.reset();
        r.arg1(core::op::kSpd, 25);
        const uint8_t p[1] = {25};
        CHECK(r.has_frame(core::op::kSpdEvent, p, 1));
        CHECK_EQ("wpm", r.keyer.config().wpm, 25);

        // Only 0 is refused: every other byte is a speed the keyer can execute.
        r.clear();
        r.arg1(core::op::kSpd, 0);
        CHECK(r.err(core::err::kBadArg, core::op::kSpd));
        CHECK_EQ("0 changes nothing", r.keyer.config().wpm, 25);
        CHECK_EQ("no SPD event", r.count(core::op::kSpdEvent), 0);

        r.clear();
        r.arg1(core::op::kSpd, 51);
        CHECK_EQ("51 accepted", r.keyer.config().wpm, 51);
        r.arg1(core::op::kSpd, 255);
        CHECK_EQ("255 accepted", r.keyer.config().wpm, 255);
    }

    begin("dispatch.tone_vol");
    {
        r.reset();
        r.arg1(core::op::kTone, 39);
        CHECK(r.err(core::err::kBadArg, core::op::kTone));
        CHECK_EQ("tone unchanged", r.keyer.config().tone_hz, 600);

        r.arg1(core::op::kTone, 40);
        CHECK_EQ("400 Hz floor", r.keyer.config().tone_hz, 400);
        r.arg1(core::op::kTone, 100);
        CHECK_EQ("1000 Hz ceiling", r.keyer.config().tone_hz, 1000);
        r.arg1(core::op::kTone, 101);
        CHECK(r.err(core::err::kBadArg, core::op::kTone));
        CHECK_EQ("still 1000", r.keyer.config().tone_hz, 1000);

        r.clear();
        r.arg1(core::op::kVol, 0);
        CHECK(r.err(core::err::kBadArg, core::op::kVol));
        r.arg1(core::op::kVol, 6);
        CHECK(r.err(core::err::kBadArg, core::op::kVol));
        r.arg1(core::op::kVol, 5);
        CHECK_EQ("vol 5", r.keyer.config().vol, 5);
    }

    begin("dispatch.fspd");
    {
        r.reset();
        r.arg1(core::op::kFspd, 15);
        CHECK_EQ("fspd", r.keyer.config().fspd, 15);
        CHECK_EQ("one frame", (int)fake::frames.size(), 1);
        CHECK_EQ("a CFG, not an event of its own", r.count(core::op::kCfg), 1);
        CHECK_TRUE(cfg(r, 20, 1, 0x05, 60, 3, 15), "FSPD answered with CFG");

        r.clear();
        r.arg1(core::op::kFspd, 0);
        CHECK(r.err(core::err::kBadArg, core::op::kFspd));
        CHECK_EQ("0 changes nothing", r.keyer.config().fspd, 15);

        r.clear();
        r.arg1(core::op::kFspd, 0xFF);
        CHECK_EQ("FF is off", r.keyer.config().fspd, 0xFF);
        CHECK_TRUE(cfg(r, 20, 1, 0x05, 60, 3, 0xFF), "CFG reads as off");
    }

    begin("dispatch.bad_length");
    {
        r.reset();
        r.frame(core::op::kSpd); // no value
        CHECK(r.err(core::err::kBadLength, core::op::kSpd));

        r.clear();
        const uint8_t one[1] = {0};
        r.frame(core::op::kPing, one, 1); // PING takes nothing
        CHECK(r.err(core::err::kBadLength, core::op::kPing));

        r.clear();
        r.frame(core::op::kModeA, one, 1);
        CHECK(r.err(core::err::kBadLength, core::op::kModeA));

        r.clear();
        r.frame(core::op::kSend, nullptr, 0); // no id at all
        CHECK(r.err(core::err::kBadLength, core::op::kSend));
    }

    begin("dispatch.unknown_op");
    {
        r.reset();
        r.frame(0x44);
        CHECK(r.err(core::err::kUnknownOp, 0x44));
        CHECK_EQ("one answer", (int)fake::frames.size(), 1);

        // Reserved ranges are not commands; the detail byte names what arrived.
        r.clear();
        r.frame(0xA1);
        CHECK(r.err(core::err::kUnknownOp, 0xA1));
    }

    begin("dispatch.silence");
    {
        r.reset();
        for (int i = 0; i < core::kSilenceAfter; i++) {
            r.bad_frame(core::op::kId);
        }
        CHECK_EQ("discards counted", (int)r.link.discards(), (int)core::kSilenceAfter);

        // The frame that clears the count is executed but not answered.
        r.clear();
        r.frame(core::op::kId);
        CHECK_TRUE(fake::frames.empty(), "no answer after three discards");

        // The next one is answered again.
        r.frame(core::op::kId);
        const uint8_t p[2] = {1, 1};
        CHECK(r.has_frame(core::op::kIdReply, p, 2));
    }

    begin("dispatch.quiet_executes");
    {
        // A command that arrives while the receiver is silent still takes
        // effect; only its answer is withheld.
        r.reset();
        for (int i = 0; i < core::kSilenceAfter; i++) {
            r.bad_frame(core::op::kId);
        }
        r.clear();
        r.arg1(core::op::kSpd, 30);
        CHECK_TRUE(fake::frames.empty(), "no SPD event while silent");
        CHECK_EQ("speed applied", r.keyer.config().wpm, 30);

        r.frame(core::op::kCfgGet);
        CHECK_TRUE(cfg(r, 30, 1, 0x05, 60, 3, 0xFF), "CFG shows the speed");
    }

    begin("dispatch.dirty_stream");
    {
        // Junk before the marker is free; junk after it costs the frame, and
        // the receiver still finds the one behind it.
        r.reset();
        const uint8_t junk[5] = {0x00, 0x11, 0x22, 0x33, 0x44};
        r.raw(junk, 5);
        r.frame(core::op::kPing);
        CHECK_EQ("PONG", r.count(core::op::kPong), 1);
        CHECK_EQ("no ERR", r.count(core::op::kErr), 0);
    }
}

} // namespace test
