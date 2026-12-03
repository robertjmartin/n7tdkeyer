// Fake HAL: lets core/ run on the host with time advanced by hand. Everything
// the platform would do (pin reads, key edges, tone, serial) is recorded so a
// test can assert on the waveform and on the exact frames emitted.
//
// The frame decoder here is deliberately a second implementation of the CRC and
// the wire format: a frame the core builds is decoded by code that shares
// nothing with it, so a mistake in core/frame.cpp cannot hide behind the same
// mistake in the test.
#ifndef TEST_FAKE_HAL_H
#define TEST_FAKE_HAL_H

#include <stdint.h>

#include <deque>
#include <string>
#include <vector>

#include "hal/hal.h"

namespace fake {

struct KeyEdge {
    uint32_t t;
    bool down;
};

struct ToneEdge {
    uint32_t t;
    uint16_t hz;
    uint8_t duty;
    bool on;
};

struct Frame {
    uint8_t op;
    uint8_t len;
    uint8_t payload[124];
};

// Simulated clock. `quantize` models the Rev A core's 4 us micros() so the same
// tests can be run against the coarser time base the Nano really has.
extern uint32_t now;
extern bool quantize;

extern bool dot_pressed;
extern bool dash_pressed;
extern bool abort_pressed;

extern std::vector<KeyEdge> key_edges;
extern std::vector<ToneEdge> tone_edges;
extern std::vector<Frame> frames; // every complete, CRC-valid frame emitted
extern std::string wire;          // every byte emitted, valid frame or not
extern int malformed;             // emissions that were not one whole frame
extern std::deque<uint8_t> rx_queue;

void reset();

// Time the key was down for each mark, in order.
struct Pulse {
    uint32_t t;   // when the mark started
    uint32_t len; // how long it lasted
};
std::vector<Pulse> pulses();
std::vector<uint32_t> gaps(); // silence between consecutive marks

// CRC-8/ATM, computed independently of core/frame.cpp.
uint8_t crc(const uint8_t* p, uint8_t n);

} // namespace fake

#endif // TEST_FAKE_HAL_H
