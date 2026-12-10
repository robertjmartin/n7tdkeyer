/* N7TD Logger — practice scripts.
 * Domain layer: pure. A format is the same three turns with a different
 * amount of conversation in them: their call, their report, their close. */

import { findReport, tokenize } from '../parse.js';

/* A caller at a park sends the ref; a hunter sends the state instead. */
function parkOrState(op) {
  return op.ref ? op.ref.ref : op.state;
}

export var FORMATS = {
  minimal: {
    report: function (op) { return '559 559 ' + parkOrState(op) + ' BK'; },
    close: function () { return 'TU'; }
  },
  standard: {
    report: function (op) { return 'GA UR 559 559 ' + parkOrState(op) + ' BK'; },
    close: function () { return 'TU 73'; }
  },
  chatty: {
    report: function (op) {
      return 'GA UR 559 559 ' + (op.ref ? op.ref.ref + ' ' : '') + 'NAME ' + op.name +
        ' QTH ' + op.qth + ' ' + op.state + ' BK';
    },
    close: function (op) { return 'TU 73 DE ' + op.call; }
  }
};

export function replyFor(format, step, op) {
  var f = FORMATS[format] || FORMATS.standard;
  if (!op) return 'AGN?';
  if (step === 'report') return f.report(op);
  if (step === 'close') return f.close(op);
  return 'AGN?';
}

/* The operator's TX has to carry the call and a report to be an answer, and
 * a `TU`, `73` or `R` to be a close. Anything else is a repeat request. */
export function matchesTurn(step, text, call) {
  var tokens = tokenize(text);
  if (step === 'call') {
    return tokens.indexOf(String(call || '').toUpperCase()) >= 0 && !!findReport(text);
  }
  if (step === 'report') {
    return tokens.some(function (token) {
      return token === 'TU' || token === '73' || token === 'R';
    });
  }
  return true;
}

export function advance(step) {
  if (step === 'call') return 'report';
  if (step === 'report') return 'close';
  if (step === 'close') return 'done';
  return step;
}
