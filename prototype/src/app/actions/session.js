/* N7TD Logger — session-change actions.
 *
 * Starting a session and entering a past one reset the same eight things: the
 * active session id and the seven view fields that belonged to the last one.
 * That reset lives here once, so the two entry points cannot drift.
 */

import { clone } from '../../domain/format.js';
import { recordChange } from '../changes.js';
import { dispatch } from '../store.js';

const VIEW_RESET = {
  openQso: null,
  editQsoId: null,
  exportAnyway: false,
  rxStartedAt: null,
  rxAudioFrom: null,
  cursorLineId: null,
  correctingId: null
};

function resetView(state) {
  state.ui = Object.assign({}, state.ui, VIEW_RESET);
}

export function startSession(record, myCall) {
  recordChange({ type: 'session.started', record: clone(record), myCall: myCall });
  dispatch(function (state) {
    state.log.sessions.push(record);
    state.log.settings.myCall = myCall;
    state.log.activeSessionId = record.id;
    resetView(state);
  });
}

export function enterSession(id) {
  recordChange({ type: 'session.entered', id: id });
  dispatch(function (state) {
    state.log.activeSessionId = id;
    resetView(state);
  });
}

export function deleteSessionRecord(id, now) {
  recordChange({ type: 'session.deleted', id: id, now: now });
  dispatch(function (state) {
    var session = null;
    for (var i = 0; i < state.log.sessions.length; i++) {
      if (state.log.sessions[i].id === id) { session = state.log.sessions[i]; break; }
    }
    if (session) {
      session.deletedAt = now;
      session.updatedAt = now;
    }
    state.log.qsos.forEach(function (qso) {
      if (qso.sessionId === id && !qso.deletedAt) {
        qso.deletedAt = now;
        qso.updatedAt = now;
      }
    });
    if (state.log.activeSessionId === id) state.log.activeSessionId = null;
    state.ui = Object.assign({}, state.ui, { deleteArm: null });
  });
}
