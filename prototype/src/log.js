import { activeSession, exportLabel, sessionQsos, sessionTitle } from './app/selectors.js';
import { audioFactsText, audioQsoClipMs } from './audio.js';
import { lintRefs } from './domain/export/index.js';
import { isValidRef, normalizeReport, parseRefs } from './domain/parse.js';
import { exportSession } from './sessions.js';
import { updateQso } from './app/actions/log.js';
import { setEditQso, setExportAnyway } from './app/actions/ui.js';
import { db, save, toast, ui } from './state.js';
import { esc, fmtDuration, fmtStarted, nowIso } from './domain/format.js';
import { $ } from './ui/dom.js';

/* N7TD Logger — prototype log.
 * Summary, search, QSO edit/delete and ADIF export.
 * ES module: imports what it uses. */

export function currentLogList() {
  var session = activeSession();
  if (!session) return [];
  var term = ($('#logSearch') && $('#logSearch').value || '').trim().toLowerCase();
  return sessionQsos(session.id).filter(function (q) {
    if (!term) return true;
    var refs = (q.theirRefs || []).map(function (r) { return r.ref; }).join(' ');
    var hay = [q.call, q.band, q.freqKhz, q.rstSent, q.rstRcvd, q.theirState, q.theirGrid, q.dateUtc, refs].join(' ').toLowerCase();
    return hay.indexOf(term) !== -1;
  }).sort(function (a, b) {
    return String(b.dateUtc + b.timeOnUtc).localeCompare(String(a.dateUtc + a.timeOnUtc));
  });
}

export function renderLog() {
  var session = activeSession();
  $('#logGate').hidden = !!session;
  $('#logBody').hidden = !session;
  if (!session) return;

  $('#logSession').textContent = (session.activities || []).join(' · ') + ' · ' +
    sessionTitle(session) + ' · ' + session.myCall;

  var qsos = sessionQsos(session.id);
  $('#logSummary').innerHTML =
    '<div class="session-facts" style="margin:0">' +
      '<span>Activities <b>' + esc((session.activities || []).join(' · ')) + '</b></span>' +
      '<span>My refs <b>' + esc(sessionTitle(session)) + '</b></span>' +
      '<span>QSOs <b>' + qsos.length + '</b></span>' +
      '<span>Started <b>' + esc(fmtStarted(session.startedAt)) + '</b></span>' +
    '</div>' +
    '<p class="small ' + (db.exports[session.id] ? 'ok-text' : 'warn-text') + '" style="margin:.5rem 0 0">' +
      esc(exportLabel(session.id)) + ' — export is the primary backup.' +
      ' <span class="audio-fact">' + esc(audioFactsText()) + '</span>' +
    '</p>';

  var lint = lintRefs(session, qsos);
  var lintBox = $('#lintBox');
  if (!lint.length) {
    lintBox.hidden = true;
    lintBox.innerHTML = '';
  } else {
    lintBox.hidden = false;
    lintBox.innerHTML =
      '<b>Ref check</b> — these refs do not match their activity pattern. Format-only validation never blocks a QSO.' +
      '<ul>' + lint.map(function (item) {
        return '<li>' + esc(item.where) + ': <code>' + esc(item.ref) + '</code> (' + esc(item.type) + ')</li>';
      }).join('') + '</ul>' +
      '<button type="button" class="btn small-btn" data-action="export-anyway">Export anyway</button>';
  }

  renderLogTable();
}

export function renderLogTable() {
  var session = activeSession();
  if (!session) return;
  var body = $('#qsoBody');
  var rows = currentLogList();
  var html = '';

  rows.forEach(function (q) {
    if (ui.editQsoId === q.id) {
      html += '<tr class="edit-row"><td colspan="7">' + editFormHtml(q, session) + '</td></tr>';
      return;
    }
    var refs = (q.theirRefs || []).map(function (r) {
      var bad = !isValidRef(r.ref, r.type);
      return '<span class="' + (bad ? 'ref-bad' : '') + '">' + esc(r.ref) + '</span>';
    }).join(' · ');
    var parts = (q.audio || []).length;
    var clipMs = audioQsoClipMs(q);
    var clipLabel = clipMs
      ? fmtDuration(clipMs) + (parts > 1 ? ' · ' + parts + ' parts' : '')
      : '';
    html += '<tr>' +
      '<td class="mono">' + esc(q.dateUtc + ' ' + q.timeOnUtc) +
        (clipLabel ? '<div class="clip">' + esc(clipLabel) + '</div>' : '') + '</td>' +
      '<td class="mono">' + esc(q.call) + '</td>' +
      '<td class="mono">' + esc(q.band || '—') + '</td>' +
      '<td class="mono">' + esc(q.freqKhz != null ? (Number(q.freqKhz) / 1000).toFixed(3) : '—') + '</td>' +
      '<td class="mono' + (!q.rstRcvd ? ' warn' : '') + '">' + esc(q.rstSent || '—') + ' / ' + esc(q.rstRcvd || '—') + '</td>' +
      '<td class="mono">' + (refs || '—') + '</td>' +
      '<td class="actions-cell">' +
        (parts ? '<button type="button" class="btn small-btn" data-action="play-qso" data-id="' + esc(q.id) + '">Play</button> ' : '') +
        '<button type="button" class="btn small-btn" data-action="edit-qso" data-id="' + esc(q.id) + '">Edit</button> ' +
        '<button type="button" class="btn small-btn ghost" data-action="delete-qso" data-id="' + esc(q.id) + '">Delete</button>' +
      '</td>' +
    '</tr>';
  });

  body.innerHTML = html;
  var empty = $('#logEmpty');
  empty.hidden = rows.length > 0;
  empty.textContent = sessionQsos(session.id).length
    ? 'No QSOs match. Every transcript line is still there — CQ chatter is never exported.'
    : 'No QSOs in this session yet. Every transcript line is still here and stays out of the ADIF.';
}

export function editFormHtml(q, session) {
  var refs = (q.theirRefs || []).map(function (r) { return r.ref; }).join(' ');
  return '<form class="edit-form" data-edit-id="' + esc(q.id) + '">' +
    '<div class="edit-grid">' +
      '<label class="field"><span>Call</span><input name="call" value="' + esc(q.call) + '" spellcheck="false"></label>' +
      '<label class="field"><span>RST sent</span><input name="rstSent" value="' + esc(q.rstSent) + '" spellcheck="false"></label>' +
      '<label class="field"><span>RST rcvd</span><input name="rstRcvd" value="' + esc(q.rstRcvd || '') + '" spellcheck="false"></label>' +
      '<label class="field"><span>State</span><input name="state" value="' + esc(q.theirState || '') + '" maxlength="2" spellcheck="false"></label>' +
      '<label class="field"><span>Grid</span><input name="grid" value="' + esc(q.theirGrid || '') + '" maxlength="6" spellcheck="false"></label>' +
      '<label class="field"><span>Their refs</span><input name="refs" value="' + esc(refs) + '" spellcheck="false"></label>' +
      '<label class="field"><span>Comment</span><input name="comment" value="' + esc(q.comment || '') + '"></label>' +
    '</div>' +
    '<div class="row">' +
      '<button type="button" class="btn ghost" data-action="cancel-edit">Cancel</button>' +
      '<button type="submit" class="btn primary">Save</button>' +
    '</div>' +
  '</form>';
}

export function saveQsoEdit(form) {
  var id = form.dataset.editId;
  var qso = null;
  for (var i = 0; i < db.qsos.length; i++) {
    if (db.qsos[i].id === id) { qso = db.qsos[i]; break; }
  }
  if (!qso) return;
  var data = new FormData(form);
  var call = String(data.get('call') || '').trim().toUpperCase();
  if (!call) {
    toast('A callsign is required.');
    return;
  }
  var session = activeSession();
  var fallback = session && session.activities && session.activities[0] ? session.activities[0] : 'POTA';

  var rcvd = String(data.get('rstRcvd') || '').trim();
  updateQso(id, {
    call: call,
    rstSent: normalizeReport(data.get('rstSent') || '599'),
    rstRcvd: rcvd ? normalizeReport(rcvd) : '',
    theirState: String(data.get('state') || '').trim().toUpperCase() || null,
    theirGrid: String(data.get('grid') || '').trim().toUpperCase() || null,
    theirRefs: parseRefs(data.get('refs') || '', fallback),
    comment: String(data.get('comment') || '').trim() || null,
    updatedAt: nowIso()
  });
  setEditQso(null);
  setExportAnyway(false);
  save();
  renderLog();
  toast('QSO updated.');
}

export function deleteQso(id) {
  var qso = null;
  for (var i = 0; i < db.qsos.length; i++) {
    if (db.qsos[i].id === id) { qso = db.qsos[i]; break; }
  }
  if (!qso) return;
  var now = nowIso();
  updateQso(id, { deletedAt: now, updatedAt: now });
  save();
  renderLog();
  toast('QSO deleted — transcript lines stay.');
}

export function exportActiveAdif() {
  var session = activeSession();
  if (!session) return;
  var lint = lintRefs(session, sessionQsos(session.id));
  if (lint.length && !ui.exportAnyway) {
    setExportAnyway(true);
    renderLog();
    toast('Ref check needs a look — press “Export anyway”.');
    return;
  }
  setExportAnyway(false);
  exportSession(session.id, { adif: true, json: false });
}