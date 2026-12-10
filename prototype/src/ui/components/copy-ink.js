/* N7TD Logger — practice copy ink.
 *
 * One RX line with the practice check drawn on it: a mis-copied token is
 * struck through in red with the token that was actually sent after it on a
 * blue chip, an invented token is struck through in amber, and a missed token
 * sits in the line where it belonged on the same blue chip, in brackets.
 *
 * `checkCopy` returns `marks` in received-token order with `at` the index of
 * the received token the mark belongs to (`got.length` for a trailing miss).
 * It owns the markup for one line's text and nothing else.
 */

import { tokenize } from '../../domain/parse.js';
import { esc } from '../../domain/format.js';

function title(mark) {
  if (mark.kind === 'wrong') return 'copied ' + mark.got + ' — heard ' + mark.expected;
  if (mark.kind === 'extra') return 'copied ' + mark.got + ' — not sent';
  return 'missed ' + mark.expected;
}

function wordHtml(part, marks) {
  var wrong = null;
  var extra = null;
  marks.forEach(function (mark) {
    if (mark.kind === 'wrong') wrong = mark;
    if (mark.kind === 'extra') extra = mark;
  });
  if (wrong) {
    return '<s class="copy-wrong" title="' + esc(title(wrong)) + '">' + esc(part) + '</s>' +
      '<span class="copy-right" title="' + esc(title(wrong)) + '">' + esc(wrong.expected) + '</span>';
  }
  if (extra) {
    return '<s class="copy-extra" title="' + esc(title(extra)) + '">' + esc(part) + '</s>';
  }
  return esc(part);
}

function missingHtml(mark) {
  return '<span class="copy-missing" title="' + esc(title(mark)) + '">[' + esc(mark.expected) + ']</span>';
}

export function copyInkHtml(text, check) {
  var byAt = Object.create(null);
  ((check && check.marks) || []).forEach(function (mark) {
    if (!byAt[mark.at]) byAt[mark.at] = [];
    byAt[mark.at].push(mark);
  });
  function missed(index) {
    return (byAt[index] || []).filter(function (mark) {
      return mark.kind === 'missing';
    }).map(missingHtml).join(' ');
  }

  var chunks = String(text == null ? '' : text).split(/(\s+)/);
  var got = 0;
  var html = '';
  chunks.forEach(function (chunk) {
    if (!chunk) return;
    /* Punctuation-only chunks are not tokens, so they hold no mark. */
    if (!tokenize(chunk).length) {
      html += esc(chunk);
      return;
    }
    var before = missed(got);
    if (before) html += before + ' ';
    html += wordHtml(chunk, byAt[got] || []);
    got += 1;
  });
  var tail = missed(got);
  return tail ? html + ' ' + tail : html;
}

/* A heard line the operator never typed: every token is a miss. The line
 * keeps the text that was sent, so the record still says what came in. */
export function missedInkHtml(text) {
  return String(text == null ? '' : text).split(/(\s+)/).map(function (chunk) {
    if (!chunk) return '';
    if (!tokenize(chunk).length) return esc(chunk);
    return '<span class="copy-missing" title="' + esc('missed ' + chunk) + '">[' + esc(chunk) + ']</span>';
  }).join('');
}
