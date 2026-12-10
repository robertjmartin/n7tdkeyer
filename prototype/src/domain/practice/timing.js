/* N7TD Logger — practice timing.
 * Domain layer: pure. Dit = 1200 / WPM, dah = 3 dits, 1 dit inside a
 * character, 3 between characters, 7 between words. */

import { MORSE_CODES } from '../keyer-text.js';

export function keyingMs(text, wpm) {
  var unit = 1200 / Math.max(5, Number(wpm) || 25);
  var tokens = String(text == null ? '' : text).toUpperCase().split(/\s+/).filter(Boolean);
  var units = 0;
  tokens.forEach(function (token, tokenIndex) {
    if (tokenIndex) units += 7;
    var chars = token.replace(/[<>]/g, '');
    for (var i = 0; i < chars.length; i++) {
      var code = MORSE_CODES[chars.charAt(i)];
      if (!code) continue;
      if (i) units += 3;
      for (var j = 0; j < code.length; j++) {
        units += code.charAt(j) === '-' ? 3 : 1;
        if (j < code.length - 1) units += 1;
      }
    }
  });
  /* The word gap after the last token is part of the standard PARIS count:
   * 50 units at 20 WPM is 3,000 ms. */
  if (tokens.length) units += 7;
  return Math.round(units * unit);
}

export function replyDelayMs(text, wpm, gapMs) {
  return keyingMs(text, wpm) + Math.max(0, Number(gapMs) || 0);
}

/* Patience is the run's window ± 20%, so a pileup does not vanish in one go. */
export function patienceMs(seconds, rng) {
  var base = Math.max(5, Math.min(120, Number(seconds) || 20)) * 1000;
  var draw = typeof rng === 'function' ? rng() : 0.5;
  return Math.round(base * (0.8 + draw * 0.4));
}
