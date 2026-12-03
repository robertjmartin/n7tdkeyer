// Framing: CRC golden vectors from the protocol document, the wire format,
// and the receiver's discard and resync rules.
#include "harness.h"

namespace test {
namespace {

void build(uint8_t op, const uint8_t* payload, uint8_t n, uint8_t* out) {
    out[0] = core::kMarker;
    out[1] = op;
    out[2] = n;
    for (uint8_t i = 0; i < n; i++) {
        out[3 + i] = payload[i];
    }
    out[3 + n] = fake::crc(&out[1], (uint8_t)(n + 2));
}

// Feeds a byte run and returns how many frames were delivered.
uint8_t deliver(core::FrameReader& r, const uint8_t* p, uint8_t n) {
    uint8_t frames = 0;
    for (uint8_t i = 0; i < n; i++) {
        if (r.feed(p[i]) == core::FrameReader::Result::Frame) {
            frames++;
        }
    }
    return frames;
}

} // namespace

void frame_tests() {
    // Every frame the protocol document prints, checked against the same CRC
    // the firmware computes. These are the app's own examples, so a firmware
    // that passes them speaks the published wire.
    begin("crc8.golden");
    {
        struct Vec {
            const char* name;
            uint8_t n;
            uint8_t bytes[20];
            uint8_t crc;
        };
        static const Vec vecs[] = {
            {"ID", 2, {0x02, 0x00}, 0x2A},
            {"ID reply", 4, {0x81, 0x02, 0x01, 0x01}, 0xE3},
            {"SPD 25", 3, {0x10, 0x01, 0x19}, 0xF8},
            {"SPD reply", 3, {0x84, 0x01, 0x19}, 0xFA},
            {"READY", 3, {0x80, 0x01, 0x01}, 0x19},
            {"CFG_GET", 2, {0x03, 0x00}, 0x3F},
            {"MODE_B", 2, {0x12, 0x00}, 0x7D},
            {"TONE 600", 3, {0x17, 0x01, 0x3C}, 0x15},
            {"PREEMPT_OFF", 2, {0x1A, 0x00}, 0xD5},
            {"FSPD 15", 3, {0x1B, 0x01, 0x0F}, 0x76},
            {"TXKEY K", 3, {0x91, 0x01, 0x4B}, 0x21},
            {"TXAPP id0 seq17 K rem0", 6, {0x90, 0x04, 0x00, 0x11, 0x4B, 0x00}, 0xF8},
            {"TXAPP id0 seq1 C rem16", 6, {0x90, 0x04, 0x00, 0x01, 0x43, 0x10}, 0x82},
            {"STOP", 2, {0x21, 0x00}, 0xBB},
            {"ABORT 0 stop", 4, {0x93, 0x02, 0x00, 0x01}, 0xBD},
            {"ABORT 1 stop", 4, {0x93, 0x02, 0x01, 0x01}, 0xA8},
            {"ERR BAD_ARG SPD", 4, {0xA0, 0x02, 0x04, 0x10}, 0x0D},
            {"ERR ID_IN_USE SEND", 4, {0xA0, 0x02, 0x07, 0x20}, 0xA2},
            {"SEND <", 4, {0x20, 0x02, 0x00, 0x3C}, 0xAC},
            {"CFG 25 B SIDE MUTE PREEMPT 600 3 off", 8,
             {0x83, 0x06, 0x19, 0x01, 0x07, 0x3C, 0x03, 0xFF}, 0x69},
            {"SEND CQ POTA DE N7TD K", 20,
             {0x20, 0x12, 0x00, 0x43, 0x51, 0x00, 0x50, 0x4F, 0x54, 0x41, 0x00, 0x44, 0x45,
              0x00, 0x4E, 0x37, 0x54, 0x44, 0x00, 0x4B},
             0x9F},
        };
        for (size_t i = 0; i < sizeof vecs / sizeof vecs[0]; i++) {
            check(core::crc8(vecs[i].bytes, vecs[i].n), vecs[i].crc, vecs[i].name, __LINE__);
        }
    }

    begin("frame.emit");
    {
        Rig r;
        r.reset();
        r.frame(core::op::kId);
        const std::string want("\x7e\x81\x02\x01\x01\xe3", 6);
        CHECK_STR("ID reply on the wire", fake::wire, want);
        CHECK_EQ("decoded frames", (int)fake::frames.size(), 1);
        CHECK_EQ("malformed", fake::malformed, 0);

        // A frame with an argument, and the length byte counted from the
        // payload alone.
        r.clear();
        r.arg1(core::op::kSpd, 25);
        CHECK_EQ("SPD event", (int)fake::frames.size(), 1);
        if (!fake::frames.empty()) {
            CHECK_EQ("op", fake::frames[0].op, core::op::kSpdEvent);
            CHECK_EQ("len", fake::frames[0].len, 1);
            CHECK_EQ("wpm", fake::frames[0].payload[0], 25);
        }
    }

    begin("frame.read");
    {
        uint8_t f[8];
        const uint8_t p[2] = {1, 1};
        build(core::op::kIdReply, p, 2, f);

        core::FrameReader reader;
        reader.reset();
        CHECK_EQ("ID reply decoded", deliver(reader, f, 6), 1);
        CHECK_EQ("op", reader.op(), core::op::kIdReply);
        CHECK_EQ("len", reader.len(), 2);
        CHECK_EQ("payload 0", reader.payload()[0], 1);
        CHECK_EQ("payload 1", reader.payload()[1], 1);

        // A frame as the first thing on a line that has been wandering: the
        // bytes before the marker cost nothing.
        reader.reset();
        const uint8_t junk[4] = {0x00, 0xFF, 0x7F, 0x12};
        (void)deliver(reader, junk, 4);
        CHECK_EQ("aligned after junk", deliver(reader, f, 6), 1);
    }

    begin("frame.crc");
    {
        uint8_t f[8];
        const uint8_t p[2] = {1, 1};
        build(core::op::kIdReply, p, 2, f);
        f[5] = (uint8_t)(f[5] ^ 0x01); // flip a CRC bit

        core::FrameReader reader;
        reader.reset();
        CHECK_EQ("bad CRC delivered nothing", deliver(reader, f, 6), 0);

        // The reader is hunting again, and the next frame is fine.
        uint8_t g[8];
        build(core::op::kIdReply, p, 2, g);
        CHECK_EQ("recovers", deliver(reader, g, 6), 1);
    }

    begin("frame.marker_in_payload");
    {
        // 0x7E is not reserved inside a payload: once OP and LEN are read the
        // receiver counts bytes without inspecting them.
        const uint8_t p[4] = {0x01, 0x7E, 0x00, 0x7E};
        uint8_t f[8];
        build(core::op::kSend, p, 4, f);
        core::FrameReader reader;
        reader.reset();
        CHECK_EQ("delivered", deliver(reader, f, 8), 1);
        CHECK_EQ("len", reader.len(), 4);
        CHECK_EQ("marker kept as data", reader.payload()[1], 0x7E);
        CHECK_EQ("last byte", reader.payload()[3], 0x7E);
    }

    begin("frame.length");
    {
        // LEN over 120: discarded silently, and the reader is hunting again.
        const uint8_t over[3] = {core::kMarker, 0x10, 121};
        core::FrameReader reader;
        reader.reset();
        CHECK_EQ("LEN 121 delivered nothing", deliver(reader, over, 3), 0);

        // A good frame behind it is still delivered: recovery is the next
        // frame, not this one.
        const uint8_t p[2] = {1, 1};
        uint8_t f[8];
        build(core::op::kIdReply, p, 2, f);
        CHECK_EQ("resynced", deliver(reader, f, 6), 1);
        CHECK_EQ("op", reader.op(), core::op::kIdReply);
    }

    begin("frame.repeat_marker");
    {
        // 7E 7E costs nothing: a repeated marker is still just a marker.
        uint8_t f[8];
        const uint8_t p[2] = {1, 1};
        build(core::op::kIdReply, p, 2, f);
        uint8_t pair[9];
        pair[0] = core::kMarker;
        pair[1] = core::kMarker;
        memcpy(pair + 2, f, 6);

        core::FrameReader reader;
        reader.reset();
        CHECK_EQ("extra markers ignored", deliver(reader, pair, 8), 1);
        CHECK_EQ("op", reader.op(), core::op::kIdReply);
    }

    begin("frame.max_payload");
    {
        // 120 payload bytes is the longest frame: 124 on the wire.
        uint8_t p[120];
        for (uint8_t i = 0; i < 120; i++) {
            p[i] = (uint8_t)(0x21 + (i % 90));
        }
        uint8_t f[124];
        build(core::op::kSend, p, 120, f);

        core::FrameReader reader;
        reader.reset();
        CHECK_EQ("delivered", deliver(reader, f, 124), 1);
        CHECK_EQ("len", reader.len(), 120);
        CHECK_EQ("last byte", reader.payload()[119], p[119]);
    }
}

} // namespace test
