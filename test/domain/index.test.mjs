/* W2.4: the session index and the derived open QSO.
 *
 * The index is rebuilt once per store transition; every lookup below must be
 * served from it, including on a 5,000-line session. The open QSO and the
 * opener are derived from `qsoId`/the opener id, never from a second field.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadPrototype, SRC_DIR } from './prototype.mjs';

const X = await loadPrototype();

const load = (file) => import(pathToFileURL(path.join(SRC_DIR, file)).href);
const store = await load('app/store.js');
const index = await load('app/session-index.js');
const uiActions = await load('app/actions/ui.js');
const logActions = await load('app/actions/log.js');
const qsoActions = await load('app/actions/qso.js');

const SESSION = {
  id: 'ses-big',
  activities: ['POTA'],
  myCall: 'N7TD',
  myRefs: [{ type: 'POTA', ref: 'K-1234' }],
  startedAt: '2026-12-09T10:00:00.000Z',
  deletedAt: null
};

function plain(value) { return JSON.parse(JSON.stringify(value)); }

function line(n, text, overrides) {
  return Object.assign({
    id: 'line-' + n,
    sessionId: SESSION.id,
    qsoId: null,
    startedAt: '2026-12-09T10:00:00.000Z',
    endedAt: '2026-12-09T10:00:00.000Z',
    dir: 'rx',
    src: 'typed',
    text: text,
    band: '20m',
    freqKhz: 14063,
    createdAt: '2026-12-09T10:00:00.000Z'
  }, overrides || {});
}

function seed(lines) {
  const log = plain(X.freshDb());
  log.sessions = [plain(SESSION)];
  log.activeSessionId = SESSION.id;
  log.lines = lines;
  X.setDb(log);
}

test('a lookup is served from one index build per transition', () => {
  seed([line(1, 'K1ABC 599'), line(2, 'TU 73')]);
  index.resetIndexBuilds();

  assert.equal(X.sessionLines(SESSION.id).length, 2);
  assert.equal(index.indexBuilds(), 1);

  for (let i = 0; i < 500; i += 1) {
    X.findLineById('line-2');
    X.sessionLines(SESSION.id);
    X.sessionQsos(SESSION.id);
  }
  assert.equal(index.indexBuilds(), 1, 'reads do not rebuild');

  uiActions.setFollow(false);
  assert.equal(index.indexBuilds(), 1, 'a view-only transition keeps the index');

  logActions.addLine(line(3, 'K1ABC 73'));
  assert.equal(X.sessionLines(SESSION.id).length, 3);
  assert.equal(index.indexBuilds(), 2, 'a log write invalidates the index');
});

test('a 5,000-line session steps without a scan', () => {
  const lines = [];
  for (let i = 0; i < 5000; i += 1) {
    lines.push(line(i, i % 2 ? 'RX ' + i : 'TX ' + i, { dir: i % 2 ? 'rx' : 'tx' }));
  }
  seed(lines);
  index.resetIndexBuilds();

  const started = performance.now();
  const resolved = X.sessionLines(SESSION.id);
  const tail = X.findLineById('line-4999');
  const position = X.lineIndexOf(resolved, tail);
  const elapsed = performance.now() - started;

  assert.equal(resolved.length, 5000);
  assert.equal(tail.text, 'RX 4999');
  assert.equal(position, 4999);
  assert.equal(index.indexBuilds(), 1);
  /* The W6.4 review-step budget is 16 ms; this is one build plus a few
   * lookups, with room for a slow CI machine. */
  assert.ok(elapsed < 250, 'index build and lookups took ' + elapsed.toFixed(1) + ' ms');
});

test('the open QSO is its opener, and its call comes from that line', () => {
  seed([line(1, 'K1ABC 599'), line(2, 'TU 73')]);
  uiActions.openQsoFor('line-1');

  const open = X.openQso();
  assert.equal(open.openerId, 'line-1');
  assert.equal(open.call, 'K1ABC');
  assert.equal(X.isOpener(X.findLineById('line-1')), true);
  assert.equal(X.isOpener(X.findLineById('line-2')), false);
  assert.equal(X.openDerived().call, 'K1ABC');
});

test('logging derives the opener from qsoId, with no second field', () => {
  seed([line(1, 'K1ABC 599'), line(2, 'TU 73')]);
  uiActions.openQsoFor('line-1');
  store.dispatch(qsoActions.logQso);

  const opener = X.findLineById('line-1');
  const reply = X.findLineById('line-2');
  assert.equal(X.openQso(), null);
  assert.equal(opener.qsoId, reply.qsoId);
  assert.equal('opener' in opener, false);
  assert.equal(X.isOpener(opener), true);
  assert.equal(X.isOpener(reply), false);
  assert.equal(X.previousQsoFor(X.sessionLines(SESSION.id), 1).id, opener.qsoId);
});
