// One opcode, one case: the byte switch that replaced the line protocol's
// keywords, strtol calls and case-insensitive matching.
#ifndef CORE_DISPATCH_H
#define CORE_DISPATCH_H

#include <stdint.h>

#include "core/keyer.h"

namespace core {

// `payload` is valid for `len` bytes; the frame has already passed its CRC, so
// its opcode and length can be trusted. A refused command emits ERR and shows
// on the status LED; it changes nothing else.
void dispatch(Keyer& keyer, uint8_t op, const uint8_t* payload, uint8_t len, uint32_t now);

} // namespace core

#endif // CORE_DISPATCH_H
