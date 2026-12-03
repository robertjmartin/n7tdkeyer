#include "core/keyer.h"

#include "core/events.h"

namespace core {
namespace {

constexpr uint32_t kDebounceUs = 5000;
constexpr uint32_t kErrorLedUs = 500000;

bool validate(const char* text, uint8_t len) {
    uint8_t i = 0;
    while (i < len) {
        const char c = text[i];
        if (c == ' ') {
            i = (uint8_t)(i + 1);
            continue;
        }
        if (c == '<') {
            uint8_t end = (uint8_t)(i + 1);
            while (end < len && text[end] != '>') {
                end = (uint8_t)(end + 1);
            }
            Tok t;
            if (end >= len || !morse::prosign(&text[i + 1], (uint8_t)(end - i - 1), &t)) {
                return false;
            }
            i = (uint8_t)(end + 1);
            continue;
        }
        Tok t;
        if (!morse::encode(c, &t)) {
            return false;
        }
        i = (uint8_t)(i + 1);
    }
    return true;
}

} // namespace

void Keyer::begin(uint32_t now) {
    cfg_.wpm = 20;
    cfg_.mode = IambicMode::B;
    cfg_.side = true;
    cfg_.tone_hz = 600;
    cfg_.vol = 3;
    cfg_.mute = false;

    src_ = Src::None;
    st_ = St::Idle;
    phase_start_ = now;
    phase_dur_ = 0;
    cur_dash_ = false;
    pending_dash_ = false;
    abort_pending_ = false;

    dot_raw_ = false;
    dash_raw_ = false;
    dot_ = false;
    dash_ = false;
    dot_change_ = now;
    dash_change_ = now;
    dot_mem_ = false;
    dash_mem_ = false;
    squeeze_ = false;

    text_[0] = '\0';
    text_len_ = 0;
    text_pos_ = 0;
    seq_ = 0;
    cur_ = Tok();
    elem_i_ = 0;

    sym_ = 0;
    sym_n_ = 0;

    led_ = hal::LedState::Idle;
    error_until_ = now;

    hal::key(false);
    hal::tone_off();
    hal::led(led_);
}

uint32_t Keyer::unit_us() const {
    uint8_t wpm = cfg_.wpm;
    if (wpm < 5) {
        wpm = 5;
    } else if (wpm > 50) {
        wpm = 50;
    }
    return 1200000UL / (uint32_t)wpm;
}

void Keyer::set_speed(uint8_t wpm) {
    if (wpm < 5) {
        wpm = 5;
    } else if (wpm > 50) {
        wpm = 50;
    }
    cfg_.wpm = wpm;
}

void Keyer::set_side(bool on) {
    cfg_.side = on;
    if (st_ != St::Mark) {
        return;
    }
    if (on) {
        hal::tone_on(cfg_.tone_hz, duty_pct());
    } else {
        hal::tone_off();
    }
}

void Keyer::set_tone(uint16_t hz) {
    if (hz < 400) {
        hz = 400;
    } else if (hz > 1000) {
        hz = 1000;
    }
    cfg_.tone_hz = hz;
    if (st_ == St::Mark && cfg_.side) {
        hal::tone_on(cfg_.tone_hz, duty_pct());
    }
}

void Keyer::set_volume(uint8_t vol) {
    if (vol < 1) {
        vol = 1;
    } else if (vol > 5) {
        vol = 5;
    }
    cfg_.vol = vol;
    if (st_ == St::Mark && cfg_.side) {
        hal::tone_on(cfg_.tone_hz, duty_pct());
    }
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
    dot_raw_ = false;
    dash_raw_ = false;
    dot_ = false;
    dash_ = false;
    dot_mem_ = false;
    dash_mem_ = false;
    squeeze_ = false;
}

void Keyer::error(uint32_t now) {
    error_until_ = now + kErrorLedUs;
    set_led(hal::LedState::Error);
}

SendResult Keyer::send(const char* text, uint8_t len) {
    if (src_ != Src::None) {
        return SendResult::Busy;
    }
    if (len > kMaxSend) {
        return SendResult::BadText;
    }
    if (!validate(text, len)) {
        return SendResult::BadText;
    }
    for (uint8_t i = 0; i < len; i++) {
        text_[i] = text[i];
    }
    text_len_ = len;
    text_pos_ = 0;
    seq_ = 0;
    elem_i_ = 0;
    if (len == 0) {
        ev_done(); // legal empty send: nothing to key, nothing claimed
        return SendResult::Started;
    }
    src_ = Src::App;
    st_ = St::Idle;
    phase_dur_ = 0;
    set_led(hal::LedState::Sending);
    return SendResult::Started;
}

void Keyer::stop() {
    if (src_ != Src::App) {
        return;
    }
    drive_key(false);
    cancel_app();
    set_led(hal::LedState::Idle);
    ev_abort("STOP");
}

void Keyer::tick(uint32_t now) {
    update_inputs(now);
    latch_memory();

    // A paddle press pre-empts a host send. The current mark is finished so the
    // handover does not truncate audio mid-element. A muted paddle never does:
    // it is being decoded for the app, not for the radio.
    if (!cfg_.mute && src_ == Src::App && (dot_ || dash_)) {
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
        set_led(busy() ? hal::LedState::Sending : hal::LedState::Idle);
    }

    if (st_ == St::Idle) {
        start_idle(now);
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
    // Muted or not, the contacts are read: muting hides the key line, not the
    // paddle.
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
    if (dot_ && cur_dash_) {
        dot_mem_ = true;
    }
    if (dash_ && !cur_dash_) {
        dash_mem_ = true;
    }
    if (dot_ && dash_) {
        squeeze_ = true;
    }
}

void Keyer::start_idle(uint32_t now) {
    if (src_ == Src::App) {
        if (load_next_char()) {
            start_mark(now, morse::is_dash(cur_.code, 0));
        }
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
            if (elem_i_ < cur_.n) {
                enter_gap(St::ElemGap, at, unit_us());
            } else {
                seq_ = (uint16_t)(seq_ + 1);
                ev_tx(seq_, cur_, "APP");
                const uint8_t units = tail_units_app();
                if (units == 0) {
                    finish_app();
                } else {
                    enter_gap(St::TailGap, at, (uint32_t)units * unit_us());
                }
            }
        } else {
            const int8_t next = decide_next();
            if (next >= 0) {
                pending_dash_ = (next == 1);
                enter_gap(St::ElemGap, at, unit_us());
            } else {
                finish_paddle_char();
                enter_gap(St::TailGap, at, 3u * unit_us());
            }
        }
        break;
    case St::ElemGap:
        start_mark(at, src_ == Src::App ? morse::is_dash(cur_.code, elem_i_) : pending_dash_);
        break;
    case St::TailGap:
        if (src_ == Src::App) {
            if (load_next_char()) {
                start_mark(at, morse::is_dash(cur_.code, 0));
            }
        } else {
            src_ = Src::None;
            st_ = St::Idle;
            phase_dur_ = 0;
            set_led(hal::LedState::Idle);
        }
        break;
    case St::Idle:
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

bool Keyer::load_next_char() {
    for (;;) {
        if (text_pos_ >= text_len_) {
            finish_app();
            return false;
        }
        const char c = text_[text_pos_];
        if (c == ' ') {
            text_pos_ = (uint8_t)(text_pos_ + 1);
            seq_ = (uint16_t)(seq_ + 1);
            Tok space;
            space.kind = TokKind::Space;
            ev_tx(seq_, space, "APP");
            continue;
        }
        if (c == '<') {
            uint8_t end = (uint8_t)(text_pos_ + 1);
            while (end < text_len_ && text_[end] != '>') {
                end = (uint8_t)(end + 1);
            }
            Tok t;
            if (end < text_len_ &&
                morse::prosign(&text_[text_pos_ + 1], (uint8_t)(end - text_pos_ - 1), &t)) {
                cur_ = t;
                elem_i_ = 0;
                text_pos_ = (uint8_t)(end + 1);
                return true;
            }
            text_pos_ = (uint8_t)(text_pos_ + 1);
            continue;
        }
        Tok t;
        if (morse::encode(c, &t)) {
            cur_ = t;
            elem_i_ = 0;
            text_pos_ = (uint8_t)(text_pos_ + 1);
            return true;
        }
        text_pos_ = (uint8_t)(text_pos_ + 1); // validated on entry, skip anyway
    }
}

uint8_t Keyer::tail_units_app() const {
    if (text_pos_ >= text_len_) {
        return 0;
    }
    return text_[text_pos_] == ' ' ? 7 : 3;
}

void Keyer::finish_app() {
    cancel_app();
    set_led(hal::LedState::Idle);
    ev_done();
}

void Keyer::cancel_app() {
    text_len_ = 0;
    text_pos_ = 0;
    elem_i_ = 0;
    abort_pending_ = false;
    src_ = Src::None;
    st_ = St::Idle;
    phase_dur_ = 0;
}

int8_t Keyer::decide_start() {
    const bool d = dot_;
    const bool s = dash_;
    dot_mem_ = false;
    dash_mem_ = false;
    squeeze_ = false;
    if (d && s) {
        return 0; // simultaneous squeeze starts with the dot
    }
    if (d) {
        return 0;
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

void Keyer::finish_paddle_char() {
    if (sym_n_ == 0) {
        return;
    }
    Tok t;
    if (morse::decode(sym_, sym_n_, &t)) {
        ev_tx(0, t, cfg_.mute ? "MUTEPADDLE" : "PADDLE");
    }
    sym_ = 0;
    sym_n_ = 0;
}

void Keyer::preempt(uint32_t now) {
    abort_pending_ = false;
    drive_key(false);
    cancel_app();
    sym_ = 0;
    sym_n_ = 0;
    dot_mem_ = false;
    dash_mem_ = false;
    squeeze_ = false;
    set_led(hal::LedState::Sending);
    ev_abort("PADDLE");
    src_ = Src::Paddle;
    st_ = St::Idle;
    phase_dur_ = 0;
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
