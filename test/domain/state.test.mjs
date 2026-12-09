/* Defaults, normalization and correction-chain resolution.
 *
 * The chain rule is the one that has to be exactly right: a correction is a
 * new record, never a rewrite, and readers see the newest record in the chain.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPrototype } from './prototype.mjs';
import S from '../fixtures/scenarios.js';

const X = await loadPrototype();

function plain(value) { return JSON.parse(JSON.stringify(value)); }
function clone(value) { return JSON.parse(JSON.stringify(value)); }

test('freshDb is the empty, idle record set', () => {
  const db = plain(X.freshDb());
  assert.equal(db.version, 1);
  assert.deepEqual([db.sessions, db.qsos, db.lines], [[], [], []]);
  assert.equal(db.activeSessionId, null);
  assert.equal(db.settings.myCall, 'N7TD');
  assert.equal(db.settings.macros.POTA.length, 8);
  assert.equal(db.settings.macros.SOTA.length, 8);
});

test('normalizeDb is idempotent', () => {
  const once = plain(X.normalizeDb(clone(S.legacyRaw)));
  const twice = plain(X.normalizeDb(clone(once)));
  assert.deepEqual(twice, once);
});

test('old one-timestamp lines become a start and an end', () => {
  const db = plain(X.normalizeDb(clone(S.legacyRaw)));
  assert.equal(db.lines.length, 1);
  assert.equal(db.lines[0].startedAt, S.at(9, 1, 0));
  assert.equal(db.lines[0].endedAt, S.at(9, 1, 0));
  assert.equal('ts' in db.lines[0], false);
});

test('lines with an unknown direction are dropped', () => {
  const db = plain(X.normalizeDb(clone(S.legacyRaw)));
  assert.equal(db.lines.some((l) => l.id === 'bad-1'), false);
});

test('removed sync settings do not come back, and ranges are clamped', () => {
  const settings = plain(X.normalizeDb(clone(S.legacyRaw))).settings;
  assert.equal('server' in settings, false);
  assert.equal('syncText' in settings, false);
  assert.equal('syncCell' in settings, false);
  assert.equal(settings.linePadding, 2);
  assert.equal(settings.farnsworth, 255);
  assert.equal(settings.qsoBg, '#f2ecdc');
  assert.equal(settings.recordAudio, true);
  assert.equal(settings.macros.POTA.length, 8);
  assert.equal(settings.macros.POTA[0], 'ONLY ONE');
  assert.equal(settings.macros.SOTA.length, 8);
});

test('the diagnostics buffer is capped at the last 400 entries', () => {
  const raw = clone(S.legacyRaw);
  raw.diag = Array.from({ length: 500 }, (_, n) => ({ n: n }));
  const db = plain(X.normalizeDb(raw));
  assert.equal(db.diag.length, 400);
  assert.equal(db.diag[0].n, 100);
});

test('normalizeDb never writes to the log it is given', () => {
  const raw = clone(S.legacyRaw);
  /* Strict mode turns a write to a frozen record into a throw. */
  Object.freeze(raw.lines[0]);
  Object.freeze(raw.settings);
  const out = plain(X.normalizeDb(raw));
  assert.equal(out.lines.length, 1);
  assert.equal(out.lines[0].startedAt, S.at(9, 1, 0));
  assert.equal('ts' in raw.lines[0], true, 'the source record keeps its old timestamp');
});

test('a log written before versioning migrates to the current schema', () => {
  const raw = clone(S.legacyRaw);
  assert.equal('schemaVersion' in raw, false);

  const out = X.migrate(raw);
  assert.equal(out.fromVersion, 0);
  assert.deepEqual(out.applied, ['0→1']);
  assert.equal(out.snapshot.schemaVersion, X.SCHEMA_VERSION);
  assert.equal('schemaVersion' in raw, false, 'the snapshot it was given is untouched');

  /* A migrated log is already current, so a second pass does nothing. */
  const again = X.migrate(out.snapshot);
  assert.deepEqual(again.applied, []);
  assert.equal(again.snapshot.schemaVersion, X.SCHEMA_VERSION);
});

test('a current log needs no migration', () => {
  const out = X.migrate({ schemaVersion: X.SCHEMA_VERSION, sessions: [], qsos: [], lines: [] });
  assert.deepEqual(out.applied, []);
  assert.equal(out.fromVersion, X.SCHEMA_VERSION);
});

test('a correction chain resolves to the newest record', () => {
  const out = plain(X.resolveLines(clone(S.revisionLines)));
  assert.equal(out.length, 2);
  assert.equal(out[0].text, 'THIRD HEARD');
  assert.equal(out[1].text, 'NOTE');
});

test('equal stamps break the tie by id, so the result is deterministic', () => {
  const out = plain(X.resolveLines(clone(S.revisionTieLines)));
  assert.equal(out.length, 1);
  assert.equal(out[0].text, 'OMEGA');
});

test('sessionLines filters to the session and resolves the chain', () => {
  X.setDb(Object.assign(plain(X.freshDb()), {
    lines: clone(S.revisionLines),
    activeSessionId: 'ses-pota'
  }));
  const lines = plain(X.sessionLines('ses-pota'));
  assert.equal(lines.length, 2);
  assert.equal(lines[0].text, 'THIRD HEARD');
});

test('sessionQsos hides deleted QSOs', () => {
  X.setDb(Object.assign(plain(X.freshDb()), { qsos: [clone(S.qsoMultiRef), clone(S.qsoDeleted)] }));
  assert.equal(X.sessionQsos('ses-multi').length, 1);
  assert.equal(X.sessionQsos('ses-multi')[0].call, 'W7ABC');
});
