/* ADIF, transcript sidecar and ref lint.
 *
 * The golden files are the contract with other loggers and with our own
 * importers: a change in any byte fails the build until it is deliberate.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPrototype } = require('./prototype');
const { checkGolden, formatFiles } = require('./golden');
const S = require('../fixtures/scenarios');

const X = loadPrototype();

test('ADIF for a POTA chase matches the golden master', () => {
  checkGolden('adif-pota-chase.txt', formatFiles(X.buildAdif(S.sessionPota, [S.qsoPota])));
});

test('ADIF for a multi-ref QSO matches the golden master', () => {
  checkGolden('adif-multi-ref.txt', formatFiles(X.buildAdif(S.sessionMulti, [S.qsoMultiRef])));
});

test('ADIF lengths count UTF-8 bytes, not characters', () => {
  const records = X.adifRecordsForQso(S.qsoMultiRef, S.sessionMulti, null);
  const text = records.join('');
  /* "Jörg" is four characters and five bytes; the tag must say five. */
  assert.match(text, /<NAME:5>Jörg/);
  const bytes = Buffer.byteLength(S.qsoMultiRef.comment, 'utf8');
  assert.notEqual(bytes, S.qsoMultiRef.comment.length,
    'the comment must contain multi-byte characters for this test to mean anything');
  assert.ok(text.includes('<COMMENT:' + bytes + '>' + S.qsoMultiRef.comment + '\n'),
    'COMMENT length must be its UTF-8 byte count');
});

test('two POTA refs produce two records, each carrying the SOTA ref', () => {
  const records = X.adifRecordsForQso(S.qsoMultiRef, S.sessionMulti, null);
  assert.equal(records.length, 2);
  records.forEach((record) => {
    assert.match(record, /<SIG:4>POTA/);
    assert.match(record, /<SOTA_REF:10>W7A\/PE-001/);
  });
  assert.match(records[0], /<SIG_INFO:6>K-5678/);
  assert.match(records[1], /<SIG_INFO:6>K-9012/);
});

test('my ref becomes MY_SIG fields and names the file', () => {
  const [file] = X.buildAdif(S.sessionPota, [S.qsoPota]);
  assert.equal(file.name, 'n7td-20261209-K-1234.adif');
  assert.match(file.content, /<MY_SIG:4>POTA/);
  assert.match(file.content, /<MY_POTA_REF:6>K-1234/);
});

test('a deleted QSO never reaches ADIF or the sidecar', () => {
  const files = X.buildAdif(S.sessionMulti, [S.qsoMultiRef, S.qsoDeleted]);
  assert.equal(files.length, 1);
  assert.equal(files[0].content.includes('DELETE0'), false);

  const sidecar = X.buildTranscript(S.sessionMulti, [S.qsoMultiRef, S.qsoDeleted], []);
  assert.equal(JSON.parse(sidecar.content).qsos.length, 1);
});

test('the sidecar of a stopped send matches the golden master', () => {
  const sidecar = X.buildTranscript(S.sessionPota, [], S.stoppedSendLines);
  checkGolden('transcript-stopped-send.json', sidecar.content);
});

test('file names are sanitized to the characters a filesystem keeps', () => {
  const session = Object.assign({}, S.sessionPota, {
    myRefs: [{ type: 'POTA', ref: 'K 1234/!!' }]
  });
  const [file] = X.buildAdif(session, [S.qsoPota]);
  assert.equal(file.name, 'n7td-20261209-K-1234.adif');
});

test('the ADIF timestamp is UTC and fixed for the test clock', () => {
  const [file] = X.buildAdif(S.sessionPota, []);
  assert.match(file.content, /<CREATED_TIMESTAMP:15>20261209 120000/);
  assert.match(file.content, /<ADIF_VER:5>3\.1\.4/);
});

test('lint flags a malformed ref and stays quiet for good ones', () => {
  const session = Object.assign({}, S.sessionPota, {
    myRefs: [{ type: 'POTA', ref: 'not-a-ref' }]
  });
  const qso = Object.assign({}, S.qsoPota, { theirRefs: [{ type: 'SOTA', ref: 'W7A/PE-1' }] });
  const issues = X.lintRefs(session, [qso]);
  assert.equal(issues.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(issues.map((i) => i.ref))), ['not-a-ref', 'W7A/PE-1']);
  assert.equal(X.lintRefs(S.sessionPota, [S.qsoPota]).length, 0);
});
