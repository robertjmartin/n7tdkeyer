// Fixed-capacity string building. No String, no printf: text builds into a
// caller-owned buffer and is handed to hal::emit_line() once, complete.
#ifndef CORE_STRBUF_H
#define CORE_STRBUF_H

#include <stdint.h>

namespace core {

class StrBuf {
  public:
    StrBuf(char* buf, uint8_t cap) : buf_(buf), cap_(cap), len_(0) {
        if (cap_ > 0) {
            buf_[0] = '\0';
        }
    }

    void reset() {
        len_ = 0;
        if (cap_ > 0) {
            buf_[0] = '\0';
        }
    }

    void add(char c) {
        if ((int)len_ + 1 < (int)cap_) {
            buf_[len_] = c;
            len_ = (uint8_t)(len_ + 1);
            buf_[len_] = '\0';
        }
    }

    void add(const char* s) {
        while (*s != '\0') {
            add(*s++);
        }
    }

    // At most `n` bytes of `s`.
    void add_n(const char* s, uint8_t n) {
        while (n > 0 && *s != '\0') {
            add(*s++);
            n = (uint8_t)(n - 1);
        }
    }

    void add_uint(uint16_t v) {
        char tmp[5];
        uint8_t n = 0;
        if (v == 0) {
            add('0');
            return;
        }
        while (v > 0 && n < sizeof tmp) {
            tmp[n] = (char)('0' + (v % 10u));
            n = (uint8_t)(n + 1);
            v = (uint16_t)(v / 10u);
        }
        while (n > 0) {
            n = (uint8_t)(n - 1);
            add(tmp[n]);
        }
    }

    const char* c_str() const { return buf_; }
    uint8_t len() const { return len_; }

  private:
    char* buf_;
    uint8_t cap_;
    uint8_t len_;
};

} // namespace core

#endif // CORE_STRBUF_H
