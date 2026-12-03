// The queue: ids, capacity in bytes, order, seq/rem, and one ABORT per send.
#include "harness.h"

namespace test {
namespace {

void e_tokens(uint8_t* out, uint8_t n) {
    for (uint8_t i = 0; i < n; i++) {
        out[i] = 'E';
    }
}

} // namespace

void queue_tests() {
    Rig r;

    begin("queue.order");
    {
        r.reset();
        r.send(0, "E");
        r.send(1, "E");
        CHECK_EQ("two accepted", r.count(core::op::kErr), 0);
        r.run(800000);

        const uint8_t first[4] = {0, 1, 'E', 0};
        const uint8_t second[4] = {1, 1, 'E', 0};
        const int a = r.index_of(core::op::kTxApp, first, 4);
        const int b = r.index_of(core::op::kTxApp, second, 4);
        CHECK_TRUE(a >= 0 && b >= 0, "both keyed");
        CHECK_TRUE(a < b, "submission order");
    }

    begin("queue.seq_rem");
    {
        r.reset();
        r.send(3, "ET");
        r.run(700000);
        CHECK(r.txapp(3, 1, 'E', 1));
        CHECK(r.txapp(3, 2, 'T', 0));
        CHECK_EQ("one TXAPP per token", r.count(core::op::kTxApp), 2);
    }

    begin("queue.id_in_use");
    {
        r.reset();
        r.send(0, "PARIS");
        r.clear();
        r.send(0, "E");
        CHECK(r.err(core::err::kIdInUse, core::op::kSend));

        // A different id is fine while the first is still queued.
        r.clear();
        r.send(1, "E");
        CHECK_EQ("no ERR", r.count(core::op::kErr), 0);

        // An id still queued (not yet on the air) is in use too.
        r.clear();
        r.send(1, "E");
        CHECK(r.err(core::err::kIdInUse, core::op::kSend));
    }

    begin("queue.id_freed");
    {
        r.reset();
        r.send(0, "E");
        r.run(400000); // rem 0 has gone out: the id is free again
        r.clear();
        r.send(0, "E");
        CHECK_EQ("id usable again", r.count(core::op::kErr), 0);
        r.run(400000);
        CHECK(r.txapp(0, 1, 'E', 0));
    }

    begin("queue.no_space");
    {
        // 512 bytes holds four 119-token sends and 28 bytes over.
        r.reset();
        uint8_t tokens[119];
        e_tokens(tokens, 119);
        for (uint8_t id = 0; id < 4; id++) {
            r.send_tokens(id, tokens, 119);
        }
        CHECK_EQ("four accepted", r.count(core::op::kErr), 0);
        CHECK_EQ("queue used", r.keyer.queued(), 1);

        r.clear();
        r.send_tokens(4, tokens, 119);
        CHECK(r.err(core::err::kNoSpace, core::op::kSend));
        CHECK_EQ("refused, not truncated", r.count(core::op::kSend), 0);

        // STOP names every send that was queued, on the air first.
        r.clear();
        r.frame(core::op::kStop);
        CHECK_EQ("four ABORTs", r.count(core::op::kAbort), 4);
        for (uint8_t id = 0; id < 4; id++) {
            CHECK(r.abort(id, core::kAbortStop));
        }
        CHECK_TRUE(r.abort_index(0, core::kAbortStop) < r.abort_index(3, core::kAbortStop),
                   "queue order");
    }

    begin("queue.stop");
    {
        r.reset();
        r.send(7, "PARIS");
        r.send(8, "CQ");
        r.run(50000);
        r.clear();
        r.frame(core::op::kStop);
        CHECK(r.abort(7, core::kAbortStop));
        CHECK(r.abort(8, core::kAbortStop));
        CHECK_TRUE(r.abort_index(7, core::kAbortStop) < r.abort_index(8, core::kAbortStop),
                   "on-air send first");

        const size_t marks = fake::pulses().size();
        r.run(600000);
        CHECK_EQ("no keying after STOP", (int)marks, (int)fake::pulses().size());

        // The keyer is free again and reuses the id.
        r.clear();
        r.send(7, "E");
        CHECK_EQ("accepted after STOP", r.count(core::op::kErr), 0);
        r.run(400000);
        CHECK(r.txapp(7, 1, 'E', 0));
    }

    begin("queue.preempt_all");
    {
        r.reset();
        r.send(0, "PARIS");
        r.send(1, "CQ");
        r.send(2, "DE");
        r.run(50000);
        fake::dot_pressed = true;
        r.run(120000);
        fake::dot_pressed = false;
        r.run(400000);

        CHECK_EQ("one ABORT per send", r.count(core::op::kAbort), 3);
        for (uint8_t id = 0; id < 3; id++) {
            CHECK(r.abort(id, core::kAbortPreempt));
        }
        CHECK_TRUE(r.abort_index(0, core::kAbortPreempt) <
                       r.abort_index(1, core::kAbortPreempt),
                   "on-air send first");

        // All ids are free again.
        r.clear();
        r.send(1, "E");
        CHECK_EQ("queued sends gone", r.count(core::op::kErr), 0);
    }

    begin("queue.edges");
    {
        r.reset();
        r.send_tokens(0, nullptr, 0);
        CHECK(r.err(core::err::kBadArg, core::op::kSend));

        r.clear();
        const uint8_t space[1] = {0x20};
        r.send_tokens(0, space, 1); // a space sent as 0x20 is not a token
        CHECK(r.err(core::err::kBadArg, core::op::kSend));

        r.clear();
        const uint8_t lt[1] = {'<'};
        r.send_tokens(0, lt, 1);
        CHECK(r.err(core::err::kBadArg, core::op::kSend));

        r.clear();
        const uint8_t reserved[1] = {0x06};
        r.send_tokens(0, reserved, 1);
        CHECK(r.err(core::err::kBadArg, core::op::kSend));

        CHECK_TRUE(!r.keyer.keying(), "a refused send keys nothing");
        CHECK_EQ("no TXAPP", r.count(core::op::kTxApp), 0);

        // The longest send one frame carries: 119 tokens.
        r.clear();
        uint8_t tokens[119];
        e_tokens(tokens, 119);
        r.send_tokens(0, tokens, 119);
        CHECK_EQ("119 tokens accepted", r.count(core::op::kErr), 0);
        r.run(400000);
        CHECK(r.txapp(0, 1, 'E', 118));
    }

    begin("queue.never_shift");
    {
        // A token that is lost on the wire cost the app one token, not the
        // rest of the line: seq and rem are positions, not a counter.
        r.reset();
        r.send(0, "E T");
        r.run(700000);
        CHECK(r.txapp(0, 1, 'E', 2));
        CHECK(r.txapp(0, 2, core::kTokSpace, 1));
        CHECK(r.txapp(0, 3, 'T', 0));
    }
}

} // namespace test
