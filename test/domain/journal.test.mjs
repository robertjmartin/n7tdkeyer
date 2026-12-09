/* W2.6: change records replay to the state that produced them.
 *
 * The journal is what undo, import and sync will build on, so it has to be
 * complete: every write below is applied to a fresh copy of the log at the
 * start of the run, and the result must be the live working copy.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadPrototype, SRC_DIR } from './prototype.mjs';

const X = await loadPrototype();

const load = (file) => import(pathToFileURL(path.join(SRC_DIR, file)).href);
const store = await load('app/store.js');
const changes = await load('app/changes.js');
const logActions = await load('app/actions/log.js');
const uiActions = await load('app/actions/ui.js');
const sessionActions = await load('app/actions/session.js');
const lineActions = await load('app/actions/line.js');
const qsoActions = await load('app/actions/qso.js');

const SESSION = {
  id: 'ses-1',
  activities: ['POTA'],
  myCall: 'N7TD',
  myRefs: [{ type: 'POTA', ref: 'K-1234' }],
  startedAt: '2026-12-09T10:00:00.000Z',
  notes: null,
  createdAt: '2026-12-09T10:00:00.000Z',
  updatedAt: '2026-12-09T10:00:00.000Z',
  deletedAt: null
};

function plain(value) { return JSON.parse(JSON.stringify(value)); }

function line(id, text, overrides) {
  return Object.assign({
    id: id,
    sessionId: SESSION.id,
    qsoId: null,
    startedAt: '2026-12-09T10:01:00.000Z',
    endedAt: '2026-12-09T10:01:00.000Z',
    dir: 'rx',
    src: 'typed',
    text: text,
    band: '20m',
    freqKhz: 14063,
    createdAt: '2026-12-09T10:01:00.000Z'
  }, overrides || {});
}

function seed() {
  const log = plain(X.freshDb());
  log.sessions = [plain(SESSION)];
  log.activeSessionId = SESSION.id;
  X.setDb(log);
  return plain(X.db);
}

test('the journal replays the writes made through the actions', () => {
  const base = seed();
  assert.deepEqual(changes.journal(), [], 'a full load starts a fresh journal');

  const opener = line('line-1', 'K1ABC 599');
  const reply = line('line-2', 'TU 73');
  logActions.addLine(opener);
  logActions.addLine(reply);
  logActions.updateLine(reply.id, { text: 'TU 73 BK' });

  uiActions.openQsoFor(opener.id);
  store.dispatch(qsoActions.logQso);
  const qso = X.db.qsos[0];
  assert.equal(qso.call, 'K1ABC');

  store.dispatch(lineActions.correctLine, {
    lineId: opener.id,
    text: 'K1ABC 579',
    applyToQso: true
  });

  logActions.setExport(SESSION.id, '2026-12-09T12:00:00.000Z');
  logActions.updateSettings({ band: '40m' });
  logActions.updateMacro('POTA', 0, 'CQ TEST');
  logActions.addDiag({ ts: '2026-12-09T12:00:00.000Z', dir: '>', text: 'SPD 25' });
  logActions.updateQso(qso.id, { comment: 'strong' });

  const replayed = changes.replay(base, changes.journal());
  assert.deepEqual(plain(replayed), plain(X.db));
});

test('session entry, deletion and a second session also replay', () => {
  const base = seed();
  const second = Object.assign(plain(SESSION), {
    id: 'ses-2',
    startedAt: '2026-12-09T11:00:00.000Z'
  });
  sessionActions.startSession(second, 'N7TD');
  logActions.addLine(line('line-a', 'W7ABC 5NN', { sessionId: 'ses-2' }));
  sessionActions.enterSession('ses-1');
  sessionActions.deleteSessionRecord('ses-2', '2026-12-09T12:00:00.000Z');

  const replayed = changes.replay(base, changes.journal());
  assert.deepEqual(plain(replayed), plain(X.db));
});

test('a removed line and cleared fields replay too', () => {
  const base = seed();
  const first = line('line-keep', 'KEEP');
  const second = line('line-drop', 'DROP');
  logActions.addLine(first);
  logActions.addLine(second);
  logActions.updateLine(first.id, { ink: ['K'] });
  logActions.clearLineFields(first.id, ['ink']);
  logActions.removeLine(second.id);

  const replayed = changes.replay(base, changes.journal());
  assert.deepEqual(plain(replayed), plain(X.db));
});
