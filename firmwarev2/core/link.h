// Frame reader plus dispatch: the receiver's discard rule lives here because it
// is about frames, not about any one command.
#ifndef CORE_LINK_H
#define CORE_LINK_H

#include <stdint.h>

#include "core/frame.h"
#include "core/keyer.h"

namespace core {

// After this many discarded frames in a row the receiver stops answering even
// the frames it can read, so a stream of garbage cannot turn into a stream of
// ERR replies. The frame that passes its CRC and is executed clears the count.
constexpr uint8_t kSilenceAfter = 3;

class Link {
  public:
    void reset();

    // Feed one byte of the serial stream. Frames are executed as soon as their
    // CRC matches, so nothing waits for a delimiter.
    void feed(Keyer& keyer, uint8_t byte, uint32_t now);

    uint8_t discards() const { return discards_; }

  private:
    FrameReader reader_;
    uint8_t discards_ = 0;
};

} // namespace core

#endif // CORE_LINK_H
