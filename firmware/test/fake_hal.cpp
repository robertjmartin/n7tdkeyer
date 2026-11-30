#include "fake_hal.h"

#include <string.h>

namespace fake {

uint32_t now = 0;
bool quantize = false;
bool dot_pressed = false;
bool dash_pressed = false;
bool abort_pressed = false;
std::vector<KeyEdge> key_edges;
std::vector<ToneEdge> tone_edges;
std::vector<std::string> lines;
std::deque<std::string> rx_queue;

void reset() {
    now = 0;
    quantize = false;
    dot_pressed = false;
    dash_pressed = false;
    abort_pressed = false;
    key_edges.clear();
    tone_edges.clear();
    lines.clear();
    rx_queue.clear();
}

std::vector<Pulse> pulses() {
    std::vector<Pulse> out;
    bool active = false;
    uint32_t start = 0;
    for (size_t i = 0; i < key_edges.size(); i++) {
        const KeyEdge& e = key_edges[i];
        if (e.down && !active) {
            active = true;
            start = e.t;
        } else if (!e.down && active) {
            active = false;
            Pulse p;
            p.t = start;
            p.len = e.t - start;
            out.push_back(p);
        }
    }
    if (active) { // still keying: report what has been keyed so far
        Pulse p;
        p.t = start;
        p.len = now - start;
        out.push_back(p);
    }
    return out;
}

std::vector<uint32_t> gaps() {
    const std::vector<Pulse> p = pulses();
    std::vector<uint32_t> out;
    for (size_t i = 1; i < p.size(); i++) {
        out.push_back(p[i].t - (p[i - 1].t + p[i - 1].len));
    }
    return out;
}

} // namespace fake

namespace hal {

void init() {}

bool paddle_dot() { return fake::dot_pressed; }
bool paddle_dash() { return fake::dash_pressed; }
bool abort_pressed() { return fake::abort_pressed; }

void key(bool down) {
    fake::KeyEdge e;
    e.t = fake::now;
    e.down = down;
    fake::key_edges.push_back(e);
}

void led(LedState) {}

uint32_t now_us() { return fake::quantize ? (fake::now & ~(uint32_t)3) : fake::now; }

void tone_on(uint16_t hz, uint8_t duty_pct) {
    fake::ToneEdge e;
    e.t = fake::now;
    e.hz = hz;
    e.duty = duty_pct;
    e.on = true;
    fake::tone_edges.push_back(e);
}

void tone_off() {
    fake::ToneEdge e;
    e.t = fake::now;
    e.hz = 0;
    e.duty = 0;
    e.on = false;
    fake::tone_edges.push_back(e);
}

LineStatus poll_line(char* buf, uint8_t cap) {
    if (fake::rx_queue.empty()) {
        return LineStatus::None;
    }
    const std::string line = fake::rx_queue.front();
    fake::rx_queue.pop_front();
    uint8_t n = (uint8_t)line.size();
    if (n > cap) {
        n = cap;
    }
    memcpy(buf, line.data(), n);
    buf[n] = '\0';
    return LineStatus::Ready;
}

void emit_line(const char* line) { fake::lines.push_back(line); }

} // namespace hal
