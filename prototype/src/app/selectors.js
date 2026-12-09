/* N7TD Logger — queries over the working copy.
 *
 * Every read the screens need lives here, so there is one definition of
 * "active session", "the lines of a session", "the open QSO" and "the opener
 * of a QSO". The lookups are served from app/session-index.js, which is
 * rebuilt once per store transition (W2.4).
 *
 * A line's QSO membership is `qsoId`; an opener is the first line of that
 * QSO, and the open QSO is identified only by its opener id. Nothing else is
 * stored, so the two descriptions of membership cannot drift (F6).
 */

import { extractCall, deriveQso } from '../domain/parse.js';
import { fmtStarted } from '../domain/format.js';
import { db, ui } from '../state.js';
import { getLogRevision } from './changes.js';
import { indexFor } from './session-index.js';

function index() { return indexFor(db, getLogRevision()); }

export function activeSession() {
  if (!db.activeSessionId) return null;
  return index().sessionsLive.get(db.activeSessionId) || null;
}

export function sessionById(id) {
  return index().sessionsLive.get(id) || null;
}

export function sessionLines(id) {
  return index().sessionLines.get(id) || [];
}

export function sessionQsos(id) {
  return index().sessionQsos.get(id) || [];
}

export function findLineById(id) {
  return index().lines.get(id) || null;
}

export function lineIndexOf(lines, line) {
  if (!line) return -1;
  var at = index().sessionLinePositions.get(line.id);
  if (at != null && lines[at] === line) return at;
  for (var i = 0; i < lines.length; i++) {
    if (lines[i].id === line.id) return i;
  }
  return -1;
}

export function liveQso(id) {
  var qso = index().qsos.get(id);
  return qso && !qso.deletedAt ? qso : null;
}

export function previousQsoFor(lines, index) {
  if (index <= 0) return null;
  var prev = lines[index - 1];
  return prev.qsoId ? liveQso(prev.qsoId) : null;
}

/* The open QSO is its opener plus the call the transcript gives it; the call
 * is never stored, so a corrected opener reads correctly without a write. */
export function openQso() {
  if (!ui.openQso || !ui.openQso.openerId) return null;
  var opener = findLineById(ui.openQso.openerId);
  if (!opener) return null;
  var session = activeSession();
  if (session && opener.sessionId !== session.id) return null;
  return {
    openerId: opener.id,
    call: extractCall(opener.text, session ? session.myCall : '') || ''
  };
}

export function openQsoId() {
  return ui.openQso && ui.openQso.openerId ? ui.openQso.openerId : null;
}

/* The opener of a logged QSO is its first line; an open QSO's opener is the
 * line that opened it. One rule, derived, for both. */
export function isOpener(line) {
  if (!line) return false;
  if (line.qsoId) return index().openerByQso.get(line.qsoId) === line.id;
  return openQsoId() === line.id;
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
