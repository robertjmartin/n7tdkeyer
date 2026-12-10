/* N7TD Logger — copy checker.
 * Domain layer: pure. The expected line and the operator's copy are aligned
 * with a longest common subsequence over tokens, then each difference is
 * classified by the role of the token that was expected. */

import { CALL_RE, REPORT_RE, refType, tokenize } from '../parse.js';

var PROSIGNS = new Set(['BK', 'GA', 'TU', '73', 'DE', 'UR', 'R', 'KN', 'SK', 'AR', 'BT', 'AGN']);

function roleOf(token, previous) {
  if (CALL_RE.test(token)) return 'call';
  if (REPORT_RE.test(token)) return 'report';
  if (refType(token)) return 'ref';
  if (previous === 'NAME') return 'name';
  if (previous === 'QTH') return 'qth';
  if (PROSIGNS.has(token)) return 'prosign';
  return 'other';
}

function rolesOf(tokens) {
  var out = [];
  var previous = null;
  tokens.forEach(function (token) {
    out.push(roleOf(token, previous));
    previous = token;
  });
  return out;
}

export function checkCopy(expected, received) {
  var want = tokenize(expected);
  var got = tokenize(received);
  var wantRoles = rolesOf(want);
  var gotRoles = rolesOf(got);
  var n = want.length;
  var m = got.length;

  var dp = [];
  for (var i = 0; i <= n; i++) dp.push(new Array(m + 1).fill(0));
  for (i = n - 1; i >= 0; i--) {
    for (var j = m - 1; j >= 0; j--) {
      dp[i][j] = want[i] === got[j]
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  var ops = [];
  i = 0;
  j = 0;
  while (i < n && j < m) {
    if (want[i] === got[j]) {
      ops.push({ kind: 'same', wi: i, gi: j });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ kind: 'missing', wi: i });
      i += 1;
    } else {
      ops.push({ kind: 'extra', gi: j });
      j += 1;
    }
  }
  while (i < n) { ops.push({ kind: 'missing', wi: i }); i += 1; }
  while (j < m) { ops.push({ kind: 'extra', gi: j }); j += 1; }

  var aligned = [];
  for (var k = 0; k < ops.length; k++) {
    var op = ops[k];
    var next = ops[k + 1];
    /* A dropped token and an invented one in the same role is a mis-copy,
     * not two separate mistakes. */
    if (op.kind === 'missing' && next && next.kind === 'extra' &&
        wantRoles[op.wi] === gotRoles[next.gi]) {
      aligned.push({
        kind: 'wrong',
        role: wantRoles[op.wi],
        expected: want[op.wi],
        got: got[next.gi]
      });
      k += 1;
      continue;
    }
    if (op.kind === 'missing') {
      aligned.push({ kind: 'missing', role: wantRoles[op.wi], expected: want[op.wi] });
    } else if (op.kind === 'extra') {
      aligned.push({ kind: 'extra', role: gotRoles[op.gi], got: got[op.gi] });
    } else {
      aligned.push({ kind: 'same', role: wantRoles[op.wi], expected: want[op.wi], got: got[op.gi] });
    }
  }

  var matched = aligned.filter(function (item) { return item.kind === 'same'; }).length;
  var mistakes = aligned.filter(function (item) { return item.kind !== 'same'; });
  /* The same mistakes, placed on the received tokens so a renderer can draw
   * them on the line the operator typed. `at` is the received-token index a
   * mark sits on, or where a missed token belonged. */
  var marks = [];
  var at = 0;
  aligned.forEach(function (item) {
    if (item.kind === 'missing') {
      marks.push({ kind: 'missing', at: at, role: item.role, expected: item.expected });
      return;
    }
    if (item.kind === 'extra') {
      marks.push({ kind: 'extra', at: at, role: item.role, got: item.got });
    } else if (item.kind === 'wrong') {
      marks.push({ kind: 'wrong', at: at, role: item.role, expected: item.expected, got: item.got });
    }
    at += 1;
  });
  return {
    ok: mistakes.length === 0,
    accuracy: n ? matched / n : 1,
    mistakes: mistakes,
    marks: marks
  };
}
