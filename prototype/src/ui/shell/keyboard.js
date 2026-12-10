import { activeSession } from '../../app/selectors.js';
import { go } from '../../app.js';
import { audioReviewMove } from '../../audio.js';
import { togglePaddleMute } from '../../app/keyer-link.js';
import { clearLineSelection, stepSelection } from '../../linepane.js';
import { resetPill, updatePill } from '../../operate.js';
import { ui } from '../../state.js';

/* N7TD Logger — the global key map.
 * Alt+1…5 and the keys that belong to no single screen. A screen's own
 * bindings live in ui/screens/<screen>/bind.js; this file only holds the
 * document-wide map (see AGENTS.md for the model). */

export const SCREEN_BY_CODE = {
  Digit1: 'operate',
  Digit2: 'sessions',
  Digit3: 'log',
  Digit4: 'settings',
  Digit5: 'diagnostics',
  Digit6: 'practice'
};

export function bindKeyboard() {
  document.addEventListener('keydown', function (ev) {
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.code === 'KeyM') {
      ev.preventDefault();
      togglePaddleMute();
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !ui.selectedLineId &&
        (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
      ev.preventDefault();
      audioReviewMove(ev.key === 'ArrowUp' ? -1 : 1);
      return;
    }
    if (ui.screen === 'operate' && activeSession()) {
      if (ev.key === 'Escape' && ui.selectedLineId) {
        ev.preventDefault();
        clearLineSelection();
        return;
      }
      if ((ev.key === 'ArrowUp' || ev.key === 'ArrowDown') &&
          !ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) {
        var tag = (ev.target && ev.target.tagName ? ev.target.tagName : '').toLowerCase();
        if (tag !== 'textarea' && tag !== 'select') {
          ev.preventDefault();
          stepSelection(ev.key === 'ArrowUp' ? -1 : 1);
          return;
        }
      }
    }
    if (ev.altKey && !ev.ctrlKey && !ev.metaKey) {
      if (SCREEN_BY_CODE[ev.code]) {
        ev.preventDefault();
        go(SCREEN_BY_CODE[ev.code]);
        return;
      }
    }
    if (ev.key === 'Shift' || ev.key === 'Control' || ev.key === 'Meta') updatePill(ev);
  });

  document.addEventListener('keyup', function (ev) {
    if (ev.key === 'Shift' || ev.key === 'Control' || ev.key === 'Meta') updatePill(ev);
  });

  window.addEventListener('blur', resetPill);
}
