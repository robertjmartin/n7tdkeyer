/* N7TD Logger — TX ink component.
 * The transcript's TX text with its ink: a queued send is all grey, each
 * TXAPP inks its token, and a stopped send leaves the confirmed part dark
 * with the rest light red — that text was aborted before it was sent.
 *
 * It owns the markup for one line's text and nothing else; W4.3 replaces the
 * string with built nodes. */

import { keyerTokens } from '../../domain/keyer-text.js';
import { esc } from '../../domain/format.js';

export function txInkHtml(line) {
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
