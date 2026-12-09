/* The store's transitions.
 *
 * Starting a session and entering a past one must reset the same view fields;
 * that reset lives in app/actions/session.js once, and this test holds both
 * entry points to it. The remaining tests pin the guard that keeps writes out
 * of the slices except through an action.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadPrototype, SRC_DIR } from './prototype.mjs';

const X = await loadPrototype();

const load = (file) => import(pathToFileURL(path.join(SRC_DIR, file)).href);
const store = await load('app/store.js');
const uiActions = await load('app/actions/ui.js');
const sessionActions = await load('app/actions/session.js');

function plain(value) { return JSON.parse(JSON.stringify(value)); }

function seed() {
  const log = plain(X.freshDb());
  log.sessions = [
    { id: 'ses-a', activities: ['POTA'], myCall: 'N7TD', myRefs: [], startedAt: '2026-12-09T10:00:00.000Z', deletedAt: null },
    { id: 'ses-b', activities: ['SOTA'], myCall: 'N7TD', myRefs: [], startedAt: '2026-12-09T09:00:00.000Z', deletedAt: null }
  ];
  log.activeSessionId = 'ses-a';
  X.setDb(log);
}

function dirtyView() {
  uiActions.setOpenQso({ openerId: 'line-1', call: 'K1ABC' });
  uiActions.setEditQso('qso-1');
  uiActions.setExportAnyway(true);
  uiActions.setRxStarted('2026-12-09T12:00:00.000Z');
  uiActions.setRxAudioFrom(1200);
  uiActions.setCursorLine('line-1');
  uiActions.setCorrecting('line-1');
}

function assertViewReset() {
  const ui = store.getState().ui;
  assert.equal(ui.openQso, null);
  assert.equal(ui.editQsoId, null);
  assert.equal(ui.exportAnyway, false);
  assert.equal(ui.rxStartedAt, null);
  assert.equal(ui.rxAudioFrom, null);
  assert.equal(ui.cursorLineId, null);
  assert.equal(ui.correctingId, null);
}

test('starting a session resets the previous session view', () => {
  seed();
  dirtyView();
  sessionActions.startSession({ id: 'ses-c', activities: ['POTA'], myCall: 'N7TD', myRefs: [], startedAt: '2026-12-09T12:00:00.000Z', deletedAt: null }, 'N7TD');
  assert.equal(store.getState().log.activeSessionId, 'ses-c');
  assert.equal(store.getState().log.sessions.length, 3);
  assert.equal(store.getState().log.settings.myCall, 'N7TD');
  assertViewReset();
});

test('entering a past session resets the previous session view', () => {
  seed();
  dirtyView();
  sessionActions.enterSession('ses-b');
  assert.equal(store.getState().log.activeSessionId, 'ses-b');
  assertViewReset();
});

test('the view slice cannot be written outside an action', () => {
  const ui = store.getState().ui;
  assert.throws(() => { ui.screen = 'log'; }, TypeError);
  assert.throws(() => { ui.openQso = { openerId: 'x', call: 'X' }; }, TypeError);
});

test('a subscriber sees the state once per transition', () => {
  let seen = 0;
  let last = null;
  const off = store.subscribe((state) => { seen += 1; last = state.ui.follow; });
  uiActions.setFollow(false);
  uiActions.setFollow(true);
  off();
  uiActions.setFollow(false);
  assert.equal(seen, 2);
  assert.equal(last, true);
});
