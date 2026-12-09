import { isValidRef } from './parse.js';
import { pad2 } from './util.js';

/* N7TD Logger - ADIF and transcript exports.
 * Pure: ADIF 3.1.4, the transcript sidecar and the ref lint. */

export function dateFromIso(iso) {
  var d = iso ? new Date(iso) : new Date();
  if (isNaN(d.getTime())) d = new Date();
  return '' + d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate());
}

export function adifTimestamp(date) {
  var d = date || new Date();
  return '' + d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) +
    ' ' + pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds());
}

export function adifField(tag, value) {
  if (value == null || value === '') return '';
  var s = String(value);
  var len;
  if (typeof TextEncoder !== 'undefined') len = new TextEncoder().encode(s).length;
  else len = s.length;
  return '<' + tag + ':' + len + '>' + s + '\n';
}

export function sanitizeFilePart(value) {
  return String(value || 'chase').replace(/[^A-Za-z0-9.-]+/g, '-').replace(/^-+|-+$/g, '') || 'chase';
}

export function refVariants(theirRefs) {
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

export function adifRecord(qso, session, myRef, refsForRecord) {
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

export function adifRecordsForQso(qso, session, myRef) {
  return refVariants(qso.theirRefs || []).map(function (refsForRecord) {
    return adifRecord(qso, session, myRef, refsForRecord);
  });
}

export function buildAdif(session, qsos) {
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

export function buildTranscript(session, qsos, lines) {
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

export function lintRefs(session, qsos) {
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