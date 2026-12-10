/* N7TD Logger — partial calls.
 * Domain layer: pure. `?` means any characters, anchored at both ends, so
 * `KJ?` is every call starting KJ and `?5ABC` every call ending 5ABC. */

import { CALL_RE, refType } from '../parse.js';

var IGNORE = new Set([
  'DE', 'K', 'KN', 'CQ', 'QRZ', 'POTA', 'SOTA', 'TU', '73', 'BK', 'R',
  'UR', 'GA', 'AGN', 'QRL', 'QSY', 'QRS', 'PSE', 'TEST'
]);

/* `tokenize` strips a trailing `?`, which is exactly the character a pattern
 * needs, so patterns get their own split. */
export function patternTokens(text) {
  return String(text == null ? '' : text)
    .toUpperCase()
    .split(/\s+/)
    .map(function (token) {
      return token.replace(/^[^A-Z0-9?]+/, '').replace(/[^A-Z0-9/?]+$/, '');
    })
    .filter(Boolean);
}

export function partialPatterns(text, myCall) {
  var mine = String(myCall || '').toUpperCase();
  var out = [];
  patternTokens(text).forEach(function (token) {
    if (IGNORE.has(token)) return;
    if (token === mine) return;
    if (refType(token)) return;
    if (token.indexOf('?') >= 0) {
      out.push(token);
      return;
    }
    if (CALL_RE.test(token)) out.push(token);
  });
  return out;
}

function escapeRe(value) {
  return String(value).replace(/[.*+^${}()|[\]\\]/g, '\\$&');
}

export function matchesCall(pattern, call) {
  var p = String(pattern || '').toUpperCase();
  var c = String(call || '').toUpperCase();
  if (!p || !c) return false;
  if (p.indexOf('?') < 0) return p === c;
  var source = p.split('?').map(escapeRe).join('.*');
  return new RegExp('^' + source + '$').test(c);
}

export function selectCallers(pool, patterns) {
  var list = patterns || [];
  return (pool || []).filter(function (op) {
    if (op.worked || op.gone) return false;
    return list.some(function (pattern) { return matchesCall(pattern, op.call); });
  });
}

/* The pileup holds no more callers than the setting. A query wakes the
 * callers already waiting first — they only send their call again — then
 * fills whatever room is left from the rest of the matches, so a `?` on a
 * one-caller pileup still hears one caller. */
export function selectResponders(pool, patterns, waiting, limit) {
  var matches = selectCallers(pool, patterns);
  var room = Math.max(0, Math.round(Number(limit)) || 0);
  var waitingCalls = new Set((waiting || []).map(function (entry) { return entry.call; }));
  var out = matches.filter(function (op) { return waitingCalls.has(op.call); }).slice(0, room);
  matches.forEach(function (op) {
    if (out.length >= room) return;
    if (waitingCalls.has(op.call)) return;
    out.push(op);
  });
  return out;
}

export function callInText(text, call) {
  var wanted = String(call || '').toUpperCase();
  if (!wanted) return false;
  return patternTokens(text).indexOf(wanted) >= 0;
}
