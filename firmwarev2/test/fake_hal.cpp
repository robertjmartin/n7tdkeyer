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
std::vector<Frame> frames;
std::string wire;
int malformed = 0;
std::deque<uint8_t> rx_queue;

void reset() {
    now = 0;
    quantize = false;
    dot_pressed = false;
    dash_pressed = false;
    abort_pressed = false;
    key_edges.clear();
    tone_edges.clear();
    frames.clear();
    wire.clear();
    malformed = 0;
    rx_queue.clear();
}

uint8_t crc(const uint8_t* p, uint8_t n) {
    uint8_t c = 0;
    for (uint8_t i = 0; i < n; i++) {
        c = (uint8_t)(c ^ p[i]);
        for (uint8_t b = 0; b < 8; b++) {
            c = (c & 0x80u) ? (uint8_t)((c << 1) ^ 0x07u) : (uint8_t)(c << 1);
        }
    }
    return c;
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

bool read_byte(uint8_t* out) {
    if (fake::rx_queue.empty()) {
        return false;
    }
    *out = fake::rx_queue.front();
    fake::rx_queue.pop_front();
    return true;
}

void write_bytes(const uint8_t* data, uint8_t n) {
    fake::wire.append((const char*)data, n);

    // One whole frame or nothing: marker, opcode, length, payload, CRC.
    if (n < 4 || data[0] != 0x7E) {
        fake::malformed++;
        return;
    }
    const uint8_t len = data[2];
    if ((uint8_t)(len + 4) != n) {
        fake::malformed++;
        return;
    }
    if (fake::crc(&data[1], (uint8_t)(len + 2)) != data[3 + len]) {
        fake::malformed++;
        return;
    }
    fake::Frame f;
    f.op = data[1];
    f.len = len;
    memset(f.payload, 0, sizeof f.payload);
    memcpy(f.payload, data + 3, len);
    fake::frames.push_back(f);
}

} // namespace hal
