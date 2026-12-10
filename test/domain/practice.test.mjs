/* Practice mode: the domain engine.
 *
 * The pool, the partial-call patterns, the three scripts, the copy checker
 * and the timing all run in Node. Nothing here touches the DOM or the store.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SRC_DIR } from './prototype.mjs';

const load = (file) => import(pathToFileURL(path.join(SRC_DIR, file)).href);

const operators = await load('domain/practice/operators.js');
const match = await load('domain/practice/match.js');
const script = await load('domain/practice/script.js');
const check = await load('domain/practice/check.js');
const timing = await load('domain/practice/timing.js');
const parse = await load('domain/parse.js');

const OP = {
  call: 'KJ5ABC',
  ref: { type: 'POTA', ref: 'K-1234' },
  state: 'CO',
  grid: 'DM79',
  name: 'BOB',
  qth: 'DENVER',
  rst: '559',
  wpm: 22,
  pitch: 700,
  patienceMs: 21000,
  worked: false,
  gone: false
};

test('the pool is deterministic and inside the run ranges', () => {
  const options = {
    seed: 42,
    size: 8,
    myCall: 'N7TD',
    activity: 'POTA',
    speed: { min: 15, max: 25 },
    pitch: { min: 500, max: 800 },
    patienceSec: 20
  };
  const first = operators.generatePool(options);
  const second = operators.generatePool(options);

  assert.deepEqual(first, second);
  assert.equal(first.length, 8);
  assert.equal(new Set(first.map((op) => op.call)).size, 8);
  assert.ok(!first.some((op) => op.call === 'N7TD'));

  first.forEach((op) => {
    assert.ok(op.wpm >= 15 && op.wpm <= 25, 'wpm ' + op.wpm);
    assert.ok(op.pitch >= 500 && op.pitch <= 800, 'pitch ' + op.pitch);
    assert.equal(op.pitch % 10, 0);
    assert.ok(op.patienceMs >= 16000 && op.patienceMs <= 24000, 'patience ' + op.patienceMs);
    assert.ok(parse.STATES.has(op.state), 'state ' + op.state);
    if (op.ref) assert.ok(parse.isValidRef(op.ref.ref, op.ref.type), 'ref ' + op.ref.ref);
  });
});

test('most virtual operators are hunters, not at a park', () => {
  const options = {
    seed: 1,
    size: 24,
    myCall: 'N7TD',
    activity: 'POTA',
    speed: { min: 15, max: 25 },
    pitch: { min: 500, max: 800 },
    patienceSec: 20
  };
  const ops = [];
  for (let seed = 1; seed <= 40; seed += 1) {
    ops.push(...operators.generatePool(Object.assign({}, options, { seed })));
  }
  const withRef = ops.filter((op) => !!op.ref).length;
  assert.ok(withRef > 0, 'some operators are at a park');
  assert.ok(withRef / ops.length < 0.12, 'park refs stay rare: ' + withRef + '/' + ops.length);
});

test('partial calls are patterns, anchored at both ends', () => {
  assert.equal(match.matchesCall('KJ?', 'KJ5ABC'), true);
  assert.equal(match.matchesCall('KJ?', 'W6ABC'), false);
  assert.equal(match.matchesCall('KJ5?', 'KJ5ABC'), true);
  assert.equal(match.matchesCall('KJ5?', 'KJ7ABC'), false);
  assert.equal(match.matchesCall('?5ABC', 'KJ5ABC'), true);
  assert.equal(match.matchesCall('?5ABC', 'KJ5ABD'), false);
  assert.equal(match.matchesCall('KJ5ABC', 'KJ5ABC'), true);
  assert.equal(match.matchesCall('KJ5ABC', 'KJ5ABD'), false);

  assert.equal(match.matchesCall('?', 'KJ5ABC'), true);
  assert.equal(match.matchesCall('?', 'W6XYZ'), true);

  assert.deepEqual(match.partialPatterns('KJ? DE N7TD K', 'N7TD'), ['KJ?']);
  assert.deepEqual(match.partialPatterns('KJ5ABC 559 559 BK', 'N7TD'), ['KJ5ABC']);
  assert.deepEqual(match.partialPatterns('?', 'N7TD'), ['?']);

  const pool = [OP, Object.assign({}, OP, { call: 'W6XYZ' }), Object.assign({}, OP, { call: 'KJ7QRS' })];
  assert.deepEqual(
    match.selectCallers(pool, ['KJ?']).map((op) => op.call),
    ['KJ5ABC', 'KJ7QRS']
  );
  assert.deepEqual(match.selectCallers(pool, ['W6?']).map((op) => op.call), ['W6XYZ']);
  assert.deepEqual(match.selectCallers(pool, ['N0?']), []);
});

test('the pileup never holds more callers than the setting', () => {
  const pool = [
    OP,
    Object.assign({}, OP, { call: 'KJ7QRS' }),
    Object.assign({}, OP, { call: 'W6XYZ' })
  ];

  /* A `?` on a one-caller pileup still hears exactly one caller. */
  assert.deepEqual(match.selectResponders(pool, ['?'], [], 1).map((op) => op.call), ['KJ5ABC']);
  assert.equal(match.selectResponders(pool, ['KJ?'], [], 1).length, 1);

  /* A caller already waiting re-sends instead of a second one joining. */
  assert.deepEqual(
    match.selectResponders(pool, ['?'], [{ call: 'KJ5ABC' }], 1).map((op) => op.call),
    ['KJ5ABC']
  );

  /* Room left in the pileup is filled, waiting callers first. */
  assert.deepEqual(
    match.selectResponders(pool, ['?'], [{ call: 'W6XYZ' }], 2).map((op) => op.call),
    ['W6XYZ', 'KJ5ABC']
  );

  /* A full pileup has no room for a caller the pattern did not already wake. */
  assert.deepEqual(match.selectResponders(pool, ['N0?'], [{ call: 'KJ5ABC' }], 1), []);
});

test('the three formats walk the same turns', () => {
  assert.equal(script.replyFor('minimal', 'report', OP), '559 559 K-1234 BK');
  assert.equal(script.replyFor('standard', 'report', OP), 'GA UR 559 559 K-1234 BK');
  assert.equal(
    script.replyFor('chatty', 'report', OP),
    'GA UR 559 559 K-1234 NAME BOB QTH DENVER CO BK'
  );
  assert.equal(script.replyFor('minimal', 'close', OP), 'TU');
  assert.equal(script.replyFor('standard', 'close', OP), 'TU 73');
  assert.equal(script.replyFor('chatty', 'close', OP), 'TU 73 DE KJ5ABC');

  const hunter = Object.assign({}, OP, { ref: null });
  assert.equal(script.replyFor('minimal', 'report', hunter), '559 559 CO BK');
  assert.equal(script.replyFor('standard', 'report', hunter), 'GA UR 559 559 CO BK');
  assert.equal(
    script.replyFor('chatty', 'report', hunter),
    'GA UR 559 559 NAME BOB QTH DENVER CO BK'
  );

  assert.equal(script.matchesTurn('call', 'KJ5ABC 559 559 BK', 'KJ5ABC'), true);
  assert.equal(script.matchesTurn('call', 'KJ5ABC', 'KJ5ABC'), false);
  assert.equal(script.matchesTurn('call', 'W6XYZ 559 559 BK', 'KJ5ABC'), false);
  assert.equal(script.matchesTurn('report', 'TU 73', 'KJ5ABC'), true);
  assert.equal(script.matchesTurn('report', 'R 559 BK', 'KJ5ABC'), true);
  assert.equal(script.matchesTurn('report', '559 559', 'KJ5ABC'), false);

  assert.equal(script.advance('call'), 'report');
  assert.equal(script.advance('report'), 'close');
  assert.equal(script.advance('close'), 'done');
});

test('the checker names every kind of mistake', () => {
  const perfect = check.checkCopy('GA UR 559 559 K-1234 BK', 'GA UR 559 559 K-1234 BK');
  assert.equal(perfect.ok, true);
  assert.equal(perfect.accuracy, 1);
  assert.deepEqual(perfect.mistakes, []);

  const missing = check.checkCopy('GA UR 559 559 K-1234 BK', 'GA UR 559 559 K-1234');
  assert.equal(missing.mistakes.length, 1);
  assert.equal(missing.mistakes[0].kind, 'missing');
  assert.equal(missing.mistakes[0].expected, 'BK');
  assert.equal(missing.mistakes[0].role, 'prosign');
  assert.deepEqual(missing.marks, [{ kind: 'missing', at: 5, role: 'prosign', expected: 'BK' }]);

  const wrong = check.checkCopy('KJ5ABC 559 559 BK', 'KJ5ABD 559 559 BK');
  assert.equal(wrong.mistakes.length, 1);
  assert.equal(wrong.mistakes[0].kind, 'wrong');
  assert.equal(wrong.mistakes[0].role, 'call');
  assert.equal(wrong.mistakes[0].expected, 'KJ5ABC');
  assert.equal(wrong.mistakes[0].got, 'KJ5ABD');
  assert.deepEqual(wrong.marks, [
    { kind: 'wrong', at: 0, role: 'call', expected: 'KJ5ABC', got: 'KJ5ABD' }
  ]);

  const extra = check.checkCopy('TU 73', 'TU 73 DE');
  assert.equal(extra.mistakes.length, 1);
  assert.equal(extra.mistakes[0].kind, 'extra');
  assert.equal(extra.mistakes[0].got, 'DE');
  assert.deepEqual(extra.marks, [{ kind: 'extra', at: 2, role: 'prosign', got: 'DE' }]);
  assert.deepEqual(perfect.marks, []);

  const empty = check.checkCopy('TU 73', '');
  assert.equal(empty.accuracy, 0);
  assert.equal(empty.mistakes.length, 2);
  assert.ok(empty.mistakes.every((mistake) => mistake.kind === 'missing'));
});

test('keying time follows PARIS and patience stays inside its window', () => {
  assert.equal(timing.keyingMs('PARIS', 20), 3000);
  assert.ok(timing.replyDelayMs('KJ5ABC', 22, 400) > timing.keyingMs('KJ5ABC', 22));
  assert.equal(timing.patienceMs(20, () => 0), 16000);
  assert.equal(timing.patienceMs(20, () => 1), 24000);
  assert.equal(timing.patienceMs(1, () => 0.5), 5000);
});

test('an uncopied reply is heard, so it cannot fill the QSO', () => {
  const session = { myCall: 'N7TD', myRefs: [{ type: 'POTA', ref: 'K-9999' }] };
  const opener = {
    id: 'l1',
    dir: 'tx',
    text: 'KJ5ABC 559 559 BK',
    startedAt: '2026-12-09T10:00:00.000Z'
  };
  const missed = {
    id: 'l2',
    dir: 'rx',
    text: '559 559 K-1234 NAME BOB QTH DENVER CO BK',
    missed: true,
    startedAt: '2026-12-09T10:00:10.000Z'
  };
  const derived = parse.deriveQso(opener, [missed], session);
  assert.equal(derived.call, 'KJ5ABC');
  assert.equal(derived.rstRcvd, null);
  assert.equal(derived.theirName, null);
  assert.equal(derived.theirQth, null);
  assert.deepEqual(derived.theirRefs, []);
});

test('NAME and QTH are read from a chatty report', () => {
  const session = { myCall: 'N7TD', myRefs: [{ type: 'POTA', ref: 'K-9999' }] };
  const opener = {
    id: 'l1',
    dir: 'tx',
    text: 'KJ5ABC 559 559 BK',
    startedAt: '2026-12-09T10:00:00.000Z'
  };
  const reply = {
    id: 'l2',
    dir: 'rx',
    text: 'GA UR 559 559 K-1234 NAME BOB QTH DENVER CO BK',
    startedAt: '2026-12-09T10:00:10.000Z'
  };
  const derived = parse.deriveQso(opener, [reply], session);
  assert.equal(derived.call, 'KJ5ABC');
  assert.equal(derived.theirName, 'BOB');
  assert.equal(derived.theirQth, 'DENVER');
  assert.equal(derived.theirState, 'CO');
  assert.deepEqual(derived.theirRefs.map((ref) => ref.ref), ['K-1234']);
});

test('a hunter report fills the state and no ref', () => {
  const session = { myCall: 'N7TD', myRefs: [{ type: 'POTA', ref: 'K-9999' }] };
  const opener = {
    id: 'l1',
    dir: 'tx',
    text: 'KJ5ABC 559 559 BK',
    startedAt: '2026-12-09T10:00:00.000Z'
  };
  const reply = {
    id: 'l2',
    dir: 'rx',
    text: 'GA UR 559 559 CO BK',
    startedAt: '2026-12-09T10:00:10.000Z'
  };
  const derived = parse.deriveQso(opener, [reply], session);
  assert.equal(derived.rstRcvd, '559');
  assert.equal(derived.theirState, 'CO');
  assert.deepEqual(derived.theirRefs, []);
});
