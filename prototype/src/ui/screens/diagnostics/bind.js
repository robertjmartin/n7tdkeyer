import { toggleKeyer } from '../../../composer.js';
import { handleDiagCommand } from '../../../diagnostics.js';
import { clearDiag } from '../../../app/actions/log.js';
import { repaint } from '../../../app/actions/ui.js';
import { save } from '../../../state.js';
import { $ } from '../../dom.js';

/* N7TD Logger — Diagnostics screen bindings.
 * The hand-command form, connect/disconnect and the monitor's Clear button. */

export function bindDiagnostics() {
  $('#diagForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var input = $('#diagInput');
    handleDiagCommand(input.value);
    input.value = '';
    input.focus();
  });
  $('#btnConnect').addEventListener('click', toggleKeyer);
  $('#btnDiagClear').addEventListener('click', function () {
    clearDiag();
    save();
    repaint('diagnostics');
  });
}
