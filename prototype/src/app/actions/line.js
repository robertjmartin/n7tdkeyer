/* N7TD Logger — transcript-line actions.
 *
 * A commit, a delete and a correction each own their whole transition and
 * return the effects the shell must run afterwards. They import no renderer
 * and read only the state they are given, so they run in Node against a fake
 * store as well as in the browser.
 *
 * Every write also appends a change record (app/changes.js) for the journal.
 */

import { deriveQso } from '../../domain/parse.js';
import { clone, nowIso, uid } from '../../domain/format.js';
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

function sessionLines(state, sessionId) {
  return resolveLines(state.log.lines.filter(function (line) {
    return line.sessionId === sessionId;
  }));
}

function patchUi(state, fields) {
  state.ui = Object.freeze(Object.assign({}, state.ui, fields));
}

export function commitLine(state, line) {
  state.log.lines.push(line);
  recordChange({ type: 'line.added', line: clone(line) });
  patchUi(state, { rxStartedAt: null, rxAudioFrom: null });
  return [render('transcript', 'qsoBar'), persist()];
}

export function deleteLine(state, id) {
  if (!findLine(state, id)) return [];
  var fields = {
    selectedLineId: null,
    paneLineId: null,
    paneStarted: null,
    correctingId: null
  };
  if (state.ui.openQso && state.ui.openQso.openerId === id) fields.openQso = null;
  patchUi(state, fields);
  state.log.lines = state.log.lines.filter(function (line) { return line.id !== id; });
  recordChange({ type: 'line.removed', id: id });
  return [render('operate'), focus('input'), toast('Line deleted.'), persist()];
}

/* The Log's ordinary edit path, reached from a correction: the QSO is
 * re-derived from its own lines, so the record changes as a record. */
function rederiveQso(state, qsoId) {
  var session = activeSession(state);
  if (!session) return;
  var qso = null;
  for (var i = 0; i < state.log.qsos.length; i++) {
    if (state.log.qsos[i].id === qsoId && !state.log.qsos[i].deletedAt) {
      qso = state.log.qsos[i];
      break;
    }
  }
  if (!qso) return;
  var lines = sessionLines(state, session.id);
  var start = -1;
  var end = -1;
  for (var j = 0; j < lines.length; j++) {
    if (lines[j].qsoId !== qsoId) continue;
    if (start === -1) start = j;
    end = j;
  }
  if (start < 0) return;
  var derived = deriveQso(lines[start], lines.slice(start + 1, end + 1), session);
  var fields = {
    rstSent: derived.rstSent,
    theirState: derived.theirState,
    theirGrid: derived.theirGrid,
    name: derived.theirName || null,
    qth: derived.theirQth || null,
    theirRefs: derived.theirRefs.map(function (ref) {
      return { type: ref.type, ref: ref.ref };
    }),
    updatedAt: nowIso()
  };
  if (derived.call) fields.call = derived.call;
  if (derived.rstRcvd) fields.rstRcvd = derived.rstRcvd;
  Object.assign(qso, fields);
  recordChange({ type: 'qso.edited', id: qsoId, fields: clone(fields) });
}

/* An RX correction is appended, never written over the line it corrects: it
 * keeps that line's span, so the audio that was heard is still the audio the
 * correction points at. */
export function correctLine(state, input) {
  var line = findLine(state, input.lineId);
  if (!line || line.dir !== 'rx') return [];
  var value = String(input.text || '').replace(/[\r\n]+/g, ' ').trim().toUpperCase();
  if (!value) return [toast('A line needs some text.')];

  if (value === String(line.text || '').toUpperCase()) {
    patchUi(state, { correctingId: null });
    return [render('linePane'), focus('linePane')];
  }

  var correction = {
    id: uid(),
    sessionId: line.sessionId,
    qsoId: line.qsoId || null,
    startedAt: line.startedAt,
    endedAt: line.endedAt,
    dir: 'rx',
    src: line.src || 'typed',
    text: value,
    band: line.band,
    freqKhz: line.freqKhz,
    createdAt: nowIso(),
    revises: line.id
  };
  if (line.audio) {
    correction.audio = { take: line.audio.take, from: line.audio.from, to: line.audio.to };
  }
  state.log.lines.push(correction);
  recordChange({ type: 'line.revised', line: clone(correction) });
  /* The correction is what the transcript now shows, so the selection moves
   * to it; the superseded record stays in the log, untouched. */
  patchUi(state, { selectedLineId: correction.id, correctingId: null });
  if (input.applyToQso && correction.qsoId) rederiveQso(state, correction.qsoId);

  return [
    render('transcript'),
    render('linePane'),
    focus('linePane'),
    toast(input.applyToQso && correction.qsoId ? 'Correction saved to the QSO.' : 'Correction saved.'),
    persist()
  ];
}
