/* N7TD Logger — focus policy.
 *
 * Focus is not a side effect of rendering: the keyboard model in AGENTS.md
 * says where it must land after each action, so the shell owns it here and an
 * effect names the target. Nothing in the app schedules focus with a timer.
 */

import { activeSession } from '../../app/selectors.js';
import { keyerMuteTyping } from '../../app/keyer-link.js';
import { ui } from '../../state.js';
import { $ } from '../dom.js';

/* The composer is only focusable when Operate is showing and no line is in
 * review; otherwise the action that would have focused it is a no-op. */
export function focusInput() {
  keyerMuteTyping();
  if (!activeSession() || ui.screen !== 'operate' || ui.selectedLineId) return false;
  var input = $('#input');
  if (!input) return false;
  input.focus({ preventScroll: true });
  return true;
}

/* Moving the selection puts the caret straight into the pane, at the end of
 * the line: ready to append, and the same position whichever arrow brought
 * you here. A read-only (TX) pane focuses its first action instead. */
export function focusLinePane() {
  keyerMuteTyping();
  var textarea = $('#lineText');
  if (textarea) {
    textarea.focus({ preventScroll: true });
    var caret = textarea.value.length;
    try { textarea.setSelectionRange(caret, caret); } catch (err) { /* ignore */ }
    return true;
  }
  var pane = $('#linePane');
  var button = pane ? pane.querySelector('[data-action]') : null;
  if (button) {
    button.focus({ preventScroll: true });
    return true;
  }
  return false;
}

/* Put the keyboard back on one control, by selector or element. Used where a
 * repaint replaced the control, so the caller must not hold a stale node. */
export function restoreControl(selector) {
  var el = typeof selector === 'string' ? $(selector) : selector;
  if (!el || typeof el.focus !== 'function') return false;
  el.focus({ preventScroll: true });
  return true;
}
