#include "core/morse.h"

namespace core {
namespace morse {
namespace {

constexpr uint8_t D = 1; // dot
constexpr uint8_t X = 2; // dash

// The table lives in code, not in a const array: on AVR a const array is
// copied into SRAM at startup, and this core has a tight SRAM budget.
// Immediates in a switch cost flash instead, of which both parts have plenty.
bool lookup_char(char c, uint16_t* code) {
    switch (c) {
    case 'A': *code = seq(D, X); return true;
    case 'B': *code = seq(X, D, D, D); return true;
    case 'C': *code = seq(X, D, X, D); return true;
    case 'D': *code = seq(X, D, D); return true;
    case 'E': *code = seq(D); return true;
    case 'F': *code = seq(D, D, X, D); return true;
    case 'G': *code = seq(X, X, D); return true;
    case 'H': *code = seq(D, D, D, D); return true;
    case 'I': *code = seq(D, D); return true;
    case 'J': *code = seq(D, X, X, X); return true;
    case 'K': *code = seq(X, D, X); return true;
    case 'L': *code = seq(D, X, D, D); return true;
    case 'M': *code = seq(X, X); return true;
    case 'N': *code = seq(X, D); return true;
    case 'O': *code = seq(X, X, X); return true;
    case 'P': *code = seq(D, X, X, D); return true;
    case 'Q': *code = seq(X, X, D, X); return true;
    case 'R': *code = seq(D, X, D); return true;
    case 'S': *code = seq(D, D, D); return true;
    case 'T': *code = seq(X); return true;
    case 'U': *code = seq(D, D, X); return true;
    case 'V': *code = seq(D, D, D, X); return true;
    case 'W': *code = seq(D, X, X); return true;
    case 'X': *code = seq(X, D, D, X); return true;
    case 'Y': *code = seq(X, D, X, X); return true;
    case 'Z': *code = seq(X, X, D, D); return true;
    case '0': *code = seq(X, X, X, X, X); return true;
    case '1': *code = seq(D, X, X, X, X); return true;
    case '2': *code = seq(D, D, X, X, X); return true;
    case '3': *code = seq(D, D, D, X, X); return true;
    case '4': *code = seq(D, D, D, D, X); return true;
    case '5': *code = seq(D, D, D, D, D); return true;
    case '6': *code = seq(X, D, D, D, D); return true;
    case '7': *code = seq(X, X, D, D, D); return true;
    case '8': *code = seq(X, X, X, D, D); return true;
    case '9': *code = seq(X, X, X, X, D); return true;
    case '.': *code = seq(D, X, D, X, D, X); return true;
    case ',': *code = seq(X, X, D, D, X, X); return true;
    case '?': *code = seq(D, D, X, X, D, D); return true;
    case '/': *code = seq(X, D, D, X, D); return true;
    case '-': *code = seq(X, D, D, D, D, X); return true;
    case '(': *code = seq(X, D, X, X, D); return true;
    case ')': *code = seq(X, D, X, X, D, X); return true;
    case '=': *code = seq(X, D, D, D, X); return true;
    case '+': *code = seq(D, X, D, X, D); return true;
    case ':': *code = seq(X, X, X, D, D, D); return true;
    case '_': *code = seq(D, D, X, X, D, X); return true;
    case '"': *code = seq(D, X, D, D, X, D); return true;
    case '\'': *code = seq(D, X, X, X, X, D); return true;
    case '@': *code = seq(D, X, X, D, X, D); return true;
    default: return false;
    }
}

// A paddle's element sequence -> character. '+' and '=' are reachable here
// because they share their sequences with the AR and BT prosigns, which are
// handled after the characters.
bool lookup_code(uint16_t code, char* ch) {
    switch (code) {
    case seq(D, X): *ch = 'A'; return true;
    case seq(X, D, D, D): *ch = 'B'; return true;
    case seq(X, D, X, D): *ch = 'C'; return true;
    case seq(X, D, D): *ch = 'D'; return true;
    case seq(D): *ch = 'E'; return true;
    case seq(D, D, X, D): *ch = 'F'; return true;
    case seq(X, X, D): *ch = 'G'; return true;
    case seq(D, D, D, D): *ch = 'H'; return true;
    case seq(D, D): *ch = 'I'; return true;
    case seq(D, X, X, X): *ch = 'J'; return true;
    case seq(X, D, X): *ch = 'K'; return true;
    case seq(D, X, D, D): *ch = 'L'; return true;
    case seq(X, X): *ch = 'M'; return true;
    case seq(X, D): *ch = 'N'; return true;
    case seq(X, X, X): *ch = 'O'; return true;
    case seq(D, X, X, D): *ch = 'P'; return true;
    case seq(X, X, D, X): *ch = 'Q'; return true;
    case seq(D, X, D): *ch = 'R'; return true;
    case seq(D, D, D): *ch = 'S'; return true;
    case seq(X): *ch = 'T'; return true;
    case seq(D, D, X): *ch = 'U'; return true;
    case seq(D, D, D, X): *ch = 'V'; return true;
    case seq(D, X, X): *ch = 'W'; return true;
    case seq(X, D, D, X): *ch = 'X'; return true;
    case seq(X, D, X, X): *ch = 'Y'; return true;
    case seq(X, X, D, D): *ch = 'Z'; return true;
    case seq(X, X, X, X, X): *ch = '0'; return true;
    case seq(D, X, X, X, X): *ch = '1'; return true;
    case seq(D, D, X, X, X): *ch = '2'; return true;
    case seq(D, D, D, X, X): *ch = '3'; return true;
    case seq(D, D, D, D, X): *ch = '4'; return true;
    case seq(D, D, D, D, D): *ch = '5'; return true;
    case seq(X, D, D, D, D): *ch = '6'; return true;
    case seq(X, X, D, D, D): *ch = '7'; return true;
    case seq(X, X, X, D, D): *ch = '8'; return true;
    case seq(X, X, X, X, D): *ch = '9'; return true;
    case seq(D, X, D, X, D, X): *ch = '.'; return true;
    case seq(X, X, D, D, X, X): *ch = ','; return true;
    case seq(D, D, X, X, D, D): *ch = '?'; return true;
    case seq(X, D, D, X, D): *ch = '/'; return true;
    case seq(X, D, D, D, D, X): *ch = '-'; return true;
    case seq(X, D, X, X, D): *ch = '('; return true;
    case seq(X, D, X, X, D, X): *ch = ')'; return true;
    case seq(X, D, D, D, X): *ch = '='; return true;
    case seq(D, X, D, X, D): *ch = '+'; return true;
    case seq(X, X, X, D, D, D): *ch = ':'; return true;
    case seq(D, D, X, X, D, X): *ch = '_'; return true;
    case seq(D, X, D, D, X, D): *ch = '"'; return true;
    case seq(D, X, X, X, X, D): *ch = '\''; return true;
    case seq(D, X, X, D, X, D): *ch = '@'; return true;
    default: return false;
    }
}

// AR, BT and KN are omitted: their sequences belong to '+', '=' and '(' first.
// SK and BK have no character of their own, so a paddle reaches them.
bool lookup_prosign_code(uint16_t code, uint8_t* token) {
    if (code == seq(D, D, D, X, D, X)) {
        *token = kTokSK;
        return true;
    }
    if (code == seq(X, D, D, D, X, D, X)) {
        *token = kTokBK;
        return true;
    }
    return false;
}

bool lookup_prosign(uint8_t token, uint16_t* code) {
    switch (token) {
    case kTokAR: *code = seq(D, X, D, X, D); return true;
    case kTokSK: *code = seq(D, D, D, X, D, X); return true;
    case kTokBT: *code = seq(X, D, D, D, X); return true;
    case kTokKN: *code = seq(X, D, X, X, D); return true;
    case kTokBK: *code = seq(X, D, D, D, X, D, X); return true;
    default: return false;
    }
}

char upper(char c) { return (c >= 'a' && c <= 'z') ? (char)(c - 32) : c; }

} // namespace

uint8_t length(uint16_t code) {
    uint8_t n = 0;
    while (n < kMaxElements && ((code >> (2 * n)) & 3u) != 0) {
        n = (uint8_t)(n + 1);
    }
    return n;
}

bool is_dash(uint16_t code, uint8_t i) {
    return ((code >> (2 * i)) & 3u) == 2u;
}

bool pattern(uint8_t token, uint16_t* code, uint8_t* n) {
    if (token == kTokSpace) {
        *code = 0;
        *n = 0;
        return true;
    }
    uint16_t c = 0;
    if (!lookup_prosign(token, &c)) {
        if (token < 0x21 || token > 0x7E) {
            return false;
        }
        if (!lookup_char(upper((char)token), &c)) {
            return false;
        }
    }
    *code = c;
    *n = length(c);
    return true;
}

bool sendable(uint8_t token) {
    uint16_t code = 0;
    uint8_t n = 0;
    return pattern(token, &code, &n);
}

bool token_of_pattern(uint16_t code, uint8_t n, uint8_t* token) {
    if (n == 0 || n > kMaxElements || length(code) != n) {
        return false;
    }
    char ch = 0;
    if (lookup_code(code, &ch)) {
        *token = (uint8_t)ch;
        return true;
    }
    return lookup_prosign_code(code, token);
}

const char* prosign_name(uint8_t token) {
    switch (token) {
    case kTokAR: return "AR";
    case kTokSK: return "SK";
    case kTokBT: return "BT";
    case kTokKN: return "KN";
    case kTokBK: return "BK";
    default: return "";
    }
}

} // namespace morse
} // namespace core
