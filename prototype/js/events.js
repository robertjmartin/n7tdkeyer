/* N7TD Logger — prototype events.
 * Tabs, keyboard, screens, input and Settings.
 * Classic script; shares globals with the other files. */

'use strict';

function bindGlobalEvents() {
  $('#tabs').addEventListener('click', function (ev) {
    var tab = ev.target.closest('.tab');
    if (tab) go(tab.dataset.screen);
  });

  document.addEventListener('click', function (ev) {
    var goto = ev.target.closest('[data-go]');
    if (goto) go(goto.dataset.go);
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.altKey && !ev.ctrlKey && !ev.metaKey) {
      var map = { Digit1: 'operate', Digit2: 'sessions', Digit3: 'log', Digit4: 'settings', Digit5: 'diagnostics' };
      if (map[ev.code]) {
        ev.preventDefault();
        go(map[ev.code]);
        return;
      }
    }
    if (ev.key === 'Shift' || ev.key === 'Control' || ev.key === 'Meta') updatePill(ev);
  });

  document.addEventListener('keyup', function (ev) {
    if (ev.key === 'Shift' || ev.key === 'Control' || ev.key === 'Meta') updatePill(ev);
  });

  window.addEventListener('blur', resetPill);

  $('#input').addEventListener('input', function (ev) {
    var input = ev.target;
    var start = input.selectionStart;
    var end = input.selectionEnd;
    var upper = input.value.toUpperCase();
    if (upper !== input.value) {
      input.value = upper;
      try { input.setSelectionRange(start, end); } catch (err) { /* ignore */ }
    }
  });

  $('#input').addEventListener('keydown', function (ev) {
    if (ui.screen !== 'operate') return;
    var key = ev.key;
    var modifier = ev.ctrlKey || ev.metaKey;

    if (key === 'Tab') {
      ev.preventDefault();
      return;
    }
    if (key === 'Enter') {
      ev.preventDefault();
      if (modifier && ev.shiftKey) sendNote();
      else if (ev.shiftKey && !modifier) sendTyped();
      else if (modifier) act();
      else commitRx();
      return;
    }
    if (key === 'Escape') {
      ev.preventDefault();
      if (!stopSend()) {
        $('#input').value = '';
      }
      resetPill();
      return;
    }
    if (modifier && /^[1-8]$/.test(key)) {
      ev.preventDefault();
      sendMacro(Number(key) - 1);
      return;
    }
    if (/^F[1-8]$/.test(key)) {
      ev.preventDefault();
      sendMacro(Number(key.slice(1)) - 1);
      return;
    }
    updatePill(ev);
  });

  $('#input').addEventListener('blur', resetPill);

  $('#composer').addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (ui.screen === 'operate') commitRx();
  });

  $('#macros').addEventListener('click', function (ev) {
    var button = ev.target.closest('[data-macro]');
    if (button) sendMacro(Number(button.dataset.macro));
  });

  $('#operateBody').addEventListener('click', function (ev) {
    if (ev.target.closest('button, a, input, select, textarea, form')) return;
    var selection = window.getSelection();
    if (selection && String(selection).length) return;
    focusInput();
  });

  $('#stationStrip').addEventListener('click', function (ev) {
    var button = ev.target.closest('[data-action]');
    if (!button) return;
    if (button.dataset.action === 'keyer') toggleKeyer();
    if (button.dataset.action === 'sync') {
      go('settings');
      setTimeout(function () { $('#acctEmail').focus(); }, 30);
    }
  });

  $('#transcript').addEventListener('scroll', function () {
    var list = $('#transcript');
    var nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 28;
    ui.follow = nearBottom;
    $('#jumpLatest').hidden = nearBottom;
  });

  $('#jumpLatest').addEventListener('click', function () {
    ui.follow = true;
    var list = $('#transcript');
    list.scrollTop = list.scrollHeight;
    $('#jumpLatest').hidden = true;
    focusInput();
  });

  /* sessions */
  $('#newSessionForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    startSession();
  });
  $('#newActivities').addEventListener('change', function () {
    updateRefHint();
    renderExportNudge();
  });
  $('#screen-sessions').addEventListener('click', function (ev) {
    var button = ev.target.closest('[data-action]');
    if (!button) return;
    var action = button.dataset.action;
    if (action === 'operate') go('operate');
    if (action === 'export-active' || action === 'export-session') {
      var id = action === 'export-active' ? (activeSession() || {}).id : button.dataset.id;
      if (id) exportSession(id);
    }
    if (action === 'enter-session') enterSession(button.dataset.id);
    if (action === 'delete-session') armDeleteSession(button.dataset.id);
  });
  $('#screen-sessions').addEventListener('input', function (ev) {
    var notes = ev.target.closest('[data-session-notes]');
    if (!notes) return;
    var session = sessionById(notes.dataset.sessionNotes);
    if (!session) return;
    session.notes = notes.value || null;
    session.updatedAt = nowIso();
    save();
  });

  /* log */
  $('#logSearch').addEventListener('input', function () {
    renderLogTable();
  });
  $('#btnExportAdif').addEventListener('click', exportActiveAdif);
  $('#btnExportJson').addEventListener('click', function () {
    var session = activeSession();
    if (session) exportSession(session.id, { adif: false, json: true });
  });
  $('#screen-log').addEventListener('click', function (ev) {
    var button = ev.target.closest('[data-action]');
    if (!button) return;
    var action = button.dataset.action;
    if (action === 'export-anyway') {
      ui.exportAnyway = true;
      exportActiveAdif();
    }
    if (action === 'edit-qso') {
      ui.editQsoId = button.dataset.id;
      renderLogTable();
      setTimeout(function () {
        var input = $('.edit-form input[name="call"]');
        if (input) input.focus();
      }, 0);
    }
    if (action === 'cancel-edit') {
      ui.editQsoId = null;
      renderLogTable();
    }
    if (action === 'delete-qso') deleteQso(button.dataset.id);
  });
  $('#screen-log').addEventListener('submit', function (ev) {
    var form = ev.target.closest('form[data-edit-id]');
    if (!form) return;
    ev.preventDefault();
    saveQsoEdit(form);
  });
  $('#screen-log').addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && ev.target.closest('form[data-edit-id]')) {
      ev.preventDefault();
      ui.editQsoId = null;
      renderLogTable();
    }
  });

  /* diagnostics */
  $('#diagForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var input = $('#diagInput');
    handleDiagCommand(input.value);
    input.value = '';
    input.focus();
  });
  $('#btnConnect').addEventListener('click', toggleKeyer);
  $('#btnDiagClear').addEventListener('click', function () {
    db.diag = [];
    save();
    renderDiagnostics();
  });

  bindSettings();
}