// Every `<` event in keyer_protocol.md, formatted in one place so the wire
// format exists exactly once in the firmware.
#ifndef CORE_EVENTS_H
#define CORE_EVENTS_H

#include <stdint.h>

#include "core/morse.h"

namespace core {

void ev_ready();
void ev_id();

// seq is 1-based within the SEND in flight, or 0 for a paddle character.
// src is "APP", "PADDLE", or "MUTEPADDLE": a paddle character decoded while
// muted, reported so the app can show what was ignored but never keyed.
void ev_tx(uint16_t seq, const Tok& tok, const char* src);

void ev_done();
void ev_abort(const char* reason);
void ev_spd(uint8_t wpm);
void ev_pong();
void ev_err(const char* code, const char* msg);

} // namespace core

#endif // CORE_EVENTS_H
