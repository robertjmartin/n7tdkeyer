// The iambic state machine, paddle decode, mute, and paddle pre-emption both
// ways.
#include "harness.h"

namespace test {
namespace {

// Presses `count` elements of the same contact: the hold runs into the next
// element, which is how a paddle repeats.
void hold_dots(Rig& r, uint32_t us) {
    fake::dot_pressed = true;
    r.run(us);
    fake::dot_pressed = false;
    r.run(400000);
}

} // namespace

void paddle_tests() {
    Rig r;

    begin("paddle.iambic_a");
    {
        r.reset();
        r.frame(core::op::kModeA);
        fake::dot_pressed = true;
        fake::dash_pressed = true;
        r.run(36000); // idle for part of the first mark
        fake::dot_pressed = false;
        fake::dash_pressed = false;
        r.run(600000);
        CHECK_EQ("A: squeeze release stops", (int)fake::pulses().size(), 1);
    }

    begin("paddle.iambic_b");
    {
        r.reset();
        r.frame(core::op::kModeB);
        fake::dot_pressed = true;
        fake::dash_pressed = true;
        r.run(36000);
        fake::dot_pressed = false;
        fake::dash_pressed = false;
        r.run(600000);
        const std::vector<fake::Pulse> p = fake::pulses();
        CHECK_EQ("B: squeeze release sends one more", (int)p.size(), 2);
        if (p.size() == 2) {
            CHECK_NEAR(p[0].len, 60000);
            CHECK_NEAR(p[1].len, 180000);
        }
        CHECK(r.txkey('A'));
    }

    begin("paddle.memory_a");
    {
        r.reset();
        r.frame(core::op::kModeA);
        fake::dot_pressed = true;
        r.run(20000);
        fake::dot_pressed = false;
        r.run(15000);
        fake::dash_pressed = true; // tapped during the dot's mark: remembered
        r.run(20000);
        fake::dash_pressed = false;
        r.run(600000);
        const std::vector<fake::Pulse> p = fake::pulses();
        CHECK_EQ("dot memory in mode A", (int)p.size(), 2);
        if (p.size() == 2) {
            CHECK_NEAR(p[0].len, 60000);
            CHECK_NEAR(p[1].len, 180000);
        }
        CHECK(r.txkey('A'));
    }

    begin("paddle.alternate");
    {
        r.reset();
        fake::dot_pressed = true;
        fake::dash_pressed = true;
        r.run(800000);
        const std::vector<fake::Pulse> p = fake::pulses();
        CHECK_TRUE(p.size() >= 4, "held squeeze alternates");
        if (p.size() >= 4) {
            CHECK_NEAR(p[0].len, 60000);
            CHECK_NEAR(p[1].len, 180000);
            CHECK_NEAR(p[2].len, 60000);
            CHECK_NEAR(p[3].len, 180000);
        }
        fake::dot_pressed = false;
        fake::dash_pressed = false;
        r.run(600000);
        // The character a long squeeze lands on depends on where the release
        // falls, and a pattern that is not in the table is not reported; the
        // claim here is only that the elements alternate.
    }

    begin("paddle.decode");
    {
        r.reset();
        hold_dots(r, 20000);
        CHECK_EQ("one mark", (int)fake::pulses().size(), 1);
        CHECK(r.txkey('E'));

        // Holding the dot across the first element repeats it: two dots is I.
        r.reset();
        hold_dots(r, 130000);
        CHECK_EQ("two marks", (int)fake::pulses().size(), 2);
        CHECK(r.txkey('I'));

        // .- is A.
        r.reset();
        fake::dot_pressed = true;
        r.run(20000);
        fake::dash_pressed = true;
        r.run(10000);
        fake::dot_pressed = false;
        r.run(20000);
        fake::dash_pressed = false;
        r.run(600000);
        CHECK_EQ("two marks", (int)fake::pulses().size(), 2);
        CHECK(r.txkey('A'));

        // A dash held across its own element must not be re-latched during the
        // inter-element gap: .- is A, not .-- (W).
        r.reset();
        r.frame(core::op::kModeB);
        fake::dot_pressed = true;
        r.run(40000);
        fake::dot_pressed = false;
        fake::dash_pressed = true; // inside the dot's element: remembered
        r.run(210000);             // held through the 180 ms dash element
        fake::dash_pressed = false;
        r.run(600000);
        CHECK_EQ("held dash keyed once", (int)fake::pulses().size(), 2);
        CHECK(r.txkey('A'));

        // A dash tapped after the dot's mark, inside the inter-element gap and
        // released again before that gap ends, still belongs to the same
        // character: .- is A, not E followed by T.
        r.reset();
        r.frame(core::op::kModeB);
        fake::dot_pressed = true;
        r.run(20000);
        fake::dot_pressed = false;
        r.run(50000);              // the dot's mark ended at 60 ms
        fake::dash_pressed = true; // tapped in the gap 60..120 ms
        r.run(20000);
        fake::dash_pressed = false;
        r.run(600000);
        CHECK_EQ("gap dash joins the character", (int)fake::pulses().size(), 2);
        CHECK(r.txkey('A'));

        // The same gap press for every element of V: ...- is one character.
        r.reset();
        fake::dot_pressed = true;
        r.run(20000);
        fake::dot_pressed = false;
        r.run(50000); // dot 2 tapped in the gap
        fake::dot_pressed = true;
        r.run(20000);
        fake::dot_pressed = false;
        r.run(100000); // dot 3 tapped in the gap
        fake::dot_pressed = true;
        r.run(20000);
        fake::dot_pressed = false;
        r.run(100000); // the dash tapped in the gap
        fake::dash_pressed = true;
        r.run(30000);
        fake::dash_pressed = false;
        r.run(600000);
        CHECK_EQ("V: four marks", (int)fake::pulses().size(), 4);
        CHECK(r.txkey('V'));

        // A paddle sends ...-.- as SK, the one prosign that has no character.
        uint8_t token = 0;
        CHECK_TRUE(core::morse::token_of_pattern(core::morse::seq(1, 1, 1, 2, 1, 2), 6, &token),
                   "SK");
        CHECK_EQ("SK token", token, core::kTokSK);
    }

    begin("paddle.mute");
    {
        r.reset();
        r.frame(core::op::kMuteOn);
        hold_dots(r, 20000);
        CHECK_EQ("muted: nothing keyed", (int)fake::pulses().size(), 0);
        CHECK(r.txmuted('E'));
        CHECK_TRUE(!r.txkey('E'), "not reported as sent");

        // A muted paddle does not pre-empt a host send.
        r.clear();
        r.send(0, "T");
        r.run(100000);
        fake::dot_pressed = true;
        r.run(400000);
        fake::dot_pressed = false;
        r.run(400000);
        CHECK_EQ("host send untouched", r.count(core::op::kAbort), 0);
        CHECK(r.txapp(0, 1, 'T', 0));

        // Unmuting keys a contact that is already held, as a fresh press.
        r.reset();
        r.frame(core::op::kMuteOn);
        fake::dash_pressed = true;
        r.run(50000);
        r.frame(core::op::kMuteOff);
        r.run(30000);
        fake::dash_pressed = false;
        r.run(400000);
        CHECK_TRUE(fake::pulses().size() >= 1, "unmute keys the held contact");
        CHECK(r.txkey('T'));
    }

    begin("paddle.mute_midmark");
    {
        r.reset();
        fake::dash_pressed = true;
        r.run(30000); // a dash is in flight
        r.frame(core::op::kMuteOn);
        r.run(300000);
        fake::dash_pressed = false;
        r.run(300000);
        const std::vector<fake::Pulse> p = fake::pulses();
        CHECK_EQ("mute cuts the element in flight", (int)p.size(), 1);
        if (!p.empty()) {
            CHECK_TRUE(p[0].len < 100000, "the key came up at the change");
        }
        CHECK_TRUE(!r.txkey('T'), "the cut character is not reported as sent");
    }

    begin("preempt.on");
    {
        r.reset();
        r.send(0, "PARIS");
        r.run(200000); // inside the first element of P
        fake::dot_pressed = true;
        r.run(120000);
        fake::dot_pressed = false;
        r.run(400000);

        CHECK(r.abort(0, core::kAbortPreempt));
        CHECK_TRUE(!r.txapp(0, 1, 'P', 6), "the interrupted character is not claimed");
        CHECK_EQ("one mark finished whole", fake::pulses().size() >= 2, 1);
        CHECK(r.txkey('E'));
    }

    begin("preempt.off");
    {
        r.reset();
        r.frame(core::op::kPreemptOff);
        r.send(0, "TT");
        r.run(120000);            // inside the first dash
        fake::dot_pressed = true; // held across the rest of the send
        r.run(300000);            // the send is still on the air

        CHECK_TRUE(!r.txkey('E'), "no TXKEY while the send is on the air");
        CHECK_TRUE(!r.txmuted('E'), "no TXMUTED either");
        CHECK_EQ("no ABORT", r.count(core::op::kAbort), 0);

        r.run(140000); // the send ended at 540 ms
        fake::dot_pressed = false;
        r.run(400000);

        CHECK(r.txapp(0, 1, 'T', 1));
        CHECK(r.txapp(0, 2, 'T', 0));

        // The send ended, and only then does the held contact key — as the
        // character it would have been.
        CHECK_TRUE(fake::pulses().size() >= 3, "held contact keys after the send");
        CHECK(r.txkey('E'));
    }

    begin("preempt.off_muted");
    {
        r.reset();
        r.frame(core::op::kPreemptOff);
        r.frame(core::op::kMuteOn);
        r.send(0, "TT");
        r.run(120000);
        fake::dot_pressed = true;
        r.run(380000); // released before the send ends
        fake::dot_pressed = false;
        r.run(400000);
        CHECK_EQ("no ABORT", r.count(core::op::kAbort), 0);
        CHECK_EQ("muted and inert reports nothing", r.count(core::op::kTxMuted), 0);
    }

    begin("preempt.paddle_first");
    {
        // A character already in flight when a send is queued stays its own
        // character: the send waits for the hand and starts fresh.
        r.reset();
        r.frame(core::op::kPreemptOff);
        fake::dot_pressed = true;
        r.run(20000);
        r.send(0, "E");
        fake::dot_pressed = false;
        r.run(600000);
        CHECK(r.txkey('E'));
        CHECK(r.txapp(0, 1, 'E', 0));
        CHECK_EQ("no ABORT", r.count(core::op::kAbort), 0);
        CHECK_EQ("the paddle character keyed one mark", (int)fake::pulses().size(), 2);
    }
}

} // namespace test
