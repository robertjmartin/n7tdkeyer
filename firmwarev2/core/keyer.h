// The keyer itself: element timing, the iambic state machine, Farnsworth
// spacing, the send queue, paddle decode, and the events that report all of it.
//
// All timing is driven by tick(now_us); there is no delay() anywhere and the
// 4 us granularity of the Rev A clock is the floor this is written to.
#ifndef CORE_KEYER_H
#define CORE_KEYER_H

#include <stdint.h>

#include "core/morse.h"
#include "core/queue.h"
#include "hal/hal.h"

namespace core {

enum class IambicMode : uint8_t { A, B };

enum class SendResult : uint8_t {
    Accepted,
    BadArg,  // no tokens, or a token this keyer cannot key
    IdInUse, // that id is queued or on the air
    NoSpace, // the 512-byte queue cannot take it
};

constexpr uint8_t kFspdOff = 0xFF;

struct Config {
    uint8_t wpm;      // 1..255; only 0 is refused
    IambicMode mode;  // A or B
    bool side;        // sidetone on
    bool mute;        // paddle decoded and reported, never keyed
    bool preempt;     // paddle pre-empts a host send (default on)
    uint16_t tone_hz; // 400..1000
    uint8_t vol;      // 1..5 steps of duty
    uint8_t fspd;     // 1..255, kFspdOff for off
};

class Keyer {
  public:
    void begin(uint32_t now);
    void tick(uint32_t now);

    bool set_speed(uint8_t wpm);
    void set_mode(IambicMode mode) { cfg_.mode = mode; }
    void set_side(bool on);
    bool set_tone(uint16_t hz);
    bool set_volume(uint8_t vol);
    bool set_farnsworth(uint8_t wpm);
    void set_mute(bool on);
    void set_preempt(bool on);

    // Queue text under an id. Everything about the SEND is checked here, so a
    // refused send has keyed nothing and a half-keyed line is impossible.
    SendResult send(uint8_t id, const uint8_t* tokens, uint8_t n);

    // Abort every send and empty the queue, one ABORT per send in queue order.
    void stop();

    const Config& config() const { return cfg_; }
    bool keying() const { return src_ != Src::None; }
    bool queued() const { return queue_.has_any(); }

    // Show a rejected command on the status LED for half a second.
    void error(uint32_t now);

  private:
    enum class Src : uint8_t { None, App, Paddle };
    enum class St : uint8_t { Idle, Mark, ElemGap, TailGap };

    uint32_t unit_us() const;
    uint32_t gap_unit_us() const;
    uint32_t gap_units(uint8_t units) const { return (uint32_t)units * gap_unit_us(); }
    uint8_t duty_pct() const { return (uint8_t)(cfg_.vol * 10u); }

    void update_inputs(uint32_t now);
    void latch_memory();
    void clear_paddle();

    void pump(uint32_t at);
    void start_idle(uint32_t at);
    void advance(uint32_t at);
    void begin_token(uint32_t at);
    void token_done(uint32_t at);
    void finish_send(uint32_t at);
    void start_mark(uint32_t at, bool dash);
    void enter_gap(St st, uint32_t at, uint32_t dur);
    void drive_key(bool down);

    int8_t decide_start();
    int8_t decide_next();
    void end_paddle_char();

    void preempt(uint32_t now);
    void abort_sends(uint8_t reason);
    void set_led(hal::LedState state);

    Config cfg_;
    SendQueue queue_;

    Src src_ = Src::None;
    St st_ = St::Idle;
    uint32_t phase_start_ = 0;
    uint32_t phase_dur_ = 0;
    bool cur_dash_ = false;
    bool pending_dash_ = false;
    bool abort_pending_ = false;

    // Paddle debounce (~5 ms) and iambic memory. Muted, this still follows the
    // contacts; only drive_key() and the TX source change.
    bool dot_raw_ = false;
    bool dash_raw_ = false;
    bool dot_ = false;
    bool dash_ = false;
    uint32_t dot_change_ = 0;
    uint32_t dash_change_ = 0;
    bool dot_mem_ = false;
    bool dash_mem_ = false;
    bool squeeze_ = false;

    // The token being keyed, and its position inside the open send.
    uint8_t tok_ = 0;
    uint16_t code_ = 0;
    uint8_t n_ = 0;
    uint8_t elem_i_ = 0;
    uint8_t seq_ = 0;
    uint8_t rem_ = 0;

    // Paddle character accumulation.
    uint16_t sym_ = 0;
    uint8_t sym_n_ = 0;

    hal::LedState led_ = hal::LedState::Idle;
    uint32_t error_until_ = 0;
};

} // namespace core

#endif // CORE_KEYER_H
