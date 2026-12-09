/* N7TD Logger — Keyer wire protocol.
 * Platform layer: opcodes, names, the monitor's frame text and the named
 * commands Diagnostics types. It is about the wire, not about what a frame
 * does to the log; keyer_protocol_v2.md is the contract.
 * No DOM, no storage, no state. */

import { encode } from '../../serial.js';
import { SEND_TOKENS, keyerTokenText, keyerTokens } from '../../domain/keyer-text.js';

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

/* The Keyer's queue is 512 bytes: a record costs its tokens plus the id and
 * count, which is the budget the app keeps in step so NO_SPACE stays a safety
 * net rather than the normal path. */
export var QUEUE_BYTES = 512;
export var SEND_COST = 2;

/* The id a hand-sent SEND from Diagnostics uses: the app never allocates it,
 * so nothing it tracks can be confused with a monitor command. */
export var HAND_SEND_ID = 0;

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
