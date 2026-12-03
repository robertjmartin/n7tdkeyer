#include "core/queue.h"

namespace core {
namespace {

uint16_t wrap(uint16_t at) {
    while (at >= SendQueue::kCapacity) {
        at = (uint16_t)(at - SendQueue::kCapacity);
    }
    return at;
}

} // namespace

void SendQueue::reset() {
    head_ = 0;
    used_ = 0;
    open_ = false;
    id_ = 0;
    total_ = 0;
    seq_ = 0;
}

bool SendQueue::push(uint8_t id, const uint8_t* tokens, uint8_t n) {
    if (!fits(n)) {
        return false;
    }
    uint16_t at = wrap((uint16_t)(head_ + used_));
    buf_[at] = id;
    at = wrap((uint16_t)(at + 1));
    buf_[at] = n;
    at = wrap((uint16_t)(at + 1));
    for (uint8_t i = 0; i < n; i++) {
        buf_[at] = tokens[i];
        at = wrap((uint16_t)(at + 1));
    }
    used_ = (uint16_t)(used_ + 2u + n);
    return true;
}

bool SendQueue::id_in_use(uint8_t id) const {
    if (open_ && id_ == id) {
        return true;
    }
    const uint8_t count = queued_count();
    for (uint8_t i = 0; i < count; i++) {
        const uint16_t at = pending_at(i);
        if (buf_[at] == id) {
            return true;
        }
    }
    return false;
}

bool SendQueue::open() {
    if (used_ == 0) {
        return false;
    }
    id_ = buf_[head_];
    total_ = buf_[wrap((uint16_t)(head_ + 1))];
    head_ = wrap((uint16_t)(head_ + 2));
    used_ = (uint16_t)(used_ - 2);
    seq_ = 0;
    open_ = true;
    return true;
}

void SendQueue::close() {
    if (!open_) {
        return;
    }
    const uint8_t skip = rem();
    head_ = wrap((uint16_t)(head_ + skip));
    used_ = (uint16_t)(used_ - skip);
    open_ = false;
    id_ = 0;
    total_ = 0;
    seq_ = 0;
}

uint8_t SendQueue::peek() const {
    return open_ && used_ > 0 ? buf_[head_] : (uint8_t)0;
}

uint8_t SendQueue::next() {
    if (!open_ || seq_ >= total_) {
        return 0;
    }
    const uint8_t tok = buf_[head_];
    head_ = wrap((uint16_t)(head_ + 1));
    used_ = (uint16_t)(used_ - 1);
    seq_ = (uint8_t)(seq_ + 1);
    return tok;
}

uint16_t SendQueue::pending_at(uint8_t i) const {
    uint16_t at = wrap((uint16_t)(head_ + rem()));
    for (uint8_t k = 0; k < i; k++) {
        const uint8_t n = buf_[wrap((uint16_t)(at + 1))];
        at = wrap((uint16_t)(at + 2u + n));
    }
    return at;
}

uint8_t SendQueue::queued_count() const {
    uint16_t left = pending_bytes();
    uint16_t at = wrap((uint16_t)(head_ + rem()));
    uint8_t count = 0;
    while (left >= 2 && count < 0xFF) {
        const uint8_t n = buf_[wrap((uint16_t)(at + 1))];
        count = (uint8_t)(count + 1);
        const uint16_t step = (uint16_t)(2u + n);
        if (step > left) {
            break;
        }
        left = (uint16_t)(left - step);
        at = wrap((uint16_t)(at + step));
    }
    return count;
}

uint8_t SendQueue::queued_id(uint8_t i) const {
    return buf_[pending_at(i)];
}

} // namespace core
