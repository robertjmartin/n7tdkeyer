/* N7TD Logger — prototype settings.
 * Render the controls and bind changes to state.
 * Classic script; shares globals with the other files. */

'use strict';

function buildMacroEditors() {
  var wrap = $('#macroEditors');
  if (!wrap) return;
  var html = '';
  ['POTA', 'SOTA'].forEach(function (activity) {
    html += '<div class="macro-group"><h3>' + activity + '</h3><div class="macro-edit-grid">';
    for (var i = 0; i < 8; i++) {
      html += '<div class="macro-edit"><span class="fkey">F' + (i + 1) + '</span>' +
        '<input data-activity="' + activity + '" data-index="' + i + '" value="' +
        esc((db.settings.macros[activity] || [])[i] || '') + '" spellcheck="false"></div>';
    }
    html += '</div></div>';
  });
  wrap.innerHTML = html;

  wrap.addEventListener('input', function (ev) {
    var input = ev.target.closest('input[data-activity]');
    if (!input) return;
    var activity = input.dataset.activity;
    var index = Number(input.dataset.index);
    db.settings.macros[activity][index] = input.value;
    save();
    if (ui.screen === 'operate') renderMacros();
  });
}

function renderSettings() {
  var s = db.settings;
  $('#sCall').value = s.myCall;
  $('#sBand').value = s.band;
  $('#sFreq').value = s.freqKhz;
  $('#sPort').value = s.keyerPort || '';
  $('#sWpm').value = s.wpm;
  $('#sWpmVal').textContent = s.wpm + ' WPM';
  $('#sPitch').value = s.pitch;
  $('#sPitchVal').textContent = s.pitch + ' Hz';
  $('#sVol').value = s.volume;
  $('#sVolVal').textContent = s.volume + ' / 5';
  $('#sSide').checked = !!s.sidetone;
  $('#sSyncText').checked = !!s.syncText;
  $('#sSyncCell').checked = !!s.syncCell;
  $('#sServer').value = s.server;
  COLOR_KEYS.forEach(function (key) {
    var input = $('#sColor-' + key);
    if (!input) return;
    input.value = s[key];
    var out = $('#sColorVal-' + key);
    if (out) out.textContent = s[key].toUpperCase();
  });
  $('#sModeA').classList.toggle('is-on', s.iambic === 'A');
  $('#sModeB').classList.toggle('is-on', s.iambic === 'B');
  $('#keyerBadge').textContent = s.keyerPort ? 'simulated · ' + s.keyerPort : 'typing only';
}

function bindSettings() {
  $('#sCall').addEventListener('input', function (ev) {
    ev.target.value = ev.target.value.toUpperCase();
    db.settings.myCall = ev.target.value.trim();
    save();
  });
  $('#sBand').addEventListener('input', function (ev) {
    db.settings.band = ev.target.value.trim().toUpperCase();
    save();
  });
  $('#sFreq').addEventListener('input', function (ev) {
    var value = Number(ev.target.value);
    if (!isNaN(value) && value > 0) {
      db.settings.freqKhz = value;
      save();
    }
  });
  $('#sPort').addEventListener('change', function (ev) {
    if (ui.sending) stopSend();
    db.settings.keyerPort = ev.target.value;
    save();
    renderSettings();
    diag('>', db.settings.keyerPort ? 'KEYER CONNECT ' + db.settings.keyerPort : 'KEYER DISCONNECT');
  });
  $('#sModeA').addEventListener('click', function () {
    db.settings.iambic = 'A';
    save();
    renderSettings();
    diag('>', 'MODE A');
  });
  $('#sModeB').addEventListener('click', function () {
    db.settings.iambic = 'B';
    save();
    renderSettings();
    diag('>', 'MODE B');
  });
  $('#sWpm').addEventListener('input', function (ev) {
    db.settings.wpm = Number(ev.target.value);
    save();
    $('#sWpmVal').textContent = db.settings.wpm + ' WPM';
    diag('>', 'SPD ' + db.settings.wpm);
  });
  $('#sPitch').addEventListener('input', function (ev) {
    db.settings.pitch = Number(ev.target.value);
    save();
    $('#sPitchVal').textContent = db.settings.pitch + ' Hz';
  });
  $('#sVol').addEventListener('input', function (ev) {
    db.settings.volume = Number(ev.target.value);
    save();
    $('#sVolVal').textContent = db.settings.volume + ' / 5';
  });
  $('#sSide').addEventListener('change', function (ev) {
    db.settings.sidetone = ev.target.checked;
    save();
  });
  $('#sSyncText').addEventListener('change', function (ev) {
    db.settings.syncText = ev.target.checked;
    save();
  });
  $('#sSyncCell').addEventListener('change', function (ev) {
    db.settings.syncCell = ev.target.checked;
    save();
  });
  $('#sServer').addEventListener('input', function (ev) {
    db.settings.server = ev.target.value.trim();
    save();
  });
  COLOR_KEYS.forEach(function (key) {
    var input = $('#sColor-' + key);
    if (!input) return;
    input.addEventListener('input', function () {
      db.settings[key] = safeColor(input.value, DEFAULT_SETTINGS[key]);
      applyTheme();
      renderSettings();
      save();
    });
  });
  var reset = $('#btnColorReset');
  if (reset) reset.addEventListener('click', function () {
    COLOR_KEYS.forEach(function (key) { db.settings[key] = DEFAULT_SETTINGS[key]; });
    applyTheme();
    renderSettings();
    save();
    toast('Transcript colours reset.');
  });
  $('#btnCreateAcct').addEventListener('click', function () {
    toast('Sync is a placeholder in this prototype — nothing is uploaded.');
  });
  $('#btnSignIn').addEventListener('click', function () {
    toast('Sync is a placeholder in this prototype — nothing is uploaded.');
  });
}