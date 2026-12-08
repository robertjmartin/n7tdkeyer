#include "core/keyer.h"

#include "core/events.h"
#include "core/opcodes.h"

namespace core {
namespace {

constexpr uint32_t kDebounceUs = 5000;
constexpr uint32_t kErrorLedUs = 500000;

} // namespace

void Keyer::begin(uint32_t now) {
    // RAM-only config, as the protocol says: the app writes its saved settings
    // after every READY/ID, so a Keyer is configured on connect and
    // CFG_GET is a read-back of what it actually holds.
    cfg_.wpm = 20;
    cfg_.mode = IambicMode::B;
    cfg_.side = true;
    cfg_.mute = false;
    cfg_.preempt = true;
    cfg_.tone_hz = 600;
    cfg_.vol = 3;
    cfg_.fspd = kFspdOff;

    queue_.reset();

    src_ = Src::None;
    st_ = St::Idle;
    phase_start_ = now;
    phase_dur_ = 0;
    cur_dash_ = false;
    abort_pending_ = false;

    clear_paddle();
    sym_ = 0;
    sym_n_ = 0;

    tok_ = 0;
    code_ = 0;
    n_ = 0;
    elem_i_ = 0;
    seq_ = 0;
    rem_ = 0;

    led_ = hal::LedState::Idle;
    error_until_ = now;

    hal::key(false);
    hal::tone_off();
    hal::led(led_);
}

uint32_t Keyer::unit_us() const {
    return 1200000UL / (uint32_t)cfg_.wpm; // wpm is never 0
}

// Farnsworth replaces the gap unit and nothing else: marks and intra-character
// spaces keep the SPD unit, the gaps between characters and words use the
// FSPD unit. At or above SPD, and for FF (off), that is the SPD unit, so a
// value the protocol accepts never needs clamping.
uint32_t Keyer::gap_unit_us() const {
    if (cfg_.fspd != kFspdOff && cfg_.fspd < cfg_.wpm) {
        return 1200000UL / (uint32_t)cfg_.fspd;
    }
    return unit_us();
}

bool Keyer::set_speed(uint8_t wpm) {
    if (wpm == 0) {
        return false;
    }
    cfg_.wpm = wpm;
    return true;
}

void Keyer::set_side(bool on) {
    if (cfg_.side == on) {
        return;
    }
    cfg_.side = on;
    if (st_ == St::Mark) {
        if (on) {
            hal::tone_on(cfg_.tone_hz, duty_pct());
        } else {
            hal::tone_off();
        }
    }
}

bool Keyer::set_tone(uint16_t hz) {
    if (hz < 400 || hz > 1000) {
        return false;
    }
    cfg_.tone_hz = hz;
    if (st_ == St::Mark && cfg_.side) {
        hal::tone_on(cfg_.tone_hz, duty_pct());
    }
    return true;
}

bool Keyer::set_volume(uint8_t vol) {
    if (vol < 1 || vol > 5) {
        return false;
    }
    cfg_.vol = vol;
    if (st_ == St::Mark && cfg_.side) {
        hal::tone_on(cfg_.tone_hz, duty_pct());
    }
    return true;
}

bool Keyer::set_farnsworth(uint8_t wpm) {
    if (wpm == 0) {
        return false;
    }
    cfg_.fspd = wpm;
    return true;
}

void Keyer::set_mute(bool on) {
    if (cfg_.mute == on) {
        return;
    }
    cfg_.mute = on;

    // A change mid-character drops that character rather than keying half of
    // it: muting must never leave the radio down, and unmuting into the tail of
    // a shadow character would key only the remainder.
    if (src_ == Src::Paddle) {
        drive_key(false);
        sym_ = 0;
        sym_n_ = 0;
        src_ = Src::None;
        st_ = St::Idle;
        phase_dur_ = 0;
    }

    // Start from a settled contact, so a paddle held across the change reads as
    // a fresh press rather than a latch.
    clear_paddle();
}

void Keyer::set_preempt(bool on) {
    if (cfg_.preempt == on) {
        return;
    }
    cfg_.preempt = on;
    abort_pending_ = false;
    // No element memory is carried across the change, and a contact held while
    // pre-empt is off produces nothing until the send ends.
    dot_mem_ = false;
    dash_mem_ = false;
    squeeze_ = false;
    if (!on) {
        clear_paddle();
    }
}

void Keyer::error(uint32_t now) {
    error_until_ = now + kErrorLedUs;
    set_led(hal::LedState::Error);
}

SendResult Keyer::send(uint8_t id, const uint8_t* tokens, uint8_t n) {
    if (n == 0) {
        return SendResult::BadArg;
    }
    for (uint8_t i = 0; i < n; i++) {
        if (!morse::sendable(tokens[i])) {
            return SendResult::BadArg;
        }
    }
    if (queue_.id_in_use(id)) {
        return SendResult::IdInUse;
    }
    if (!queue_.fits(n)) {
        return SendResult::NoSpace;
    }
    queue_.push(id, tokens, n);
    return SendResult::Accepted;
}

// One ABORT per queued send, the one on the air first, then queue order.
void Keyer::abort_sends(uint8_t reason) {
    if (queue_.has_current()) {
        events::abort(queue_.id(), reason);
        queue_.close();
    }
    while (queue_.has_any()) {
        if (!queue_.open()) {
            break;
        }
        events::abort(queue_.id(), reason);
        queue_.close();
    }
    queue_.reset();
}

void Keyer::stop() {
    const bool was_app = (src_ == Src::App);
    abort_sends(kAbortStop);
    if (was_app) {
        drive_key(false);
        src_ = Src::None;
        st_ = St::Idle;
        phase_dur_ = 0;
        abort_pending_ = false;
        set_led(hal::LedState::Idle);
        clear_paddle();
    }
}

void Keyer::tick(uint32_t now) {
    update_inputs(now);
    latch_memory();

    // A paddle press pre-empts a host send. The mark on the air is finished
    // first, so the handover does not truncate audio mid-element. A muted paddle
    // never does: it is decoded for the app, not for the radio.
    if (cfg_.preempt && !cfg_.mute && src_ == Src::App && (dot_ || dash_)) {
        abort_pending_ = true;
    }
    if (abort_pending_ && st_ != St::Mark) {
        preempt(now);
    }

    // The letter gap after a paddle character ends as soon as the paddle moves.
    if (st_ == St::TailGap && src_ == Src::Paddle && (dot_ || dash_)) {
        st_ = St::Idle;
        phase_dur_ = 0;
    }

    if (led_ == hal::LedState::Error && (int32_t)(now - error_until_) >= 0) {
        set_led(keying() ? hal::LedState::Sending : hal::LedState::Idle);
    }

    if (st_ == St::Idle) {
        if (src_ == Src::None) {
            pump(now);
        }
        if (st_ == St::Idle) {
            start_idle(now);
        }
        return;
    }

    uint8_t guard = 0;
    while (st_ != St::Idle && (uint32_t)(now - phase_start_) >= phase_dur_) {
        advance(phase_start_ + phase_dur_);
        if (++guard > 8) {
            break;
        }
    }
}

void Keyer::update_inputs(uint32_t now) {
    // With pre-empt cleared the paddles are not consulted at all while a send
    // is on the air: no pre-empt, no TXKEY, no TXMUTED, and no element memory
    // carried across the send.
    if (src_ == Src::App && !cfg_.preempt) {
        return;
    }

    const bool dr = hal::paddle_dot();
    const bool sr = hal::paddle_dash();
    if (dr != dot_raw_) {
        dot_raw_ = dr;
        dot_change_ = now;
    }
    if (sr != dash_raw_) {
        dash_raw_ = sr;
        dash_change_ = now;
    }
    if (dot_ != dot_raw_ && (uint32_t)(now - dot_change_) >= kDebounceUs) {
        dot_ = dot_raw_;
    }
    if (dash_ != dash_raw_ && (uint32_t)(now - dash_change_) >= kDebounceUs) {
        dash_ = dash_raw_;
    }
}

void Keyer::latch_memory() {
    if (src_ != Src::Paddle) {
        return;
    }
    // The element to compare against is the one being keyed right now. In the
    // inter-element gap nothing is on the air yet, and decide_next() clears
    // this memory as it chooses, so a contact touched anywhere in the gap is
    // remembered exactly once even if it is released before the gap ends.
    const bool gap = (st_ == St::ElemGap);
    if (dot_ && (gap || cur_dash_)) {
        dot_mem_ = true;
    }
    if (dash_ && (gap || !cur_dash_)) {
        dash_mem_ = true;
    }
    if (dot_ && dash_) {
        squeeze_ = true;
    }
}

void Keyer::clear_paddle() {
    dot_raw_ = false;
    dash_raw_ = false;
    dot_ = false;
    dash_ = false;
    dot_mem_ = false;
    dash_mem_ = false;
    squeeze_ = false;
}

// A send waits for the hand: if the paddle owns the keyer, the queued send
// starts when the character and its letter gap are done.
void Keyer::pump(uint32_t at) {
    if (src_ != Src::None || !queue_.has_any()) {
        return;
    }
    src_ = Src::App;
    st_ = St::Idle;
    phase_dur_ = 0;
    clear_paddle();
    if (!queue_.open()) {
        src_ = Src::None;
        return;
    }
    set_led(hal::LedState::Sending);
    begin_token(at);
}

void Keyer::start_idle(uint32_t now) {
    if (src_ == Src::App) {
        begin_token(now);
        return;
    }
    if (!(dot_ || dash_)) {
        return;
    }
    const int8_t e = decide_start();
    if (e < 0) {
        return;
    }
    src_ = Src::Paddle;
    if (!cfg_.mute) {
        set_led(hal::LedState::Sending); // a shadow character is not a send
    }
    start_mark(now, e == 1);
}

void Keyer::begin_token(uint32_t at) {
    if (!queue_.has_current()) {
        finish_send(at);
        return;
    }

    const uint8_t tok = queue_.next();
    tok_ = tok;
    seq_ = queue_.seq();
    rem_ = queue_.rem();

    uint16_t code = 0;
    uint8_t n = 0;
    if (!morse::pattern(tok, &code, &n) || n == 0) {
        // The word gap has no elements; it is reported where it is reached and
        // the seven units belong to the gap after it. Anything with no pattern
        // was refused at SEND, so this is the defensive path.
        events::txapp(queue_.id(), seq_, tok, rem_);
        if (rem_ == 0) {
            finish_send(at);
            return;
        }
        enter_gap(St::TailGap, at, gap_units(tok == kTokSpace ? 7 : 3));
        return;
    }

    code_ = code;
    n_ = n;
    elem_i_ = 0;
    start_mark(at, morse::is_dash(code_, 0));
}

void Keyer::token_done(uint32_t at) {
    events::txapp(queue_.id(), seq_, tok_, rem_);

    if (rem_ == 0) {
        finish_send(at);
        return;
    }

    // A following word gap is consumed here, before the gap it stands for, so
    // seq stays in order and the silence is 7 units rather than 3 + 7.
    if (queue_.has_current() && queue_.peek() == kTokSpace) {
        const uint8_t space = queue_.next();
        seq_ = queue_.seq();
        rem_ = queue_.rem();
        events::txapp(queue_.id(), seq_, space, rem_);
        if (rem_ == 0) {
            finish_send(at);
            return;
        }
        enter_gap(St::TailGap, at, gap_units(7));
        return;
    }

    enter_gap(St::TailGap, at, gap_units(3));
}

// The record closes here, which is what frees its id. A following send starts
// three gap units later - the letter gap, in the Farnsworth unit when FSPD is
// set - so two sends queued back to back do not run together.
void Keyer::finish_send(uint32_t at) {
    queue_.close();
    if (queue_.has_any()) {
        st_ = St::TailGap;
        phase_start_ = at;
        phase_dur_ = gap_units(3);
        return;
    }
    src_ = Src::None;
    st_ = St::Idle;
    phase_dur_ = 0;
    set_led(hal::LedState::Idle);
    clear_paddle();
}

void Keyer::advance(uint32_t at) {
    switch (st_) {
    case St::Mark:
        drive_key(false);
        if (src_ == Src::App) {
            if (abort_pending_) {
                preempt(at);
                return;
            }
            elem_i_ = (uint8_t)(elem_i_ + 1);
            if (elem_i_ < n_) {
                enter_gap(St::ElemGap, at, unit_us());
            } else {
                token_done(at);
            }
        } else {
            // The next element is not chosen yet: the operator still has the
            // whole inter-element gap to start the dash of a .- or a V. That
            // is what keeps a slightly late paddle press in the same
            // character instead of splitting an A into E T.
            enter_gap(St::ElemGap, at, unit_us());
        }
        break;

    case St::ElemGap:
        if (src_ == Src::App) {
            start_mark(at, morse::is_dash(code_, elem_i_));
        } else {
            const int8_t next = decide_next();
            if (next >= 0) {
                start_mark(at, next == 1);
            } else {
                end_paddle_char();
                // One of the three letter-gap units has already run as this
                // element gap, so the character keeps its standard spacing.
                enter_gap(St::TailGap, at, 2u * unit_us());
            }
        }
        break;

    case St::TailGap:
        if (src_ == Src::App) {
            if (!queue_.has_current() && !queue_.open()) {
                src_ = Src::None;
                st_ = St::Idle;
                phase_dur_ = 0;
                set_led(hal::LedState::Idle);
                return;
            }
            begin_token(at);
        } else {
            src_ = Src::None;
            st_ = St::Idle;
            phase_dur_ = 0;
            set_led(hal::LedState::Idle);
        }
        break;

    case St::Idle:
    default:
        break;
    }
}

void Keyer::start_mark(uint32_t at, bool dash) {
    cur_dash_ = dash;
    st_ = St::Mark;
    phase_start_ = at;
    phase_dur_ = (dash ? 3u : 1u) * unit_us();
    if (src_ == Src::Paddle) {
        if (sym_n_ < kMaxElements) {
            sym_ = (uint16_t)(sym_ | (uint16_t)((dash ? 2u : 1u) << (2 * sym_n_)));
            sym_n_ = (uint8_t)(sym_n_ + 1);
        }
    }
    drive_key(true);
}

void Keyer::enter_gap(St st, uint32_t at, uint32_t dur) {
    st_ = st;
    phase_start_ = at;
    phase_dur_ = dur;
}

void Keyer::drive_key(bool down) {
    // Muted, the paddle is still timed and decoded so the character can be
    // reported, but the radio is held up. A host send keys normally: mute is
    // about the operator's hand, not the app's text.
    if (cfg_.mute && src_ == Src::Paddle) {
        hal::key(false);
        hal::tone_off();
        return;
    }
    hal::key(down);
    if (!down) {
        hal::tone_off();
        return;
    }
    if (cfg_.side) {
        hal::tone_on(cfg_.tone_hz, duty_pct());
    }
}

int8_t Keyer::decide_start() {
    const bool d = dot_;
    const bool s = dash_;
    dot_mem_ = false;
    dash_mem_ = false;
    squeeze_ = false;
    if (d) {
        return 0; // a simultaneous squeeze starts with the dot
    }
    if (s) {
        return 1;
    }
    return -1;
}

int8_t Keyer::decide_next() {
    bool d = dot_ || dot_mem_;
    bool s = dash_ || dash_mem_;
    // Mode A: releasing a squeeze during the mark ends the character with the
    // element already keyed. Mode B keeps the opposite memory and sends one
    // more element.
    if (cfg_.mode == IambicMode::A && squeeze_ && !dot_ && !dash_) {
        d = false;
        s = false;
    }
    dot_mem_ = false;
    dash_mem_ = false;
    squeeze_ = false;
    if (d && s) {
        return cur_dash_ ? 0 : 1; // alternate
    }
    if (d) {
        return 0;
    }
    if (s) {
        return 1;
    }
    return -1;
}

void Keyer::end_paddle_char() {
    if (sym_n_ == 0) {
        return;
    }
    uint8_t token = 0;
    if (morse::token_of_pattern(sym_, sym_n_, &token)) {
        if (cfg_.mute) {
            events::txmuted(token);
        } else {
            events::txkey(token);
        }
    }
    sym_ = 0;
    sym_n_ = 0;
}

void Keyer::preempt(uint32_t now) {
    abort_pending_ = false;
    drive_key(false);
    abort_sends(kAbortPreempt);

    sym_ = 0;
    sym_n_ = 0;
    dot_mem_ = false;
    dash_mem_ = false;
    squeeze_ = false;

    src_ = Src::Paddle;
    st_ = St::Idle;
    phase_dur_ = 0;
    set_led(hal::LedState::Sending);
    // The contact that caused the pre-empt must key: do not clear the paddles.
    start_idle(now);
}

void Keyer::set_led(hal::LedState state) {
    if (led_ == state) {
        return;
    }
    led_ = state;
    hal::led(state);
}

} // namespace core
