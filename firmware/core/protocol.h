// Line parser and command dispatch: the app-facing half of
// keyer_protocol.md. Parses in place, never blocks, and answers every error
// with the protocol's own ERR line.
#ifndef CORE_PROTOCOL_H
#define CORE_PROTOCOL_H

#include <stdint.h>

#include "core/keyer.h"

namespace core {
namespace protocol {

// `line` is one complete line from the transport, without CR/LF. It is
// modified in place and must have room for one NUL beyond its length.
void handle(Keyer& keyer, char* line, uint32_t now);

} // namespace protocol
} // namespace core

#endif // CORE_PROTOCOL_H
