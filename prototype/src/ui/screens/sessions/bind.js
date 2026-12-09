import { activeSession, sessionById } from '../../../app/selectors.js';
import { go } from '../../../app.js';
import { armDeleteSession, enterSession, exportSession, renderExportNudge, startSession, updateRefHint } from '../../../sessions.js';
import { updateSession } from '../../../app/actions/log.js';
import { nowIso } from '../../../domain/format.js';
import { save } from '../../../state.js';
import { $ } from '../../dom.js';

/* N7TD Logger — Sessions screen bindings.
 * The new-session form, the session list and its notes field. */

export function bindSessions() {
  $('#newSessionForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    startSession();
  });
  $('#newActivities').addEventListener('change', function () {
    updateRefHint();
    renderExportNudge();
  });
  $('#screen-sessions').addEventListener('click', function (ev) {
    var button = ev.target.closest('[data-action]');
    if (!button) return;
    var action = button.dataset.action;
    if (action === 'operate') go('operate');
    if (action === 'export-active' || action === 'export-session') {
      var id = action === 'export-active' ? (activeSession() || {}).id : button.dataset.id;
      if (id) exportSession(id);
    }
    if (action === 'enter-session') enterSession(button.dataset.id);
    if (action === 'delete-session') armDeleteSession(button.dataset.id);
  });
  $('#screen-sessions').addEventListener('input', function (ev) {
    var notes = ev.target.closest('[data-session-notes]');
    if (!notes) return;
    var session = sessionById(notes.dataset.sessionNotes);
    if (!session) return;
    updateSession(session.id, { notes: notes.value || null, updatedAt: nowIso() });
    save();
  });
}
