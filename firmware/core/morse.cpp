#include "core/morse.h"

namespace core {
namespace morse {
namespace {

constexpr uint8_t D = 1; // dot
constexpr uint8_t X = 2; // dash

// The table lives in code, not in a const array: on AVR a const array is
// copied into SRAM at startup, and this core has a 500-byte budget. Immediates
// in a switch cost flash instead, of which both parts have plenty.
bool lookup_char(char c, uint16_t* code) {
    switch (c) {
    case 'A': *code = pack(2, D, X); return true;
    case 'B': *code = pack(4, X, D, D, D); return true;
    case 'C': *code = pack(4, X, D, X, D); return true;
    case 'D': *code = pack(3, X, D, D); return true;
    case 'E': *code = pack(1, D); return true;
    case 'F': *code = pack(4, D, D, X, D); return true;
    case 'G': *code = pack(3, X, X, D); return true;
    case 'H': *code = pack(4, D, D, D, D); return true;
    case 'I': *code = pack(2, D, D); return true;
    case 'J': *code = pack(4, D, X, X, X); return true;
    case 'K': *code = pack(3, X, D, X); return true;
    case 'L': *code = pack(4, D, X, D, D); return true;
    case 'M': *code = pack(2, X, X); return true;
    case 'N': *code = pack(2, X, D); return true;
    case 'O': *code = pack(3, X, X, X); return true;
    case 'P': *code = pack(4, D, X, X, D); return true;
    case 'Q': *code = pack(4, X, X, D, X); return true;
    case 'R': *code = pack(3, D, X, D); return true;
    case 'S': *code = pack(3, D, D, D); return true;
    case 'T': *code = pack(1, X); return true;
    case 'U': *code = pack(3, D, D, X); return true;
    case 'V': *code = pack(4, D, D, D, X); return true;
    case 'W': *code = pack(3, D, X, X); return true;
    case 'X': *code = pack(4, X, D, D, X); return true;
    case 'Y': *code = pack(4, X, D, X, X); return true;
    case 'Z': *code = pack(4, X, X, D, D); return true;
    case '0': *code = pack(5, X, X, X, X, X); return true;
    case '1': *code = pack(5, D, X, X, X, X); return true;
    case '2': *code = pack(5, D, D, X, X, X); return true;
    case '3': *code = pack(5, D, D, D, X, X); return true;
    case '4': *code = pack(5, D, D, D, D, X); return true;
    case '5': *code = pack(5, D, D, D, D, D); return true;
    case '6': *code = pack(5, X, D, D, D, D); return true;
    case '7': *code = pack(5, X, X, D, D, D); return true;
    case '8': *code = pack(5, X, X, X, D, D); return true;
    case '9': *code = pack(5, X, X, X, X, D); return true;
    case '.': *code = pack(6, D, X, D, X, D, X); return true;
    case ',': *code = pack(6, X, X, D, D, X, X); return true;
    case '?': *code = pack(6, D, D, X, X, D, D); return true;
    case '/': *code = pack(5, X, D, D, X, D); return true;
    case '-': *code = pack(6, X, D, D, D, D, X); return true;
    case '(': *code = pack(5, X, D, X, X, D); return true;
    case ')': *code = pack(6, X, D, X, X, D, X); return true;
    case '=': *code = pack(5, X, D, D, D, X); return true;
    case '+': *code = pack(5, D, X, D, X, D); return true;
    case ':': *code = pack(6, X, X, X, D, D, D); return true;
    case '_': *code = pack(6, D, D, X, X, D, X); return true;
    case '"': *code = pack(6, D, X, D, D, X, D); return true;
    case '\'': *code = pack(6, D, X, X, X, X, D); return true;
    case '@': *code = pack(6, D, X, X, D, X, D); return true;
    default: return false;
    }
}

// Packed sequence -> character. '+' and '=' are reachable here because they
// share their sequences with the AR and BT prosigns, which are handled after.
bool lookup_code(uint16_t code, char* ch) {
    switch (code) {
    case pack(2, D, X): *ch = 'A'; return true;
    case pack(4, X, D, D, D): *ch = 'B'; return true;
    case pack(4, X, D, X, D): *ch = 'C'; return true;
    case pack(3, X, D, D): *ch = 'D'; return true;
    case pack(1, D): *ch = 'E'; return true;
    case pack(4, D, D, X, D): *ch = 'F'; return true;
    case pack(3, X, X, D): *ch = 'G'; return true;
    case pack(4, D, D, D, D): *ch = 'H'; return true;
    case pack(2, D, D): *ch = 'I'; return true;
    case pack(4, D, X, X, X): *ch = 'J'; return true;
    case pack(3, X, D, X): *ch = 'K'; return true;
    case pack(4, D, X, D, D): *ch = 'L'; return true;
    case pack(2, X, X): *ch = 'M'; return true;
    case pack(2, X, D): *ch = 'N'; return true;
    case pack(3, X, X, X): *ch = 'O'; return true;
    case pack(4, D, X, X, D): *ch = 'P'; return true;
    case pack(4, X, X, D, X): *ch = 'Q'; return true;
    case pack(3, D, X, D): *ch = 'R'; return true;
    case pack(3, D, D, D): *ch = 'S'; return true;
    case pack(1, X): *ch = 'T'; return true;
    case pack(3, D, D, X): *ch = 'U'; return true;
    case pack(4, D, D, D, X): *ch = 'V'; return true;
    case pack(3, D, X, X): *ch = 'W'; return true;
    case pack(4, X, D, D, X): *ch = 'X'; return true;
    case pack(4, X, D, X, X): *ch = 'Y'; return true;
    case pack(4, X, X, D, D): *ch = 'Z'; return true;
    case pack(5, X, X, X, X, X): *ch = '0'; return true;
    case pack(5, D, X, X, X, X): *ch = '1'; return true;
    case pack(5, D, D, X, X, X): *ch = '2'; return true;
    case pack(5, D, D, D, X, X): *ch = '3'; return true;
    case pack(5, D, D, D, D, X): *ch = '4'; return true;
    case pack(5, D, D, D, D, D): *ch = '5'; return true;
    case pack(5, X, D, D, D, D): *ch = '6'; return true;
    case pack(5, X, X, D, D, D): *ch = '7'; return true;
    case pack(5, X, X, X, D, D): *ch = '8'; return true;
    case pack(5, X, X, X, X, D): *ch = '9'; return true;
    case pack(6, D, X, D, X, D, X): *ch = '.'; return true;
    case pack(6, X, X, D, D, X, X): *ch = ','; return true;
    case pack(6, D, D, X, X, D, D): *ch = '?'; return true;
    case pack(5, X, D, D, X, D): *ch = '/'; return true;
    case pack(6, X, D, D, D, D, X): *ch = '-'; return true;
    case pack(5, X, D, X, X, D): *ch = '('; return true;
    case pack(6, X, D, X, X, D, X): *ch = ')'; return true;
    case pack(5, X, D, D, D, X): *ch = '='; return true;
    case pack(5, D, X, D, X, D): *ch = '+'; return true;
    case pack(6, X, X, X, D, D, D): *ch = ':'; return true;
    case pack(6, D, D, X, X, D, X): *ch = '_'; return true;
    case pack(6, D, X, D, D, X, D): *ch = '"'; return true;
    case pack(6, D, X, X, X, X, D): *ch = '\''; return true;
    case pack(6, D, X, X, D, X, D): *ch = '@'; return true;
    default: return false;
    }
}

bool lookup_prosign(char a, char b, uint8_t* idx, uint16_t* code) {
    if (a == 'A' && b == 'R') {
        *idx = 0;
        *code = pack(5, D, X, D, X, D);
        return true;
    }
    if (a == 'S' && b == 'K') {
        *idx = 1;
        *code = pack(6, D, D, D, X, D, X);
        return true;
    }
    if (a == 'B' && b == 'T') {
        *idx = 2;
        *code = pack(5, X, D, D, D, X);
        return true;
    }
    if (a == 'K' && b == 'N') {
        *idx = 3;
        *code = pack(4, X, D, X, X);
        return true;
    }
    return false;
}

bool lookup_prosign_code(uint16_t code, uint8_t* idx) {
    // AR and BT are omitted: their sequences belong to '+' and '=' first.
    if (code == pack(6, D, D, D, X, D, X)) {
        *idx = 1; // SK
        return true;
    }
    if (code == pack(4, X, D, X, X)) {
        *idx = 3; // KN
        return true;
    }
    return false;
}

} // namespace

bool encode(char c, Tok* out) {
    if (c >= 'a' && c <= 'z') {
        c = (char)(c - 32);
    }
    uint16_t code = 0;
    if (!lookup_char(c, &code)) {
        return false;
    }
    out->kind = TokKind::Char;
    out->ch = c;
    out->prosign = 0;
    out->code = code;
    out->n = (uint8_t)(code >> 12);
    return true;
}

bool prosign(const char* name, uint8_t len, Tok* out) {
    if (len != 2) {
        return false;
    }
    uint8_t idx = 0;
    uint16_t code = 0;
    if (!lookup_prosign(name[0], name[1], &idx, &code)) {
        return false;
    }
    out->kind = TokKind::Prosign;
    out->ch = 0;
    out->prosign = idx;
    out->code = code;
    out->n = (uint8_t)(code >> 12);
    return true;
}

bool decode(uint16_t code, uint8_t n, Tok* out) {
    if (n == 0 || n > kMaxElements) {
        return false;
    }
    // Callers accumulate elements from the paddles and do not write the count
    // into the packed code, so put it there before comparing.
    code = (uint16_t)((code & 0x0FFFu) | (uint16_t)(n << 12));

    char ch = 0;
    if (lookup_code(code, &ch)) {
        out->kind = TokKind::Char;
        out->ch = ch;
        out->prosign = 0;
        out->code = code;
        out->n = n;
        return true;
    }
    uint8_t idx = 0;
    if (lookup_prosign_code(code, &idx)) {
        out->kind = TokKind::Prosign;
        out->ch = 0;
        out->prosign = idx;
        out->code = code;
        out->n = n;
        return true;
    }
    return false;
}

const char* prosign_name(uint8_t idx) {
    switch (idx) {
    case 0: return "AR";
    case 1: return "SK";
    case 2: return "BT";
    case 3: return "KN";
    default: return "";
    }
}

} // namespace morse
} // namespace core
