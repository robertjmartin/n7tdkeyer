#include "core/link.h"

#include "core/dispatch.h"
#include "core/events.h"

namespace core {

void Link::reset() {
    reader_.reset();
    discards_ = 0;
    events::set_quiet(false);
}

void Link::feed(Keyer& keyer, uint8_t byte, uint32_t now) {
    switch (reader_.feed(byte)) {
    case FrameReader::Result::None:
        return;

    case FrameReader::Result::Discard:
        // Silent by design: the bytes that would name the opcode cannot be
        // trusted, so there is nothing to answer.
        if (discards_ < 0xFF) {
            discards_ = (uint8_t)(discards_ + 1);
        }
        return;

    case FrameReader::Result::Frame:
        break;
    }

    const bool quiet = discards_ >= kSilenceAfter;
    discards_ = 0;
    events::set_quiet(quiet);
    dispatch(keyer, reader_.op(), reader_.payload(), reader_.len(), now);
    events::set_quiet(false);
}

} // namespace core
