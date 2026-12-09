import { activeSession, exportLabel, sessionById, sessionLines, sessionQsos, sessionTitle } from './app/selectors.js';
import { go } from './app.js';
import { audioDownloadTake, audioLeaveSession, audioState } from './audio.js';
import { buildAdif, buildTranscript } from './domain/export/index.js';
import { renderLog } from './log.js';
import { resetPill } from './operate.js';
import { parseRefs, refType } from './domain/parse.js';
import { db, save, toast, ui } from './state.js';
import { esc, fmtStarted, nowIso, uid } from './domain/format.js';
import { $, $$, download } from './ui/dom.js';

/* N7TD Logger — prototype sessions.
 * Start, enter, delete and export sessions.
 * ES module: imports what it uses. */

export function renderSessions() {
  var session = activeSession();
  var activeWrap = $('#activeSession');
  var listWrap = $('#sessionList');

  if (session) {
    activeWrap.innerHTML =
      '<article class="session-card">' +
        '<div class="session-top"><div><span class="badge active">Active</span> <strong>' + esc(sessionTitle(session)) + '</strong></div>' +
          '<span class="muted small">Started ' + esc(fmtStarted(session.startedAt)) + '</span></div>' +
        '<div class="session-facts">' +
          '<span>Activities <b>' + esc((session.activities || []).join(' · ')) + '</b></span>' +
          '<span>QSOs <b>' + sessionQsos(session.id).length + '</b></span>' +
          '<span class="' + (db.exports[session.id] ? 'ok-text' : 'warn-text') + '">' + esc(exportLabel(session.id)) + '</span>' +
        '</div>' +
        '<div class="session-notes">' +
          '<label class="field"><span>Notes</span><input data-session-notes="' + esc(session.id) + '" value="' + esc(session.notes || '') + '" placeholder="Activation notes — optional"></label>' +
        '</div>' +
        '<div class="row" style="margin-top:.65rem">' +
          '<button type="button" class="btn primary" data-action="operate">Operate</button>' +
          '<button type="button" class="btn" data-action="export-active">Export</button>' +
        '</div>' +
      '</article>';
  } else {
    activeWrap.innerHTML = '<p class="empty-note">No active session. Start one below, or enter one from the list.</p>';
  }

  var others = db.sessions.filter(function (s) { return !s.deletedAt && s.id !== db.activeSessionId; });
  others.sort(function (a, b) { return String(b.startedAt).localeCompare(String(a.startedAt)); });

  if (!others.length) {
    listWrap.innerHTML = '<h2 style="margin:1rem 0 .5rem">Past sessions</h2><p class="empty-note">No other sessions yet.</p>';
  } else {
    var html = '<h2 style="margin:1rem 0 .5rem">Past sessions</h2><div class="session-list">';
    others.forEach(function (s) {
      var qsos = sessionQsos(s.id).length;
      var armed = ui.deleteArm && ui.deleteArm.id === s.id;
      html += '<article class="session-row">' +
        '<div class="session-main"><div class="session-title">' + esc(sessionTitle(s)) + '</div>' +
          '<div class="session-facts">' +
            '<span>Activities <b>' + esc((s.activities || []).join(' · ')) + '</b></span>' +
            '<span>Started ' + esc(fmtStarted(s.startedAt)) + '</span>' +
            '<span>QSOs <b>' + qsos + '</b></span>' +
            '<span class="' + (db.exports[s.id] ? 'ok-text' : 'warn-text') + '">' + esc(exportLabel(s.id)) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="row">' +
          '<button type="button" class="btn small-btn" data-action="enter-session" data-id="' + esc(s.id) + '">Enter</button>' +
          '<button type="button" class="btn small-btn" data-action="export-session" data-id="' + esc(s.id) + '">Export</button>' +
          '<button type="button" class="btn small-btn ' + (armed ? 'danger' : 'ghost') + '" data-action="delete-session" data-id="' + esc(s.id) + '">' +
            (armed ? 'Confirm delete (' + qsos + ' QSO' + (qsos === 1 ? '' : 's') + ')' : 'Delete') +
          '</button>' +
        '</div>' +
      '</article>';
    });
    html += '</div>';
    listWrap.innerHTML = html;
  }

  var callInput = $('#newMyCall');
  if (callInput && document.activeElement !== callInput) callInput.value = db.settings.myCall || '';
  var checked = $$('#newActivities input:checked');
  if (!checked.length && $$('#newActivities input[value="POTA"]')[0]) {
    $$('#newActivities input[value="POTA"]')[0].checked = true;
  }
  updateRefHint();
  renderExportNudge();
}

export function updateRefHint() {
  var activities = $$('#newActivities input:checked').map(function (el) { return el.value; });
  var hint = $('#newRefHint');
  if (!hint) return;
  if (!activities.length) {
    hint.textContent = 'Choose at least one activity.';
    return;
  }
  var bits = activities.map(function (a) {
    return a === 'POTA' ? 'POTA: K-1234, VE-5678' : 'SOTA: W7A/PE-001';
  });
  hint.textContent = bits.join(' · ') + '. Format-only — a bad ref is flagged at export, never blocked.';
}

export function renderExportNudge() {
  var nudge = $('#exportNudge');
  var session = activeSession();
  if (!nudge) return;
  if (!session || db.exports[session.id]) {
    nudge.hidden = true;
    nudge.innerHTML = '';
    return;
  }
  nudge.hidden = false;
  nudge.innerHTML = '<span>The current session <b>' + esc(sessionTitle(session)) + '</b> · ' +
    sessionQsos(session.id).length + ' QSOs has no export.</span>' +
    '<button type="button" class="btn small-btn" data-action="export-active">Export it first</button>';
}

export function startSession() {
  var session = activeSession();
  if (session && ui.openQso) {
    toast('Log the open QSO before changing sessions.');
    return;
  }
  if (ui.sending) {
    toast('Stop the send before changing sessions.');
    return;
  }
  var myCall = $('#newMyCall').value.trim().toUpperCase();
  var activities = $$('#newActivities input:checked').map(function (el) { return el.value; });
  var refs = parseRefs($('#newRefs').value, activities[0]);
  var notes = $('#newNotes').value.trim();

  if (!myCall) {
    toast('My call is required.');
    $('#newMyCall').focus();
    return;
  }
  if (!activities.length) {
    toast('Choose at least one activity.');
    return;
  }

  var myRefs = refs.map(function (r) {
    var type = refType(r.ref) || activities[0];
    return { type: type, ref: r.ref };
  });

  /* Leaving the recording behind is a take ending, not an edit to a log. */
  audioLeaveSession();

  var now = nowIso();
  var newSession = {
    id: uid(),
    activities: activities,
    myCall: myCall,
    myRefs: myRefs,
    startedAt: now,
    notes: notes || null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null
  };
  db.sessions.push(newSession);
  db.activeSessionId = newSession.id;
  db.settings.myCall = myCall;
  ui.openQso = null;
  ui.editQsoId = null;
  ui.exportAnyway = false;
  ui.rxStartedAt = null;
  ui.rxAudioFrom = null;
  ui.cursorLineId = null;
  ui.correctingId = null;
  var input = $('#input');
  if (input) input.value = '';
  resetPill();
  save();
  $('#newRefs').value = '';
  $('#newNotes').value = '';
  go('operate');
  toast('Session started.');
}

export function enterSession(id) {
  if (ui.openQso) {
    toast('Log the open QSO before changing sessions.');
    return;
  }
  if (ui.sending) {
    toast('Stop the send before changing sessions.');
    return;
  }
  var session = sessionById(id);
  if (!session) return;
  audioLeaveSession();
  db.activeSessionId = session.id;
  ui.openQso = null;
  ui.editQsoId = null;
  ui.exportAnyway = false;
  ui.rxStartedAt = null;
  ui.rxAudioFrom = null;
  ui.cursorLineId = null;
  ui.correctingId = null;
  var input = $('#input');
  if (input) input.value = '';
  resetPill();
  save();
  go('operate');
  toast('Entered ' + sessionTitle(session));
}

export function armDeleteSession(id) {
  var now = Date.now();
  if (ui.deleteArm && ui.deleteArm.id === id && now - ui.deleteArm.at < 5000) {
    deleteSession(id);
    return;
  }
  ui.deleteArm = { id: id, at: now };
  renderSessions();
  setTimeout(function () {
    if (ui.deleteArm && ui.deleteArm.id === id) {
      ui.deleteArm = null;
      if (ui.screen === 'sessions') renderSessions();
    }
  }, 5000);
}

export function deleteSession(id) {
  var session = sessionById(id);
  if (!session) return;
  if (session.id === db.activeSessionId && ui.openQso) {
    toast('Log the open QSO before deleting its session.');
    return;
  }
  var now = nowIso();
  session.deletedAt = now;
  session.updatedAt = now;
  db.qsos.forEach(function (q) {
    if (q.sessionId === id && !q.deletedAt) {
      q.deletedAt = now;
      q.updatedAt = now;
    }
  });
  if (db.activeSessionId === id) db.activeSessionId = null;
  ui.deleteArm = null;
  save();
  renderSessions();
  toast('Session deleted — transcript lines are kept.');
}

export function exportSession(id, options) {
  options = options || {};
  var session = sessionById(id);
  if (!session) return;
  var qsos = sessionQsos(id);
  var files = [];
  if (options.audio) {
    var takes = audioState.takes.filter(function (take) { return take.sessionId === id; });
    if (!takes.length) {
      toast('This session has no audio.');
      return;
    }
    takes.forEach(function (take, index) {
      setTimeout(function () { audioDownloadTake(session, take, index + 1); }, index * 300);
    });
    toast('Audio export started.');
    return;
  }
  if (options.adif !== false) {
    files = buildAdif(session, qsos);
    files.forEach(function (file, index) {
      setTimeout(function () { download(file.name, file.content, 'text/plain;charset=utf-8'); }, index * 300);
    });
  }
  if (options.json !== false) {
    var sidecar = buildTranscript(session, qsos, sessionLines(id));
    setTimeout(function () {
      download(sidecar.name, sidecar.content, 'application/json');
    }, (options.adif !== false ? files.length * 300 : 0) + 40);
  }
  db.exports[id] = nowIso();
  save();
  if (ui.screen === 'sessions') renderSessions();
  if (ui.screen === 'log') renderLog();
  toast('Export started.');
}