/* N7TD Logger — transcript sidecar.
 * Pure: the session, its live QSOs and the lines as JSON. */

import { dateFromIso, sanitizeFilePart } from './adif.js';

export function buildTranscript(session, qsos, lines) {
  var liveQsos = (qsos || []).filter(function (q) { return !q.deletedAt; });
  var payload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    session: session,
    qsos: liveQsos,
    lines: lines || []
  };
  var firstRef = session.myRefs && session.myRefs[0] ? session.myRefs[0].ref : 'chase';
  return {
    name: 'n7td-' + dateFromIso(session.startedAt) + '-' + sanitizeFilePart(firstRef) + '.transcript.json',
    content: JSON.stringify(payload, null, 2)
  };
}
