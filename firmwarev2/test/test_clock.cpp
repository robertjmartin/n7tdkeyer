// The clock: wrap-safe arithmetic, and the same core working on the Rev A
// 4 us time base. A test that only passes on the finer build is a leaked
// assumption.
#include "harness.h"

namespace test {
namespace {

void expect_two_dots(const std::vector<fake::Pulse>& p, int line) {
    check((long)p.size(), 2, "marks", line);
    for (size_t i = 0; i < 2 && i < p.size(); i++) {
        check_near(p[i].len, 60000, "dot", line);
    }
    const std::vector<uint32_t> g = fake::gaps();
    if (!g.empty()) {
        check_near(g[0], 180000, "letter gap", line);
    }
}

} // namespace

void clock_tests() {
    Rig r;

    begin("clock.wrap");
    {
        r.reset((uint32_t)0xFFFFFFFFu - 200000u);
        r.send(0, "EE");
        r.run(700000);
        expect_two_dots(fake::pulses(), __LINE__);
        CHECK(r.txapp(0, 2, 'E', 0));
    }

    begin("clock.quantized_4us");
    {
        // Rev A's micros() ticks in 4 us steps: the floor core/ is written to.
        r.step = 4;
        fake::quantize = true;
        r.reset(1000);
        set_tolerance(24);
        r.send(0, "EE");
        r.run(700000);
        const std::vector<fake::Pulse> p = fake::pulses();
        CHECK_EQ("marks", (int)p.size(), 2);
        if (p.size() == 2) {
            CHECK_NEAR(p[0].len, 60000);
            CHECK_NEAR(p[1].len, 60000);
        }
        const std::vector<uint32_t> g = fake::gaps();
        if (!g.empty()) {
            CHECK_NEAR(g[0], 180000);
        }
        CHECK(r.txapp(0, 2, 'E', 0));
    }

    begin("clock.slow_speed");
    {
        // 1 WPM is the slowest the protocol allows: a dot is 1.2 s, which is
        // where a signed subtraction would break.
        r.reset();
        r.arg1(core::op::kSpd, 1);
        r.send(0, "E");
        r.run(1500000);
        const std::vector<fake::Pulse> p = fake::pulses();
        CHECK_EQ("one mark", (int)p.size(), 1);
        if (!p.empty()) {
            CHECK_NEAR(p[0].len, 1200000);
        }
    }
}

} // namespace test
