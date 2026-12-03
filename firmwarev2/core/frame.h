// The v2 frame: 0x7E, opcode, length, LEN payload bytes, CRC-8/ATM.
//
// The receiver is the five-state machine from keyer_protocol_v2.md: hunt for
// the marker, read OP, read LEN, read LEN bytes, read CRC. Everything before
// the first marker is discarded, which is how boot and reconnect alignment
// solve themselves. The marker is not part of OP, is not counted by LEN, and is
// not covered by the CRC.
//
// Framing lives here rather than in the HAL on purpose: the CRC, the resync and
// the length rules are the parts worth testing on a host, and a HAL that owned
// them would need a second copy in the tests. hal/ owns the byte pipe; this
// module owns the frame.
#ifndef CORE_FRAME_H
#define CORE_FRAME_H

#include <stdint.h>

namespace core {

constexpr uint8_t kMarker = 0x7E;
constexpr uint8_t kMaxPayload = 120;
constexpr uint8_t kMaxFrame = (uint8_t)(kMaxPayload + 4);

// CRC-8/ATM: poly 0x07, init 0x00, no reflection, no final XOR. Computed over
// OP, LEN and the payload, never over the marker.
uint8_t crc8(const uint8_t* p, uint8_t n);

// Build a frame in one buffer and hand it to the HAL whole. A frame that does
// not fit the transmit queue is dropped, never split: half a frame costs the
// app its alignment until the next marker.
void emit_frame(uint8_t op, const uint8_t* payload, uint8_t len);

class FrameReader {
  public:
    enum class Result : uint8_t {
        None,    // still assembling
        Frame,   // a frame passed its CRC; op()/len()/payload() are valid
        Discard, // the frame was thrown away silently; the caller counts it
    };

    void reset();
    Result feed(uint8_t b);

    uint8_t op() const { return op_; }
    uint8_t len() const { return len_; }
    const uint8_t* payload() const { return payload_; }

  private:
    enum class St : uint8_t { Hunt, Op, Len, Payload, Crc };

    St st_ = St::Hunt;
    uint8_t op_ = 0;
    uint8_t len_ = 0;
    uint8_t pos_ = 0;
    uint8_t crc_ = 0;
    uint8_t payload_[kMaxPayload];
};

} // namespace core

#endif // CORE_FRAME_H
