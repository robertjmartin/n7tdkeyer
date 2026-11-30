/* N7TD Logger — prototype core: pure parsing, macro, and export helpers.
 * No DOM, no storage, no network. Loaded as a classic script and also
 * exported for `node -e` checks.
 */
(function (root) {
  'use strict';

  var POTA_RE = /^[A-Z]{1,3}-[0-9]{1,4}$/;
  var SOTA_RE = /^[A-Z0-9]{1,4}\/[A-Z0-9]{1,4}-[0-9]{3}$/;
  var CALL_RE = /^[A-Z]{1,2}[0-9][A-Z]{1,4}$/;
  var REPORT_RE = /^[1-5][1-9N][1-9N]$/;
  var GRID_RE = /^[A-R]{2}[0-9]{2}([A-X]{2})?$/;

  var STATES = new Set((
    'AL AK AZ AR CA CO CT DE FL GA HI IA ID IL IN KS KY LA MA MD ME MI MN MO ' +
    'MS MT NC ND NE NH NJ NM NV NY OH OK OR PA RI SC SD TN TX UT VA VT WA WI ' +
    'WV WY DC'
  ).split(' '));

  function tokenize(text) {
    return String(text == null ? '' : text)
      .toUpperCase()
      .split(/\s+/)
      .map(function (t) { return t.replace(/^[^A-Z0-9]+/, '').replace(/[^A-Z0-9/]+$/, ''); })
      .filter(Boolean);
  }

  function refType(value) {
    var v = String(value || '').toUpperCase();
    if (POTA_RE.test(v)) return 'POTA';
    if (SOTA_RE.test(v)) return 'SOTA';
    return null;
  }

  function isValidRef(value, type) {
    var v = String(value || '').toUpperCase();
    if (type === 'POTA') return POTA_RE.test(v);
    if (type === 'SOTA') return SOTA_RE.test(v);
    return POTA_RE.test(v) || SOTA_RE.test(v);
  }

  function extractCall(text, myCall) {
    var mine = String(myCall || '').toUpperCase();
    var tokens = tokenize(text);
    for (var i = 0; i < tokens.length; i++) {
      if (tokens[i] !== mine && CALL_RE.test(tokens[i])) return tokens[i];
    }
    return null;
  }

  function findReport(text) {
    var tokens = tokenize(text);
    for (var i = 0; i < tokens.length; i++) {
      if (REPORT_RE.test(tokens[i])) return tokens[i];
    }
    return null;
  }

  function normalizeReport(raw) {
    var value = String(raw == null ? '' : raw).toUpperCase().replace(/N/g, '9');
    if (REPORT_RE.test(value)) return value;
    return String(raw == null ? '' : raw).toUpperCase();
  }

  function stateAfterReport(text) {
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

  function stateAnywhere(text) {
    var tokens = tokenize(text);
    for (var i = 0; i < tokens.length; i++) {
      if (STATES.has(tokens[i])) return tokens[i];
    }
    return null;
  }

  function findGrid(text) {
    var tokens = tokenize(text);
    for (var i = 0; i < tokens.length; i++) {
      if (GRID_RE.test(tokens[i])) return tokens[i];
    }
    return null;
  }

  function parseTheirRefs(text, myRefs) {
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

  function parseRefs(text, fallbackType) {
    var out = [];
    tokenize(text).forEach(function (token) {
      var type = refType(token) || fallbackType || 'POTA';
      if (!out.some(function (r) { return r.ref === token; })) {
        out.push({ type: type, ref: token });
      }
    });
    return out;
  }

  function source(line, opener) {
    return {
      lineId: line.id,
      ts: line.ts,
      dir: line.dir,
      opener: line.id === opener.id,
      label: line.id === opener.id ? 'the opening line' : null
    };
  }

  /* Derived fields for one QSO. `opener` is the line that opened it;
   * `after` is every later line in the session up to the log point. */
  function deriveQso(opener, after, session) {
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

    function collectRefs(line) {
      parseTheirRefs(line.text, myRefs).forEach(function (r) {
        if (refs.some(function (x) { return x.type === r.type && x.ref === r.ref; })) return;
        refs.push({ type: r.type, ref: r.ref, lineId: line.id, ts: line.ts, dir: line.dir });
      });
    }

    collectRefs(opener);

    var openerReport = findReport(opener.text);
    if (openerReport) {
      rstSentRaw = openerReport;
      rstSentSource = source(opener, opener);
    }

    (after || []).forEach(function (line) {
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
      theirRefs: refs
    };
  }

  function resolveMacro(text, ctx) {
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

  /* ------------------------------- exports -------------------------------- */

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function dateFromIso(iso) {
    var d = iso ? new Date(iso) : new Date();
    if (isNaN(d.getTime())) d = new Date();
    return '' + d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate());
  }

  function adifTimestamp(date) {
    var d = date || new Date();
    return '' + d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) +
      ' ' + pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds());
  }

  function adifField(tag, value) {
    if (value == null || value === '') return '';
    var s = String(value);
    var len;
    if (typeof TextEncoder !== 'undefined') len = new TextEncoder().encode(s).length;
    else len = s.length;
    return '<' + tag + ':' + len + '>' + s + '\n';
  }

  function sanitizeFilePart(value) {
    return String(value || 'chase').replace(/[^A-Za-z0-9.-]+/g, '-').replace(/^-+|-+$/g, '') || 'chase';
  }

  function refVariants(theirRefs) {
    var refs = theirRefs || [];
    var pota = refs.filter(function (r) { return r.type === 'POTA'; });
    var sota = refs.filter(function (r) { return r.type === 'SOTA'; });
    if (pota.length > 1) {
      return pota.map(function (p) { return sota.length ? [p, sota[0]] : [p]; });
    }
    if (sota.length > 1) {
      return sota.map(function (s) { return pota.length ? [pota[0], s] : [s]; });
    }
    return [refs];
  }

  function adifRecord(qso, session, myRef, refsForRecord) {
    var out = [];

    out.push(adifField('CALL', qso.call));
    out.push(adifField('QSO_DATE', String(qso.dateUtc || '').replace(/-/g, '')));
    out.push(adifField('TIME_ON', qso.timeOnUtc));
    if (qso.timeOffUtc) {
      out.push(adifField('QSO_DATE_OFF', String(qso.dateUtc || '').replace(/-/g, '')));
      out.push(adifField('TIME_OFF', qso.timeOffUtc));
    }
    out.push(adifField('MODE', qso.mode || 'CW'));
    out.push(adifField('BAND', qso.band));
    out.push(adifField('FREQ', qso.freqKhz != null ? (Number(qso.freqKhz) / 1000).toFixed(6) : ''));
    out.push(adifField('RST_SENT', qso.rstSent));
    out.push(adifField('RST_RCVD', qso.rstRcvd));
    out.push(adifField('STATION_CALLSIGN', session.myCall));
    out.push(adifField('OPERATOR', session.myCall));
    out.push(adifField('STATE', qso.theirState));
    out.push(adifField('GRIDSQUARE', qso.theirGrid));
    out.push(adifField('NAME', qso.name));
    out.push(adifField('QTH', qso.qth));
    out.push(adifField('COMMENT', qso.comment));

    if (myRef) {
      out.push(adifField('MY_SIG', myRef.type));
      out.push(adifField('MY_SIG_INFO', myRef.ref));
      if (myRef.type === 'POTA') out.push(adifField('MY_POTA_REF', myRef.ref));
      if (myRef.type === 'SOTA') out.push(adifField('MY_SOTA_REF', myRef.ref));
    }

    var pota = null;
    var sota = null;
    (refsForRecord || []).forEach(function (r) {
      if (r.type === 'POTA' && !pota) pota = r;
      if (r.type === 'SOTA' && !sota) sota = r;
    });
    if (pota) {
      out.push(adifField('SIG', 'POTA'));
      out.push(adifField('SIG_INFO', pota.ref));
    }
    if (sota) {
      if (!pota) {
        out.push(adifField('SIG', 'SOTA'));
        out.push(adifField('SIG_INFO', sota.ref));
      }
      out.push(adifField('SOTA_REF', sota.ref));
    }

    return out.filter(Boolean).join('');
  }

  function adifRecordsForQso(qso, session, myRef) {
    return refVariants(qso.theirRefs || []).map(function (refsForRecord) {
      return adifRecord(qso, session, myRef, refsForRecord);
    });
  }

  /* One ADIF per my ref. A chase session (no refs) exports one file with no
   * MY_SIG fields. */
  function buildAdif(session, qsos) {
    var live = (qsos || []).filter(function (q) { return !q.deletedAt; }).slice();
    live.sort(function (a, b) {
      return String(a.dateUtc + a.timeOnUtc).localeCompare(String(b.dateUtc + b.timeOnUtc));
    });

    var header = adifField('ADIF_VER', '3.1.4') +
      adifField('PROGRAMID', 'N7TDL') +
      adifField('CREATED_TIMESTAMP', adifTimestamp()) +
      '<EOH>\n\n';

    var base = 'n7td-' + dateFromIso(session.startedAt) + '-';
    var myRefs = session.myRefs && session.myRefs.length ? session.myRefs : [null];

    return myRefs.map(function (myRef) {
      var content = header;
      live.forEach(function (qso) {
        adifRecordsForQso(qso, session, myRef).forEach(function (record) {
          content += record + '\n';
        });
      });
      return {
        name: base + (myRef ? sanitizeFilePart(myRef.ref) : 'chase') + '.adif',
        content: content
      };
    });
  }

  function buildTranscript(session, qsos, lines) {
    var liveQsos = (qsos || []).filter(function (q) { return !q.deletedAt; });
    var payload = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      session: session,
      qsos: liveQsos,
      lines: lines || []
    };
    var firstRef = session.myRefs && session.myRefs[0] ? session.myRefs[0].ref : 'chase';
    return {
      name: 'n7td-' + dateFromIso(session.startedAt) + '-' + sanitizeFilePart(firstRef) + '.transcript.json',
      content: JSON.stringify(payload, null, 2)
    };
  }

  function lintRefs(session, qsos) {
    var out = [];
    (session.myRefs || []).forEach(function (r) {
      if (!isValidRef(r.ref, r.type)) out.push({ where: 'My ref', ref: r.ref, type: r.type });
    });
    (qsos || []).forEach(function (q) {
      if (q.deletedAt) return;
      (q.theirRefs || []).forEach(function (r) {
        if (!isValidRef(r.ref, r.type)) out.push({ where: q.call || 'Their ref', ref: r.ref, type: r.type });
      });
    });
    return out;
  }

  var Core = {
    tokenize: tokenize,
    refType: refType,
    isValidRef: isValidRef,
    extractCall: extractCall,
    findReport: findReport,
    normalizeReport: normalizeReport,
    stateAfterReport: stateAfterReport,
    stateAnywhere: stateAnywhere,
    findGrid: findGrid,
    parseTheirRefs: parseTheirRefs,
    parseRefs: parseRefs,
    deriveQso: deriveQso,
    resolveMacro: resolveMacro,
    buildAdif: buildAdif,
    buildTranscript: buildTranscript,
    lintRefs: lintRefs,
    sanitizeFilePart: sanitizeFilePart,
    dateFromIso: dateFromIso
  };

  root.Core = Core;
  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
})(typeof globalThis !== 'undefined' ? globalThis : this);
