// Shared test harness: checks with a name and a line number, and a Rig that
// owns a Keyer, a Link and the fake clock.
#ifndef TEST_HARNESS_H
#define TEST_HARNESS_H

#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include <string>
#include <vector>

#include "core/frame.h"
#include "core/keyer.h"
#include "core/link.h"
#include "core/morse.h"
#include "core/opcodes.h"
#include "fake_hal.h"
#include "hal/hal.h"

namespace test {

extern int checks;
extern int failures;
extern const char* current;

void begin(const char* name);
void check(long got, long want, const char* what, int line);
void check_true(bool ok, const char* what, int line);
void check_str(const std::string& got, const std::string& want, const char* what, int line);
void set_tolerance(uint32_t us);
void check_near(uint32_t got, uint32_t want, const char* what, int line);
void summary();

// One entry point per test file, called in this order by test_main.cpp.
void frame_tests();
void token_tests();
void dispatch_tests();
void timing_tests();
void paddle_tests();
void queue_tests();
void clock_tests();

} // namespace test

#define CHECK(cond) ::test::check_true((cond), #cond, __LINE__)
#define CHECK_TRUE(cond, what) ::test::check_true((cond), (what), __LINE__)
#define CHECK_EQ(what, got, want) ::test::check((long)(got), (long)(want), (what), __LINE__)
#define CHECK_STR(what, got, want) ::test::check_str((got), (want), (what), __LINE__)
#define CHECK_NEAR(got, want) ::test::check_near((got), (want), #got, __LINE__)

namespace test {

// Drives the protocol the way the app does: whole frames in, events out, with
// time advanced by `step` microseconds per tick.
struct Rig {
    core::Keyer keyer;
    core::Link link;
    uint32_t step;

    Rig() : step(100) { ::test::set_tolerance(step * 2 + 20); }

    void reset(uint32_t t0 = 100000) {
        fake::reset();
        fake::now = t0;
        ::test::set_tolerance(step * 2 + 20);
        keyer.begin(hal::now_us());
        link.reset();
    }

    void run(uint32_t us) {
        const uint32_t end = fake::now + us;
        while ((int32_t)(end - fake::now) > 0) {
            fake::now += step;
            keyer.tick(hal::now_us());
        }
    }

    void raw(const uint8_t* p, uint8_t n) {
        for (uint8_t i = 0; i < n; i++) {
            link.feed(keyer, p[i], hal::now_us());
        }
    }

    void frame(uint8_t op, const uint8_t* p = nullptr, uint8_t n = 0) {
        uint8_t buf[core::kMaxFrame];
        buf[0] = core::kMarker;
        buf[1] = op;
        buf[2] = n;
        for (uint8_t i = 0; i < n; i++) {
            buf[3 + i] = p[i];
        }
        buf[3 + n] = fake::crc(&buf[1], (uint8_t)(n + 2));
        raw(buf, (uint8_t)(n + 4));
    }

    void arg1(uint8_t op, uint8_t a) { frame(op, &a, 1); }

    // A frame whose CRC does not match: the receiver must discard it silently.
    void bad_frame(uint8_t op) {
        uint8_t buf[4];
        buf[0] = core::kMarker;
        buf[1] = op;
        buf[2] = 0;
        buf[3] = (uint8_t)(fake::crc(&buf[1], 2) ^ 0x5A);
        raw(buf, 4);
    }

    void send_tokens(uint8_t id, const uint8_t* tokens, uint8_t n) {
        uint8_t payload[core::kMaxPayload];
        payload[0] = id;
        for (uint8_t i = 0; i < n; i++) {
            payload[1 + i] = tokens[i];
        }
        frame(core::op::kSend, payload, (uint8_t)(n + 1));
    }

    void send(uint8_t id, const char* text) {
        uint8_t tokens[core::kMaxPayload];
        uint8_t n = 0;
        for (const char* p = text; *p != '\0' && n < 119; p++) {
            char c = *p;
            if (c >= 'a' && c <= 'z') {
                c = (char)(c - 32);
            }
            tokens[n++] = (c == ' ') ? (uint8_t)core::kTokSpace : (uint8_t)c;
        }
        send_tokens(id, tokens, n);
    }

    void clear() {
        fake::frames.clear();
        fake::wire.clear();
    }

    bool has_frame(uint8_t op, const uint8_t* p, uint8_t n) const {
        return index_of(op, p, n) >= 0;
    }

    int index_of(uint8_t op, const uint8_t* p, uint8_t n) const {
        for (size_t i = 0; i < fake::frames.size(); i++) {
            const fake::Frame& f = fake::frames[i];
            if (f.op != op || f.len != n) {
                continue;
            }
            bool same = true;
            for (uint8_t k = 0; k < n; k++) {
                if (f.payload[k] != p[k]) {
                    same = false;
                    break;
                }
            }
            if (same) {
                return (int)i;
            }
        }
        return -1;
    }

    int count(uint8_t op) const {
        int n = 0;
        for (size_t i = 0; i < fake::frames.size(); i++) {
            if (fake::frames[i].op == op) {
                n++;
            }
        }
        return n;
    }

    bool txapp(uint8_t id, uint8_t seq, uint8_t tok, uint8_t rem) const {
        const uint8_t p[4] = {id, seq, tok, rem};
        return has_frame(core::op::kTxApp, p, 4);
    }

    bool txkey(uint8_t tok) const {
        const uint8_t p[1] = {tok};
        return has_frame(core::op::kTxKey, p, 1);
    }

    bool txmuted(uint8_t tok) const {
        const uint8_t p[1] = {tok};
        return has_frame(core::op::kTxMuted, p, 1);
    }

    bool err(uint8_t code, uint8_t detail) const {
        const uint8_t p[2] = {code, detail};
        return has_frame(core::op::kErr, p, 2);
    }

    bool abort(uint8_t id, uint8_t reason) const {
        const uint8_t p[2] = {id, reason};
        return has_frame(core::op::kAbort, p, 2);
    }

    int abort_index(uint8_t id, uint8_t reason) const {
        const uint8_t p[2] = {id, reason};
        return index_of(core::op::kAbort, p, 2);
    }

    bool silent() const { return fake::frames.empty(); }
};

} // namespace test

#endif // TEST_HARNESS_H
