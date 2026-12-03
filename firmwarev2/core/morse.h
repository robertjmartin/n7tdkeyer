// International Morse, both directions, plus the protocol's one-byte tokens.
//
// A token is one character, one word gap, or one prosign, and it is one byte in
// both directions: the same table encodes a SEND payload and decodes a TXAPP,
// TXKEY or TXMUTED event. Nothing printable is syntax any more: a '<' is an
// ordinary character byte the keyer carries and then refuses for want of a
// pattern.
#ifndef CORE_MORSE_H
#define CORE_MORSE_H

#include <stdint.h>

namespace core {

// keyer_protocol_v2.md, "Tokens". 0x00-0x1F are ASCII's control band, so the
// symbols live there and every printable code but 0x20 stays a character.
enum : uint8_t {
    kTokSpace = 0x00,
    kTokAR = 0x01,
    kTokSK = 0x02,
    kTokBT = 0x03,
    kTokKN = 0x04,
    kTokBK = 0x05,
};

// BK is seven elements, the longest token: better than a paddle sending
// something the codec cannot hold.
constexpr uint8_t kMaxElements = 8;

namespace morse {

// Elements packed two bits each, first element in the low bits: 1 dot,
// 2 dash, 0 unused. At most seven elements fit, so the count is derived from
// the code rather than stored beside it.
constexpr uint16_t seq(uint8_t a, uint8_t b = 0, uint8_t c = 0, uint8_t d = 0,
                       uint8_t e = 0, uint8_t f = 0, uint8_t g = 0) {
    return (uint16_t)((uint16_t)a | (uint16_t)(b << 2) | (uint16_t)(c << 4) |
                      (uint16_t)(d << 6) | (uint16_t)(e << 8) |
                      (uint16_t)(f << 10) | (uint16_t)(g << 12));
}

uint8_t length(uint16_t code);
bool is_dash(uint16_t code, uint8_t i);

// Token byte -> element sequence. The word gap is a token with no elements:
// n is 0 and the call succeeds. False means the byte is not sendable.
bool pattern(uint8_t token, uint16_t* code, uint8_t* n);

// A SEND payload byte this keyer can put on the air: the word gap, the five
// prosigns, or a printable with a pattern. 0x06-0x1F, 0x20, 0x7F and above are
// refused, and so is a printable with no pattern ('<', '>', '~').
bool sendable(uint8_t token);

// A decoded paddle sequence -> token byte. Characters are matched before
// prosigns, so a paddle sending .-.-. reports '+', -...- reports '=' and
// -.--. reports '('. SK and BK are the prosigns a paddle can reach; AR, BT and
// KN all share a character's sequence.
bool token_of_pattern(uint16_t code, uint8_t n, uint8_t* token);

// Prosign token -> name, for a debug tap or a test failure message.
const char* prosign_name(uint8_t token);

} // namespace morse
} // namespace core

#endif // CORE_MORSE_H
