// The send queue: 512 bytes of fixed buffer, each send a record of
// [id][count][tokens...].
//
// Capacity is bytes, not sends: 512 holds four full-length sends (119 tokens
// each, the longest one frame carries) or about twenty-five short ones, which
// is the shape real traffic takes. A SEND that does not fit is NO_SPACE and the
// queue is left alone. Sends key in submission order, one at a time, and an id
// is free the moment its record is closed - at its last TXAPP or at the ABORT
// that ends it.
#ifndef CORE_QUEUE_H
#define CORE_QUEUE_H

#include <stdint.h>

namespace core {

class SendQueue {
  public:
    enum : uint16_t { kCapacity = 512 };

    void reset();

    uint16_t used() const { return used_; }
    uint16_t free_bytes() const { return (uint16_t)(kCapacity - used_); }

    // Two bytes of bookkeeping plus one per token.
    bool fits(uint8_t tokens) const {
        return (uint16_t)(tokens + 2u) <= free_bytes();
    }

    // Caller has checked fits() and validated every token.
    bool push(uint8_t id, const uint8_t* tokens, uint8_t n);

    // An id still in the queue or on the air is refused rather than queued
    // twice.
    bool id_in_use(uint8_t id) const;

    // Records exist at all, including one that is open.
    bool has_any() const { return used_ > 0 || open_; }

    // Open the head record for keying. False when nothing is waiting.
    bool open();
    bool has_current() const { return open_; }
    void close();

    uint8_t id() const { return id_; }
    uint8_t seq() const { return seq_; }
    uint8_t rem() const { return open_ ? (uint8_t)(total_ - seq_) : 0; }
    uint8_t peek() const;
    uint8_t next();

    // Queued ids after the one on the air, in queue order. One ABORT per send
    // on STOP or on a paddle pre-empt needs to name them all.
    uint8_t queued_count() const;
    uint8_t queued_id(uint8_t i) const;

  private:
    uint16_t pending_bytes() const { return open_ ? (uint16_t)(used_ - rem()) : used_; }
    uint16_t pending_at(uint8_t i) const;

    uint8_t buf_[kCapacity];
    uint16_t head_ = 0;  // first unread byte
    uint16_t used_ = 0;  // bytes live, the open record included
    bool open_ = false;
    uint8_t id_ = 0;
    uint8_t total_ = 0;
    uint8_t seq_ = 0;
};

} // namespace core

#endif // CORE_QUEUE_H
