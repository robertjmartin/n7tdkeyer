import { activeSession } from '../../../app/selectors.js';
import { COLOR_KEYS, DEFAULT_SETTINGS, safeColor } from '../../../domain/model.js';
import { audioDeleteSessionAudio, audioDeleteTake, audioEndTake, audioRequestPermission, audioState, audioTest, renderAudioSettings } from '../../../audio.js';
import { stopSend } from '../../../composer.js';
import { USB_PORT, keyerConnect, keyerDisconnect, keyerSetting } from '../../../app/keyer-link.js';
import { farnsworthLabel, renderSettings } from '../../../settings.js';
import { applyTheme, db, save, toast, ui } from '../../../state.js';
import { $ } from '../../dom.js';

/* N7TD Logger — Settings screen bindings.
 * Every control writes to db.settings immediately; there is no Save button. */

export function bindSettingsControls() {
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
    /* Read the pick first: disconnecting the old port repaints Settings, and
     * that repaint writes the stored port — the old one — back into the
     * select, so reading it afterwards would undo the choice. */
    var picked = ev.target.value;
    if (ui.sending) stopSend();
    keyerDisconnect();
    db.settings.keyerPort = picked;
    save();
    keyerConnect();
    renderSettings();
  });
  $('#sModeA').addEventListener('click', function () {
    db.settings.iambic = 'A';
    save();
    renderSettings();
    keyerSetting('MODE A');
  });
  $('#sModeB').addEventListener('click', function () {
    db.settings.iambic = 'B';
    save();
    renderSettings();
    keyerSetting('MODE B');
  });
  $('#sWpm').addEventListener('input', function (ev) {
    db.settings.wpm = Number(ev.target.value);
    save();
    $('#sWpmVal').textContent = db.settings.wpm + ' WPM';
    keyerSetting('SPD ' + db.settings.wpm);
  });
  $('#sFspd').addEventListener('input', function (ev) {
    db.settings.farnsworth = Number(ev.target.value);
    save();
    $('#sFspdVal').textContent = farnsworthLabel(db.settings.farnsworth);
    keyerSetting('FSPD ' + (db.settings.farnsworth > 0 ? db.settings.farnsworth : 'off'));
  });
  $('#sPitch').addEventListener('input', function (ev) {
    db.settings.pitch = Number(ev.target.value);
    save();
    $('#sPitchVal').textContent = db.settings.pitch + ' Hz';
    keyerSetting('TONE ' + db.settings.pitch);
  });
  $('#sVol').addEventListener('input', function (ev) {
    db.settings.volume = Number(ev.target.value);
    save();
    $('#sVolVal').textContent = db.settings.volume + ' / 5';
    keyerSetting('VOL ' + db.settings.volume);
  });
  $('#sSide').addEventListener('change', function (ev) {
    db.settings.sidetone = ev.target.checked;
    save();
    keyerSetting('SIDE ' + (db.settings.sidetone ? 'on' : 'off'));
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
  $('#sRecordAudio').addEventListener('change', function (ev) {
    db.settings.recordAudio = ev.target.checked;
    save();
    if (!db.settings.recordAudio && audioState.status === 'recording') audioEndTake('manual');
    renderAudioSettings();
  });
  $('#sAudioInput').addEventListener('change', function (ev) {
    db.settings.audioInput = ev.target.value;
    save();
    if (audioState.status === 'recording') toast('The input changes on the next take.');
  });
  $('#btnMicPermit').addEventListener('click', audioRequestPermission);
  $('#sPad').addEventListener('input', function (ev) {
    db.settings.linePadding = Number(ev.target.value);
    save();
    renderAudioSettings();
  });
  $('#btnAudioTest').addEventListener('click', audioTest);
  $('#btnAudioDeleteAll').addEventListener('click', function () {
    var session = activeSession();
    if (!session || !audioState.takes.length) {
      toast('This session has no audio.');
      return;
    }
    var now = Date.now();
    if (ui.deleteArm && ui.deleteArm.id === 'audio:' + session.id && now - ui.deleteArm.at < 5000) {
      audioDeleteSessionAudio();
      return;
    }
    ui.deleteArm = { id: 'audio:' + session.id, at: now };
    renderAudioSettings();
    toast('Press again to delete this session\u2019s audio.');
  });
  $('#takeList').addEventListener('click', function (ev) {
    var button = ev.target.closest('[data-action="delete-take"]');
    if (button) audioDeleteTake(button.dataset.id);
  });
}
