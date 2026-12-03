// Element timing, measured on the recorded KEY line exactly as a scope would.
#include "harness.h"

namespace test {
namespace {

void expect_marks(const std::vector<fake::Pulse>& p, size_t n, const uint32_t* want, int line) {
    check((long)p.size(), (long)n, "mark count", line);
    for (size_t i = 0; i < n && i < p.size(); i++) {
        check_near(p[i].len, want[i], "mark length", line);
    }
}

void expect_gap(uint32_t got, uint32_t want, const char* what, int line) {
    check_near(got, want, what, line);
}

} // namespace

void timing_tests() {
    Rig r;

    begin("timing.20wpm");
    {
        r.reset();
        r.send(0, "EE");
        r.run(700000);
        const std::vector<fake::Pulse> p = fake::pulses();
        const uint32_t want[2] = {60000, 60000};
        expect_marks(p, 2, want, __LINE__);
        const std::vector<uint32_t> g = fake::gaps();
        CHECK_EQ("gaps", (int)g.size(), 1);
        if (!g.empty()) {
            expect_gap(g[0], 180000, "3 units between letters", __LINE__);
        }
        CHECK(r.txapp(0, 1, 'E', 1));
        CHECK(r.txapp(0, 2, 'E', 0));
        CHECK_EQ("no DONE opcode in v2", r.count(0x85), 0);
    }

    begin("timing.10wpm");
    {
        r.reset();
        r.arg1(core::op::kSpd, 10);
        r.send(0, "E");
        r.run(400000);
        const std::vector<fake::Pulse> p = fake::pulses();
        const uint32_t want[1] = {120000};
        expect_marks(p, 1, want, __LINE__);
    }

    begin("timing.35wpm");
    {
        r.reset();
        r.arg1(core::op::kSpd, 35);
        r.send(0, "T");
        r.run(500000);
        const std::vector<fake::Pulse> p = fake::pulses();
        const uint32_t want[1] = {102857}; // 3 * (1200000 / 35)
        expect_marks(p, 1, want, __LINE__);
    }

    begin("timing.45wpm");
    {
        r.reset();
        r.arg1(core::op::kSpd, 45);
        r.send(0, "ET");
        r.run(900000);
        const std::vector<fake::Pulse> p = fake::pulses();
        const uint32_t want[2] = {26666, 79998};
        expect_marks(p, 2, want, __LINE__);
        const std::vector<uint32_t> g = fake::gaps();
        if (!g.empty()) {
            expect_gap(g[0], 79998, "3 units at 45 WPM", __LINE__);
        }
    }

    begin("timing.word_gap");
    {
        r.reset();
        r.send(0, "E E");
        r.run(900000);
        const std::vector<fake::Pulse> p = fake::pulses();
        const uint32_t want[2] = {60000, 60000};
        expect_marks(p, 2, want, __LINE__);
        const std::vector<uint32_t> g = fake::gaps();
        if (!g.empty()) {
            expect_gap(g[0], 420000, "7 units between words", __LINE__);
        }
        CHECK(r.txapp(0, 1, 'E', 2));
        CHECK(r.txapp(0, 2, core::kTokSpace, 1));
        CHECK(r.txapp(0, 3, 'E', 0));
    }

    begin("timing.prosign");
    {
        // AR is .-.-.: one token, five elements, no letter gaps inside it.
        r.reset();
        const uint8_t ar[1] = {core::kTokAR};
        r.send_tokens(0, ar, 1);
        r.run(900000);
        const std::vector<fake::Pulse> p = fake::pulses();
        const uint32_t want[5] = {60000, 180000, 60000, 180000, 60000};
        expect_marks(p, 5, want, __LINE__);
        const std::vector<uint32_t> g = fake::gaps();
        CHECK_EQ("gaps", (int)g.size(), 4);
        for (size_t i = 0; i < g.size(); i++) {
            expect_gap(g[i], 60000, "1 unit inside a character", __LINE__);
        }
        CHECK(r.txapp(0, 1, core::kTokAR, 0));
    }

    begin("timing.bk");
    {
        // BK is seven elements, the longest token: it must key whole.
        r.reset();
        const uint8_t bk[1] = {core::kTokBK};
        r.send_tokens(0, bk, 1);
        r.run(2500000);
        CHECK_EQ("seven marks", (int)fake::pulses().size(), 7);
    }

    begin("timing.sidetone");
    {
        int ons = 0;
        r.reset();
        fake::tone_edges.clear(); // begin() parks the tone off
        r.send(0, "E");
        r.run(300000);
        for (size_t i = 0; i < fake::tone_edges.size(); i++) {
            if (fake::tone_edges[i].on) {
                ons++;
                CHECK_EQ("600 Hz", fake::tone_edges[i].hz, 600);
                CHECK_EQ("vol 3 is 30 % duty", fake::tone_edges[i].duty, 30);
            }
        }
        CHECK_EQ("one tone on each mark", ons, 1);
        CHECK_TRUE(!fake::tone_edges.empty() && !fake::tone_edges.back().on,
                   "tone off when the key comes up");

        ons = 0;
        r.reset();
        fake::tone_edges.clear();
        r.frame(core::op::kSideOff);
        r.send(0, "E");
        r.run(300000);
        for (size_t i = 0; i < fake::tone_edges.size(); i++) {
            if (fake::tone_edges[i].on) {
                ons++;
            }
        }
        CHECK_EQ("marks still key", (int)fake::pulses().size(), 1);
        CHECK_EQ("no tone when SIDE is off", ons, 0);
    }

    begin("farnsworth.gaps");
    {
        // SPD 20 (T = 60 ms) with FSPD 10 (G = 120 ms): marks unchanged, only
        // the gap unit is slower.
        r.reset();
        r.arg1(core::op::kSpd, 20);
        r.arg1(core::op::kFspd, 10);

        r.send(0, "EE");
        r.run(900000);
        std::vector<fake::Pulse> p = fake::pulses();
        const uint32_t want[2] = {60000, 60000};
        expect_marks(p, 2, want, __LINE__);
        std::vector<uint32_t> g = fake::gaps();
        if (!g.empty()) {
            expect_gap(g[0], 360000, "3 gap units between letters", __LINE__);
        }

        r.reset();
        r.arg1(core::op::kSpd, 20);
        r.arg1(core::op::kFspd, 10);
        r.send(0, "E E");
        r.run(1200000);
        g = fake::gaps();
        if (!g.empty()) {
            expect_gap(g[0], 840000, "7 gap units between words", __LINE__);
        }

        // Inside a character nothing changes: A is .- with a 1 T gap.
        r.reset();
        r.arg1(core::op::kSpd, 20);
        r.arg1(core::op::kFspd, 10);
        r.send(0, "A");
        r.run(500000);
        p = fake::pulses();
        const uint32_t a[2] = {60000, 180000};
        expect_marks(p, 2, a, __LINE__);
        g = fake::gaps();
        if (!g.empty()) {
            expect_gap(g[0], 60000, "1 T inside a character", __LINE__);
        }
    }

    begin("farnsworth.edge");
    {
        // At or above SPD there is nothing to stretch, and FF means off.
        r.reset();
        r.arg1(core::op::kSpd, 20);
        r.arg1(core::op::kFspd, 20);
        r.send(0, "EE");
        r.run(700000);
        std::vector<uint32_t> g = fake::gaps();
        if (!g.empty()) {
            expect_gap(g[0], 180000, "FSPD == SPD is standard timing", __LINE__);
        }

        r.reset();
        r.arg1(core::op::kSpd, 20);
        r.arg1(core::op::kFspd, 25);
        r.send(0, "EE");
        r.run(700000);
        g = fake::gaps();
        if (!g.empty()) {
            expect_gap(g[0], 180000, "FSPD above SPD is standard timing", __LINE__);
        }

        r.reset();
        r.send(0, "EE");
        r.run(700000);
        g = fake::gaps();
        if (!g.empty()) {
            expect_gap(g[0], 180000, "FF is off", __LINE__);
        }
    }

    begin("farnsworth.paddle");
    {
        // Farnsworth is playback only: a paddle character keeps SPD timing.
        r.reset();
        r.arg1(core::op::kSpd, 20);
        r.arg1(core::op::kFspd, 10);
        fake::dot_pressed = true;
        r.run(20000);
        fake::dot_pressed = false;
        r.run(400000);
        const std::vector<fake::Pulse> p = fake::pulses();
        const uint32_t want[1] = {60000};
        expect_marks(p, 1, want, __LINE__);
        CHECK(r.txkey('E'));
    }

    begin("timing.queued_gap");
    {
        // A queued send starts three gap units after the previous one's last
        // element, in the Farnsworth unit when FSPD is set.
        r.reset();
        r.send(0, "E");
        r.send(1, "E");
        r.run(700000);
        CHECK_EQ("both sends keyed", (int)fake::pulses().size(), 2);
        std::vector<uint32_t> g = fake::gaps();
        if (!g.empty()) {
            expect_gap(g[0], 180000, "3 units at SPD 20", __LINE__);
        }
        CHECK_EQ("second send starts at seq 1", r.txapp(1, 1, 'E', 0), 1);

        r.reset();
        r.arg1(core::op::kSpd, 20);
        r.arg1(core::op::kFspd, 10);
        r.send(0, "E");
        r.send(1, "E");
        r.run(1200000);
        g = fake::gaps();
        if (!g.empty()) {
            expect_gap(g[0], 360000, "3 gap units at FSPD 10", __LINE__);
        }
    }
}

} // namespace test
