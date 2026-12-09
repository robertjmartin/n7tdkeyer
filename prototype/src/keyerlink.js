import { activeSession } from './app/selectors.js';
import { MORSE_CODES, audioTxToken } from './audio.js';
import { diag, renderDiagnostics } from './diagnostics.js';
import { selectedLine } from './linepane.js';
import { focusInput, renderBanner, renderQsoBar, renderStation } from './operate.js';
import { Decoder, SimulatedAdapter, WebSerialAdapter, encode } from './serial.js';
import { renderSettings } from './settings.js';
import { db, save, toast, ui } from './state.js';
import { noticeLine, renderTranscript } from './transcript.js';
import { esc, nowIso, uid } from './domain/format.js';
import { $ } from './ui/dom.js';

/* N7TD Logger — prototype Keyer link.
 *
 * The app side of keyer_protocol_v2.md: framed commands out, framed events in,
 * a queue of sends the Keyer holds and keys one at a time, paddle characters,
 * and the ink that shows what actually went out. It talks to an adapter from
 * serial.js and never to navigator.serial directly.
 */

/* The protocol byte is what the app refuses on: a Keyer that speaks another
 * revision is disconnected, not guessed at. */
export var PROTOCOL_VERSION = 1;

export var CMD = {
  PING: 0x01, ID: 0x02, CFG_GET: 0x03,
  SPD: 0x10, MODE_A: 0x11, MODE_B: 0x12,
  SIDE_ON: 0x13, SIDE_OFF: 0x14,
  MUTE_ON: 0x15, MUTE_OFF: 0x16,
  TONE: 0x17, VOL: 0x18,
  PREEMPT_ON: 0x19, PREEMPT_OFF: 0x1a,
  FSPD: 0x1b,
  SEND: 0x20, STOP: 0x21
};
export var EVT = {
  READY: 0x80, ID: 0x81, PONG: 0x82, CFG: 0x83, SPD: 0x84,
  TXAPP: 0x90, TXKEY: 0x91, TXMUTED: 0x92, ABORT: 0x93, ERR: 0xa0
};
export var CMD_NAMES = {};
export var EVT_NAMES = {};
(function () {
  var key;
  for (key in CMD) CMD_NAMES[CMD[key]] = key;
  for (key in EVT) EVT_NAMES[EVT[key]] = key;
})();

export var ERR_NAMES = { 0x01: 'NO_SPACE', 0x03: 'UNKNOWN_OP', 0x04: 'BAD_ARG', 0x06: 'BAD_LENGTH', 0x07: 'ID_IN_USE' };
export var ABORT_NAMES = { 0: 'paddle pre-empt', 1: 'stop', 2: 'error' };

/* A prosign is a symbol, so it is one byte on the wire: `<AR>` is 0x01 and
 * never the four characters. The app keeps the spelling for the operator. */
export var PROSIGNS = { AR: 0x01, SK: 0x02, BT: 0x03, KN: 0x04, BK: 0x05 };
export var PROSIGN_TEXT = { 0x01: '<AR>', 0x02: '<SK>', 0x03: '<BT>', 0x04: '<KN>', 0x05: '<BK>' };

/* LEN is capped at 120 and a SEND spends one byte on the id, so a send is at
 * most 119 tokens. The Keyer's queue is 512 bytes: a record costs its tokens
 * plus the id and count, which is the budget the app keeps in step so NO_SPACE
 * stays a safety net rather than the normal path. */
export var SEND_TOKENS = 119;
export var QUEUE_BYTES = 512;
export var SEND_COST = 2;

/* The id a hand-sent SEND from Diagnostics uses: the app never allocates it,
 * so nothing it tracks can be confused with a monitor command. */
export var HAND_SEND_ID = 0;

/* The Keyer setting that means a real port rather than the simulator. */
export var USB_PORT = '__usb';

/* A paddle pause: under 400 ms is still inside a word, 400 ms to 5 s is the
 * only evidence of a word gap (the Keyer reports characters, never spaces),
 * and 5 s or more ends the line. It is a pause, not the interval between
 * reports: the Keyer reports a character when it has finished keying it, so
 * the character's own keying comes off the interval first - see
 * paddlePauseMs(). */
export var PADDLE_WORD_MS = 400;
export var PADDLE_IDLE_MS = 5000;

export var keyer = {
  adapter: null,
  state: 'off',   // off | opening | ready | error
  note: '',
  decoder: null,  // frame reader for the open port
  sends: [],      // on the wire, in submission order: { id, lineId, text, tokens, ink, cost }
  pending: [],    // accepted by the app, waiting for queue space: { lineId, text, tokens }
  nextId: 1,      // wrapping 1…255; 0 is the hand SEND id
  bytes: 0,       // queue bytes the Keyer is holding for these sends
  cfg: null,      // last CFG event
  firmware: null, // build number from ID
  synced: false,  // settings written for this connection
  mute: false,    // the paddle is muted right now (see keyerMuteTyping)
  muteManual: false, // the operator muted it themselves (Paddle Mute, Ctrl-M)
  mutedPaddle: false, // already said that a press was ignored
  retry: null,
  paddle: null,   // { lineId, last }
  idle: null
};

export function keyerConnected() { return keyer.state === 'ready'; }

export function keyerLabel() {
  if (keyer.state === 'ready') return 'Ready';
  if (keyer.state === 'opening') return 'Connecting';
  if (keyer.state === 'error') return 'Error';
  return 'Off';
}

export function keyerChipState() {
  if (ui.sending) return 'sending';
  if (keyer.state === 'ready') return 'ready';
  if (keyer.state === 'error') return 'error';
  return 'off';
}

export function keyerLineById(id) {
  for (var i = 0; i < db.lines.length; i++) {
    if (db.lines[i].id === id) return db.lines[i];
  }
  return null;
}

/* ---------------------------------------------------------------- */
/* Tokens                                                            */

export function keyerTokenText(byte) {
  if (byte === 0x00) return ' ';
  if (PROSIGN_TEXT[byte]) return PROSIGN_TEXT[byte];
  if (byte >= 0x21 && byte <= 0x7e) return String.fromCharCode(byte);
  return '';
}

/* One token is what the operator sees: a character, a word gap, or a whole
 * prosign. The Keyer counts them the same way, so seq places the ink. */
export function keyerTokens(text) {
  var value = String(text == null ? '' : text).toUpperCase();
  var tokens = [];
  var i = 0;
  while (i < value.length) {
    var c = value.charAt(i);
    if (c === ' ') {
      tokens.push({ b: 0x00, text: ' ' });
      i += 1;
      continue;
    }
    if (c === '<') {
      var end = value.indexOf('>', i);
      if (end < 0) return null;
      var name = value.slice(i + 1, end);
      if (!PROSIGNS[name]) return null;
      tokens.push({ b: PROSIGNS[name], text: value.slice(i, end + 1) });
      i = end + 1;
      continue;
    }
    if (!/^[A-Z0-9.,?\/\-()=+:_"'@]$/.test(c)) return null;
    tokens.push({ b: c.charCodeAt(0), text: c });
    i += 1;
  }
  return tokens;
}

/* A send over the token limit is split, and each split SEND is its own
 * transcript line, its own id and its own seq. Split at a space, never inside
 * a prosign. */
export function keyerChunks(text) {
  var value = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  var tokens = keyerTokens(value);
  if (!tokens) return null;
  var chunks = [];
  var rest = tokens;

  while (rest.length) {
    var take = Math.min(rest.length, SEND_TOKENS);
    if (rest.length > take) {
      for (var j = take - 1; j > 0; j--) {
        if (rest[j].b === 0x00) { take = j; break; }
      }
    }
    var slice = rest.slice(0, take);
    rest = rest.slice(take);
    while (rest.length && rest[0].b === 0x00) rest.shift();
    if (!slice.length) continue;
    chunks.push({
      text: slice.map(function (t) { return t.text; }).join(''),
      tokens: slice
    });
  }
  return chunks;
}

/* ---------------------------------------------------------------- */
/* Frames and the raw monitor                                        */

export function keyerFrame(op, payload) {
  return encode(op, payload || []);
}

export function keyerHex(byte) {
  return '0x' + ('0' + (byte & 0xff).toString(16)).slice(-2).toUpperCase();
}

export function keyerString(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) out += keyerTokenText(bytes[i]);
  return out;
}

/* The monitor prints a frame as its name plus its fields, not as text; an
 * opcode it does not know keeps its bytes, which is the one place hex wins. */
export function keyerFrameText(op, p) {
  var name = EVT_NAMES[op] || CMD_NAMES[op];
  var i;

  if (name === 'SEND') {
    return 'SEND  len ' + p.length + '  id ' + p[0] + '  "' + keyerString(p.slice(1)) + '"';
  }
  if (op === EVT.READY) return 'READY  protocol ' + p[0];
  if (op === EVT.ID) return 'ID  protocol ' + p[0] + '  firmware ' + p[1];
  if (op === EVT.PONG) return 'PONG';
  if (op === EVT.CFG) {
    var flags = p[2];
    return 'CFG  ' + p[0] + ' WPM  mode ' + (p[1] ? 'B' : 'A') +
      '  side ' + ((flags & 0x01) ? 'on' : 'off') +
      '  mute ' + ((flags & 0x02) ? 'on' : 'off') +
      '  preempt ' + ((flags & 0x04) ? 'on' : 'off') +
      '  tone ' + (p[3] * 10) + '  vol ' + p[4] +
      '  fspd ' + (p[5] === 0xff ? 'off' : p[5]);
  }
  if (name === 'SPD') return 'SPD  ' + p[0];
  if (name === 'TXAPP') {
    return 'TXAPP  id ' + p[0] + '  seq ' + p[1] + "  '" + keyerTokenText(p[2]) +
      "'  rem " + p[3];
  }
  if (name === 'TXKEY') return "TXKEY  '" + keyerTokenText(p[0]) + "'";
  if (name === 'TXMUTED') return "TXMUTED  '" + keyerTokenText(p[0]) + "'";
  if (name === 'ABORT') return 'ABORT  id ' + p[0] + '  ' + (ABORT_NAMES[p[1]] || keyerHex(p[1]));
  if (name === 'ERR') {
    return 'ERR  ' + (ERR_NAMES[p[0]] || keyerHex(p[0])) +
      '  ' + (CMD_NAMES[p[1]] || keyerHex(p[1]));
  }
  if (name === 'TONE') return 'TONE  ' + (p[0] * 10);
  if (name === 'FSPD') return 'FSPD  ' + (p[0] === 0xff ? 'off' : p[0]);
  if (name === 'VOL') return 'VOL  ' + p[0];
  if (name) return name;

  var hex = '';
  for (i = 0; i < p.length; i++) hex += ' ' + keyerHex(p[i]);
  return 'OP ' + keyerHex(op) + '  len ' + p.length + hex;
}

/* Every frame goes through here, so the raw monitor sees both directions. */
export function keyerWriteFrame(op, payload) {
  if (!keyer.adapter) return false;
  diag('>', keyerFrameText(op, payload || []));
  keyer.adapter.write(keyerFrame(op, payload));
  return true;
}

/* The app's own commands are named, not numbered, until they reach here. The
 * hand commands in Diagnostics use the same names. */
export function keyerCommand(raw) {
  var value = String(raw == null ? '' : raw).trim().replace(/\?$/, '').trim();
  if (!value) return null;
  var at = value.indexOf(' ');
  var name = (at < 0 ? value : value.slice(0, at)).toUpperCase();
  var arg = at < 0 ? '' : value.slice(at + 1).trim();
  var number = /^\d{1,3}$/.test(arg) ? Number(arg) : -1;
  var on, off, bytes, tokens;

  switch (name) {
  case 'PING': return { op: CMD.PING, payload: [] };
  case 'ID': return { op: CMD.ID, payload: [] };
  case 'CFG': return { op: CMD.CFG_GET, payload: [] };
  case 'STOP': return { op: CMD.STOP, payload: [] };
  case 'SPD':
    return (number >= 1 && number <= 255) ? { op: CMD.SPD, payload: [number] } : null;
  case 'FSPD':
    if (arg.toLowerCase() === 'off') return { op: CMD.FSPD, payload: [0xff] };
    return (number >= 1 && number <= 255) ? { op: CMD.FSPD, payload: [number] } : null;
  case 'MODE':
    if (arg.toUpperCase() === 'A') return { op: CMD.MODE_A, payload: [] };
    if (arg.toUpperCase() === 'B') return { op: CMD.MODE_B, payload: [] };
    return null;
  case 'SIDE':
  case 'MUTE':
  case 'PREEMPT':
    on = arg.toLowerCase() === 'on';
    off = arg.toLowerCase() === 'off';
    if (!on && !off) return null;
    if (name === 'SIDE') return { op: on ? CMD.SIDE_ON : CMD.SIDE_OFF, payload: [] };
    if (name === 'MUTE') return { op: on ? CMD.MUTE_ON : CMD.MUTE_OFF, payload: [] };
    return { op: on ? CMD.PREEMPT_ON : CMD.PREEMPT_OFF, payload: [] };
  case 'TONE':
    if (!(number >= 400 && number <= 1000)) return null;
    return { op: CMD.TONE, payload: [Math.round(number / 10)] };
  case 'VOL':
    return (number >= 1 && number <= 5) ? { op: CMD.VOL, payload: [number] } : null;
  case 'SEND':
    tokens = keyerTokens(arg);
    if (!tokens || !tokens.length || tokens.length > SEND_TOKENS) return null;
    bytes = tokens.map(function (t) { return t.b; });
    return { op: CMD.SEND, payload: [HAND_SEND_ID].concat(bytes) };
  }
  return null;
}

/* A named command, as text: `SPD 25`, `MODE B`, `FSPD off`, `ID`. */
export function keyerWrite(line) {
  var command = keyerCommand(line);
  if (!command) return false;
  return keyerWriteFrame(command.op, command.payload);
}

/* A setting applies live: it goes to the Keyer only while the link is up. */
export function keyerSetting(line) {
  if (keyer.state !== 'ready') return;
  keyerWrite(line);
}

export function keyerRender() {
  renderPaddleMute();
  if (ui.screen === 'operate' && activeSession()) {
    renderStation();
    renderBanner();
  }
  if (ui.screen === 'settings') renderSettings();
  if (ui.screen === 'diagnostics') renderDiagnostics();
}

/* ---------------------------------------------------------------- */
/* Paddle mute                                                       */

/* While the operator is typing, the paddle must not key: text in an editor
 * means they are not hand sending, and a bumped paddle must not cut into a
 * word. The Keyer keeps decoding the contacts and reports what it swallowed,
 * so nothing is hidden. */
export function keyerMute(on) {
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
export function keyerMuteTyping() {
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
export function keyerManualMute(on) {
  keyer.muteManual = on === true;
  keyerMuteTyping();
}

export function togglePaddleMute() { keyerManualMute(!keyer.muteManual); }

export function renderPaddleMute() {
  var button = $('#btnPaddleMute');
  if (!button) return;
  button.setAttribute('aria-pressed', keyer.muteManual ? 'true' : 'false');
  button.dataset.auto = keyer.mute && !keyer.muteManual ? 'true' : 'false';
}

/* ---------------------------------------------------------------- */
/* Connection                                                        */

export function keyerWriteSettings() {
  var s = db.settings;
  keyerWrite('SPD ' + s.wpm);
  keyerWrite('MODE ' + (s.iambic === 'A' ? 'A' : 'B'));
  keyerWrite('SIDE ' + (s.sidetone ? 'on' : 'off'));
  keyerWrite('TONE ' + s.pitch);
  keyerWrite('VOL ' + s.volume);
  keyerWrite('FSPD ' + (Number(s.farnsworth) > 0 ? s.farnsworth : 'off'));
  keyerWrite('ID');
  keyerWrite('CFG');
}

export function keyerConnect() {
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
    if (!WebSerialAdapter.supported()) {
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
    adapter = new WebSerialAdapter();
  } else {
    adapter = new SimulatedAdapter(setting);
  }

  keyer.adapter = adapter;
  keyer.state = 'opening';
  keyer.note = '';
  keyer.synced = false;
  keyer.decoder = new Decoder();
  adapter.onBytes = function (chunk) { keyerBytes(chunk); };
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

export function keyerDisconnect() {
  var adapter = keyer.adapter;
  keyer.adapter = null;
  clearTimeout(keyer.retry);
  keyer.retry = null;
  keyer.decoder = null;
  keyer.synced = false;
  keyer.mute = false;
  keyer.cfg = null;
  keyerAbandonSends();
  keyerPaddleFlush();
  keyer.state = 'off';
  keyer.note = '';
  if (adapter) adapter.close();
  keyerRender();
}

/* The cable was pulled or the port failed: nothing is left to write to. */
export function keyerDropped(why) {
  if (!keyer.adapter) return;
  keyer.adapter = null;
  clearTimeout(keyer.retry);
  keyer.retry = null;
  keyer.decoder = null;
  keyer.synced = false;
  keyer.mute = false;
  keyer.cfg = null;
  keyerAbandonSends();
  keyerPaddleFlush();
  keyer.state = 'error';
  keyer.note = String(why || 'the port was lost');
  keyerRender();
  diag('<', 'ERR PORT_LOST ' + keyer.note);
  toast('The Keyer port was lost.');
}

/* Opening the Nano's port resets it, and Rev B has no bootloader to owe a
 * wait to: tolerate the silence, then ask again rather than give up. */
export function keyerArmHandshake(attempt) {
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
    keyerWrite('ID');
    keyerArmHandshake(attempt + 1);
  }, 2000);
}

export function keyerReady() {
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

/* The version byte is the one thing the app cannot work around. */
export function keyerRefuse(version) {
  var adapter = keyer.adapter;
  keyer.adapter = null;
  clearTimeout(keyer.retry);
  keyer.retry = null;
  keyer.decoder = null;
  keyer.state = 'error';
  keyer.note = 'speaks protocol ' + version;
  keyerAbandonSends();
  keyerRender();
  diag('<', 'ERR PROTOCOL ' + version);
  toast('The Keyer speaks protocol ' + version + ' — this app speaks ' + PROTOCOL_VERSION + '.');
  if (adapter) adapter.close();
}

export function keyerBytes(chunk) {
  if (!keyer.decoder) return;
  var frames = keyer.decoder.push(chunk);
  for (var i = 0; i < frames.length; i++) keyerInFrame(frames[i]);
}

export function keyerInFrame(frame) {
  var p = frame.payload || [];
  diag('<', keyerFrameText(frame.op, p));

  switch (frame.op) {
  case EVT.READY:
    if (p.length < 1) return;
    if (p[0] !== PROTOCOL_VERSION) { keyerRefuse(p[0]); return; }
    /* READY is only sent from the Keyer's own boot, and the board resets
     * whenever its port is opened: everything it reports from here is a
     * fresh default, not what the operator last chose. The settings go out
     * again for this boot, so a reconnect never leaves the Keyer at 20 WPM
     * while the app shows another speed. */
    keyer.synced = false;
    keyer.cfg = null;
    keyerReady();
    return;
  case EVT.ID:
    if (p.length < 2) return;
    keyer.firmware = p[1];
    if (p[0] !== PROTOCOL_VERSION) { keyerRefuse(p[0]); return; }
    keyerReady();
    return;
  case EVT.PONG:
    return;
  case EVT.CFG:
    if (p.length < 6) return;
    keyer.cfg = {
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
    keyerSpeed(p[0]);
    return;
  case EVT.TXAPP:
    keyerTxApp(p);
    return;
  case EVT.TXKEY:
    keyerPaddle(keyerTokenText(p[0]));
    return;
  case EVT.TXMUTED:
    keyerMutedPaddle();
    return;
  case EVT.ABORT:
    keyerAbort(p[0], p[1]);
    return;
  case EVT.ERR:
    keyerError(p[0], p[1]);
    return;
  }
}

export function keyerSpeed(raw) {
  var wpm = Number(raw);
  if (!(wpm >= 1 && wpm <= 255)) return;
  if (db.settings.wpm === wpm) return;
  db.settings.wpm = wpm;
  save();
  if (ui.screen === 'settings') renderSettings();
  keyerRender();
}

/* ---------------------------------------------------------------- */
/* Sends                                                             */

export function keyerSendById(id) {
  for (var i = 0; i < keyer.sends.length; i++) {
    if (keyer.sends[i].id === id) return keyer.sends[i];
  }
  return null;
}

/* A wrapping counter that skips ids still queued or on the air. A send's id
 * is free the moment it is finished, so 255 is far more than the buffer can
 * hold. */
export function keyerNextId() {
  for (var i = 0; i < 255; i++) {
    var id = keyer.nextId;
    keyer.nextId = id >= 255 ? 1 : id + 1;
    if (!keyerSendById(id)) return id;
  }
  return 1;
}

export function keyerSyncSending() {
  ui.sending = keyer.sends.length ? { lineId: keyer.sends[0].lineId } : null;
}

/* The stored text is what actually went out: `ink` says which tokens the
 * Keyer reported, so a dropped token leaves its own gap grey instead of
 * sliding the rest of the line left. */
export function keyerInkedText(send) {
  var out = '';
  for (var i = 0; i < send.tokens.length; i++) {
    if (send.ink[i] === '1') out += send.tokens[i].text;
  }
  return out;
}

/* One TXAPP inks one token. seq is counted from the start of this send and
 * rem says how many tokens follow, so two sends can be outstanding without
 * either losing track of its own line. */
export function keyerTxApp(p) {
  if (p.length !== 4) return;
  var seq = p[1];
  var rem = p[3];
  if (seq < 1 || seq > 120 || rem > 120) return;
  var send = keyerSendById(p[0]);
  if (!send || seq > send.tokens.length) return;

  send.ink[seq - 1] = '1';
  var line = keyerLineById(send.lineId);
  if (line) {
    line.ink = send.ink.join('');
    line.text = keyerInkedText(send);
    if (!line.startedAt) line.startedAt = nowIso();
    line.endedAt = nowIso();
    /* The confirmation is the end of this token: the line's audio window runs
     * from the first element keyed to the last one confirmed. */
    audioTxToken(line, keyerTokenText(p[2]));
    if (ui.screen === 'operate') renderTranscript();
  }
  if (rem === 0) keyerFinishSend(send, 'sent');
}

/* A send ends exactly once: the TXAPP with rem 0, or an ABORT. An id the app
 * is not tracking is a hand SEND from the monitor, and is left alone. */
export function keyerAbort(id, reason) {
  var send = keyerSendById(id);
  if (send) keyerFinishSend(send, 'stopped');
  if (send && reason === 0) noticeLine('Send stopped · paddle took over');
  /* Stopping or a paddle pre-empt empties the Keyer's queue, so the sends
   * already on the wire each get their own ABORT. The app's own waiting items
   * lose their send too: they must not stay grey as if still queued. */
  if (reason !== 2 && keyerDropPending()) {
    keyerSyncSending();
    keyerRender();
    if (ui.screen === 'operate') renderTranscript();
  }
}

export function keyerError(code, detail) {
  /* Commands are answered one at a time, and a SEND is answered only when it
   * is refused, so the newest SEND the app wrote is the one at fault. */
  if (detail !== CMD.SEND) return;
  var send = keyer.sends[keyer.sends.length - 1];
  if (!send) return;

  if (code === 0x07) { // ID_IN_USE: renumber and retry once
    send.id = keyerNextId();
    keyerWriteFrame(CMD.SEND, [send.id].concat(send.tokens.map(function (t) { return t.b; })));
    return;
  }

  if (code === 0x01) { // NO_SPACE: put it back and wait for a completion
    keyer.sends.pop();
    keyer.bytes -= send.cost;
    keyer.pending.unshift({ lineId: send.lineId, text: send.text, tokens: send.tokens });
    return;
  }

  keyerFinishSend(send, 'stopped');
  toast('The Keyer refused that send — ' +
    (ERR_NAMES[code] || keyerHex(code)).replace(/_/g, ' ').toLowerCase() + '.');
}

export function keyerFinishSend(send, kind) {
  var at = keyer.sends.indexOf(send);
  if (at >= 0) keyer.sends.splice(at, 1);
  keyer.bytes = Math.max(0, keyer.bytes - send.cost);

  var line = keyerLineById(send.lineId);
  if (line) {
    if (kind === 'sent') {
      line.text = String(line.queued || '');
      delete line.ink;
      delete line.aborted;
    } else {
      line.text = keyerInkedText(send);
      /* A stopped send leaves the rest of its text unsent for good. */
      if (line.text.length < send.tokens.length) line.aborted = true;
    }
    line.endedAt = nowIso();
    if (!line.startedAt) line.startedAt = line.endedAt;
    save();
  }

  keyerSyncSending();
  keyerRender();
  if (ui.screen === 'operate') {
    renderTranscript();
    renderQsoBar();
  }
  keyerSendNext();
  return line;
}

/* Items waiting for queue space that the Keyer will never key: nothing went
 * out, so their lines go light red rather than grey with no send behind
 * them. Returns how many characters were lost. */
export function keyerDropPending() {
  var pending = keyer.pending;
  keyer.pending = [];
  var left = 0;

  pending.forEach(function (item) {
    var line = keyerLineById(item.lineId);
    if (!line) return;
    line.text = '';
    line.aborted = true;
    line.endedAt = nowIso();
    if (!line.startedAt) line.startedAt = line.endedAt;
    left += String(line.queued || '').length;
  });

  if (pending.length) save();
  return left;
}

/* Abandon every send the app is holding: the confirmed prefix stays, the rest
 * goes light red as aborted, and nothing is left for a completion that will
 * never come. */
export function keyerAbandonSends() {
  var sends = keyer.sends;
  keyer.sends = [];
  keyer.bytes = 0;
  var left = 0;

  sends.forEach(function (send) {
    var line = keyerLineById(send.lineId);
    if (!line) return;
    line.text = keyerInkedText(send);
    if (line.text.length < send.tokens.length) line.aborted = true;
    line.endedAt = nowIso();
    if (!line.startedAt) line.startedAt = line.endedAt;
    left += Math.max(0, String(line.queued || '').length - String(line.text || '').length);
  });
  left += keyerDropPending();

  keyerSyncSending();
  if (sends.length) save();
  return left;
}

export function keyerEnqueue(items) {
  if (!items || !items.length) return;
  if (keyer.state !== 'ready') {
    /* A send queued as the link goes away is not sent: it goes light red
     * rather than looking like traffic that went out. */
    items.forEach(function (item) {
      var line = keyerLineById(item.lineId);
      if (!line) return;
      line.text = '';
      line.aborted = true;
      line.endedAt = nowIso();
      if (!line.startedAt) line.startedAt = line.endedAt;
    });
    save();
    return;
  }
  keyer.pending = keyer.pending.concat(items);
  keyerSendNext();
}

/* The Keyer's buffer is 512 bytes, so the app writes as many SENDs as fit and
 * keeps the rest here; a completion frees the room for the next one. */
export function keyerSendNext() {
  var wrote = false;
  while (keyer.state === 'ready' && keyer.pending.length) {
    var item = keyer.pending[0];
    var cost = SEND_COST + item.tokens.length;
    if (keyer.bytes + cost > QUEUE_BYTES) break;
    keyer.pending.shift();

    var ink = [];
    for (var i = 0; i < item.tokens.length; i++) ink.push('0');
    var send = {
      id: keyerNextId(),
      lineId: item.lineId,
      text: item.text,
      tokens: item.tokens,
      ink: ink,
      cost: cost
    };
    keyer.sends.push(send);
    keyer.bytes += cost;

    var line = keyerLineById(item.lineId);
    if (line) line.ink = ink.join('');
    keyerWriteFrame(CMD.SEND, [send.id].concat(item.tokens.map(function (t) { return t.b; })));
    wrote = true;
  }

  keyerSyncSending();
  if (wrote) {
    save();
    keyerRender();
    if (ui.screen === 'operate') renderTranscript();
  }
}

/* Operator stop: the Keyer's own ABORT is what freezes each line, but the
 * screen must not wait a round trip to hand the keyboard back. */
export function keyerStopSend() {
  var stopping = keyer.sends.length > 0 || keyer.pending.length > 0;
  if (keyer.state === 'ready' && keyer.sends.length) keyerWriteFrame(CMD.STOP);
  var left = keyerAbandonSends();
  if (left) toast(left + ' character' + (left === 1 ? '' : 's') + ' not sent.');
  if (stopping) {
    keyerRender();
    if (ui.screen === 'operate') renderTranscript();
  }
  focusInput();
  return stopping;
}

/* ---------------------------------------------------------------- */
/* Paddle                                                            */

/* A muted paddle character is not TX text: nothing went out. The operator gets
 * one quiet line about it per mute, and the monitor keeps the rest. */
export function keyerMutedPaddle() {
  if (keyer.mutedPaddle) return;
  keyer.mutedPaddle = true;
  toast('Paddle muted — nothing keyed.');
}

/* SK and BK are the prosigns a paddle can reach; AR, BT and KN share their
 * sequences with '+', '=' and '(', so a paddle reports the character. */
export var PADDLE_PROSIGN_CODES = {
  '<AR>': '.-.-.', '<SK>': '...-.-', '<BT>': '-...-', '<KN>': '-.--.', '<BK>': '-...-.-'
};

/* One unit at the speed the app pushed to the Keyer. */
export function paddleUnitMs() {
  return 1200 / Math.max(5, Number(db.settings.wpm) || 25);
}

/* The marks, intra-character gaps and closing element gap of one paddle
 * character: what the Keyer spends between starting the character and
 * reporting it. */
export function paddleKeyedMs(token) {
  var code = PADDLE_PROSIGN_CODES[token] ||
    MORSE_CODES[String(token || '').charAt(0).toUpperCase()];
  if (!code) return 0;
  var units = 1; // the element gap the Keyer waits out before it reports
  for (var i = 0; i < code.length; i++) {
    units += code.charAt(i) === '-' ? 3 : 1;
    if (i < code.length - 1) units += 1;
  }
  return units * paddleUnitMs();
}

/* The operator's pause inside the interval between two TXKEY frames: the
 * previous character's letter gap and the arriving character's keying come
 * off it. Measuring the pause rather than the interval is what puts every
 * character on the same PADDLE_WORD_MS and PADDLE_IDLE_MS rules. */
export function paddlePauseMs(gap, token) {
  var keyed = paddleKeyedMs(token);
  if (!keyed) return 0; // a token this app cannot measure earns no space
  return Math.round(gap - 2 * paddleUnitMs() - keyed);
}

/* The line closes after PADDLE_IDLE_MS of actual pause. From the report the
 * pause starts one letter gap later, and the longest character (BK) may still
 * be keying inside it, so the timer allows for both; otherwise a long
 * character sent after a short pause would have the line end underneath it. */
export function paddleIdleMs() {
  return Math.round(PADDLE_IDLE_MS + 2 * paddleUnitMs() + paddleKeyedMs('<BK>'));
}

/* A paddle character is TX text the app did not queue: it lands in the
 * transcript the moment the Keyer reports it. */
export function keyerPaddle(token) {
  var text = token;
  if (!text) return;
  var session = activeSession();
  if (!session) return;

  var now = Date.now();
  var pause = keyer.paddle ? paddlePauseMs(now - keyer.paddle.last, text) : 0;
  if (pause >= PADDLE_IDLE_MS) keyerPaddleFlush();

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
    pause = 0;
  }

  if (pause >= PADDLE_WORD_MS) text = ' ' + text;

  var line = keyerLineById(keyer.paddle.lineId);
  if (line) {
    line.text = String(line.text || '') + text;
    line.endedAt = nowIso();
    audioTxToken(line, token);
  }
  keyer.paddle.last = now;

  clearTimeout(keyer.idle);
  keyer.idle = setTimeout(keyerPaddleFlush, paddleIdleMs());
  if (ui.screen === 'operate') renderTranscript();
}

export function keyerPaddleFlush() {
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

/* The transcript's TX text with its ink: a queued send is all grey, each
 * TXAPP inks its token, and a stopped send leaves the confirmed part dark
 * with the rest light red — that text was aborted before it was sent. */
export function keyerLineInkHtml(line) {
  var queued = String(line.queued || '');
  var ink = String(line.ink || '');
  var tokens = ink ? keyerTokens(queued) : null;
  var restClass = line.aborted ? 'unsent' : 'pending';

  if (!tokens || tokens.length !== ink.length) {
    var sent = String(line.text || '');
    var rest = queued.slice(sent.length);
    return esc(sent) + (rest ? '<span class="' + restClass + '">' + esc(rest) + '</span>' : '');
  }

  var html = '';
  var i = 0;
  while (i < tokens.length) {
    var on = ink.charAt(i) === '1';
    var run = '';
    while (i < tokens.length && (ink.charAt(i) === '1') === on) {
      run += tokens[i].text;
      i += 1;
    }
    html += on ? esc(run) : '<span class="' + restClass + '">' + esc(run) + '</span>';
  }
  return html;
}
