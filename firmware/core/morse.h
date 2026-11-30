// International Morse table, both directions, shared by sending and paddle
// decoding. No string tables: symbols are packed into a uint16_t so the table
// costs three bytes an entry and no per-character flash reads.
#ifndef CORE_MORSE_H
#define CORE_MORSE_H

#include <stdint.h>

namespace core {

enum class TokKind : uint8_t { None, Char, Space, Prosign };

constexpr uint8_t kMaxElements = 6;

// One token as the protocol counts them: a character, a word gap, or a
// prosign. `code` holds the element sequence, `n` how many elements.
struct Tok {
    Tok() : kind(TokKind::None), ch(0), prosign(0), code(0), n(0) {}
    TokKind kind;
    char ch;
    uint8_t prosign;
    uint16_t code;
    uint8_t n;
};

namespace morse {

// Packed symbols: two bits each, first element in the low bits, 1 = dot and
// 2 = dash. Bits 12..14 hold the element count.
constexpr uint16_t pack(uint8_t n, uint8_t a, uint8_t b = 0, uint8_t c = 0,
                        uint8_t d = 0, uint8_t e = 0, uint8_t f = 0) {
    return (uint16_t)((uint16_t)(n << 12) | (uint16_t)a | (uint16_t)(b << 2) |
                      (uint16_t)(c << 4) | (uint16_t)(d << 6) |
                      (uint16_t)(e << 8) | (uint16_t)(f << 10));
}

inline bool is_dash(uint16_t code, uint8_t i) {
    return ((code >> (2 * i)) & 3u) == 2u;
}

constexpr uint8_t kProsignCount = 4;

// Character -> token. 'a'..'z' fold to uppercase; anything not in the table
// (space and prosigns have their own paths) returns false.
bool encode(char c, Tok* out);

// Prosign name ("AR", "SK", "BT", "KN") -> token.
bool prosign(const char* name, uint8_t len, Tok* out);

// Element sequence -> token. Characters are matched before prosigns, so a
// paddle sending "-...-" reports '=' and one sending ".-.-." reports '+';
// only SK and KN are reachable as prosigns from a paddle.
bool decode(uint16_t code, uint8_t n, Tok* out);

// Prosign name for a token's `prosign` index.
const char* prosign_name(uint8_t idx);

} // namespace morse
} // namespace core

#endif // CORE_MORSE_H
