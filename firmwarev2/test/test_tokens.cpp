// The token table: every character, every prosign, the word gap, and the bytes
// that are refused.
#include "harness.h"

namespace test {
namespace {

const char kChars[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,?/-()=+:_\"'@";

} // namespace

void token_tests() {
    begin("token.characters");
    {
        for (const char* p = kChars; *p != '\0'; p++) {
            const uint8_t token = (uint8_t)*p;
            uint16_t code = 0;
            uint8_t n = 0;
            CHECK_TRUE(core::morse::pattern(token, &code, &n), "pattern");
            CHECK_TRUE(core::morse::sendable(token), "sendable");
            CHECK_TRUE(n >= 1 && n <= core::kMaxElements, "element count");
            CHECK_EQ("code length", core::morse::length(code), n);

            uint8_t back = 0;
            CHECK_TRUE(core::morse::token_of_pattern(code, n, &back), "decoded");
            CHECK_EQ("round trip", back, token);
        }
        CHECK_EQ("table size", (int)strlen(kChars), 50);
    }

    begin("token.prosigns");
    {
        struct P {
            uint8_t token;
            const char* name;
            uint8_t n;
        };
        static const P ps[] = {
            {core::kTokAR, "AR", 5},
            {core::kTokSK, "SK", 6},
            {core::kTokBT, "BT", 5},
            {core::kTokKN, "KN", 5},
            {core::kTokBK, "BK", 7},
        };
        for (size_t i = 0; i < sizeof ps / sizeof ps[0]; i++) {
            uint16_t code = 0;
            uint8_t n = 0;
            CHECK_TRUE(core::morse::pattern(ps[i].token, &code, &n), ps[i].name);
            CHECK_EQ("elements", n, ps[i].n);
            CHECK_STR("name", std::string(core::morse::prosign_name(ps[i].token)),
                      std::string(ps[i].name));
            CHECK_TRUE(core::morse::sendable(ps[i].token), "sendable");
        }

        // A paddle reaches the prosigns that have no character of their own.
        uint8_t token = 0;
        CHECK_TRUE(core::morse::token_of_pattern(core::morse::seq(1, 1, 1, 2, 1, 2), 6, &token),
                   "SK from a paddle");
        CHECK_EQ("SK", token, core::kTokSK);
        // KN is -.--., which is also '('. Characters are matched first, so
        // the paddle reports the character and KN is not reachable that way.
        CHECK_TRUE(core::morse::token_of_pattern(core::morse::seq(2, 1, 2, 2, 1), 5, &token),
                   "(-.--.) decodes");
        CHECK_EQ("KN shares its sequence with (", token, (uint8_t)'(');
        CHECK_TRUE(core::morse::token_of_pattern(core::morse::seq(2, 1, 1, 1, 2, 1, 2), 7, &token),
                   "BK from a paddle");
        CHECK_EQ("BK", token, core::kTokBK);

        // AR and BT share their sequences with '+' and '=', which win.
        CHECK_TRUE(core::morse::token_of_pattern(core::morse::seq(1, 2, 1, 2, 1), 5, &token),
                   "+");
        CHECK_EQ("AR is + on a paddle", token, (uint8_t)'+');
        CHECK_TRUE(core::morse::token_of_pattern(core::morse::seq(2, 1, 1, 1, 2), 5, &token),
                   "=");
        CHECK_EQ("BT is = on a paddle", token, (uint8_t)'=');
    }

    begin("token.space");
    {
        uint16_t code = 0;
        uint8_t n = 0;
        CHECK_TRUE(core::morse::pattern(core::kTokSpace, &code, &n), "the gap is a token");
        CHECK_EQ("no elements", n, 0);
        CHECK_TRUE(core::morse::sendable(core::kTokSpace), "sendable");
    }

    begin("token.refused");
    {
        // The reserved prosign band, a space sent as 0x20, and everything the
        // protocol calls invalid.
        for (uint8_t t = 0x06; t <= 0x1F; t++) {
            CHECK_TRUE(!core::morse::sendable(t), "reserved prosign refused");
        }
        CHECK_TRUE(!core::morse::sendable(0x20), "0x20 is not a space");
        CHECK_TRUE(!core::morse::sendable(0x7F), "0x7F refused");
        CHECK_TRUE(!core::morse::sendable(0x80), "0x80 refused");
        CHECK_TRUE(!core::morse::sendable(0xFF), "0xFF refused");

        // Printables with no pattern.
        CHECK_TRUE(!core::morse::sendable('<'), "< refused");
        CHECK_TRUE(!core::morse::sendable('>'), "> refused");
        CHECK_TRUE(!core::morse::sendable('~'), "~ refused");
        CHECK_TRUE(!core::morse::sendable('!'), "! refused");
    }

    begin("token.lowercase");
    {
        // The app uppercases first, so lowercase never reaches the wire; the
        // codec folds it anyway rather than refusing a byte it can read.
        uint16_t upper = 0;
        uint16_t lower = 0;
        uint8_t n = 0;
        CHECK_TRUE(core::morse::pattern('a', &lower, &n), "lowercase has a pattern");
        CHECK_TRUE(core::morse::pattern('A', &upper, &n), "uppercase has a pattern");
        CHECK_EQ("same code", lower, upper);
        CHECK_TRUE(core::morse::sendable('a'), "sendable");
    }
}

} // namespace test
