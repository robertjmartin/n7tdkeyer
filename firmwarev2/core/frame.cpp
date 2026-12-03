#include "core/frame.h"

#include "hal/hal.h"

namespace core {
namespace {

uint8_t step(uint8_t c, uint8_t b) {
    c = (uint8_t)(c ^ b);
    for (uint8_t i = 0; i < 8; i++) {
        c = (c & 0x80u) ? (uint8_t)((c << 1) ^ 0x07u) : (uint8_t)(c << 1);
    }
    return c;
}

// One frame buffer, reused: the HAL copies a frame into its transmit ring
// before returning, so nothing above this holds a pointer to it.
uint8_t g_frame[kMaxFrame];

} // namespace

uint8_t crc8(const uint8_t* p, uint8_t n) {
    uint8_t c = 0;
    while (n-- > 0) {
        c = step(c, *p++);
    }
    return c;
}

void emit_frame(uint8_t op, const uint8_t* payload, uint8_t len) {
    if (len > kMaxPayload) {
        return;
    }
    g_frame[0] = kMarker;
    g_frame[1] = op;
    g_frame[2] = len;
    for (uint8_t i = 0; i < len; i++) {
        g_frame[3 + i] = payload[i];
    }
    g_frame[3 + len] = crc8(&g_frame[1], (uint8_t)(len + 2));
    hal::write_bytes(g_frame, (uint8_t)(len + 4));
}

void FrameReader::reset() {
    st_ = St::Hunt;
    op_ = 0;
    len_ = 0;
    pos_ = 0;
    crc_ = 0;
}

FrameReader::Result FrameReader::feed(uint8_t b) {
    switch (st_) {
    case St::Hunt:
        if (b == kMarker) {
            st_ = St::Op;
        }
        return Result::None;

    case St::Op:
        // A marker here is another marker, not an opcode: 7E 7E costs nothing.
        if (b == kMarker) {
            return Result::None;
        }
        op_ = b;
        crc_ = step(0, b);
        st_ = St::Len;
        return Result::None;

    case St::Len:
        len_ = b;
        if (len_ > kMaxPayload) {
            st_ = St::Hunt;
            return Result::Discard;
        }
        crc_ = step(crc_, b);
        pos_ = 0;
        st_ = (len_ == 0) ? St::Crc : St::Payload;
        return Result::None;

    case St::Payload:
        payload_[pos_] = b;
        pos_ = (uint8_t)(pos_ + 1);
        crc_ = step(crc_, b);
        if (pos_ >= len_) {
            st_ = St::Crc;
        }
        return Result::None;

    case St::Crc:
    default:
        st_ = St::Hunt;
        return (b == crc_) ? Result::Frame : Result::Discard;
    }
}

} // namespace core
