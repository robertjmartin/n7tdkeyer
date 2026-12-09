/* N7TD Logger — ref lint.
 * Pure: every ref the log will export must parse, or it is reported. */

import { isValidRef } from '../parse.js';

export function lintRefs(session, qsos) {
  var out = [];
  (session.myRefs || []).forEach(function (r) {
    if (!isValidRef(r.ref, r.type)) out.push({ where: 'My ref', ref: r.ref, type: r.type });
  });
  (qsos || []).forEach(function (q) {
    if (q.deletedAt) return;
    (q.theirRefs || []).forEach(function (r) {
      if (!isValidRef(r.ref, r.type)) out.push({ where: q.call || 'Their ref', ref: r.ref, type: r.type });
    });
  });
  return out;
}
