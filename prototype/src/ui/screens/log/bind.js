import { activeSession, liveQso } from '../../../app/selectors.js';
import { audioPlayQso } from '../../../audio.js';
import { deleteQso, exportActiveAdif, renderLogTable, saveQsoEdit } from '../../../log.js';
import { exportSession } from '../../../sessions.js';
import { setEditQso, setExportAnyway } from '../../../app/actions/ui.js';
import { ui } from '../../../state.js';
import { $ } from '../../dom.js';

/* N7TD Logger — Log screen bindings.
 * Search, the QSO table's edit/delete/play buttons, the edit form and export. */

export function bindLog() {
  $('#logSearch').addEventListener('input', function () {
    renderLogTable();
  });
  $('#btnExportAdif').addEventListener('click', exportActiveAdif);
  $('#btnExportJson').addEventListener('click', function () {
    var session = activeSession();
    if (session) exportSession(session.id, { adif: false, json: true });
  });
  $('#btnExportAudio').addEventListener('click', function () {
    var session = activeSession();
    if (session) exportSession(session.id, { adif: false, json: false, audio: true });
  });
  $('#screen-log').addEventListener('click', function (ev) {
    var button = ev.target.closest('[data-action]');
    if (!button) return;
    var action = button.dataset.action;
    if (action === 'export-anyway') {
      setExportAnyway(true);
      exportActiveAdif();
    }
    if (action === 'edit-qso') {
      setEditQso(button.dataset.id);
      renderLogTable();
      setTimeout(function () {
        var input = $('.edit-form input[name="call"]');
        if (input) input.focus();
      }, 0);
    }
    if (action === 'cancel-edit') {
      setEditQso(null);
      renderLogTable();
    }
    if (action === 'delete-qso') deleteQso(button.dataset.id);
    if (action === 'play-qso') {
      var qso = liveQso(button.dataset.id);
      if (qso) audioPlayQso(qso);
    }
  });
  $('#screen-log').addEventListener('submit', function (ev) {
    var form = ev.target.closest('form[data-edit-id]');
    if (!form) return;
    ev.preventDefault();
    saveQsoEdit(form);
  });
  $('#screen-log').addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && ev.target.closest('form[data-edit-id]')) {
      ev.preventDefault();
      setEditQso(null);
      renderLogTable();
    }
  });
}
