// The keyer itself: element timing, iambic state machine, host send buffer,
// paddle decode, and the TX/DONE/ABORT events that report both to the app.
//
// All timing is driven by tick(now_us); there is no delay() anywhere and the
// 4 us granularity of the Rev A clock is the floor this is written to.
#ifndef CORE_KEYER_H
#define CORE_KEYER_H

#include <stdint.h>

#include "core/morse.h"
#include "hal/hal.h"

namespace core {

enum class IambicMode : uint8_t { A, B };

enum class SendResult : uint8_t {
    Started, // text accepted, keying from the next tick
    Busy,    // a SEND is already in flight
    BadText, // contains a character this keyer cannot send
};

// Longest SEND text that fits the protocol's 128-byte line. "SEND " is five
// bytes plus the line terminator, so this is never the limiting factor.
constexpr uint8_t kMaxSend = 124;

struct Config {
    uint8_t wpm;      // 5..50
    IambicMode mode;  // A or B
    bool side;        // sidetone on
    uint16_t tone_hz; // 400..1000
    uint8_t vol;      // 1..5 -> 10..50 % duty
    bool mute;        // paddle decodes and reports, but never keys
};

class Keyer {
  public:
    void begin(uint32_t now);
    void tick(uint32_t now);

    void set_speed(uint8_t wpm);
    void set_mode(IambicMode mode) { cfg_.mode = mode; }
    void set_side(bool on);
    void set_tone(uint16_t hz);
    void set_volume(uint8_t vol);

    // Muted, the paddle is still read and decoded — the character is reported
    // as MUTEPADDLE so the app can show what was ignored — but the radio is
    // never keyed and a host send is never pre-empted. A paddle character in
    // flight is dropped on either edge rather than keyed in halves, so a
    // contact held across the change reads as a fresh press.
    void set_mute(bool on);

    // One SEND in flight at a time. An empty text is a legal no-op: DONE with
    // no TX events.
    SendResult send(const char* text, uint8_t len);
    void stop();

    const Config& config() const { return cfg_; }
    bool busy() const { return src_ != Src::None; }

    // Show a rejected command on the status LED for half a second.
    void error(uint32_t now);

  private:
    enum class Src : uint8_t { None, App, Paddle };
    enum class St : uint8_t { Idle, Mark, ElemGap, TailGap };

    uint32_t unit_us() const;
    uint8_t duty_pct() const { return (uint8_t)(cfg_.vol * 10u); }

    void update_inputs(uint32_t now);
    void latch_memory();

    void start_idle(uint32_t now);
    void advance(uint32_t at);
    void start_mark(uint32_t at, bool dash);
    void enter_gap(St st, uint32_t at, uint32_t dur);
    void drive_key(bool down);

    bool load_next_char();
    uint8_t tail_units_app() const;
    void finish_app();
    void cancel_app();

    int8_t decide_start();
    int8_t decide_next();
    void finish_paddle_char();

    void preempt(uint32_t now);
    void set_led(hal::LedState state);

    Config cfg_;

    Src src_;
    St st_;
    uint32_t phase_start_;
    uint32_t phase_dur_;
    bool cur_dash_;
    bool pending_dash_;
    bool abort_pending_;

    // Paddle debounce (~5 ms) and iambic memory. Muted, this still follows the
    // contacts; only drive_key() and the TX source change.
    bool dot_raw_;
    bool dash_raw_;
    bool dot_;
    bool dash_;
    uint32_t dot_change_;
    uint32_t dash_change_;
    bool dot_mem_;
    bool dash_mem_;
    bool squeeze_;

    // Host send buffer, consumed one token at a time.
    char text_[kMaxSend];
    uint8_t text_len_;
    uint8_t text_pos_;
    uint16_t seq_;
    Tok cur_;
    uint8_t elem_i_;

    // Paddle character accumulation.
    uint16_t sym_;
    uint8_t sym_n_;

    hal::LedState led_;
    uint32_t error_until_;
};

} // namespace core

#endif // CORE_KEYER_H
