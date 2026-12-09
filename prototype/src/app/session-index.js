/* N7TD Logger — the per-revision index.
 *
 * A session is read many times per keystroke: the transcript, the line pane,
 * the QSO bar and the audio review all ask for the same lines. Building the
 * lookups once per store transition keeps `sessionLines`, `findLineById` and
 * the open-QSO checks O(1) instead of a scan each.
 *
 * The cache is keyed by the store's revision, so a transition invalidates it
 * wholesale and no caller has to remember to bust it.
 */

import { resolveLines } from '../domain/model.js';

var cache = {
  revision: -1,
  log: null,
  sessions: new Map(),
  sessionsLive: new Map(),
  lines: new Map(),
  linePositions: new Map(),
  sessionLines: new Map(),
  sessionLinePositions: new Map(),
  openerByQso: new Map(),
  qsos: new Map(),
  sessionQsos: new Map()
};

var builds = 0;

function grouped(log, key) {
  var out = new Map();
  log[key].forEach(function (item) {
    var bucket = out.get(item.sessionId);
    if (!bucket) {
      bucket = [];
      out.set(item.sessionId, bucket);
    }
    bucket.push(item);
  });
  return out;
}

export function indexFor(log, revision) {
  if (cache.log === log && cache.revision === revision) return cache;
  builds += 1;

  cache = {
    revision: revision,
    log: log,
    sessions: new Map(),
    sessionsLive: new Map(),
    lines: new Map(),
    linePositions: new Map(),
    sessionLines: new Map(),
    sessionLinePositions: new Map(),
    openerByQso: new Map(),
    qsos: new Map(),
    sessionQsos: new Map()
  };

  log.sessions.forEach(function (session, position) {
    if (!cache.sessions.has(session.id)) cache.sessions.set(session.id, session);
    if (!session.deletedAt && !cache.sessionsLive.has(session.id)) {
      cache.sessionsLive.set(session.id, session);
    }
  });

  log.lines.forEach(function (line, position) {
    if (!cache.lines.has(line.id)) cache.lines.set(line.id, line);
    if (!cache.linePositions.has(line.id)) cache.linePositions.set(line.id, position);
  });

  var bySession = grouped(log, 'lines');
  bySession.forEach(function (raw, sessionId) {
    var resolved = resolveLines(raw);
    cache.sessionLines.set(sessionId, resolved);
    resolved.forEach(function (line, position) {
      cache.sessionLinePositions.set(line.id, position);
      if (line.qsoId && !cache.openerByQso.has(line.qsoId)) {
        cache.openerByQso.set(line.qsoId, line.id);
      }
    });
  });

  var qsosBySession = grouped(log, 'qsos');
  qsosBySession.forEach(function (list, sessionId) {
    cache.sessionQsos.set(sessionId, list.filter(function (qso) { return !qso.deletedAt; }));
    list.forEach(function (qso) {
      if (!cache.qsos.has(qso.id)) cache.qsos.set(qso.id, qso);
    });
  });

  return cache;
}

/* Number of index builds since the process started. Tests use it to prove a
 * lookup is served from the index instead of rebuilding it. */
export function indexBuilds() { return builds; }

export function resetIndexBuilds() { builds = 0; }
