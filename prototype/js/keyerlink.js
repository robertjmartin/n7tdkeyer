/* N7TD Logger — prototype Keyer link.
 *
 * The app side of keyer_protocol.md: command lines out, event lines in, one
 * SEND in flight, paddle characters, and the ink that shows what actually
 * went out. It talks to an adapter from serial.js and never to
 * navigator.serial directly.
 */

'use strict';

/* The four prosigns v1 has signed off on. The app writes them as <AR>; the
 * wire carries the bare name. */
var PROSIGNS = { AR: '<AR>', SK: '<SK>', BT: '<BT>', KN: '<KN>' };

/* 120 characters keeps "SEND " plus a terminator inside the Keyer's 128-byte
 * receive buffer. */
var SEND_CHUNK = 120;

/* The Keyer setting that means a real port rather than the simulator. */
var USB_PORT = '__usb';

/* A paddle pause: under 400 ms is still inside a character, 400 ms to 2 s is
 * the only evidence of a word gap (the Keyer reports characters, never
 * spaces), and longer ends the line. */
var PADDLE_WORD_MS = 400;
var PADDLE_IDLE_MS = 2000;

var keyer = {
  adapter: null,
  state: 'off',   // off | opening | ready | error
  note: '',
  queue: [],      // [{ lineId, text }] waiting behind the one in flight
  current: null,  // { lineId, text, tokens, confirmed }
  synced: false,  // settings written for this connection
  mute: false,    // the paddle is muted right now (see keyerMuteTyping)
  muteManual: false, // the operator muted it themselves (Paddle Mute, Ctrl-M)
  mutedPaddle: false, // already said that a press was ignored
  retry: null,
  paddle: null,   // { lineId, last }
  idle: null
};

function keyerConnected() { return keyer.state === 'ready'; }

function keyerLabel() {
  if (keyer.state === 'ready') return 'Ready';
  if (keyer.state === 'opening') return 'Connecting';
  if (keyer.state === 'error') return 'Error';
  return 'Off';
}

function keyerChipState() {
  if (ui.sending) return 'sending';
  if (keyer.state === 'ready') return 'ready';
  if (keyer.state === 'error') return 'error';
  return 'off';
}

function keyerLineById(id) {
  for (var i = 0; i < db.lines.length; i++) {
    if (db.lines[i].id === id) return db.lines[i];
  }
  return null;
}

/* One token is what the operator sees: a character, a word gap, or a whole
 * prosign. The Keyer counts them the same way, so seq places the ink. */
function keyerTokens(text) {
  var value = String(text == null ? '' : text).toUpperCase();
  var tokens = [];
  var i = 0;
  while (i < value.length) {
    var c = value.charAt(i);
    if (c === ' ') {
      tokens.push({ token: 'SPACE', text: ' ' });
      i += 1;
      continue;
    }
    if (c === '<') {
      var end = value.indexOf('>', i);
      if (end < 0) return null;
      var name = value.slice(i + 1, end);
      if (!PROSIGNS[name]) return null;
      tokens.push({ token: name, text: value.slice(i, end + 1) });
      i = end + 1;
      continue;
    }
    if (!/^[A-Z0-9.,?\/\-()=+:_"'@]$/.test(c)) return null;
    tokens.push({ token: c, text: c });
    i += 1;
  }
  return tokens;
}

function keyerCanSend(text) { return keyerTokens(text) !== null; }

/* A macro over the line limit is split, and each split SEND is its own
 * transcript line. Split at a space, never inside a prosign. */
function keyerChunks(text) {
  var value = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  var chunks = [];
  while (value.length > SEND_CHUNK) {
    var cut = value.lastIndexOf(' ', SEND_CHUNK);
    if (cut < 1) cut = SEND_CHUNK;
    var open = value.lastIndexOf('<', cut);
    if (open >= 1 && value.indexOf('>', open) >= cut) cut = open;
    chunks.push(value.slice(0, cut).replace(/\s+$/, ''));
    value = value.slice(cut).replace(/^\s+/, '');
  }
  if (value) chunks.push(value);
  return chunks;
}

function keyerRender() {
  renderPaddleMute();
  if (ui.screen === 'operate' && activeSession()) {
    renderStation();
    renderBanner();
  }
  if (ui.screen === 'settings') renderSettings();
  if (ui.screen === 'diagnostics') renderDiagnostics();
}

/* Every command goes through here, so the raw monitor sees both sides. The
 * `>` framing prefix is part of the wire and is added now; the monitor shows
 * the payload, with its direction in its own column. */
function keyerWrite(line) {
  if (!keyer.adapter) return false;
  diag('>', line);
  keyer.adapter.write('> ' + line);
  return true;
}

/* A setting applies live: it goes to the Keyer only while the link is up. */
function keyerSetting(line) {
  if (keyer.state !== 'ready') return;
  keyerWrite(line);
}

/* While the operator is typing, the paddle must not key: text in an editor
 * means they are not hand sending, and a bumped paddle must not cut into a
 * word. The Keyer keeps decoding the contacts and reports what it swallowed,
 * so nothing is hidden; it holds the state and reports it back in CFG?. */
function keyerMute(on) {
  var want = on === true;
  if (keyer.mute !== want) {
    keyer.mute = want;
    keyer.mutedPaddle = false;
    keyerSetting('MUTE ' + (want ? 'on' : 'off'));
  }
  renderPaddleMute();
}

/* Either reason mutes the paddle: the operator's own toggle holds until they
 * turn it off, typing holds for as long as there is unsaved text. */
function keyerMuteTyping() {
  var input = $('#input');
  var typing = !!(input && String(input.value || '').trim());
  var pane = typing ? null : $('#lineText');
  var line = pane ? selectedLine() : null;
  if (line) {
    typing = String(pane.value || '').trim().toUpperCase() !==
      String(line.text || '').toUpperCase();
  }
  keyerMute(typing || keyer.muteManual);
}

/* The manual mute is the operator's, not the fields': it survives an empty
 * composer and is re-sent to a Keyer that just booted. */
function keyerManualMute(on) {
  keyer.muteManual = on === true;
  keyerMuteTyping();
}

function togglePaddleMute() { keyerManualMute(!keyer.muteManual); }

/* The top-row button shows both: pressed when the operator muted the paddle,
 * tinted when typing is holding it quiet, so the paddle's state is never a
 * guess. */
function renderPaddleMute() {
  var button = $('#btnPaddleMute');
  if (!button) return;
  button.setAttribute('aria-pressed', keyer.muteManual ? 'true' : 'false');
  button.dataset.auto = keyer.mute && !keyer.muteManual ? 'true' : 'false';
}

function keyerWriteSettings() {
  var s = db.settings;
  keyerWrite('SPD ' + s.wpm);
  keyerWrite('MODE ' + (s.iambic === 'A' ? 'A' : 'B'));
  keyerWrite('SIDE ' + (s.sidetone ? 'on' : 'off'));
  keyerWrite('TONE ' + s.pitch);
  keyerWrite('VOL ' + s.volume);
  keyerWrite('ID?');
  keyerWrite('CFG?');
}

function keyerConnect() {
  var setting = db.settings.keyerPort || '';
  if (!setting) {
    keyer.state = 'off';
    keyer.note = '';
    keyerRender();
    return;
  }
  if (keyer.adapter) return;

  var adapter;
  if (setting === USB_PORT) {
    if (!LoggerSerial.WebSerialAdapter.supported()) {
      /* `navigator.serial` is absent on any page that is not a secure
       * context, so a LAN address looks like a browser without WebSerial. */
      var insecure = typeof window !== 'undefined' && window.isSecureContext === false;
      keyer.state = 'error';
      keyer.note = insecure ? 'WebSerial needs localhost or HTTPS' : 'no WebSerial in this browser';
      keyerRender();
      diag('<', insecure ? 'ERR INSECURE_ORIGIN' : 'ERR NO_WEBSERIAL');
      toast(insecure
        ? 'WebSerial needs a secure page — open http://localhost:8000/ on this machine.'
        : 'This browser has no WebSerial — use Chrome or Edge on desktop.');
      return;
    }
    adapter = new LoggerSerial.WebSerialAdapter();
  } else {
    adapter = new LoggerSerial.SimulatedAdapter(setting);
  }

  keyer.adapter = adapter;
  keyer.state = 'opening';
  keyer.note = '';
  keyer.synced = false;
  adapter.onLine = function (line) { keyerLine(line); };
  adapter.onClose = function (why) { keyerDropped(why); };

  keyerRender();
  keyerArmHandshake(0);

  adapter.open().catch(function (err) {
    if (keyer.adapter !== adapter) return;
    keyer.adapter = null;
    clearTimeout(keyer.retry);
    keyer.retry = null;
    keyer.state = 'error';
    keyer.note = String((err && err.message) || 'the port did not open');
    keyerRender();
    diag('<', 'ERR OPEN ' + keyer.note);
    toast('Could not open the Keyer port — ' + keyer.note + '.');
  });
}

function keyerDisconnect() {
  var adapter = keyer.adapter;
  keyer.adapter = null;
  clearTimeout(keyer.retry);
  keyer.retry = null;
  keyer.queue = [];
  keyer.synced = false;
  keyer.mute = false;
  keyerEndCurrent('stopped');
  keyerPaddleFlush();
  keyer.state = 'off';
  keyer.note = '';
  if (adapter) adapter.close();
  keyerRender();
}

/* The cable was pulled or the port failed: nothing is left to write to. */
function keyerDropped(why) {
  if (!keyer.adapter) return;
  keyer.adapter = null;
  clearTimeout(keyer.retry);
  keyer.retry = null;
  keyer.queue = [];
  keyer.synced = false;
  keyer.mute = false;
  keyerEndCurrent('stopped');
  keyerPaddleFlush();
  keyer.state = 'error';
  keyer.note = String(why || 'the port was lost');
  keyerRender();
  diag('<', 'ERR PORT_LOST ' + keyer.note);
  toast('The Keyer port was lost.');
}

/* Opening the Nano's port resets it, and Rev B has no bootloader to owe a
 * wait to: tolerate the silence, then ask again rather than give up. */
function keyerArmHandshake(attempt) {
  clearTimeout(keyer.retry);
  keyer.retry = setTimeout(function () {
    keyer.retry = null;
    if (!keyer.adapter || keyer.state === 'ready') return;
    if (attempt >= 3) {
      keyer.state = 'error';
      keyer.note = 'no answer from the Keyer';
      keyerRender();
      diag('<', 'ERR NO_ANSWER');
      toast('The Keyer did not answer — check the port and the firmware.');
      return;
    }
    keyerWrite('ID?');
    keyerArmHandshake(attempt + 1);
  }, 2000);
}

function keyerReady() {
  clearTimeout(keyer.retry);
  keyer.retry = null;
  var changed = keyer.state !== 'ready';
  keyer.state = 'ready';
  keyer.note = '';
  if (changed) keyerRender();
  if (keyer.synced) return;
  keyer.synced = true;
  keyer.mute = false; // a Keyer that just booted is not muted
  keyer.mutedPaddle = false;
  keyerWriteSettings();
  // The settings went out with MUTE off; put the operator's mute back on.
  keyerMuteTyping();
}

function keyerLine(raw) {
  var text = String(raw == null ? '' : raw).trim();
  if (!text) return;
  if (text.charAt(0) === '<') text = text.slice(1).trim();
  diag('<', text);

  var parts = text.split(/\s+/);
  var kind = String(parts[0] || '').toUpperCase();

  if (kind === 'READY' || kind === 'ID') { keyerReady(); return; }
  if (kind === 'PONG' || kind === 'CFG') return;
  if (kind === 'TX') { keyerToken(parts); return; }
  if (kind === 'DONE') { keyerFinish('DONE'); return; }
  if (kind === 'ABORT') { keyerFinish('ABORT ' + String(parts[1] || '')); return; }
  if (kind === 'SPD') { keyerSpeed(parts[1]); return; }
  if (kind === 'ERR') { keyerError(parts); return; }
}

/* One TX event inks one more token. seq is counted from the start of this
 * SEND, so a lost or out-of-order line moves the cursor by position rather
 * than silently shifting the rest of the text. */
function keyerToken(parts) {
  var seq = Number(parts[1]);
  var token = String(parts[2] || '').toUpperCase();
  var src = String(parts[3] || '').toUpperCase();

  if (src === 'MUTEPADDLE') { keyerMutedPaddle(); return; }
  if (src === 'PADDLE' || seq === 0) { keyerPaddle(token); return; }

  var send = keyer.current;
  if (!send || !(seq > 0)) return; // a hand-typed SEND has no line to ink

  var confirmed = 0;
  for (var i = 0; i < seq && i < send.tokens.length; i++) {
    confirmed += send.tokens[i].text.length;
  }
  send.confirmed = confirmed;

  var line = keyerLineById(send.lineId);
  if (!line) return;
  line.text = String(line.queued || '').slice(0, confirmed);
  if (!line.startedAt) line.startedAt = nowIso();
  line.endedAt = nowIso();
  if (ui.screen === 'operate') renderTranscript();
}

function keyerSpeed(raw) {
  var wpm = Number(raw);
  if (!(wpm >= 5 && wpm <= 50)) return;
  if (db.settings.wpm === wpm) return;
  db.settings.wpm = wpm;
  save();
  if (ui.screen === 'settings') renderSettings();
  keyerRender();
}

function keyerError(parts) {
  var code = String(parts[1] || 'ERR').toUpperCase();
  if (!keyer.current) return; // a rejected hand command is in the monitor
  /* A refused SEND cannot leave the app waiting for a DONE that never comes:
   * the line keeps its confirmed prefix and the rest of the split is dropped. */
  keyerEndCurrent('stopped');
  keyer.queue = [];
  toast('The Keyer refused that send — ' + code.replace(/_/g, ' ').toLowerCase() + '.');
  keyerSendNext();
}

function keyerFinish(reason) {
  var line = keyerEndCurrent(reason === 'DONE' ? 'sent' : 'stopped');
  if (line && reason === 'ABORT STOP') {
    var left = Math.max(0, String(line.queued || '').length - String(line.text || '').length);
    if (left) toast(left + ' character' + (left === 1 ? '' : 's') + ' not sent.');
  }
  keyerSendNext();
}

/* The stored text is the confirmed prefix: what actually went out. The full
 * text stays in `queued`, so a stopped line still reads half-grey. */
function keyerEndCurrent(kind) {
  var send = keyer.current;
  keyer.current = null;
  ui.sending = null;
  if (!send) return null;

  var line = keyerLineById(send.lineId);
  if (!line) return null;
  if (kind === 'sent') line.text = String(line.queued || '');
  else line.text = String(line.queued || '').slice(0, send.confirmed);
  line.endedAt = nowIso();
  if (!line.startedAt) line.startedAt = line.endedAt;
  save();
  if (ui.screen === 'operate') {
    renderTranscript();
    renderQsoBar();
  }
  keyerRender();
  return line;
}

function keyerEnqueue(items) {
  if (!items || !items.length) return;
  keyer.queue = keyer.queue.concat(items);
  keyerSendNext();
}

function keyerSendNext() {
  if (keyer.current) return;
  var item = keyer.queue.shift();
  if (!item) return;
  if (keyer.state !== 'ready') {
    keyer.queue = [];
    return;
  }
  var tokens = keyerTokens(item.text);
  if (!tokens) return;
  keyer.current = { lineId: item.lineId, text: item.text, tokens: tokens, confirmed: 0 };
  ui.sending = { lineId: item.lineId };
  keyerRender();
  keyerWrite('SEND ' + item.text);
}

/* Operator stop: the Keyer's own ABORT is what freezes the line, but the
 * screen must not wait a round trip to hand the keyboard back. */
function keyerStopSend() {
  var line = null;
  if (keyer.current) {
    keyerWrite('STOP');
    line = keyerEndCurrent('stopped');
  } else {
    keyerEndCurrent('stopped');
  }
  keyer.queue = [];
  if (line) {
    var left = Math.max(0, String(line.queued || '').length - String(line.text || '').length);
    if (left) toast(left + ' character' + (left === 1 ? '' : 's') + ' not sent.');
  }
  focusInput();
}

/* A muted paddle character is not TX text: nothing went out. The operator gets
 * one quiet line about it per mute, and the monitor keeps the rest. */
function keyerMutedPaddle() {
  if (keyer.mutedPaddle) return;
  keyer.mutedPaddle = true;
  toast('Paddle muted — nothing keyed.');
}

/* A paddle character is TX text the app did not queue: it lands in the
 * transcript the moment the Keyer reports it. */
function keyerPaddle(token) {
  var text = token === 'SPACE' ? ' ' : (PROSIGNS[token] || token);
  if (!text) return;
  var session = activeSession();
  if (!session) return;

  var now = Date.now();
  var gap = keyer.paddle ? now - keyer.paddle.last : 0;
  if (keyer.paddle && gap >= PADDLE_IDLE_MS) keyerPaddleFlush();

  if (!keyer.paddle) {
    var fresh = {
      id: uid(),
      sessionId: session.id,
      qsoId: null,
      startedAt: nowIso(),
      endedAt: null,
      dir: 'tx',
      src: 'paddle',
      text: '',
      band: db.settings.band,
      freqKhz: db.settings.freqKhz
    };
    db.lines.push(fresh);
    keyer.paddle = { lineId: fresh.id, last: now };
    gap = 0;
  }

  if (gap >= PADDLE_WORD_MS && gap < PADDLE_IDLE_MS) text = ' ' + text;

  var line = keyerLineById(keyer.paddle.lineId);
  if (line) {
    line.text = String(line.text || '') + text;
    line.endedAt = nowIso();
  }
  keyer.paddle.last = now;

  clearTimeout(keyer.idle);
  keyer.idle = setTimeout(keyerPaddleFlush, PADDLE_IDLE_MS);
  if (ui.screen === 'operate') renderTranscript();
}

function keyerPaddleFlush() {
  clearTimeout(keyer.idle);
  keyer.idle = null;
  var pane = keyer.paddle;
  keyer.paddle = null;
  if (!pane) return;

  var line = keyerLineById(pane.lineId);
  if (!line) return;
  line.text = String(line.text || '').replace(/\s+$/, '');
  line.endedAt = nowIso();
  if (!line.text) {
    db.lines = db.lines.filter(function (l) { return l.id !== line.id; });
  }
  save();
  if (ui.screen === 'operate') {
    renderTranscript();
    renderQsoBar();
  }
}
