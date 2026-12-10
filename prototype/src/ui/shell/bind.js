import { go } from '../../app.js';
import { togglePaddleMute } from '../../app/keyer-link.js';
import { $ } from '../dom.js';
import { bindKeyboard } from './keyboard.js';
import { bindOperate } from '../screens/operate/bind.js';
import { bindSessions } from '../screens/sessions/bind.js';
import { bindLog } from '../screens/log/bind.js';
import { bindSettingsControls } from '../screens/settings/bind.js';
import { bindDiagnostics } from '../screens/diagnostics/bind.js';
import { bindPractice } from '../screens/practice/bind.js';

/* N7TD Logger — the one place event binding starts.
 * Shell chrome (tabs, jump links, paddle mute) plus the key map and each
 * screen's own bindings, in a fixed order. */

export function bindGlobalEvents() {
  $('#tabs').addEventListener('click', function (ev) {
    var tab = ev.target.closest('.tab');
    if (tab) go(tab.dataset.screen);
  });

  $('#btnPaddleMute').addEventListener('click', function () { togglePaddleMute(); });

  document.addEventListener('click', function (ev) {
    var goto = ev.target.closest('[data-go]');
    if (goto) go(goto.dataset.go);
  });

  bindKeyboard();
  bindOperate();
  bindSessions();
  bindLog();
  bindSettingsControls();
  bindDiagnostics();
  bindPractice();
}
