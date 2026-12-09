/* Recorded scenarios for the domain golden masters.
 *
 * Shapes mirror what the prototype writes today: a session, transcript lines
 * in commit order, and the QSO object logQso() would produce from them. Every
 * timestamp is fixed, so output is byte-comparable.
 */

'use strict';

function at(h, m, s) {
  return new Date(Date.UTC(2026, 11, 9, h, m, s)).toISOString();
}

function line(id, sessionId, dir, text, atIso, extra) {
  return Object.assign({
    id: id,
    sessionId: sessionId,
    qsoId: null,
    startedAt: atIso,
    endedAt: atIso,
    dir: dir,
    src: 'typed',
    text: text,
    band: '20m',
    freqKhz: 14063
  }, extra || {});
}

/* ---- POTA chase: report, state and grid discovered from the transcript ---- */

const sessionPota = {
  id: 'ses-pota',
  activities: ['POTA'],
  myCall: 'N7TD',
  myRefs: [{ type: 'POTA', ref: 'K-1234' }],
  startedAt: at(14, 0, 0),
  notes: null,
  createdAt: at(14, 0, 0),
  updatedAt: at(14, 0, 0),
  deletedAt: null
};

const potaLines = [
  line('l-1', 'ses-pota', 'rx', 'CQ CQ POTA DE KN7ABC KN7ABC K', at(14, 0, 10)),
  line('l-2', 'ses-pota', 'tx', 'KN7ABC 599 599 BK', at(14, 0, 30)),
  line('l-3', 'ses-pota', 'rx', 'KN7ABC 579 579 AZ DM42', at(14, 0, 45)),
  line('l-4', 'ses-pota', 'rx', 'KN7ABC BK', at(14, 1, 0)),
  line('l-5', 'ses-pota', 'tx', 'TU 73 DE N7TD QRZ', at(14, 1, 5))
];

const qsoPota = {
  id: 'qso-1',
  sessionId: 'ses-pota',
  call: 'KN7ABC',
  rstSent: '599',
  rstRcvd: '579',
  dateUtc: '2026-12-09',
  timeOnUtc: '140010',
  timeOffUtc: '140105',
  freqKhz: 14063,
  band: '20m',
  mode: 'CW',
  theirRefs: [],
  theirState: 'AZ',
  theirGrid: 'DM42',
  name: null,
  qth: null,
  comment: null,
  createdAt: at(14, 1, 5),
  updatedAt: at(14, 1, 5),
  deletedAt: null,
  audio: []
};

/* ---- Multi-ref QSO and UTF-8 operator text ----
 * Two park refs produce two ADIF records; the SOTA ref rides along on both.
 * The comment is non-ASCII, so the ADIF length must be bytes, not characters.
 */

const sessionMulti = {
  id: 'ses-multi',
  activities: ['POTA'],
  myCall: 'N7TD',
  myRefs: [{ type: 'POTA', ref: 'K-1234' }],
  startedAt: at(15, 0, 0),
  notes: 'Two parks in one contact',
  createdAt: at(15, 0, 0),
  updatedAt: at(15, 0, 0),
  deletedAt: null
};

const qsoMultiRef = {
  id: 'qso-2',
  sessionId: 'ses-multi',
  call: 'W7ABC',
  rstSent: '599',
  rstRcvd: '559',
  dateUtc: '2026-12-09',
  timeOnUtc: '150500',
  timeOffUtc: '151200',
  freqKhz: 7032.5,
  band: '40m',
  mode: 'CW',
  theirRefs: [
    { type: 'POTA', ref: 'K-5678' },
    { type: 'POTA', ref: 'K-9012' },
    { type: 'SOTA', ref: 'W7A/PE-001' }
  ],
  theirState: 'CO',
  theirGrid: 'DM79',
  name: 'Jörg',
  qth: 'Boulder',
  comment: 'Jörg — 73 ⚡',
  createdAt: at(15, 12, 0),
  updatedAt: at(15, 12, 0),
  deletedAt: null,
  audio: []
};

/* A deleted QSO must never reach an export. */
const qsoDeleted = {
  id: 'qso-3',
  sessionId: 'ses-multi',
  call: 'DELETE0',
  rstSent: '599',
  rstRcvd: '',
  dateUtc: '2026-12-09',
  timeOnUtc: '160000',
  timeOffUtc: '160100',
  freqKhz: 14063,
  band: '20m',
  mode: 'CW',
  theirRefs: [],
  theirState: null,
  theirGrid: null,
  name: null,
  qth: null,
  comment: null,
  createdAt: at(16, 1, 0),
  updatedAt: at(16, 2, 0),
  deletedAt: at(16, 2, 0),
  audio: []
};

/* ---- A send the operator stopped ----
 * The TX line keeps the queued text, the part the Keyer confirmed and the
 * aborted flag; the notice records the unkeyed remainder.
 */

const stoppedSendLines = [
  line('s-1', 'ses-pota', 'rx', 'CQ TEST DE N7TD', at(16, 30, 0)),
  line('s-2', 'ses-pota', 'tx', 'CQ TEST CQ TEST DE N7TD N7TD', at(16, 30, 10), {
    src: 'macro',
    queued: 'CQ TEST CQ TEST DE N7TD N7TD',
    text: 'CQ TEST',
    aborted: true
  }),
  line('s-3', 'ses-pota', 'notice', 'Send stopped · 18 of 27 characters unkeyed', at(16, 30, 20))
];

/* ---- Correction chain ----
 * A correction is a new record that revises an older one; the newest record
 * in the chain (compared by createdAt, then id) is what a reader sees.
 */

const revisionLines = [
  line('r-1', 'ses-pota', 'rx', 'FIRST HEARD', at(17, 0, 0), { createdAt: at(17, 0, 1) }),
  line('r-2', 'ses-pota', 'rx', 'SECOND HEARD', at(17, 0, 0), {
    createdAt: at(17, 0, 2),
    revises: 'r-1'
  }),
  line('r-3', 'ses-pota', 'rx', 'THIRD HEARD', at(17, 0, 0), {
    createdAt: at(17, 0, 3),
    revises: 'r-2'
  }),
  line('r-4', 'ses-pota', 'nt', 'NOTE', at(17, 0, 4), { createdAt: at(17, 0, 4) })
];

/* Same stamp, different id: the tie-break must stay deterministic. */
const revisionTieLines = [
  line('t-aaa', 'ses-pota', 'rx', 'ALPHA', at(17, 5, 0), { createdAt: at(17, 5, 1) }),
  line('t-zzz', 'ses-pota', 'rx', 'OMEGA', at(17, 5, 0), {
    createdAt: at(17, 5, 1),
    revises: 't-aaa'
  })
];

/* ---- A stored record from an older build, for normalizeDb() ---- */

const legacyRaw = {
  version: 1,
  sessions: [{ id: 'old-ses', myCall: 'N7TD', myRefs: [], startedAt: at(9, 0, 0) }],
  qsos: [],
  lines: [
    { id: 'old-1', sessionId: 'old-ses', dir: 'rx', text: 'OLD LINE', ts: at(9, 1, 0) },
    { id: 'bad-1', sessionId: 'old-ses', dir: 'nope', text: 'DROP ME' }
  ],
  settings: {
    myCall: 'N7TD',
    server: 'https://example.invalid',
    syncText: true,
    syncCell: true,
    linePadding: 9,
    qsoBg: 'not-a-colour',
    farnsworth: 999,
    macros: { POTA: ['ONLY ONE'] }
  },
  activeSessionId: 'old-ses',
  exports: {},
  diag: []
};

module.exports = {
  at,
  line,
  sessionPota,
  potaLines,
  qsoPota,
  sessionMulti,
  qsoMultiRef,
  qsoDeleted,
  stoppedSendLines,
  revisionLines,
  revisionTieLines,
  legacyRaw
};
