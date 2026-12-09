/* W2.2: actions return effects.
 *
 * Each operation below is called with a plain fake state — no store, no DOM —
 * and must say what the shell has to do. The last test keeps an action from
 * importing a renderer, which is what makes that possible.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadPrototype, SRC_DIR } from './prototype.mjs';

const X = await loadPrototype();

const load = (file) => import(pathToFileURL(path.join(SRC_DIR, file)).href);
const lines = await load('app/actions/line.js');
const qsos = await load('app/actions/qso.js');

const SESSION = {
  id: 'ses-1',
  activities: ['POTA'],
  myCall: 'N7TD',
  myRefs: [],
  startedAt: '2026-12-09T10:00:00.000Z',
  deletedAt: null
};

function fakeState() {
  const log = X.freshDb();
  log.sessions = [Object.assign({}, SESSION)];
  log.activeSessionId = SESSION.id;
  return {
    log,
    ui: {
      openQso: null,
      rxStartedAt: null,
      rxAudioFrom: null,
      selectedLineId: null,
      paneLineId: null,
      paneStarted: null,
      correctingId: null,
      exportAnyway: false
    },
    status: { booted: true, persistenceReady: true, storagePersisted: null }
  };
}

function line(overrides) {
  return Object.assign({
    id: 'line-1',
    sessionId: SESSION.id,
    qsoId: null,
    startedAt: '2026-12-09T10:01:00.000Z',
    endedAt: '2026-12-09T10:01:00.000Z',
    dir: 'rx',
    src: 'typed',
    text: 'K1ABC 599',
    band: '20m',
    freqKhz: 14063,
    createdAt: '2026-12-09T10:01:00.000Z'
  }, overrides || {});
}

function types(effects) { return effects.map((effect) => effect.type); }

test('a commit adds the line and asks for the transcript', () => {
  const state = fakeState();
  const record = line();
  state.ui.rxStartedAt = '2026-12-09T10:00:59.000Z';
  const effects = lines.commitLine(state, record);
  assert.equal(state.log.lines.length, 1);
  assert.equal(state.ui.rxStartedAt, null);
  assert.deepEqual(types(effects), ['render', 'persist']);
  assert.deepEqual(effects[0].containers, ['transcript', 'banner', 'qsoBar']);
});

test('logging a QSO links its lines, writes the notice and asks for focus', () => {
  const state = fakeState();
  const opener = line();
  const reply = line({ id: 'line-2', qsoId: null, text: 'TU 73' });
  state.log.lines.push(opener, reply);
  state.ui.openQso = { openerId: opener.id, call: 'K1ABC' };

  const effects = qsos.logQso(state);
  const qso = state.log.qsos[0];
  assert.equal(state.log.qsos.length, 1);
  assert.equal(qso.call, 'K1ABC');
  assert.equal(opener.qsoId, qso.id);
  assert.equal(reply.qsoId, qso.id);
  assert.equal(opener.opener, true);
  assert.equal(state.ui.openQso, null);
  assert.equal(state.log.lines.some((item) => item.dir === 'notice' && item.text === 'QSO logged · K1ABC'), true);
  assert.deepEqual(types(effects), ['render', 'focus', 'toast', 'persist']);
  assert.deepEqual(effects[0].containers, ['operate']);
  assert.equal(effects[1].target, 'input');
  assert.equal(effects[2].message, 'Logged K1ABC');
});

test('deleting a line clears the review and the open QSO', () => {
  const state = fakeState();
  const record = line();
  state.log.lines.push(record);
  state.ui.openQso = { openerId: record.id, call: 'K1ABC' };
  state.ui.selectedLineId = record.id;

  const effects = lines.deleteLine(state, record.id);
  assert.equal(state.log.lines.length, 0);
  assert.equal(state.ui.openQso, null);
  assert.equal(state.ui.selectedLineId, null);
  assert.deepEqual(types(effects), ['render', 'focus', 'toast', 'persist']);
  assert.deepEqual(effects[0].containers, ['operate']);
  assert.equal(effects[2].message, 'Line deleted.');
});

test('a correction appends a revising record and moves the selection to it', () => {
  const state = fakeState();
  const original = line();
  state.log.lines.push(original);

  const effects = lines.correctLine(state, { lineId: original.id, text: 'K1ABC 579', applyToQso: false });
  const correction = state.log.lines[1];
  assert.equal(state.log.lines.length, 2);
  assert.equal(correction.revises, original.id);
  assert.equal(correction.text, 'K1ABC 579');
  assert.equal(correction.qsoId, null);
  assert.equal(state.ui.selectedLineId, correction.id);
  assert.equal(state.ui.correctingId, null);
  assert.deepEqual(types(effects), ['render', 'render', 'focus', 'toast', 'persist']);
  assert.deepEqual(effects[0].containers, ['transcript']);
  assert.deepEqual(effects[1].containers, ['linePane']);
  assert.equal(effects[2].target, 'linePane');
  assert.equal(effects[3].message, 'Correction saved.');
});

test('an unchanged correction only repaints the pane', () => {
  const state = fakeState();
  const original = line();
  state.log.lines.push(original);
  const effects = lines.correctLine(state, { lineId: original.id, text: original.text, applyToQso: false });
  assert.equal(state.log.lines.length, 1);
  assert.deepEqual(types(effects), ['render', 'focus']);
  assert.deepEqual(effects[0].containers, ['linePane']);
});

test('actions import effects, never a renderer', () => {
  const dir = path.join(SRC_DIR, 'app', 'actions');
  const renderers = /from '[^']*\/?(operate|linepane|transcript|sessions|log|settings|diagnostics)\.js'/;
  for (const file of fs.readdirSync(dir)) {
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    assert.equal(renderers.test(source), false, file + ' imports a renderer');
  }
});
