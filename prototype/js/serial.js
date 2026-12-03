/* N7TD Logger — prototype serial.
 *
 * The one seam between the app and the Keyer: two adapters, one interface.
 *
 *   open()        Promise, resolves when the transport is open
 *   write(line)   one command line; the terminator is added here
 *   onLine(text)  one complete line from the Keyer, without the terminator
 *   onClose(why)  the link ended on its own (cable pulled, port failed)
 *   close()       Promise
 *   kind          'usb' | 'sim' — which adapter this is
 *   label         what the screens call it
 *
 * keyerlink.js speaks the protocol and never touches navigator.serial; the
 * wire contract is keyer_protocol.md, and the simulated adapter answers the
 * same commands core/protocol.cpp does.
 */
(function (root) {
  'use strict';

  var BAUD = 19200;
  var SIM_BOOT_MS = 700;    // the simulated board's boot silence
  var SIM_MIN_MS = 14;      // never key faster than this, whatever the WPM
  var SIM_UNITS = 3;        // a token is about this many morse units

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
  /* WebSerial — desktop Chromium only.                                 */

  function WebSerialAdapter() {
    this.kind = 'usb';
    this.label = 'USB serial';
    this.onLine = null;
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
        /* 8N1 at 19200: the Keyer's only speed on both builds. */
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
    var decoder = new TextDecoder();
    var buffer = '';

    function step() {
      return self._reader.read().then(function (chunk) {
        if (chunk.done) return null;
        buffer += decoder.decode(chunk.value, { stream: true });
        var at = buffer.indexOf('\n');
        while (at >= 0) {
          var line = buffer.slice(0, at).replace(/\r$/, '');
          buffer = buffer.slice(at + 1);
          if (line && typeof self.onLine === 'function') self.onLine(line);
          at = buffer.indexOf('\n');
        }
        return step();
      });
    }

    step().catch(function () {
      if (!self._closed) self._lost('the port stopped reading');
    });
  };

  WebSerialAdapter.prototype.write = function (line) {
    var self = this;
    var writer = self._writer;
    if (!writer) return Promise.resolve();
    var bytes = new TextEncoder().encode(String(line) + '\n');
    /* One write at a time: a Keyer line is never interleaved with another. */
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
  /* Answers the same commands as core/protocol.cpp, with the same       */
  /* event grammar, so the app's parser is exercised by the simulator.   */

  function SimulatedAdapter(portName) {
    this.kind = 'sim';
    this.label = 'Simulated · ' + (portName || 'usbserial-1420');
    this.onLine = null;
    this.onClose = null;
    this._open = false;
    this._boot = null;
    this._send = null;
    this._wpm = 20;
    this._mode = 'B';
    this._side = true;
    this._tone = 600;
    this._vol = 3;
    this._mute = false;
  }

  SimulatedAdapter.prototype.open = function () {
    var self = this;
    self._open = true;
    /* Opening the Nano's port resets it; the board answers after its boot. */
    self._boot = setTimeout(function () {
      if (self._open) self._emit('< READY 0.1.0');
    }, SIM_BOOT_MS);
    return Promise.resolve(self);
  };

  SimulatedAdapter.prototype.close = function () {
    var self = this;
    self._open = false;
    clearTimeout(self._boot);
    self._boot = null;
    self._stopSend();
    return Promise.resolve();
  };

  SimulatedAdapter.prototype._emit = function (line) {
    var self = this;
    if (!self._open) return;
    /* Asynchronous, like a real line arriving on the port. */
    setTimeout(function () {
      if (self._open && typeof self.onLine === 'function') self.onLine(line);
    }, 0);
  };

  SimulatedAdapter.prototype._stopSend = function () {
    var self = this;
    if (!self._send) return false;
    clearInterval(self._send.timer);
    self._send = null;
    return true;
  };

  SimulatedAdapter.prototype._startSend = function (text) {
    var self = this;
    var body = String(text).replace(/\s+$/, '');
    var tokens = typeof keyerTokens === 'function' ? keyerTokens(body) : null;
    if (tokens === null || body.length > 124) {
      self._emit('< ERR BAD_ARG SEND');
      return;
    }
    if (!tokens.length) {
      self._emit('< DONE');
      return;
    }
    var send = { tokens: tokens, seq: 0, timer: null };
    self._send = send;
    var unit = Math.max(SIM_MIN_MS, Math.round(1200 / Math.max(5, self._wpm)));
    send.timer = setInterval(function () {
      if (self._send !== send) return;
      if (send.seq >= send.tokens.length) {
        clearInterval(send.timer);
        self._send = null;
        self._emit('< DONE');
        return;
      }
      var token = send.tokens[send.seq];
      send.seq += 1;
      self._emit('< TX ' + send.seq + ' ' + token.token + ' APP');
    }, unit * SIM_UNITS);
  };

  SimulatedAdapter.prototype._cfg = function () {
    return '< CFG SPD ' + this._wpm + ' MODE ' + this._mode + ' SIDE ' +
      (this._side ? 'on' : 'off') + ' TONE ' + this._tone + ' VOL ' + this._vol +
      ' MUTE ' + (this._mute ? 'on' : 'off');
  };

  SimulatedAdapter.prototype.write = function (line) {
    var self = this;
    if (!self._open) return Promise.resolve();
    var text = String(line == null ? '' : line).replace(/^\s+/, '');
    if (text.charAt(0) === '>') text = text.slice(1).replace(/^\s+/, '');
    if (!text) return Promise.resolve();

    var at = text.indexOf(' ');
    var name = (at < 0 ? text : text.slice(0, at)).toUpperCase();
    var arg = at < 0 ? '' : text.slice(at + 1).replace(/\s+$/, '');

    if (name === 'ID?') {
      self._emit('< ID N7TD-KEYER 0.1.0 1');
    } else if (name === 'PING') {
      self._emit('< PONG');
    } else if (name === 'CFG?') {
      self._emit(self._cfg());
    } else if (name === 'SPD') {
      var wpm = Number(arg);
      if (!/^\d{1,5}$/.test(arg) || !(wpm >= 5 && wpm <= 50)) {
        self._emit('< ERR BAD_ARG SPD');
        return Promise.resolve();
      }
      self._wpm = wpm;
      self._emit('< SPD ' + wpm);
    } else if (name === 'MODE') {
      if (arg !== 'A' && arg !== 'B') {
        self._emit('< ERR BAD_ARG MODE');
        return Promise.resolve();
      }
      self._mode = arg;
    } else if (name === 'SIDE') {
      if (arg !== 'on' && arg !== 'off') {
        self._emit('< ERR BAD_ARG SIDE');
        return Promise.resolve();
      }
      self._side = arg === 'on';
    } else if (name === 'MUTE') {
      if (arg !== 'on' && arg !== 'off') {
        self._emit('< ERR BAD_ARG MUTE');
        return Promise.resolve();
      }
      self._mute = arg === 'on';
    } else if (name === 'TONE') {
      var tone = Number(arg);
      if (!/^\d{1,5}$/.test(arg) || !(tone >= 400 && tone <= 1000)) {
        self._emit('< ERR BAD_ARG TONE');
        return Promise.resolve();
      }
      self._tone = tone;
    } else if (name === 'VOL') {
      var vol = Number(arg);
      if (!/^\d{1,5}$/.test(arg) || !(vol >= 1 && vol <= 5)) {
        self._emit('< ERR BAD_ARG VOL');
        return Promise.resolve();
      }
      self._vol = vol;
    } else if (name === 'STOP') {
      if (self._stopSend()) self._emit('< ABORT STOP');
    } else if (name === 'SEND') {
      if (self._send) {
        self._emit('< ERR NO_SPACE SEND');
        return Promise.resolve();
      }
      self._startSend(arg);
    } else {
      self._emit('< ERR UNKNOWN_CMD ' + name);
    }
    return Promise.resolve();
  };

  root.LoggerSerial = {
    WebSerialAdapter: WebSerialAdapter,
    SimulatedAdapter: SimulatedAdapter
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
