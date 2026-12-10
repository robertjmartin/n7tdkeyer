/* N7TD Logger - transcript parsing.
 * Pure: no DOM, no storage, no network. Callsigns, reports, refs,
 * state, grid, the derived QSO and macro tokens. */

export var POTA_RE = /^[A-Z]{1,3}-[0-9]{1,4}$/;
export var SOTA_RE = /^[A-Z0-9]{1,4}\/[A-Z0-9]{1,4}-[0-9]{3}$/;
export var CALL_RE = /^[A-Z]{1,2}[0-9][A-Z]{1,4}$/;
export var REPORT_RE = /^[1-5][1-9N][1-9N]$/;
export var GRID_RE = /^[A-R]{2}[0-9]{2}([A-X]{2})?$/;

export var STATES = new Set((
  'AL AK AZ AR CA CO CT DE FL GA HI IA ID IL IN KS KY LA MA MD ME MI MN MO ' +
  'MS MT NC ND NE NH NJ NM NV NY OH OK OR PA RI SC SD TN TX UT VA VT WA WI ' +
  'WV WY DC'
).split(' '));

export function tokenize(text) {
  return String(text == null ? '' : text)
    .toUpperCase()
    .split(/\s+/)
    .map(function (t) { return t.replace(/^[^A-Z0-9]+/, '').replace(/[^A-Z0-9/]+$/, ''); })
    .filter(Boolean);
}

export function refType(value) {
  var v = String(value || '').toUpperCase();
  if (POTA_RE.test(v)) return 'POTA';
  if (SOTA_RE.test(v)) return 'SOTA';
  return null;
}

export function isValidRef(value, type) {
  var v = String(value || '').toUpperCase();
  if (type === 'POTA') return POTA_RE.test(v);
  if (type === 'SOTA') return SOTA_RE.test(v);
  return POTA_RE.test(v) || SOTA_RE.test(v);
}

export function extractCall(text, myCall) {
  var mine = String(myCall || '').toUpperCase();
  var tokens = tokenize(text);
  for (var i = 0; i < tokens.length; i++) {
    if (tokens[i] !== mine && CALL_RE.test(tokens[i])) return tokens[i];
  }
  return null;
}

export function findReport(text) {
  var tokens = tokenize(text);
  for (var i = 0; i < tokens.length; i++) {
    if (REPORT_RE.test(tokens[i])) return tokens[i];
  }
  return null;
}

export function normalizeReport(raw) {
  var value = String(raw == null ? '' : raw).toUpperCase().replace(/N/g, '9');
  if (REPORT_RE.test(value)) return value;
  return String(raw == null ? '' : raw).toUpperCase();
}

export function stateAfterReport(text) {
  var tokens = tokenize(text);
  var at = -1;
  for (var i = 0; i < tokens.length; i++) {
    if (REPORT_RE.test(tokens[i])) { at = i; break; }
  }
  if (at < 0) return null;
  for (var j = at + 1; j < tokens.length; j++) {
    if (STATES.has(tokens[j])) return tokens[j];
  }
  return null;
}

export function stateAnywhere(text) {
  var tokens = tokenize(text);
  for (var i = 0; i < tokens.length; i++) {
    if (STATES.has(tokens[i])) return tokens[i];
  }
  return null;
}

export function findGrid(text) {
  var tokens = tokenize(text);
  for (var i = 0; i < tokens.length; i++) {
    if (GRID_RE.test(tokens[i])) return tokens[i];
  }
  return null;
}

/* The token after NAME or QTH, when it is a word rather than a state, a
 * report or a ref. `QTH DENVER CO` gives DENVER, not CO. */
export function valueAfter(text, key) {
  var tokens = tokenize(text);
  var at = tokens.indexOf(String(key || '').toUpperCase());
  if (at < 0 || at + 1 >= tokens.length) return null;
  var next = tokens[at + 1];
  if (STATES.has(next) || REPORT_RE.test(next) || refType(next)) return null;
  return next;
}

export function parseTheirRefs(text, myRefs) {
  var mine = new Set((myRefs || []).map(function (r) { return String(r.ref || '').toUpperCase(); }));
  var out = [];
  tokenize(text).forEach(function (token) {
    if (mine.has(token)) return;
    var type = refType(token);
    if (!type) return;
    if (!out.some(function (r) { return r.type === type && r.ref === token; })) {
      out.push({ type: type, ref: token });
    }
  });
  return out;
}

export function parseRefs(text, fallbackType) {
  var out = [];
  tokenize(text).forEach(function (token) {
    var type = refType(token) || fallbackType || 'POTA';
    if (!out.some(function (r) { return r.ref === token; })) {
      out.push({ type: type, ref: token });
    }
  });
  return out;
}

export function source(line, opener) {
  return {
    lineId: line.id,
    ts: line.startedAt,
    dir: line.dir,
    opener: line.id === opener.id,
    label: line.id === opener.id ? 'the opening line' : null
  };
}

export function deriveQso(opener, after, session) {
  session = session || {};
  var myRefs = session.myRefs || [];
  var call = extractCall(opener.text, session.myCall);
  var refs = [];
  var rstSentRaw = null;
  var rstSentSource = null;
  var rstRcvdRaw = null;
  var rstRcvdSource = null;
  var theirState = null;
  var theirStateSource = null;
  var theirGrid = null;
  var theirGridSource = null;
  var theirName = null;
  var theirQth = null;

  function collectRefs(line) {
    parseTheirRefs(line.text, myRefs).forEach(function (r) {
      if (refs.some(function (x) { return x.type === r.type && x.ref === r.ref; })) return;
      refs.push({ type: r.type, ref: r.ref, lineId: line.id, ts: line.startedAt, dir: line.dir });
    });
  }

  collectRefs(opener);

  var openerReport = findReport(opener.text);
  if (openerReport) {
    rstSentRaw = openerReport;
    rstSentSource = source(opener, opener);
  }

  (after || []).forEach(function (line) {
    /* Practice writes a heard-but-uncopied reply back as an RX line so the
     * transcript can show it; it was never copied, so it says nothing about
     * what the operator received. */
    if (line.missed) return;
    if (line.dir === 'tx' && !rstSentRaw) {
      var sent = findReport(line.text);
      if (sent) {
        rstSentRaw = sent;
        rstSentSource = source(line, opener);
      }
    }

    if (line.dir === 'rx' || line.dir === 'nt') {
      collectRefs(line);

      if (!rstRcvdRaw) {
        var rcvd = findReport(line.text);
        if (rcvd) {
          rstRcvdRaw = rcvd;
          rstRcvdSource = source(line, opener);
        }
      }

      if (!theirGrid) {
        var grid = findGrid(line.text);
        if (grid) {
          theirGrid = grid;
          theirGridSource = source(line, opener);
        }
      }

      if (!theirState) {
        var state = line.dir === 'nt' ? stateAnywhere(line.text) : stateAfterReport(line.text);
        if (state) {
          theirState = state;
          theirStateSource = source(line, opener);
        }
      }

      if (!theirName) theirName = valueAfter(line.text, 'NAME');
      if (!theirQth) theirQth = valueAfter(line.text, 'QTH');
    }
  });

  var displaySent = rstSentRaw || '5NN';

  return {
    call: call,
    rstSentRaw: displaySent,
    rstSent: normalizeReport(displaySent),
    rstSentSource: rstSentSource,
    rstRcvdRaw: rstRcvdRaw,
    rstRcvd: rstRcvdRaw ? normalizeReport(rstRcvdRaw) : null,
    rstRcvdSource: rstRcvdSource,
    theirState: theirState,
    theirStateSource: theirStateSource,
    theirGrid: theirGrid,
    theirGridSource: theirGridSource,
    theirName: theirName,
    theirQth: theirQth,
    theirRefs: refs
  };
}

export function resolveMacro(text, ctx) {
  ctx = ctx || {};
  var values = {
    call: ctx.call || '?',
    mycall: ctx.mycall || '',
    ref: ctx.ref || '',
    rst: ctx.rst || '5NN',
    freq: ctx.freq == null ? '' : String(ctx.freq)
  };
  return String(text == null ? '' : text).replace(/<([a-z]+)>/gi, function (match, key) {
    var k = key.toLowerCase();
    return Object.prototype.hasOwnProperty.call(values, k) ? values[k] : match;
  });
}