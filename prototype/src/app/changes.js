/* N7TD Logger — change records.
 *
 * Every write action appends one record describing what it changed, in the
 * order it changed it. Persistence still snapshots the log (W1.4), so this is
 * not how the file is written: it is the seam undo, import and the sync drafts
 * need, and it is small enough to replay in memory.
 *
 * A record carries the data, not a diff against a live object, so a replay is
 * independent of the state that produced it.
 */

import { clone } from '../domain/format.js';

var LIMIT = 4000;
var entries = [];
var logRevision = 0;

/* The log's revision, not the store's: a view-only transition (selection,
 * follow, a screen change) must not invalidate the line index. */
export function getLogRevision() { return logRevision; }

export function recordChange(change) {
  entries.push(change);
  if (entries.length > LIMIT) entries.splice(0, entries.length - LIMIT);
  logRevision += 1;
  return change;
}

export function journal() { return entries.slice(); }

export function clearJournal() {
  entries = [];
  logRevision += 1;
}

function findLine(log, id) {
  for (var i = 0; i < log.lines.length; i++) {
    if (log.lines[i].id === id) return log.lines[i];
  }
  return null;
}

function findQso(log, id) {
  for (var i = 0; i < log.qsos.length; i++) {
    if (log.qsos[i].id === id) return log.qsos[i];
  }
  return null;
}

function findSession(log, id) {
  for (var i = 0; i < log.sessions.length; i++) {
    if (log.sessions[i].id === id) return log.sessions[i];
  }
  return null;
}

/* Apply one record to a log in place. `replay` is the only caller that should
 * hand this a copy; actions hold the record, never a reference to the log. */
export function applyChange(log, change) {
  var line;
  var qso;
  var session;
  switch (change.type) {
  case 'line.added':
  case 'line.revised':
    log.lines.push(clone(change.line));
    return log;
  case 'lines.added':
    change.lines.forEach(function (item) { log.lines.push(clone(item)); });
    return log;
  case 'line.inserted':
    log.lines.splice(change.index, 0, clone(change.line));
    return log;
  case 'line.removed':
    log.lines = log.lines.filter(function (item) { return item.id !== change.id; });
    return log;
  case 'lines.removed':
    var drop = new Set(change.ids);
    log.lines = log.lines.filter(function (item) { return !drop.has(item.id); });
    return log;
  case 'line.updated':
    line = findLine(log, change.id);
    if (line) Object.assign(line, clone(change.fields));
    return log;
  case 'line.audio':
    line = findLine(log, change.id);
    if (line) line.audio = change.span ? clone(change.span) : undefined;
    return log;
  case 'line.fields-cleared':
    line = findLine(log, change.id);
    if (!line) return log;
    change.keys.forEach(function (key) { delete line[key]; });
    return log;
  case 'qso.logged':
    log.qsos.push(clone(change.qso));
    var linked = new Set(change.lineIds);
    log.lines.forEach(function (item) {
      if (linked.has(item.id)) item.qsoId = change.qso.id;
    });
    return log;
  case 'qso.edited':
    qso = findQso(log, change.id);
    if (qso) Object.assign(qso, clone(change.fields));
    return log;
  case 'qso.deleted':
    qso = findQso(log, change.id);
    if (qso) {
      qso.deletedAt = change.now;
      qso.updatedAt = change.now;
    }
    return log;
  case 'session.started':
    log.sessions.push(clone(change.record));
    log.settings.myCall = change.myCall;
    log.activeSessionId = change.record.id;
    return log;
  case 'session.entered':
    log.activeSessionId = change.id;
    return log;
  case 'session.updated':
    session = findSession(log, change.id);
    if (session) Object.assign(session, clone(change.fields));
    return log;
  case 'session.deleted':
    session = findSession(log, change.id);
    if (session) {
      session.deletedAt = change.now;
      session.updatedAt = change.now;
    }
    log.qsos.forEach(function (item) {
      if (item.sessionId === change.id && !item.deletedAt) {
        item.deletedAt = change.now;
        item.updatedAt = change.now;
      }
    });
    if (log.activeSessionId === change.id) log.activeSessionId = null;
    return log;
  case 'settings.updated':
    Object.assign(log.settings, clone(change.fields));
    return log;
  case 'macro.updated':
    if (!log.settings.macros[change.activity]) return log;
    log.settings.macros[change.activity][change.index] = change.value;
    return log;
  case 'active-session.set':
    log.activeSessionId = change.id;
    return log;
  case 'diag.added':
    log.diag.push(clone(change.entry));
    if (log.diag.length > 400) log.diag = log.diag.slice(-400);
    return log;
  case 'diag.cleared':
    log.diag = [];
    return log;
  case 'export.recorded':
    log.exports[change.sessionId] = change.stamp;
    return log;
  }
  return log;
}

export function replay(log, changes) {
  var out = clone(log);
  (changes || []).forEach(function (change) { applyChange(out, change); });
  return out;
}
