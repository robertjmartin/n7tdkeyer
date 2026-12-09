/* N7TD Logger — working-copy actions.
 *
 * Every write to `state.log` (the transcript, QSOs, sessions, settings and
 * diagnostics) lives here. A caller computes what a record should say; this
 * module is the only place that changes the stored records.
 */

import { dispatch } from '../store.js';

function lineById(state, id) {
  for (var i = 0; i < state.log.lines.length; i++) {
    if (state.log.lines[i].id === id) return state.log.lines[i];
  }
  return null;
}

function qsoById(state, id) {
  for (var i = 0; i < state.log.qsos.length; i++) {
    if (state.log.qsos[i].id === id) return state.log.qsos[i];
  }
  return null;
}

function sessionById(state, id) {
  for (var i = 0; i < state.log.sessions.length; i++) {
    if (state.log.sessions[i].id === id) return state.log.sessions[i];
  }
  return null;
}

export function addLine(line) {
  dispatch(function (state) { state.log.lines.push(line); });
}

export function addLines(lines) {
  dispatch(function (state) {
    lines.forEach(function (line) { state.log.lines.push(line); });
  });
}

export function insertLine(index, line) {
  dispatch(function (state) { state.log.lines.splice(index, 0, line); });
}

export function removeLine(id) {
  dispatch(function (state) {
    state.log.lines = state.log.lines.filter(function (line) { return line.id !== id; });
  });
}

export function removeLines(ids) {
  var drop = new Set(ids);
  dispatch(function (state) {
    state.log.lines = state.log.lines.filter(function (line) { return !drop.has(line.id); });
  });
}

export function updateLine(id, fields) {
  dispatch(function (state) {
    var line = lineById(state, id);
    if (line) Object.assign(line, fields);
  });
}

export function setLineAudio(id, span) {
  dispatch(function (state) {
    var line = lineById(state, id);
    if (line) line.audio = span;
  });
}

export function clearLineFields(id, keys) {
  dispatch(function (state) {
    var line = lineById(state, id);
    if (!line) return;
    keys.forEach(function (key) { delete line[key]; });
  });
}

/* Logging a QSO is one transition: the record, the lines it links and the
 * opener flag all become true together or not at all. */
export function commitQso(qso, lineIds, openerId) {
  dispatch(function (state) {
    state.log.qsos.push(qso);
    var linked = new Set(lineIds);
    state.log.lines.forEach(function (line) {
      if (linked.has(line.id)) line.qsoId = qso.id;
    });
    var opener = lineById(state, openerId);
    if (opener) opener.opener = true;
  });
}

export function updateQso(id, fields) {
  dispatch(function (state) {
    var qso = qsoById(state, id);
    if (qso) Object.assign(qso, fields);
  });
}

export function updateSession(id, fields) {
  dispatch(function (state) {
    var session = sessionById(state, id);
    if (session) Object.assign(session, fields);
  });
}

export function updateSettings(fields) {
  dispatch(function (state) { Object.assign(state.log.settings, fields); });
}

export function updateMacro(activity, index, value) {
  dispatch(function (state) {
    if (!state.log.settings.macros[activity]) return;
    state.log.settings.macros[activity][index] = value;
  });
}

export function setActiveSessionId(id) {
  dispatch(function (state) { state.log.activeSessionId = id; });
}

export function addDiag(entry) {
  dispatch(function (state) {
    state.log.diag.push(entry);
    if (state.log.diag.length > 400) state.log.diag = state.log.diag.slice(-400);
  });
}

export function clearDiag() {
  dispatch(function (state) { state.log.diag = []; });
}

export function setExport(sessionId, stamp) {
  dispatch(function (state) { state.log.exports[sessionId] = stamp; });
}

/* Boot replaces the whole working copy: a load, a migration or the legacy
 * import. Nothing else assigns state.log. */
export function loadLog(log) {
  dispatch(function (state) { state.log = log; });
}
