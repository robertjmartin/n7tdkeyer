// The two numbers the Keyer reports about itself.
//
// kProtocol is what the app refuses on: a build it cannot speak is
// disconnected, not guessed at. kFirmware is a build counter for the operator
// to report, so "which firmware is this?" is answerable without a UPDI adapter.
// Neither names a board: Rev A and Rev B must be indistinguishable on the wire.
#ifndef CORE_VERSION_H
#define CORE_VERSION_H

#include <stdint.h>

namespace core {
namespace version {

constexpr uint8_t kProtocol = 1;
constexpr uint8_t kFirmware = 1;

} // namespace version
} // namespace core

#endif // CORE_VERSION_H
