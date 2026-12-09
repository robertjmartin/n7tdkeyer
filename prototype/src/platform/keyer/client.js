/* N7TD Logger — Keyer client.
 * Platform layer: the conversation with the Keyer — connection and handshake,
 * the send queue and its byte budget, paddle timing and the mute policy.
 *
 * It touches no DOM and no working copy. Everything it decides is reported as
 * an event to the app layer, which owns the transcript lines and the storage.
 *
 *   { type: 'ready' }
 *   { type: 'change' }
 *   { type: 'frame', dir: '>' | '<', text }
 *   { type: 'speed', wpm }
 *   { type: 'mute', muted, manual }
 *   { type: 'muted-paddle' }
 *   { type: 'sends-started', sends: [{ lineId, ink }] }
 *   { type: 'send-progress', lineId, token, ink, text, rem }
 *   { type: 'send-done', lineId, kind: 'sent' | 'stopped', text, length }
 *   { type: 'sends-refused', lineIds }
 *   { type: 'pending-dropped', items: [{ lineId }] }
 *   { type: 'abandoned', sends: [{ lineId, text, length }], pending: [{ lineId }] }
 *   { type: 'aborted', reason, tracked, dropped }
 *   { type: 'send-refused', name }
 *   { type: 'error', kind: 'open' | 'lost' | 'no-answer' | 'protocol', … }
 *   { type: 'paddle-char', token, start, space, lineId }
 *   { type: 'paddle-end', lineId }
 */

import { MORSE_CODES, keyerInkedText, keyerTokenText } from '../../domain/keyer-text.js';
import { Decoder } from '../../serial.js';
import {
  CMD, ERR_NAMES, EVT, PROTOCOL_VERSION, QUEUE_BYTES, SEND_COST,
  keyerCommand, keyerFrame, keyerFrameText, keyerHex
} from './protocol.js';

/* A paddle pause: under 400 ms is still inside a word, 400 ms to 5 s is the
 * only evidence of a word gap (the Keyer reports characters, never spaces),
 * and 5 s or more ends the line. It is a pause, not the interval between
 * reports: the Keyer reports a character when it has finished keying it, so
 * the character's own keying comes off the interval first - see
 * paddlePauseMs(). */
export var PADDLE_WORD_MS = 400;
export var PADDLE_IDLE_MS = 5000;

/* SK and BK are the prosigns a paddle can reach; AR, BT and KN share their
 * sequences with '+', '=' and '(', so a paddle reports the character. */
export var PADDLE_PROSIGN_CODES = {
  '<AR>': '.-.-.', '<SK>': '...-.-', '<BT>': '-...-', '<KN>': '-.--.', '<BK>': '-...-.-'
};

/* One unit at the speed the app pushed to the Keyer. */
export function paddleUnitMs(wpm) {
  return 1200 / Math.max(5, Number(wpm) || 25);
}

/* The marks, intra-character gaps and closing element gap of one paddle
 * character: what the Keyer spends between starting the character and
 * reporting it. */
export function paddleKeyedMs(token, wpm) {
  var code = PADDLE_PROSIGN_CODES[token] ||
    MORSE_CODES[String(token || '').charAt(0).toUpperCase()];
  if (!code) return 0;
  var units = 1; // the element gap the Keyer waits out before it reports
  for (var i = 0; i < code.length; i++) {
    units += code.charAt(i) === '-' ? 3 : 1;
    if (i < code.length - 1) units += 1;
  }
  return units * paddleUnitMs(wpm);
}

/* The operator's pause inside the interval between two TXKEY frames: the
 * previous character's letter gap and the arriving character's keying come
 * off it. Measuring the pause rather than the interval is what puts every
 * character on the same PADDLE_WORD_MS and PADDLE_IDLE_MS rules. */
export function paddlePauseMs(gap, token, wpm) {
  var keyed = paddleKeyedMs(token, wpm);
  if (!keyed) return 0; // a token this app cannot measure earns no space
  return Math.round(gap - 2 * paddleUnitMs(wpm) - keyed);
}

/* The line closes after PADDLE_IDLE_MS of actual pause. From the report the
 * pause starts one letter gap later, and the longest character (BK) may still
 * be keying inside it, so the timer allows for both; otherwise a long
 * character sent after a short pause would have the line end underneath it. */
export function paddleIdleMs(wpm) {
  return Math.round(PADDLE_IDLE_MS + 2 * paddleUnitMs(wpm) + paddleKeyedMs('<BK>', wpm));
}

/* options: { settings(): settings, emit(event), canPaddle(): boolean } */
export function KeyerClient(options) {
  this.options = options || {};
  this.adapter = null;
  this.state = 'off';       // off | opening | ready | error
  this.note = '';
  this.decoder = null;      // frame reader for the open port
  this.sends = [];          // on the wire, in submission order: { id, lineId, text, tokens, ink, cost }
  this.pending = [];        // accepted by the app, waiting for queue space: { lineId, text, tokens }
  this.nextId = 1;          // wrapping 1…255; 0 is the hand SEND id
  this.bytes = 0;           // queue bytes the Keyer is holding for these sends
  this.cfg = null;          // last CFG event
  this.firmware = null;     // build number from ID
  this.synced = false;      // settings written for this connection
  this.mute = false;        // the paddle is muted right now
  this.muteManual = false;  // the operator muted it themselves (Paddle Mute, Ctrl-M)
  this.mutedPaddle = false; // already said that a press was ignored
  this.typing = false;      // the operator has unsaved text in an editor
  this.retry = null;
  this.paddle = null;       // { lineId, last }
  this.idle = null;
}

KeyerClient.prototype.emit = function (event) {
  if (typeof this.options.emit === 'function') this.options.emit(event);
};

KeyerClient.prototype.settings = function () {
  return (this.options.settings && this.options.settings()) || {};
};

KeyerClient.prototype.connected = function () {
  return this.state === 'ready';
};

KeyerClient.prototype.clearRetry = function () {
  clearTimeout(this.retry);
  this.retry = null;
};

/* ---------------------------------------------------------------- */
/* Frames                                                            */

/* Every frame goes through here, so the raw monitor sees both directions. */
KeyerClient.prototype.writeFrame = function (op, payload) {
  if (!this.adapter) return false;
  var body = payload || [];
  this.emit({ type: 'frame', dir: '>', text: keyerFrameText(op, body) });
  this.adapter.write(keyerFrame(op, body));
  return true;
};

KeyerClient.prototype.write = function (line) {
  var command = keyerCommand(line);
  if (!command) return false;
  return this.writeFrame(command.op, command.payload);
};

/* A setting applies live: it goes to the Keyer only while the link is up. */
KeyerClient.prototype.setting = function (line) {
  if (this.state !== 'ready') return false;
  return this.write(line);
};

KeyerClient.prototype.writeSettings = function () {
  var s = this.settings();
  this.write('SPD ' + s.wpm);
  this.write('MODE ' + (s.iambic === 'A' ? 'A' : 'B'));
  this.write('SIDE ' + (s.sidetone ? 'on' : 'off'));
  this.write('TONE ' + s.pitch);
  this.write('VOL ' + s.volume);
  this.write('FSPD ' + (Number(s.farnsworth) > 0 ? s.farnsworth : 'off'));
  this.write('ID');
  this.write('CFG');
};

/* ---------------------------------------------------------------- */
/* Connection                                                        */

KeyerClient.prototype.connect = function (adapter) {
  var self = this;
  if (this.adapter) return false;

  this.adapter = adapter;
  this.state = 'opening';
  this.note = '';
  this.synced = false;
  this.decoder = new Decoder();
  adapter.onBytes = function (chunk) { self.receive(chunk); };
  adapter.onClose = function (why) { self.dropped(why); };

  this.emit({ type: 'change' });
  this.armHandshake(0);

  adapter.open().catch(function (err) {
    if (self.adapter !== adapter) return;
    self.adapter = null;
    self.clearRetry();
    self.state = 'error';
    self.note = String((err && err.message) || 'the port did not open');
    self.emit({ type: 'error', kind: 'open', message: self.note });
    self.emit({ type: 'change' });
  });
  return true;
};

KeyerClient.prototype.reset = function () {
  this.state = 'off';
  this.note = '';
  this.emit({ type: 'change' });
};

/* A state the client cannot reach on its own: no port chosen, no WebSerial. */
KeyerClient.prototype.fail = function (note) {
  this.state = 'error';
  this.note = String(note || '');
  this.emit({ type: 'change' });
};

KeyerClient.prototype.disconnect = function () {
  var adapter = this.adapter;
  this.adapter = null;
  this.clearRetry();
  this.decoder = null;
  this.synced = false;
  this.mute = false;
  this.cfg = null;
  this.abandonSends();
  this.flushPaddle();
  this.state = 'off';
  this.note = '';
  if (adapter) adapter.close();
  this.emit({ type: 'change' });
};

/* The cable was pulled or the port failed: nothing is left to write to. */
KeyerClient.prototype.dropped = function (why) {
  if (!this.adapter) return;
  this.adapter = null;
  this.clearRetry();
  this.decoder = null;
  this.synced = false;
  this.mute = false;
  this.cfg = null;
  this.abandonSends();
  this.flushPaddle();
  this.state = 'error';
  this.note = String(why || 'the port was lost');
  this.emit({ type: 'error', kind: 'lost', message: this.note });
  this.emit({ type: 'change' });
};

/* Opening the Nano's port resets it, and Rev B has no bootloader to owe a
 * wait to: tolerate the silence, then ask again rather than give up. */
KeyerClient.prototype.armHandshake = function (attempt) {
  var self = this;
  this.clearRetry();
  this.retry = setTimeout(function () {
    self.retry = null;
    if (!self.adapter || self.state === 'ready') return;
    if (attempt >= 3) {
      self.state = 'error';
      self.note = 'no answer from the Keyer';
      self.emit({ type: 'error', kind: 'no-answer' });
      self.emit({ type: 'change' });
      return;
    }
    self.write('ID');
    self.armHandshake(attempt + 1);
  }, 2000);
};

KeyerClient.prototype.ready = function () {
  this.clearRetry();
  var changed = this.state !== 'ready';
  this.state = 'ready';
  this.note = '';
  if (changed) this.emit({ type: 'change' });
  if (this.synced) return;
  this.synced = true;
  this.mute = false; // a Keyer that just booted is not muted
  this.mutedPaddle = false;
  this.writeSettings();
  this.emit({ type: 'ready' });
};

/* The version byte is the one thing the app cannot work around. */
KeyerClient.prototype.refuse = function (version) {
  var adapter = this.adapter;
  this.adapter = null;
  this.clearRetry();
  this.decoder = null;
  this.state = 'error';
  this.note = 'speaks protocol ' + version;
  this.abandonSends();
  this.emit({ type: 'error', kind: 'protocol', version: version });
  this.emit({ type: 'change' });
  if (adapter) adapter.close();
};

KeyerClient.prototype.receive = function (chunk) {
  if (!this.decoder) return;
  var frames = this.decoder.push(chunk);
  for (var i = 0; i < frames.length; i++) this.inFrame(frames[i]);
};

KeyerClient.prototype.inFrame = function (frame) {
  var p = frame.payload || [];
  this.emit({ type: 'frame', dir: '<', text: keyerFrameText(frame.op, p) });

  switch (frame.op) {
  case EVT.READY:
    if (p.length < 1) return;
    if (p[0] !== PROTOCOL_VERSION) { this.refuse(p[0]); return; }
    /* READY is only sent from the Keyer's own boot, and the board resets
     * whenever its port is opened: everything it reports from here is a
     * fresh default, not what the operator last chose. The settings go out
     * again for this boot, so a reconnect never leaves the Keyer at 20 WPM
     * while the app shows another speed. */
    this.synced = false;
    this.cfg = null;
    this.ready();
    return;
  case EVT.ID:
    if (p.length < 2) return;
    this.firmware = p[1];
    if (p[0] !== PROTOCOL_VERSION) { this.refuse(p[0]); return; }
    this.ready();
    return;
  case EVT.PONG:
    return;
  case EVT.CFG:
    if (p.length < 6) return;
    this.cfg = {
      wpm: p[0],
      mode: p[1] ? 'B' : 'A',
      sidetone: !!(p[2] & 0x01),
      mute: !!(p[2] & 0x02),
      preempt: !!(p[2] & 0x04),
      tone: p[3] * 10,
      volume: p[4],
      farnsworth: p[5] === 0xff ? 0 : p[5]
    };
    return;
  case EVT.SPD:
    if (p.length < 1) return;
    this.speed(p[0]);
    return;
  case EVT.TXAPP:
    this.txApp(p);
    return;
  case EVT.TXKEY:
    this.paddleChar(keyerTokenText(p[0]));
    return;
  case EVT.TXMUTED:
    this.mutedPaddleFrame();
    return;
  case EVT.ABORT:
    this.abort(p[0], p[1]);
    return;
  case EVT.ERR:
    this.error(p[0], p[1]);
    return;
  }
};

KeyerClient.prototype.speed = function (raw) {
  var wpm = Number(raw);
  if (!(wpm >= 1 && wpm <= 255)) return;
  this.emit({ type: 'speed', wpm: wpm });
};

/* ---------------------------------------------------------------- */
/* Sends                                                             */

KeyerClient.prototype.sendById = function (id) {
  for (var i = 0; i < this.sends.length; i++) {
    if (this.sends[i].id === id) return this.sends[i];
  }
  return null;
};

/* A wrapping counter that skips ids still queued or on the air. A send's id
 * is free the moment it is finished, so 255 is far more than the buffer can
 * hold. */
KeyerClient.prototype.takeId = function () {
  for (var i = 0; i < 255; i++) {
    var id = this.nextId;
    this.nextId = id >= 255 ? 1 : id + 1;
    if (!this.sendById(id)) return id;
  }
  return 1;
};

/* One TXAPP inks one token. seq is counted from the start of this send and
 * rem says how many tokens follow, so two sends can be outstanding without
 * either losing track of its own line. */
KeyerClient.prototype.txApp = function (p) {
  if (p.length !== 4) return;
  var seq = p[1];
  var rem = p[3];
  if (seq < 1 || seq > 120 || rem > 120) return;
  var send = this.sendById(p[0]);
  if (!send || seq > send.tokens.length) return;

  send.ink[seq - 1] = '1';
  this.emit({
    type: 'send-progress',
    lineId: send.lineId,
    token: keyerTokenText(p[2]),
    ink: send.ink.join(''),
    text: keyerInkedText(send),
    rem: rem
  });
  if (rem === 0) this.finishSend(send, 'sent');
};

/* A send ends exactly once: the TXAPP with rem 0, or an ABORT. An id the app
 * is not tracking is a hand SEND from the monitor, and is left alone. */
KeyerClient.prototype.abort = function (id, reason) {
  var send = this.sendById(id);
  if (send) this.finishSend(send, 'stopped');
  var dropped = reason === 2 ? [] : this.dropPending();
  if (dropped.length) this.emit({ type: 'pending-dropped', items: dropped });
  this.emit({ type: 'aborted', reason: reason, tracked: !!send, dropped: dropped.length > 0 });
};

KeyerClient.prototype.error = function (code, detail) {
  /* Commands are answered one at a time, and a SEND is answered only when it
   * is refused, so the newest SEND the app wrote is the one at fault. */
  if (detail !== CMD.SEND) return;
  var send = this.sends[this.sends.length - 1];
  if (!send) return;

  if (code === 0x07) { // ID_IN_USE: renumber and retry once
    send.id = this.takeId();
    this.writeFrame(CMD.SEND, [send.id].concat(send.tokens.map(function (t) { return t.b; })));
    return;
  }

  if (code === 0x01) { // NO_SPACE: put it back and wait for a completion
    this.sends.pop();
    this.bytes -= send.cost;
    this.pending.unshift({ lineId: send.lineId, text: send.text, tokens: send.tokens });
    return;
  }

  this.finishSend(send, 'stopped');
  this.emit({ type: 'send-refused', name: ERR_NAMES[code] || keyerHex(code) });
};

KeyerClient.prototype.finishSend = function (send, kind) {
  var at = this.sends.indexOf(send);
  if (at >= 0) this.sends.splice(at, 1);
  this.bytes = Math.max(0, this.bytes - send.cost);

  this.emit({
    type: 'send-done',
    lineId: send.lineId,
    kind: kind,
    text: kind === 'sent' ? send.text : keyerInkedText(send),
    length: send.tokens.length
  });
  this.sendNext();
};

/* Items waiting for queue space that the Keyer will never key: nothing went
 * out, so their lines go light red rather than grey with no send behind
 * them. */
KeyerClient.prototype.dropPending = function () {
  var pending = this.pending;
  this.pending = [];
  return pending.map(function (item) { return { lineId: item.lineId }; });
};

/* Abandon every send the app is holding: the confirmed prefix stays, the rest
 * goes light red as aborted, and nothing is left for a completion that will
 * never come. Returns how many characters were never keyed. */
KeyerClient.prototype.abandonSends = function () {
  var sends = this.sends;
  this.sends = [];
  this.bytes = 0;
  var left = 0;

  var abandoned = sends.map(function (send) {
    var text = keyerInkedText(send);
    left += Math.max(0, String(send.text || '').length - String(text || '').length);
    return { lineId: send.lineId, text: text, length: send.tokens.length };
  });

  var pending = this.pending;
  this.pending = [];
  left += pending.reduce(function (sum, item) {
    return sum + String(item.text || '').length;
  }, 0);

  this.emit({
    type: 'abandoned',
    sends: abandoned,
    pending: pending.map(function (item) { return { lineId: item.lineId }; })
  });
  return left;
};

KeyerClient.prototype.enqueue = function (items) {
  if (!items || !items.length) return;
  if (this.state !== 'ready') {
    /* A send queued as the link goes away is not sent: it goes light red
     * rather than looking like traffic that went out. */
    this.emit({
      type: 'sends-refused',
      lineIds: items.map(function (item) { return item.lineId; })
    });
    return;
  }
  this.pending = this.pending.concat(items);
  this.sendNext();
};

/* The Keyer's buffer is 512 bytes, so the app writes as many SENDs as fit and
 * keeps the rest here; a completion frees the room for the next one. */
KeyerClient.prototype.sendNext = function () {
  var started = [];
  while (this.state === 'ready' && this.pending.length) {
    var item = this.pending[0];
    var cost = SEND_COST + item.tokens.length;
    if (this.bytes + cost > QUEUE_BYTES) break;
    this.pending.shift();

    var ink = [];
    for (var i = 0; i < item.tokens.length; i++) ink.push('0');
    var send = {
      id: this.takeId(),
      lineId: item.lineId,
      text: item.text,
      tokens: item.tokens,
      ink: ink,
      cost: cost
    };
    this.sends.push(send);
    this.bytes += cost;
    started.push({ lineId: item.lineId, ink: ink.join('') });

    this.writeFrame(CMD.SEND, [send.id].concat(item.tokens.map(function (t) { return t.b; })));
  }
  if (started.length) this.emit({ type: 'sends-started', sends: started });
};

/* Operator stop: the Keyer's own ABORT is what freezes each line, but the
 * screen must not wait a round trip to hand the keyboard back. */
KeyerClient.prototype.stop = function () {
  var stopping = this.sends.length > 0 || this.pending.length > 0;
  if (this.state === 'ready' && this.sends.length) this.writeFrame(CMD.STOP);
  var left = this.abandonSends();
  return { stopping: stopping, left: left };
};

/* ---------------------------------------------------------------- */
/* Paddle                                                            */

/* A muted paddle character is not TX text: nothing went out. The operator gets
 * one quiet line about it per mute, and the monitor keeps the rest. */
KeyerClient.prototype.mutedPaddleFrame = function () {
  if (this.mutedPaddle) return;
  this.mutedPaddle = true;
  this.emit({ type: 'muted-paddle' });
};

/* A paddle character is TX text the app did not queue: it lands in the
 * transcript the moment the Keyer reports it. */
KeyerClient.prototype.paddleChar = function (token) {
  var text = token;
  if (!text) return;
  if (this.options.canPaddle && !this.options.canPaddle()) return;

  var wpm = this.settings().wpm;
  var now = Date.now();
  var pause = this.paddle ? paddlePauseMs(now - this.paddle.last, text, wpm) : 0;
  if (pause >= PADDLE_IDLE_MS) this.flushPaddle();

  var start = false;
  var space = false;
  if (!this.paddle) {
    this.paddle = { lineId: null, last: now };
    pause = 0;
    start = true;
  }
  if (pause >= PADDLE_WORD_MS) space = true;
  this.paddle.last = now;

  var self = this;
  clearTimeout(this.idle);
  this.idle = setTimeout(function () { self.flushPaddle(); }, paddleIdleMs(wpm));
  this.emit({ type: 'paddle-char', token: text, start: start, space: space, lineId: this.paddle.lineId });
};

/* The app layer created the line the paddle is collecting into. */
KeyerClient.prototype.setPaddleLine = function (lineId) {
  if (this.paddle) this.paddle.lineId = lineId;
};

KeyerClient.prototype.flushPaddle = function () {
  clearTimeout(this.idle);
  this.idle = null;
  var pane = this.paddle;
  this.paddle = null;
  if (!pane) return;
  this.emit({ type: 'paddle-end', lineId: pane.lineId });
};

/* ---------------------------------------------------------------- */
/* Mute                                                              */

/* Either reason mutes the paddle: the operator's own toggle holds until they
 * turn it off, typing holds for as long as there is unsaved text. */
KeyerClient.prototype.applyMute = function () {
  var want = this.typing === true || this.muteManual === true;
  if (this.mute !== want) {
    this.mute = want;
    this.mutedPaddle = false;
    this.setting('MUTE ' + (want ? 'on' : 'off'));
  }
  this.emit({ type: 'mute', muted: this.mute, manual: this.muteManual });
};

KeyerClient.prototype.setTyping = function (on) {
  this.typing = on === true;
  this.applyMute();
};

/* The manual mute is the operator's, not the fields': it survives an empty
 * composer and is re-sent to a Keyer that just booted. */
KeyerClient.prototype.setManualMute = function (on) {
  this.muteManual = on === true;
  this.applyMute();
};

KeyerClient.prototype.toggleManualMute = function () {
  this.setManualMute(!this.muteManual);
};
