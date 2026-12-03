// Every event in keyer_protocol_v2.md, built in one place so the wire format
// exists exactly once in the firmware.
//
// `quiet` is the receiver's rule after three discarded frames in a row: it
// stops answering even the frames it can read, and the frame that passes its
// CRC and is executed clears the count. Suppressing here rather than in each
// command keeps STOP's ABORTs quiet too.
#ifndef CORE_EVENTS_H
#define CORE_EVENTS_H

#include <stdint.h>

#include "core/keyer.h"

namespace core {
namespace events {

void set_quiet(bool quiet);

void ready();
void id();
void pong();
void cfg(const Config& c);
void spd(uint8_t wpm);

// One token of a send: its 1-based position, the token byte, and how many
// tokens follow it. rem 0 is the last token, so there is no separate DONE.
void txapp(uint8_t id, uint8_t seq, uint8_t token, uint8_t rem);

void txkey(uint8_t token);   // a paddle character, keyed
void txmuted(uint8_t token); // a paddle character decoded while muted

void abort(uint8_t id, uint8_t reason);
void err(uint8_t code, uint8_t detail);

} // namespace events
} // namespace core

#endif // CORE_EVENTS_H
