/* N7TD Logger — prototype serial.
 *
 * The one seam between the app and the Keyer: two adapters, one interface.
 *
 *   open()        Promise, resolves when the transport is open
 *   write(bytes)  one whole frame; bytes is a Uint8Array
 *   onBytes(u8)   a chunk of bytes from the Keyer, whole frames or part-frames
 *   onClose(why)  the link ended on its own (cable pulled, port failed)
 *   close()       Promise
 *   kind          'usb' | 'sim' — which adapter this is
 *   label         what the screens call it
 *
 * The frame codec lives here because it is about the wire, not about what a
 * frame means: keyerlink.js names the opcodes and keyer_protocol_v2.md is the
 * contract. The simulated adapter answers the same frames core/dispatch.cpp
 * does, so the decoder above it is exercised without hardware.
 */
(function (root) {
  'use strict';

  var BAUD = 19200;
  var MARKER = 0x7e;
  var MAX_PAYLOAD = 120;
  var SIM_BOOT_MS = 700;    // the simulated board's boot silence
  var SIM_MIN_MS = 14;      // never key faster than this, whatever the WPM
  var SIM_UNITS = 3;        // a token is about this many morse units
  var SIM_QUEUE_BYTES = 512;
  var SIM_PATTERN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,?/-()=+:_"\'@';

  function describe(err) {
    var message = String((err && err.message) || err || '');
    if (/NO_WEBSERIAL/.test(message)) return 'NO_WEBSERIAL';
    if (/user gesture/i.test(message)) return 'a click is needed to pick the port';
    if (/No port selected|NotFoundError/i.test(message)) return 'no port chosen';
    if (/already open|InvalidStateError/i.test(message)) return 'the port is already open';
    if (/Failed to open|NetworkError/i.test(message)) return 'the port did not open';
    return message || 'the port did not open';
  }

  /* ---------------------------------------------------------------- */
  /* Framing — 7E | OP | LEN | payload | CRC8.                          */

  function crc8(bytes, from, count) {
    var c = 0;
    for (var i = 0; i < count; i++) {
      c ^= bytes[from + i];
      for (var bit = 0; bit < 8; bit++) {
        c = (c & 0x80) ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
      }
    }
    return c & 0xff;
  }

  /* The whole frame, marker included, ready for the writer. */
  function encode(op, payload) {
    var body = payload || [];
    var out = new Uint8Array(body.length + 4);
    out[0] = MARKER;
    out[1] = op & 0xff;
    out[2] = body.length;
    out.set(body, 3);
    out[3 + body.length] = crc8(out, 1, body.length + 2);
    return out;
  }

  /* Hunt for a marker, read OP and LEN, take LEN bytes, check the CRC. A bad
   * CRC or an over-long LEN is dropped silently and the hunt resumes at the
   * next byte, so a corrupt stream costs the frame, never the alignment. */
  function Decoder() {
    this.buf = new Uint8Array(0);
  }

  Decoder.prototype.push = function (chunk) {
    var merged = new Uint8Array(this.buf.length + chunk.length);
    merged.set(this.buf);
    merged.set(chunk, this.buf.length);
    var buf = merged;
    var at = 0;
    var frames = [];

    while (at < buf.length) {
      var start = -1;
      for (var i = at; i < buf.length; i++) {
        if (buf[i] === MARKER) { start = i; break; }
      }
      if (start < 0) { at = buf.length; break; }
      at = start;

      if (buf.length - at < 3) break;
      var len = buf[at + 2];
      if (len > MAX_PAYLOAD) { at += 1; continue; }
      if (buf.length - at < len + 4) break;

      if (crc8(buf, at + 1, len + 2) !== buf[at + 3 + len]) { at += 1; continue; }
      frames.push({ op: buf[at + 1], payload: buf.slice(at + 3, at + 3 + len) });
      at += len + 4;
    }

    this.buf = buf.slice(at);
    return frames;
  };

  Decoder.prototype.reset = function () {
    this.buf = new Uint8Array(0);
  };

  /* ---------------------------------------------------------------- */
  /* WebSerial — desktop Chromium only.                                 */

  function WebSerialAdapter() {
    this.kind = 'usb';
    this.label = 'USB serial';
    this.onBytes = null;
    this.onClose = null;
    this._port = null;
    this._reader = null;
    this._writer = null;
    this._watcher = null;
    this._chain = Promise.resolve();
    this._closed = false;
  }

  WebSerialAdapter.supported = function () {
    return typeof navigator !== 'undefined' && !!navigator.serial;
  };

  WebSerialAdapter.prototype.open = function () {
    var self = this;
    self._closed = false;
    if (!WebSerialAdapter.supported()) return Promise.reject(new Error('NO_WEBSERIAL'));

    var picked;
    try {
      picked = navigator.serial.requestPort();
    } catch (err) {
      return Promise.reject(new Error(describe(err)));
    }

    return picked
      .then(function (port) {
        self._port = port;
        /* 8N1 at 19200: the Keyer's only speed on both builds. The port is
         * 8-bit clean now, so nothing here is text. */
        return port.open({
          baudRate: BAUD,
          dataBits: 8,
          stopBits: 1,
          parity: 'none',
          flowControl: 'none',
          bufferSize: 2048
        });
      })
      .then(function () {
        var port = self._port;
        if (!port.readable || !port.writable) throw new Error('the port has no serial streams');
        self._watcher = function (ev) {
          if (ev && ev.target === port && !self._closed) self._lost('the cable was unplugged');
        };
        navigator.serial.addEventListener('disconnect', self._watcher);
        self._reader = port.readable.getReader();
        self._writer = port.writable.getWriter();
        self._pump();
        return self;
      })
      .catch(function (err) {
        self._port = null;
        throw new Error(describe(err));
      });
  };

  WebSerialAdapter.prototype._pump = function () {
    var self = this;

    function step() {
      return self._reader.read().then(function (chunk) {
        if (chunk.done) return null;
        if (chunk.value && chunk.value.length && typeof self.onBytes === 'function') {
          self.onBytes(chunk.value);
        }
        return step();
      });
    }

    step().catch(function () {
      if (!self._closed) self._lost('the port stopped reading');
    });
  };

  WebSerialAdapter.prototype.write = function (bytes) {
    var self = this;
    var writer = self._writer;
    if (!writer) return Promise.resolve();
    /* One frame at a time: two frames are never interleaved on the wire. */
    self._chain = self._chain.then(function () {
      return writer.write(bytes);
    }).catch(function () {
      if (!self._closed) self._lost('the port stopped writing');
    });
    return self._chain;
  };

  WebSerialAdapter.prototype.close = function () {
    var self = this;
    self._closed = true;
    if (self._watcher && WebSerialAdapter.supported()) {
      navigator.serial.removeEventListener('disconnect', self._watcher);
    }
    self._watcher = null;
    var port = self._port;
    var reader = self._reader;
    var writer = self._writer;
    self._port = null;
    self._reader = null;
    self._writer = null;
    if (!port) return Promise.resolve();
    return Promise.resolve()
      .then(function () { return reader && reader.cancel(); })
      .catch(function () { /* already gone */ })
      .then(function () {
        try { if (reader) reader.releaseLock(); } catch (err) { /* ignore */ }
        try { if (writer) writer.releaseLock(); } catch (err) { /* ignore */ }
        return port.close();
      })
      .catch(function () { /* already gone */ });
  };

  WebSerialAdapter.prototype._lost = function (why) {
    var self = this;
    self.close().then(function () {
      if (typeof self.onClose === 'function') self.onClose(why);
    });
  };

  /* ---------------------------------------------------------------- */
  /* Simulated — the prototype runs without hardware, in browser.       */
  /* Decodes and answers the same frames core/dispatch.cpp does, with   */
  /* the same queue and completion grammar, so the app's own decoder is */
  /* exercised by it.                                                   */

  function SimulatedAdapter(portName) {
    this.kind = 'sim';
    this.label = 'Simulated · ' + (portName || 'usbserial-1420');
    this.onBytes = null;
    this.onClose = null;
    this._open = false;
    this._boot = null;
    this._decoder = new Decoder();
    this._wpm = 20;
    this._mode = 1;
    this._side = true;
    this._mute = false;
    this._preempt = true;
    this._tone = 600;
    this._vol = 3;
    this._fspd = 0xff;
    this._sends = [];   // [{ id, tokens, seq }] — the 512-byte send buffer
    this._timer = null;
  }

  SimulatedAdapter.prototype.open = function () {
    var self = this;
    self._open = true;
    /* Opening the Nano's port resets it: the board comes up holding its own
     * defaults (core/keyer.cpp begin()), whatever it held before, and then
     * answers READY. */
    self._wpm = 20;
    self._mode = 1;
    self._side = true;
    self._mute = false;
    self._preempt = true;
    self._tone = 600;
    self._vol = 3;
    self._fspd = 0xff;
    self._boot = setTimeout(function () {
      if (self._open) self._emit(0x80, [1]);
    }, SIM_BOOT_MS);
    return Promise.resolve(self);
  };

  SimulatedAdapter.prototype.close = function () {
    var self = this;
    self._open = false;
    clearTimeout(self._boot);
    self._boot = null;
    self._stopKeying();
    self._sends = [];
    self._decoder.reset();
    return Promise.resolve();
  };

  SimulatedAdapter.prototype._emit = function (op, payload) {
    var self = this;
    if (!self._open) return;
    /* Asynchronous, like a frame arriving on the port. */
    setTimeout(function () {
      if (self._open && typeof self.onBytes === 'function') self.onBytes(encode(op, payload || []));
    }, 0);
  };

  SimulatedAdapter.prototype._stopKeying = function () {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  };

  SimulatedAdapter.prototype._used = function () {
    var used = 0;
    for (var i = 0; i < this._sends.length; i++) used += 2 + this._sends[i].tokens.length;
    return used;
  };

  SimulatedAdapter.prototype._cfgPayload = function () {
    var flags = 0;
    if (this._side) flags |= 0x01;
    if (this._mute) flags |= 0x02;
    if (this._preempt) flags |= 0x04;
    return new Uint8Array([this._wpm, this._mode, flags, Math.round(this._tone / 10), this._vol, this._fspd]);
  };

  /* The gap unit is the slower of SPD and FSPD, which is what Farnsworth is:
   * marks keep their speed, the gaps between them stretch. */
  SimulatedAdapter.prototype._interval = function () {
    var wpm = Math.max(5, this._wpm);
    var gap = (this._fspd !== 0xff && this._fspd < wpm) ? this._fspd : wpm;
    return Math.max(SIM_MIN_MS, Math.round(1200 / Math.max(5, gap) * SIM_UNITS));
  };

  SimulatedAdapter.prototype._key = function () {
    var self = this;
    var send = self._sends[0];
    if (!send) {
      self._stopKeying();
      return;
    }
    send.seq += 1;
    var token = send.tokens[send.seq - 1];
    var rem = send.tokens.length - send.seq;
    self._emit(0x90, [send.id, send.seq, token, rem]);
    if (rem === 0) {
      self._sends.shift();
      if (!self._sends.length) self._stopKeying();
    }
  };

  SimulatedAdapter.prototype._start = function () {
    var self = this;
    if (self._timer || !self._sends.length) return;
    self._timer = setInterval(function () { self._key(); }, self._interval());
  };

  SimulatedAdapter.prototype._abortAll = function (reason) {
    var sends = this._sends;
    this._sends = [];
    this._stopKeying();
    for (var i = 0; i < sends.length; i++) this._emit(0x93, [sends[i].id, reason]);
  };

  SimulatedAdapter.prototype._sendable = function (tok) {
    if (tok <= 0x05) return true;
    if (tok < 0x21 || tok > 0x7e) return false;
    return SIM_PATTERN.indexOf(String.fromCharCode(tok)) >= 0;
  };

  SimulatedAdapter.prototype._bad = function (code, op) {
    this._emit(0xa0, [code, op]);
  };

  /* Fixed payload lengths, as core/dispatch.cpp declares them. SEND is the
   * one variable-length command: at least an id. */
  var LENGTHS = {
    0x01: 0, 0x02: 0, 0x03: 0,
    0x10: 1, 0x11: 0, 0x12: 0, 0x13: 0, 0x14: 0,
    0x15: 0, 0x16: 0, 0x17: 1, 0x18: 1, 0x19: 0, 0x1a: 0, 0x1b: 1,
    0x21: 0
  };

  SimulatedAdapter.prototype._dispatch = function (op, p) {
    var self = this;
    if (LENGTHS.hasOwnProperty(op) && p.length !== LENGTHS[op]) {
      self._bad(0x06, op);
      return;
    }
    var i;
    switch (op) {
    case 0x01: self._emit(0x82); return;
    case 0x02: self._emit(0x81, [1, 1]); return;
    case 0x03: self._emit(0x83, self._cfgPayload()); return;
    case 0x11: self._mode = 0; return;
    case 0x12: self._mode = 1; return;
    case 0x13: self._side = true; return;
    case 0x14: self._side = false; return;
    case 0x15: self._mute = true; return;
    case 0x16: self._mute = false; return;
    case 0x19: self._preempt = true; return;
    case 0x1a: self._preempt = false; return;
    case 0x10:
      if (p[0] === 0) { self._bad(0x04, op); return; }
      self._wpm = p[0];
      self._emit(0x84, [p[0]]);
      return;
    case 0x17:
      if (p[0] < 40 || p[0] > 100) { self._bad(0x04, op); return; }
      self._tone = p[0] * 10;
      return;
    case 0x18:
      if (p[0] < 1 || p[0] > 5) { self._bad(0x04, op); return; }
      self._vol = p[0];
      return;
    case 0x1b:
      if (p[0] === 0) { self._bad(0x04, op); return; }
      self._fspd = p[0];
      self._emit(0x83, self._cfgPayload());
      return;
    case 0x21:
      self._abortAll(1);
      return;
    case 0x20: {
      if (p.length < 1) { self._bad(0x06, op); return; }
      var id = p[0];
      var tokens = p.slice(1);
      if (!tokens.length) { self._bad(0x04, op); return; }
      for (i = 0; i < tokens.length; i++) {
        if (!self._sendable(tokens[i])) { self._bad(0x04, op); return; }
      }
      for (i = 0; i < self._sends.length; i++) {
        if (self._sends[i].id === id) { self._bad(0x07, op); return; }
      }
      if (self._used() + 2 + tokens.length > SIM_QUEUE_BYTES) { self._bad(0x01, op); return; }
      self._sends.push({ id: id, tokens: tokens, seq: 0 });
      self._start();
      return;
    }
    default:
      self._bad(0x03, op);
    }
  };

  SimulatedAdapter.prototype.write = function (bytes) {
    var self = this;
    if (!self._open) return Promise.resolve();
    var frames = self._decoder.push(bytes);
    for (var i = 0; i < frames.length; i++) self._dispatch(frames[i].op, frames[i].payload);
    return Promise.resolve();
  };

  root.LoggerSerial = {
    WebSerialAdapter: WebSerialAdapter,
    SimulatedAdapter: SimulatedAdapter,
    Decoder: Decoder,
    encode: encode,
    crc8: crc8,
    MARKER: MARKER,
    MAX_PAYLOAD: MAX_PAYLOAD
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
