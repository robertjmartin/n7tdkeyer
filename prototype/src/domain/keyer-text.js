/* N7TD Logger — CW text and Keyer tokens.
 * Domain layer: pure. Text becomes tokens, tokens become the spelling the
 * operator sees; a prosign is one symbol, so it is one byte on the wire.
 * Nothing here knows a port, a screen or the working copy. */

export var MORSE_CODES = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.',
  H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.',
  O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-',
  V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-',
  5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
  '/': '-..-.', '?': '..--..', '.': '.-.-.-', ',': '--..--',
  '-': '-....-', '(': '-.--.', ')': '-.--.-', '=': '-...-', '+': '.-.-.',
  ':': '---...', '_': '..--.-', '"': '.-..-.', "'": '.----.', '@': '.--.-.'
};

/* `<AR>` is 0x01 and never the four characters. The app keeps the spelling
 * for the operator. */
export var PROSIGNS = { AR: 0x01, SK: 0x02, BT: 0x03, KN: 0x04, BK: 0x05 };
export var PROSIGN_TEXT = { 0x01: '<AR>', 0x02: '<SK>', 0x03: '<BT>', 0x04: '<KN>', 0x05: '<BK>' };

/* A SEND spends one byte on the id and LEN is capped at 120, so a send is at
 * most 119 tokens. */
export var SEND_TOKENS = 119;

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
