/* N7TD Logger — working-copy actions.
 *
 * Every write to `state.log` (the transcript, QSOs, sessions, settings and
 * diagnostics) lives here. A caller computes what a record should say; this
 * module is the only place that changes the stored records.
 *
 * Each action also appends a change record (app/changes.js) describing the
 * write, so a journal can replay the log without reading the store (W2.6).
 */

import { clone } from '../../domain/format.js';
import { clearJournal, recordChange } from '../changes.js';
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
  recordChange({ type: 'line.added', line: clone(line) });
  dispatch(function (state) { state.log.lines.push(line); });
}

export function addLines(lines) {
  recordChange({ type: 'lines.added', lines: clone(lines) });
  dispatch(function (state) {
    lines.forEach(function (line) { state.log.lines.push(line); });
  });
}

export function insertLine(index, line) {
  recordChange({ type: 'line.inserted', index: index, line: clone(line) });
  dispatch(function (state) { state.log.lines.splice(index, 0, line); });
}

export function removeLine(id) {
  recordChange({ type: 'line.removed', id: id });
  dispatch(function (state) {
    state.log.lines = state.log.lines.filter(function (line) { return line.id !== id; });
  });
}

export function removeLines(ids) {
  recordChange({ type: 'lines.removed', ids: clone(ids) });
  var drop = new Set(ids);
  dispatch(function (state) {
    state.log.lines = state.log.lines.filter(function (line) { return !drop.has(line.id); });
  });
}

export function updateLine(id, fields) {
  recordChange({ type: 'line.updated', id: id, fields: clone(fields) });
  dispatch(function (state) {
    var line = lineById(state, id);
    if (line) Object.assign(line, fields);
  });
}

export function setLineAudio(id, span) {
  recordChange({ type: 'line.audio', id: id, span: span ? clone(span) : null });
  dispatch(function (state) {
    var line = lineById(state, id);
    if (line) line.audio = span;
  });
}

export function clearLineFields(id, keys) {
  recordChange({ type: 'line.fields-cleared', id: id, keys: clone(keys) });
  dispatch(function (state) {
    var line = lineById(state, id);
    if (!line) return;
    keys.forEach(function (key) { delete line[key]; });
  });
}

/* Logging a QSO is one transition: the record and the lines it links become
 * true together or not at all. The opener is derived from that link, so there
 * is no second field to keep in step. */
export function commitQso(qso, lineIds) {
  recordChange({ type: 'qso.logged', qso: clone(qso), lineIds: clone(lineIds) });
  dispatch(function (state) {
    state.log.qsos.push(qso);
    var linked = new Set(lineIds);
    state.log.lines.forEach(function (line) {
      if (linked.has(line.id)) line.qsoId = qso.id;
    });
  });
}

export function updateQso(id, fields) {
  recordChange({ type: 'qso.edited', id: id, fields: clone(fields) });
  dispatch(function (state) {
    var qso = qsoById(state, id);
    if (qso) Object.assign(qso, fields);
  });
}

export function updateSession(id, fields) {
  recordChange({ type: 'session.updated', id: id, fields: clone(fields) });
  dispatch(function (state) {
    var session = sessionById(state, id);
    if (session) Object.assign(session, fields);
  });
}

export function updateSettings(fields) {
  recordChange({ type: 'settings.updated', fields: clone(fields) });
  dispatch(function (state) { Object.assign(state.log.settings, fields); });
}

export function updateMacro(activity, index, value) {
  recordChange({ type: 'macro.updated', activity: activity, index: index, value: value });
  dispatch(function (state) {
    if (!state.log.settings.macros[activity]) return;
    state.log.settings.macros[activity][index] = value;
  });
}

export function setActiveSessionId(id) {
  recordChange({ type: 'active-session.set', id: id });
  dispatch(function (state) { state.log.activeSessionId = id; });
}

export function addDiag(entry) {
  recordChange({ type: 'diag.added', entry: clone(entry) });
  dispatch(function (state) {
    state.log.diag.push(entry);
    if (state.log.diag.length > 400) state.log.diag = state.log.diag.slice(-400);
  });
}

export function clearDiag() {
  recordChange({ type: 'diag.cleared' });
  dispatch(function (state) { state.log.diag = []; });
}

export function setExport(sessionId, stamp) {
  recordChange({ type: 'export.recorded', sessionId: sessionId, stamp: stamp });
  dispatch(function (state) { state.log.exports[sessionId] = stamp; });
}

/* Boot replaces the whole working copy: a load, a migration or the legacy
 * import. Nothing else assigns state.log, and nothing before it is replayed. */
export function loadLog(log) {
  clearJournal();
  dispatch(function (state) { state.log = log; });
}
