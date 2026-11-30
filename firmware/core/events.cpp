#include "core/events.h"

#include "core/morse.h"
#include "core/strbuf.h"
#include "core/version.h"
#include "hal/hal.h"

namespace core {
namespace {

void token_text(StrBuf& b, const Tok& tok) {
    switch (tok.kind) {
    case TokKind::Char:
        b.add(tok.ch);
        break;
    case TokKind::Space:
        b.add("SPACE");
        break;
    case TokKind::Prosign:
        b.add(morse::prosign_name(tok.prosign));
        break;
    case TokKind::None:
        break;
    }
}

} // namespace

void ev_ready() {
    char buf[24];
    StrBuf b(buf, sizeof buf);
    b.add("< READY ");
    b.add(version::kFw);
    hal::emit_line(b.c_str());
}

void ev_id() {
    char buf[40];
    StrBuf b(buf, sizeof buf);
    b.add("< ID N7TD-KEYER ");
    b.add(version::kFw);
    b.add(' ');
    b.add_uint(version::kProto);
    hal::emit_line(b.c_str());
}

void ev_tx(uint16_t seq, const Tok& tok, bool paddle) {
    char buf[40];
    StrBuf b(buf, sizeof buf);
    b.add("< TX ");
    b.add_uint(seq);
    b.add(' ');
    token_text(b, tok);
    b.add(' ');
    b.add(paddle ? "PADDLE" : "APP");
    hal::emit_line(b.c_str());
}

void ev_done() { hal::emit_line("< DONE"); }

void ev_abort(const char* reason) {
    char buf[32];
    StrBuf b(buf, sizeof buf);
    b.add("< ABORT ");
    b.add(reason);
    hal::emit_line(b.c_str());
}

void ev_spd(uint8_t wpm) {
    char buf[16];
    StrBuf b(buf, sizeof buf);
    b.add("< SPD ");
    b.add_uint(wpm);
    hal::emit_line(b.c_str());
}

void ev_pong() { hal::emit_line("< PONG"); }

void ev_err(const char* code, const char* msg) {
    char buf[48];
    StrBuf b(buf, sizeof buf);
    b.add("< ERR ");
    b.add(code);
    if (msg != nullptr && *msg != '\0') {
        b.add(' ');
        b.add(msg);
    }
    hal::emit_line(b.c_str());
}

} // namespace core
