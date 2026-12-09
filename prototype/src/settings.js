import { updateMacro } from './app/actions/log.js';
import { COLOR_KEYS } from './domain/model.js';
import { renderAudioSettings } from './audio.js';
import { USB_PORT, keyer } from './app/keyer-link.js';
import { renderMacros } from './operate.js';
import { db, save, ui } from './state.js';
import { esc } from './domain/format.js';
import { $ } from './ui/dom.js';

/* N7TD Logger — prototype settings.
 * Render the controls and bind changes to state.
 * ES module: imports what it uses. */

export function buildMacroEditors() {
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
    updateMacro(activity, index, input.value);
    save();
    if (ui.screen === 'operate') renderMacros();
  });
}

/* Farnsworth is written as a speed, with `off` for the byte that means no
 * stretching, so the control and the Keyer's CFG read back the same thing. */
export function farnsworthLabel(value) {
  var wpm = Number(value);
  return wpm > 0 ? wpm + ' WPM' : 'off';
}

export function renderSettings() {
  var s = db.settings;
  $('#sCall').value = s.myCall;
  $('#sBand').value = s.band;
  $('#sFreq').value = s.freqKhz;
  $('#sPort').value = s.keyerPort || '';
  $('#sWpm').value = s.wpm;
  $('#sWpmVal').textContent = s.wpm + ' WPM';
  $('#sFspd').value = s.farnsworth;
  $('#sFspdVal').textContent = farnsworthLabel(s.farnsworth);
  $('#sPitch').value = s.pitch;
  $('#sPitchVal').textContent = s.pitch + ' Hz';
  $('#sVol').value = s.volume;
  $('#sVolVal').textContent = s.volume + ' / 5';
  $('#sSide').checked = !!s.sidetone;
  COLOR_KEYS.forEach(function (key) {
    var input = $('#sColor-' + key);
    if (!input) return;
    input.value = s[key];
    var out = $('#sColorVal-' + key);
    if (out) out.textContent = s[key].toUpperCase();
  });
  $('#sModeA').classList.toggle('is-on', s.iambic === 'A');
  $('#sModeB').classList.toggle('is-on', s.iambic === 'B');
  $('#keyerBadge').textContent = keyerBadgeText();
  renderAudioSettings();
}

export function keyerBadgeText() {
  if (!db.settings.keyerPort) return 'typing only';
  var kind = db.settings.keyerPort === USB_PORT ? 'usb' : 'simulated';
  if (keyer.state === 'ready') return kind + ' · ready';
  if (keyer.state === 'opening') return kind + ' · connecting';
  if (keyer.state === 'error') return kind + ' · ' + (keyer.note || 'error');
  return kind + ' · not connected';
}


/* The Settings controls' event bindings live with the screen in
 * ui/screens/settings/bind.js; this module only renders and holds the
 * farnsworth label shared with the bind file. */
