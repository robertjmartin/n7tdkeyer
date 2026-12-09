/* N7TD Logger — queries over the working copy.
 *
 * Every read the screens need lives here, so there is one definition of
 * "active session", "the lines of a session" and "the open QSO's derive"
 * instead of one per screen. */

import { deriveQso } from '../domain/parse.js';
import { fmtStarted } from '../domain/format.js';
import { resolveLines } from '../domain/model.js';
import { db, ui } from '../state.js';

export function activeSession() {
  if (!db.activeSessionId) return null;
  return sessionById(db.activeSessionId);
}

export function sessionById(id) {
  for (var i = 0; i < db.sessions.length; i++) {
    if (db.sessions[i].id === id && !db.sessions[i].deletedAt) return db.sessions[i];
  }
  return null;
}

export function sessionLines(id) {
  return resolveLines(db.lines.filter(function (l) { return l.sessionId === id; }));
}

export function sessionQsos(id) {
  return db.qsos.filter(function (q) { return q.sessionId === id && !q.deletedAt; });
}

export function findLineById(id) {
  for (var i = 0; i < db.lines.length; i++) {
    if (db.lines[i].id === id) return db.lines[i];
  }
  return null;
}

export function lineIndexOf(lines, line) {
  for (var i = 0; i < lines.length; i++) {
    if (lines[i].id === line.id) return i;
  }
  return -1;
}

export function liveQso(id) {
  for (var i = 0; i < db.qsos.length; i++) {
    if (db.qsos[i].id === id && !db.qsos[i].deletedAt) return db.qsos[i];
  }
  return null;
}

export function previousQsoFor(lines, index) {
  if (index <= 0) return null;
  var prev = lines[index - 1];
  return prev.qsoId ? liveQso(prev.qsoId) : null;
}

/* What the open QSO looks like if it were logged now. The opener may have been
 * corrected since it opened, so it is found by id. */
export function openDerived() {
  var session = activeSession();
  if (!session || !ui.openQso) return null;
  var opener = findLineById(ui.openQso.openerId);
  if (!opener) return null;
  var lines = sessionLines(session.id);
  var at = lineIndexOf(lines, opener);
  if (at < 0) return null;
  return deriveQso(opener, lines.slice(at + 1), session);
}

export function sessionTitle(session) {
  if (session.myRefs && session.myRefs.length) {
    return session.myRefs.map(function (r) { return r.ref; }).join(' · ');
  }
  return 'Chase session';
}

export function exportLabel(id) {
  var at = db.exports[id];
  return at ? 'Exported ' + fmtStarted(at) : 'No export yet';
}
