/* N7TD Logger — QSO actions.
 *
 * Logging and deleting a QSO each own their transition and return effects.
 * Like the line actions, these import no renderer and are callable in Node.
 */

import { deriveQso } from '../../domain/parse.js';
import { clone, compactTime, nowIso, uid } from '../../domain/format.js';
import { resolveLines } from '../../domain/model.js';
import { recordChange } from '../changes.js';
import { focus, persist, render, toast } from '../effects.js';

function findLine(state, id) {
  for (var i = 0; i < state.log.lines.length; i++) {
    if (state.log.lines[i].id === id) return state.log.lines[i];
  }
  return null;
}

function activeSession(state) {
  if (!state.log.activeSessionId) return null;
  for (var i = 0; i < state.log.sessions.length; i++) {
    var session = state.log.sessions[i];
    if (session.id === state.log.activeSessionId && !session.deletedAt) return session;
  }
  return null;
}

function patchUi(state, fields) {
  state.ui = Object.freeze(Object.assign({}, state.ui, fields));
}

function noticeLine(state, session, text) {
  var now = nowIso();
  var line = {
    id: uid(),
    sessionId: session.id,
    qsoId: null,
    startedAt: now,
    endedAt: now,
    dir: 'notice',
    text: text,
    band: state.log.settings.band,
    freqKhz: state.log.settings.freqKhz
  };
  state.log.lines.push(line);
  return line;
}

export function logQso(state) {
  var session = activeSession(state);
  if (!session || !state.ui.openQso) return [];

  var opener = findLine(state, state.ui.openQso.openerId);
  if (!opener) {
    patchUi(state, { openQso: null });
    return [render('operate')];
  }

  var lines = sessionLines(state, session.id);
  var at = -1;
  lines.forEach(function (line, index) { if (line.id === opener.id) at = index; });
  if (at < 0) {
    patchUi(state, { openQso: null });
    return [render('operate')];
  }

  var after = lines.slice(at + 1);
  var d = deriveQso(opener, after, session);
  if (!d.call) {
    patchUi(state, { openQso: null });
    return [render('operate'), toast('No callsign found — the QSO was not logged.')];
  }

  var now = nowIso();
  var openedAt = opener.startedAt || now;
  var qso = {
    id: uid(),
    sessionId: session.id,
    call: d.call,
    rstSent: d.rstSent,
    rstRcvd: d.rstRcvd || '',
    dateUtc: openedAt.slice(0, 10),
    timeOnUtc: compactTime(openedAt),
    timeOffUtc: compactTime(now),
    freqKhz: opener.freqKhz != null ? opener.freqKhz : state.log.settings.freqKhz,
    band: opener.band || state.log.settings.band,
    mode: 'CW',
    theirRefs: d.theirRefs.map(function (ref) { return { type: ref.type, ref: ref.ref }; }),
    theirState: d.theirState,
    theirGrid: d.theirGrid,
    name: d.theirName || null,
    qth: d.theirQth || null,
    comment: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null
  };

  /* One span per take the QSO carried on in, in the order it met them: a
   * break inside a contact gives it two parts, never a hole. */
  var spans = [];
  var byTake = {};
  for (var k = at; k < lines.length; k++) {
    var item = lines[k];
    if (item.dir === 'notice' || !item.audio) continue;
    var span = byTake[item.audio.take];
    if (!span) {
      span = { take: item.audio.take, from: item.audio.from, to: item.audio.to };
      byTake[item.audio.take] = span;
      spans.push(span);
    } else {
      span.from = Math.min(span.from, item.audio.from);
      span.to = Math.max(span.to, item.audio.to);
    }
  }
  qso.audio = spans;
  state.log.qsos.push(qso);

  var lineIds = [];
  for (var j = at; j < lines.length; j++) {
    if (lines[j].dir === 'notice') continue;
    lines[j].qsoId = qso.id;
    lineIds.push(lines[j].id);
  }
  recordChange({ type: 'qso.logged', qso: clone(qso), lineIds: lineIds });
  patchUi(state, { openQso: null, exportAnyway: false });
  var notice = noticeLine(state, session, 'QSO logged · ' + qso.call);
  recordChange({ type: 'line.added', line: clone(notice) });

  return [render('operate'), focus('input'), toast('Logged ' + qso.call), persist()];
}

function sessionLines(state, sessionId) {
  return resolveLines(state.log.lines.filter(function (line) {
    return line.sessionId === sessionId;
  }));
}

export function deleteQso(state, id) {
  var qso = null;
  for (var i = 0; i < state.log.qsos.length; i++) {
    if (state.log.qsos[i].id === id) { qso = state.log.qsos[i]; break; }
  }
  if (!qso) return [];
  var now = nowIso();
  qso.deletedAt = now;
  qso.updatedAt = now;
  recordChange({ type: 'qso.deleted', id: id, now: now });
  return [render('log'), toast('QSO deleted — transcript lines stay.'), persist()];
}
