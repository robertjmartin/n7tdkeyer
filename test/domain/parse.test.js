/* Parsing, derivation and macro tokens.
 *
 * These are the rules the transcript UI depends on, tested directly against
 * the prototype's own parse.js inside a Node VM (see ./prototype.js).
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPrototype } = require('./prototype');
const { checkGolden } = require('./golden');
const S = require('../fixtures/scenarios');

const P = loadPrototype();

/* Values cross a VM boundary; compare plain data, not foreign prototypes. */
function plain(value) { return JSON.parse(JSON.stringify(value)); }

test('tokenize uppercases and strips edge punctuation', () => {
  assert.deepEqual(plain(P.tokenize('  kn7abc, 599! ')), ['KN7ABC', '599']);
  assert.deepEqual(plain(P.tokenize('W7A/PE-001')), ['W7A/PE-001']);
  assert.deepEqual(plain(P.tokenize(null)), []);
  assert.deepEqual(plain(P.tokenize('')), []);
});

test('extractCall finds the first call that is not mine', () => {
  assert.equal(P.extractCall('CQ CQ DE KN7ABC KN7ABC K', 'N7TD'), 'KN7ABC');
  assert.equal(P.extractCall('KN7ABC DE N7TD', 'N7TD'), 'KN7ABC');
  assert.equal(P.extractCall('N7TD DE N7TD', 'N7TD'), null);
  assert.equal(P.extractCall('CQ POTA CQ', 'N7TD'), null);
  assert.equal(P.extractCall('kn7abc', ''), 'KN7ABC');
  assert.equal(P.extractCall(null, 'N7TD'), null);
});

test('a park ref is never mistaken for a callsign', () => {
  assert.equal(P.extractCall('POTA K-1234', 'N7TD'), null);
  assert.equal(P.extractCall('W7A/PE-001', 'N7TD'), null);
  assert.equal(P.refType('K-1234'), 'POTA');
  assert.equal(P.refType('W7A/PE-001'), 'SOTA');
  assert.equal(P.refType('NOPE'), null);
});

test('reports accept N and normalize to 9', () => {
  assert.equal(P.findReport('KN7ABC 5NN 5NN'), '5NN');
  assert.equal(P.normalizeReport('5NN'), '599');
  assert.equal(P.normalizeReport('579'), '579');
  assert.equal(P.findReport('KN7ABC 59'), null);
  assert.equal(P.findReport('KN7ABC 619'), null);
});

test('state is taken after the report, not before it', () => {
  assert.equal(P.stateAfterReport('KN7ABC 599 AZ'), 'AZ');
  assert.equal(P.stateAfterReport('AZ 599'), null);
  assert.equal(P.stateAnywhere('AZ 599'), 'AZ');
  assert.equal(P.stateAfterReport('KN7ABC 599 ZZ'), null);
});

test('grids are 4 or 6 characters', () => {
  assert.equal(P.findGrid('KN7ABC 599 DM42'), 'DM42');
  assert.equal(P.findGrid('KN7ABC 599 DM42aa'), 'DM42AA');
  assert.equal(P.findGrid('KN7ABC 599 DM4'), null);
});

test('my own refs never come back as theirs', () => {
  const their = P.parseTheirRefs('KN7ABC K-1234 K-5678 K-5678', [{ type: 'POTA', ref: 'K-1234' }]);
  assert.deepEqual(plain(their), [{ type: 'POTA', ref: 'K-5678' }]);
});

test('deriveQso reads a POTA chase the way logQso does', () => {
  const derived = P.deriveQso(S.potaLines[0], S.potaLines.slice(1), S.sessionPota);
  checkGolden('derive-pota-chase.json', plain(derived));
});

test('a QSO with no report sent falls back to 5NN / 599', () => {
  const opener = S.line('x-1', 'ses-pota', 'rx', 'KN7ABC', S.at(14, 0, 0));
  const derived = P.deriveQso(opener, [], S.sessionPota);
  assert.equal(derived.rstSentRaw, '5NN');
  assert.equal(derived.rstSent, '599');
  assert.equal(derived.rstSentSource, null);
  assert.equal(derived.rstRcvd, null);
});

test('a line with no call derives no QSO', () => {
  const opener = S.line('x-2', 'ses-pota', 'rx', 'CQ CQ CQ', S.at(14, 0, 0));
  assert.equal(P.deriveQso(opener, [], S.sessionPota).call, null);
});

test('macro tokens resolve, unknown tokens survive verbatim', () => {
  const ctx = { call: 'KN7ABC', mycall: 'N7TD', ref: 'K-1234', rst: '579', freq: 14063 };
  assert.equal(P.resolveMacro('<call> 599 <mycall> <ref> <rst> <freq>', ctx),
    'KN7ABC 599 N7TD K-1234 579 14063');
  assert.equal(P.resolveMacro('<nope> <call>', ctx), '<nope> KN7ABC');
  assert.equal(P.resolveMacro('', ctx), '');
  assert.equal(P.resolveMacro(null, ctx), '');
  assert.equal(P.resolveMacro('<call>', {}), '?');
});
