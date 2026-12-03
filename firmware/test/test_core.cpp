// Host tests: core/ against the fake HAL, no hardware. Element timing is
// checked on the recorded KEY line, exactly as it would be on a scope, and the
// protocol is checked on the emitted lines.
#include <stdio.h>
#include <string.h>

#include <string>
#include <vector>

#include "core/events.h"
#include "core/keyer.h"
#include "core/morse.h"
#include "core/protocol.h"
#include "fake_hal.h"

namespace {

int g_checks = 0;
int g_failures = 0;
const char* g_test = "";

void check(long got, long want, const char* what, int line) {
    g_checks++;
    if (got != want) {
        g_failures++;
        printf("  FAIL %s (line %d) %s: got %ld, want %ld\n", g_test, line, what, got, want);
    }
}

void check_true(bool ok, const char* what, int line) {
    g_checks++;
    if (!ok) {
        g_failures++;
        printf("  FAIL %s (line %d) %s\n", g_test, line, what);
    }
}

void check_str(const std::string& got, const std::string& want, const char* what, int line) {
    g_checks++;
    if (got != want) {
        g_failures++;
        printf("  FAIL %s (line %d) %s: got \"%s\", want \"%s\"\n", g_test, line, what, got.c_str(),
               want.c_str());
    }
}

#define CHECK(cond) check_true((cond), #cond, __LINE__)
#define CHECK_TRUE(cond, what) check_true((cond), (what), __LINE__)
#define CHECK_EQ(what, got, want) check((long)(got), (long)(want), what, __LINE__)
#define CHECK_STR(what, got, want) check_str((got), (want), what, __LINE__)

uint32_t g_tol = 220;

bool near(uint32_t got, uint32_t want) {
    const long d = (long)got - (long)want;
    return d <= (long)g_tol && d >= -(long)g_tol;
}

void check_near(uint32_t got, uint32_t want, const char* what, int line) {
    g_checks++;
    if (!near(got, want)) {
        g_failures++;
        printf("  FAIL %s (line %d) %s: got %lu, want %lu +/- %lu\n", g_test, line, what,
               (unsigned long)got, (unsigned long)want, (unsigned long)g_tol);
    }
}

#define CHECK_NEAR(got, want) check_near((got), (want), #got, __LINE__)

struct Rig {
    core::Keyer keyer;
    uint32_t step;

    Rig() : step(100) { g_tol = step * 2 + 20; }

    void reset(uint32_t t0 = 100000) {
        fake::reset();
        fake::now = t0;
        g_tol = step * 2 + 20;
        keyer.begin(hal::now_us());
    }

    void run(uint32_t us) {
        const uint32_t end = fake::now + us;
        while ((int32_t)(end - fake::now) > 0) {
            fake::now += step;
            keyer.tick(hal::now_us());
        }
    }

    void cmd(const char* text) {
        char buf[160];
        snprintf(buf, sizeof buf, "%s", text);
        core::protocol::handle(keyer, buf, hal::now_us());
    }

    void clear() { fake::lines.clear(); }

    bool has_line(const std::string& want) const {
        for (size_t i = 0; i < fake::lines.size(); i++) {
            if (fake::lines[i] == want) {
                return true;
            }
        }
        return false;
    }

    bool has_prefix(const char* prefix) const {
        for (size_t i = 0; i < fake::lines.size(); i++) {
            if (fake::lines[i].compare(0, strlen(prefix), prefix) == 0) {
                return true;
            }
        }
        return false;
    }
};

// --- table ------------------------------------------------------------------

void test_morse_table() {
    g_test = "morse.table";
    const char* chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,?/-()=+:_\"'@";
    for (const char* p = chars; *p != '\0'; p++) {
        core::Tok t;
        CHECK_TRUE(core::morse::encode(*p, &t), "encode");
        CHECK_EQ("kind", (int)t.kind, (int)core::TokKind::Char);
        CHECK_EQ("ch", t.ch, *p);
        CHECK(t.n >= 1 && t.n <= core::kMaxElements);
        core::Tok back;
        CHECK_TRUE(core::morse::decode(t.code, t.n, &back), "decode");
        CHECK_EQ("round trip", back.ch, *p);
    }

    core::Tok a;
    CHECK(core::morse::encode('a', &a)); // lowercase folds
    CHECK_EQ("folded", a.ch, 'A');
    CHECK_EQ("A elements", a.n, 2);

    core::Tok ar;
    CHECK_TRUE(core::morse::prosign("AR", 2, &ar), "prosign AR");
    CHECK_EQ("AR kind", (int)ar.kind, (int)core::TokKind::Prosign);
    CHECK_STR("AR name", std::string(core::morse::prosign_name(ar.prosign)), std::string("AR"));
    CHECK_EQ("AR elements", ar.n, 5);

    core::Tok sk;
    CHECK_TRUE(core::morse::prosign("SK", 2, &sk), "prosign SK");
    CHECK_EQ("SK elements", sk.n, 6);

    core::Tok bad;
    CHECK_TRUE(!core::morse::prosign("XY", 2, &bad), "unknown prosign rejected");
    CHECK_TRUE(!core::morse::encode('!', &bad), "unknown character rejected");
    CHECK_TRUE(!core::morse::decode(core::morse::pack(0, 0), 0, &bad), "empty sequence rejected");
}

// --- protocol ---------------------------------------------------------------

void test_protocol_commands() {
    g_test = "protocol.commands";
    Rig r;
    r.reset();

    r.cmd("> ID?");
    CHECK(r.has_line("< ID N7TD-KEYER 0.1.0 1"));

    r.clear();
    r.cmd("> PING");
    CHECK(r.has_line("< PONG"));

    r.clear();
    r.cmd("> SPD 25");
    CHECK_EQ("wpm", r.keyer.config().wpm, 25);
    CHECK(r.has_line("< SPD 25"));

    r.clear();
    r.cmd("> SPD 4");
    CHECK(r.has_line("< ERR BAD_ARG SPD"));
    CHECK_EQ("wpm clamped/refused", r.keyer.config().wpm, 25);

    r.clear();
    r.cmd("> SPD 51");
    CHECK(r.has_line("< ERR BAD_ARG SPD"));

    r.clear();
    r.cmd("> SPD");
    CHECK(r.has_line("< ERR BAD_ARG SPD"));

    r.clear();
    r.cmd("> SPD 2x");
    CHECK(r.has_line("< ERR BAD_ARG SPD"));

    r.clear();
    r.cmd("> MODE A");
    CHECK_EQ("mode", (int)r.keyer.config().mode, (int)core::IambicMode::A);
    CHECK_TRUE(fake::lines.empty(), "MODE is not acknowledged");

    r.clear();
    r.cmd("> MODE C");
    CHECK(r.has_line("< ERR BAD_ARG MODE"));

    r.clear();
    r.cmd("> SIDE off");
    CHECK_TRUE(!r.keyer.config().side, "sidetone off");
    CHECK_TRUE(fake::lines.empty(), "SIDE is not acknowledged");

    r.clear();
    r.cmd("> SIDE maybe");
    CHECK(r.has_line("< ERR BAD_ARG SIDE"));

    r.clear();
    r.cmd("> TONE 399");
    CHECK(r.has_line("< ERR BAD_ARG TONE"));

    r.clear();
    r.cmd("> TONE 800");
    CHECK_EQ("tone", r.keyer.config().tone_hz, 800);
    CHECK_TRUE(fake::lines.empty(), "TONE is not acknowledged");

    r.clear();
    r.cmd("> VOL 0");
    CHECK(r.has_line("< ERR BAD_ARG VOL"));

    r.clear();
    r.cmd("> VOL 5");
    CHECK_EQ("vol", r.keyer.config().vol, 5);

    r.clear();
    r.cmd("> CFG?");
    CHECK(r.has_line("< CFG SPD 25 MODE A SIDE off TONE 800 VOL 5 MUTE off"));

    r.clear();
    r.cmd("> FOO 1");
    CHECK(r.has_line("< ERR UNKNOWN_CMD FOO"));

    r.clear();
    r.cmd(">");
    r.cmd("");
    CHECK_TRUE(fake::lines.empty(), "blank lines are ignored");
}

// --- APP sending ------------------------------------------------------------

void test_send_element_timing() {
    g_test = "send.timing.20wpm";
    Rig r;
    r.reset();
    r.cmd("> SEND EE");
    r.run(500000);

    const std::vector<fake::Pulse> p = fake::pulses();
    CHECK_EQ("marks", (int)p.size(), 2);
    if (p.size() == 2) {
        CHECK_NEAR(p[0].len, 60000);
        CHECK_NEAR(p[1].len, 60000);
        const std::vector<uint32_t> g = fake::gaps();
        CHECK_EQ("gaps", (int)g.size(), 1);
        if (!g.empty()) {
            CHECK_NEAR(g[0], 180000); // 3 units between letters
        }
    }
    CHECK(r.has_line("< TX 1 E APP"));
    CHECK(r.has_line("< TX 2 E APP"));
    CHECK(r.has_line("< DONE"));
}

void test_dash_length() {
    g_test = "send.dash";
    Rig r;
    r.reset();
    r.cmd("> SEND T");
    r.run(400000);
    const std::vector<fake::Pulse> p = fake::pulses();
    CHECK_EQ("marks", (int)p.size(), 1);
    if (!p.empty()) {
        CHECK_NEAR(p[0].len, 180000); // 3 units
    }
    CHECK(r.has_line("< TX 1 T APP"));
}

void test_word_gap() {
    g_test = "send.word_gap";
    Rig r;
    r.reset();
    r.cmd("> SEND E E");
    r.run(700000);
    const std::vector<fake::Pulse> p = fake::pulses();
    CHECK_EQ("marks", (int)p.size(), 2);
    const std::vector<uint32_t> g = fake::gaps();
    if (!g.empty()) {
        CHECK_NEAR(g[0], 420000); // 7 units between words
    }
    CHECK(r.has_line("< TX 1 E APP"));
    CHECK(r.has_line("< TX 2 SPACE APP"));
    CHECK(r.has_line("< TX 3 E APP"));
    CHECK(r.has_line("< DONE"));
}

void test_prosign_send() {
    g_test = "send.prosign";
    Rig r;
    r.reset();
    r.cmd("> SEND <AR>");
    r.run(800000);
    const std::vector<fake::Pulse> p = fake::pulses();
    CHECK_EQ("marks", (int)p.size(), 5);
    // AR is .-.-. — dot dash dot dash dot, with no letter gaps inside it.
    const uint32_t want[5] = {60000, 180000, 60000, 180000, 60000};
    for (size_t i = 0; i < p.size() && i < 5; i++) {
        CHECK_NEAR(p[i].len, want[i]);
    }
    const std::vector<uint32_t> g = fake::gaps();
    CHECK_EQ("gaps", (int)g.size(), 4);
    for (size_t i = 0; i < g.size(); i++) {
        CHECK_NEAR(g[i], 60000);
    }
    CHECK(r.has_line("< TX 1 AR APP"));
    CHECK(r.has_line("< DONE"));
}

void test_speed_45() {
    g_test = "send.45wpm";
    Rig r;
    r.reset();
    r.cmd("> SPD 45");
    r.cmd("> SEND E");
    r.run(200000);
    const std::vector<fake::Pulse> p = fake::pulses();
    CHECK_EQ("marks", (int)p.size(), 1);
    if (!p.empty()) {
        CHECK_NEAR(p[0].len, 26666); // 1200000 / 45
    }
}

void test_sidetone_follows_key() {
    g_test = "send.sidetone";
    Rig r;
    r.reset();
    fake::tone_edges.clear();
    r.cmd("> SEND E");
    r.run(200000);
    CHECK_EQ("tone edges in one character", (int)fake::tone_edges.size(), 2);
    if (fake::tone_edges.size() == 2) {
        CHECK_EQ("tone on", fake::tone_edges[0].on, 1);
        CHECK_EQ("hz", fake::tone_edges[0].hz, 600);
        CHECK_EQ("duty, vol 3", fake::tone_edges[0].duty, 30);
        CHECK_EQ("tone off", fake::tone_edges[1].on, 0);
    }

    r.clear();
    r.cmd("> SIDE off");
    fake::tone_edges.clear();
    fake::key_edges.clear();
    r.cmd("> SEND E");
    r.run(200000);
    CHECK_EQ("silent marks still key", 1, (int)fake::pulses().size());
    int tone_ons = 0;
    for (size_t i = 0; i < fake::tone_edges.size(); i++) {
        if (fake::tone_edges[i].on) {
            tone_ons++;
        }
    }
    CHECK_EQ("no tone when SIDE off", tone_ons, 0);
}

// --- paddle ----------------------------------------------------------------

void test_iambic_a_vs_b() {
    g_test = "paddle.iambic_a";
    {
        Rig r;
        r.reset();
        r.cmd("> MODE A");
        fake::dot_pressed = true;
        fake::dash_pressed = true;
        r.run(36000); // idle for part of the first mark
        fake::dot_pressed = false;
        fake::dash_pressed = false;
        r.run(500000);
        CHECK_EQ("A: squeeze release stops", 1, (int)fake::pulses().size());
    }
    g_test = "paddle.iambic_b";
    {
        Rig r;
        r.reset();
        r.cmd("> MODE B");
        fake::dot_pressed = true;
        fake::dash_pressed = true;
        r.run(36000);
        fake::dot_pressed = false;
        fake::dash_pressed = false;
        r.run(500000);
        const std::vector<fake::Pulse> p = fake::pulses();
        CHECK_EQ("B: squeeze release sends one more", 2, (int)p.size());
        if (p.size() == 2) {
            CHECK_NEAR(p[0].len, 60000);
            CHECK_NEAR(p[1].len, 180000);
        }
        CHECK(r.has_line("< TX 0 A PADDLE"));
    }
}

void test_dot_memory_mode_a() {
    g_test = "paddle.memory_a";
    Rig r;
    r.reset();
    r.cmd("> MODE A");

    fake::dot_pressed = true;
    r.run(20000);
    fake::dot_pressed = false; // let the dot go before the dash arrives
    r.run(15000);
    fake::dash_pressed = true; // tapped during the dot's mark: remembered
    r.run(20000);              // long enough to debounce in, short enough to be a tap
    fake::dash_pressed = false;
    r.run(500000);

    const std::vector<fake::Pulse> p = fake::pulses();
    CHECK_EQ("dot memory in mode A", 2, (int)p.size());
    if (p.size() == 2) {
        CHECK_NEAR(p[0].len, 60000);
        CHECK_NEAR(p[1].len, 180000);
    }
    CHECK(r.has_line("< TX 0 A PADDLE"));
}

void test_alternation() {
    g_test = "paddle.alternate";
    Rig r;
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
    r.run(500000);
}

void test_paddle_decode() {
    g_test = "paddle.decode_e";
    {
        Rig r;
        r.reset();
        fake::dot_pressed = true;
        r.run(20000);
        fake::dot_pressed = false;
        r.run(300000);
        CHECK_EQ("one mark", 1, (int)fake::pulses().size());
        CHECK(r.has_line("< TX 0 E PADDLE"));
        CHECK_EQ("seq is 0 for paddle", r.has_prefix("< TX 0 "), 1);
    }
    g_test = "paddle.decode_a";
    {
        Rig r;
        r.reset();
        fake::dot_pressed = true;
        r.run(20000);
        fake::dash_pressed = true;
        r.run(10000);
        fake::dot_pressed = false;
        r.run(20000);
        fake::dash_pressed = false;
        r.run(500000);
        CHECK_EQ("two marks", 2, (int)fake::pulses().size());
        CHECK(r.has_line("< TX 0 A PADDLE"));
    }
}

// --- mute -------------------------------------------------------------------

void test_mute() {
    g_test = "mute.cmd";
    {
        Rig r;
        r.reset();
        r.cmd("> MUTE on");
        CHECK_TRUE(r.keyer.config().mute, "mute on");
        CHECK_TRUE(fake::lines.empty(), "MUTE is not acknowledged");
        r.cmd("> CFG?");
        CHECK(r.has_line("< CFG SPD 20 MODE B SIDE on TONE 600 VOL 3 MUTE on"));

        r.clear();
        r.cmd("> MUTE maybe");
        CHECK(r.has_line("< ERR BAD_ARG MUTE"));
        CHECK_TRUE(r.keyer.config().mute, "a rejected MUTE changes nothing");

        r.cmd("> MUTE off");
        CHECK_TRUE(!r.keyer.config().mute, "mute off");
    }

    g_test = "mute.ports";
    {
        Rig r;
        r.reset();
        r.cmd("> MUTE on");
        fake::dot_pressed = true;
        r.run(20000);
        fake::dot_pressed = false;
        r.run(300000);
        CHECK_EQ("muted: nothing keyed", (int)fake::pulses().size(), 0);
        CHECK_TRUE(r.has_line("< TX 0 E MUTEPADDLE"), "muted paddle is reported, not keyed");
        CHECK_TRUE(!r.has_line("< TX 0 E PADDLE"), "not reported as sent");

        r.clear();
        fake::dash_pressed = true; // held across the unmute
        r.cmd("> MUTE off");
        r.run(100000);
        fake::dash_pressed = false;
        r.run(400000);
        CHECK_TRUE(fake::pulses().size() >= 1, "unmute keys the held contact");
        CHECK_TRUE(r.has_line("< TX 0 T PADDLE"), "unmuted paddle is reported as sent");
    }

    g_test = "mute.midmark";
    {
        Rig r;
        r.reset();
        fake::dash_pressed = true;
        r.run(30000); // a dash is in flight
        r.cmd("> MUTE on");
        r.run(300000);
        fake::dash_pressed = false;
        r.run(200000);

        const std::vector<fake::Pulse> p = fake::pulses();
        CHECK_EQ("mute cuts the element in flight", (int)p.size(), 1);
        if (!p.empty()) {
            CHECK_TRUE(p[0].len < 100000, "the key came up at the change");
        }
        CHECK_TRUE(!r.has_line("< TX 0 T PADDLE"), "the cut character is not reported as sent");
    }

    g_test = "mute.host_send";
    {
        Rig r;
        r.reset();
        r.cmd("> SEND E");
        r.run(20000);
        r.cmd("> MUTE on");
        r.run(300000);
        CHECK_TRUE(r.has_line("< DONE"), "mute leaves a host send alone");
        CHECK_EQ("one mark", 1, (int)fake::pulses().size());
    }
}

// --- interruption -----------------------------------------------------------

void test_paddle_preemption() {
    g_test = "preempt.paddle";
    Rig r;
    r.reset();
    r.cmd("> SEND PARIS");
    r.run(200000); // inside the first dash of P
    fake::dot_pressed = true;
    r.run(120000); // held across the handover, released after one paddle dot
    fake::dot_pressed = false;
    r.run(400000);

    CHECK(r.has_line("< ABORT PADDLE"));
    CHECK_TRUE(!r.has_prefix("< TX 1 P APP"), "the interrupted character is not claimed");
    CHECK_TRUE(!r.has_prefix("< DONE"), "an aborted send ends with ABORT, not DONE");

    const std::vector<fake::Pulse> p = fake::pulses();
    CHECK_TRUE(p.size() >= 2, "paddle took over");
    if (p.size() >= 2) {
        CHECK_NEAR(p[1].len, 180000); // the mark in flight was finished whole
    }
    CHECK(r.has_prefix("< TX 0 E PADDLE"));
}

void test_stop_and_no_space() {
    g_test = "stop";
    Rig r;
    r.reset();
    r.cmd("> SEND PARIS");
    r.run(50000);

    r.cmd("> SEND CQ");
    CHECK(r.has_line("< ERR NO_SPACE SEND"));

    r.clear();
    r.cmd("> STOP");
    CHECK(r.has_line("< ABORT STOP"));
    const size_t marks_at_stop = fake::pulses().size();
    r.run(600000);
    CHECK_EQ("no keying after STOP", (int)marks_at_stop, (int)fake::pulses().size());
    CHECK_TRUE(!r.has_prefix("< TX "), "nothing claimed after STOP");
    CHECK_TRUE(!r.has_prefix("< DONE"), "STOP does not report DONE");

    r.clear();
    r.cmd("> SEND E"); // the keyer is free again
    CHECK_TRUE(!r.has_prefix("< ERR "), "accepted after STOP");
    r.run(200000);
    CHECK(r.has_line("< DONE"));
}

void test_send_edges() {
    g_test = "send.edges";
    Rig r;
    r.reset();

    r.cmd("> SEND");
    CHECK(r.has_line("< DONE"));
    CHECK_EQ("empty send keys nothing", 0, (int)fake::pulses().size());

    r.clear();
    r.cmd("> SEND abc!");
    CHECK(r.has_line("< ERR BAD_ARG SEND"));
    CHECK_TRUE(!r.keyer.busy(), "rejected send leaves the keyer free");

    r.clear();
    r.cmd("> SEND <XY>");
    CHECK(r.has_line("< ERR BAD_ARG SEND"));

    r.clear();
    r.cmd("> SEND hi");
    CHECK_TRUE(!r.has_prefix("< ERR "), "lowercase is legal");
    CHECK_TRUE(r.keyer.busy(), "accepted send is in flight");
    r.cmd("> STOP");

    // Longest legal text fits the 128-byte line: "> SEND " + 120 chars.
    std::string longest = "> SEND ";
    longest.append(120, 'E');
    r.clear();
    r.cmd(longest.c_str());
    CHECK_TRUE(!r.has_prefix("< ERR "), "120-character send accepted");
    CHECK_TRUE(r.keyer.busy(), "in flight");
    r.cmd("> STOP");

    // One character more than kMaxSend is refused, not truncated.
    std::string too_long = "> SEND ";
    too_long.append(core::kMaxSend + 2, 'E');
    r.clear();
    r.cmd(too_long.c_str());
    CHECK(r.has_line("< ERR BAD_ARG SEND"));
}

void test_sequence_numbers() {
    g_test = "send.sequence";
    Rig r;
    r.reset();
    r.cmd("> SEND E T");
    r.run(900000);
    CHECK(r.has_line("< TX 1 E APP"));
    CHECK(r.has_line("< TX 2 SPACE APP"));
    CHECK(r.has_line("< TX 3 T APP"));

    r.clear();
    r.cmd("> SEND T"); // a new SEND restarts the count
    r.run(400000);
    CHECK(r.has_line("< TX 1 T APP"));
}

// --- clocks ----------------------------------------------------------------

void test_clock_wrap() {
    g_test = "clock.wrap";
    Rig r;
    r.reset((uint32_t)0xFFFFFFFFu - 200000u);
    r.cmd("> SEND EE");
    r.run(600000);
    const std::vector<fake::Pulse> p = fake::pulses();
    CHECK_EQ("marks across the wrap", 2, (int)p.size());
    if (p.size() == 2) {
        CHECK_NEAR(p[0].len, 60000);
        CHECK_NEAR(p[1].len, 60000);
    }
    const std::vector<uint32_t> g = fake::gaps();
    if (!g.empty()) {
        CHECK_NEAR(g[0], 180000);
    }
    CHECK(r.has_line("< DONE"));
}

void test_clock_quantized_4us() {
    g_test = "clock.quantized";
    Rig r;
    r.step = 4; // Rev A's micros() ticks in 4 us steps
    fake::quantize = true;
    r.reset(1000);
    g_tol = 24;
    r.cmd("> SEND EE");
    r.run(500000);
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
    CHECK(r.has_line("< DONE"));
}

void test_transport() {
    g_test = "transport.poll_line";
    fake::reset();
    fake::rx_queue.push_back("> PING");
    char buf[128];
    CHECK_EQ("ready", (int)hal::poll_line(buf, 127), (int)hal::LineStatus::Ready);
    CHECK_STR("line", std::string(buf), std::string("> PING"));
    CHECK_EQ("drained", (int)hal::poll_line(buf, 127), (int)hal::LineStatus::None);
}

} // namespace

int main() {
    printf("N7TD Keyer core tests (fake HAL)\n");
    test_morse_table();
    test_protocol_commands();
    test_send_element_timing();
    test_dash_length();
    test_word_gap();
    test_prosign_send();
    test_speed_45();
    test_sidetone_follows_key();
    test_iambic_a_vs_b();
    test_dot_memory_mode_a();
    test_alternation();
    test_paddle_decode();
    test_mute();
    test_paddle_preemption();
    test_stop_and_no_space();
    test_send_edges();
    test_sequence_numbers();
    test_clock_wrap();
    test_clock_quantized_4us();
    test_transport();

    printf("\n%d checks, %d failure(s)\n", g_checks, g_failures);
    return g_failures == 0 ? 0 : 1;
}
