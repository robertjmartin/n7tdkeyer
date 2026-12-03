// The v2 opcode space and its two small enumerations. One place, so a byte
// exists once in the firmware.
#ifndef CORE_OPCODES_H
#define CORE_OPCODES_H

#include <stdint.h>

namespace core {

namespace op {

// Commands, app -> Keyer.
enum : uint8_t {
    kPing = 0x01,
    kId = 0x02,
    kCfgGet = 0x03,

    kSpd = 0x10,
    kModeA = 0x11,
    kModeB = 0x12,
    kSideOn = 0x13,
    kSideOff = 0x14,
    kMuteOn = 0x15,
    kMuteOff = 0x16,
    kTone = 0x17,
    kVol = 0x18,
    kPreemptOn = 0x19,
    kPreemptOff = 0x1A,
    kFspd = 0x1B,

    kSend = 0x20,
    kStop = 0x21,

    // Events, Keyer -> app.
    kReady = 0x80,
    kIdReply = 0x81,
    kPong = 0x82,
    kCfg = 0x83,
    kSpdEvent = 0x84,
    kTxApp = 0x90,
    kTxKey = 0x91,
    kTxMuted = 0x92,
    kAbort = 0x93,
    kErr = 0xA0,
};

} // namespace op

// ERR codes. 0x02 and 0x05 are retired, never reassigned, so nothing after
// them moves: a LEN above 120 and a frame that fails its CRC are both
// discarded before there is anything to answer.
namespace err {
enum : uint8_t {
    kNoSpace = 0x01,
    kUnknownOp = 0x03,
    kBadArg = 0x04,
    kBadLength = 0x06,
    kIdInUse = 0x07,
};
} // namespace err

// ABORT reasons. Reason 0 cannot occur while PADDLE_PREEMPT is cleared.
enum : uint8_t {
    kAbortPreempt = 0,
    kAbortStop = 1,
    kAbortError = 2,
};

} // namespace core

#endif // CORE_OPCODES_H
