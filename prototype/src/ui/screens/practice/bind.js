/* N7TD Logger — Practice screen bindings.
 * Every control writes the run's settings immediately; Start reads them. */

import { go } from '../../../app.js';
import { practiceStart, practiceStop } from '../../../app/practice.js';
import { updateSettings } from '../../../app/actions/log.js';
import { repaint } from '../../../app/actions/ui.js';
import { db, save } from '../../../state.js';
import { $ } from '../../dom.js';

function savePractice(patch) {
  var next = Object.assign({}, db.settings.practice, patch);
  updateSettings({ practice: next });
  save();
}

function label(selector, value) {
  var el = $(selector);
  if (el) el.textContent = value;
}

export function bindPractice() {
  var screen = $('#screen-practice');
  if (!screen) return;

  $('#pActivity').addEventListener('change', function (ev) {
    savePractice({ activity: ev.target.value === 'SOTA' ? 'SOTA' : 'POTA' });
  });
  $('#pFormat').addEventListener('change', function (ev) {
    savePractice({ format: ev.target.value });
  });
  $('#pCall').addEventListener('input', function (ev) {
    ev.target.value = ev.target.value.toUpperCase();
    updateSettings({ myCall: ev.target.value.trim() });
    save();
  });
  $('#pRef').addEventListener('input', function (ev) {
    ev.target.value = ev.target.value.toUpperCase();
    savePractice({ myRef: ev.target.value.trim() });
  });
  $('#pPileup').addEventListener('input', function (ev) {
    savePractice({ pileup: Number(ev.target.value) });
    label('#pPileupVal', ev.target.value);
  });
  $('#pPool').addEventListener('input', function (ev) {
    savePractice({ poolSize: Number(ev.target.value) });
    label('#pPoolVal', ev.target.value);
  });
  $('#pSpeedMin').addEventListener('input', function (ev) {
    savePractice({ speedMin: Number(ev.target.value) });
    label('#pSpeedMinVal', ev.target.value + ' WPM');
  });
  $('#pSpeedMax').addEventListener('input', function (ev) {
    savePractice({ speedMax: Number(ev.target.value) });
    label('#pSpeedMaxVal', ev.target.value + ' WPM');
  });
  $('#pPitchMin').addEventListener('input', function (ev) {
    savePractice({ pitchMin: Number(ev.target.value) });
    label('#pPitchMinVal', ev.target.value + ' Hz');
  });
  $('#pPitchMax').addEventListener('input', function (ev) {
    savePractice({ pitchMax: Number(ev.target.value) });
    label('#pPitchMaxVal', ev.target.value + ' Hz');
  });
  $('#pPatience').addEventListener('input', function (ev) {
    savePractice({ patienceSec: Number(ev.target.value) });
    label('#pPatienceVal', ev.target.value + ' s');
  });

  $('#btnPracticeStart').addEventListener('click', function () {
    if (practiceStart()) go('operate');
  });
  $('#btnPracticeStop').addEventListener('click', function () {
    practiceStop('stopped');
  });
  $('#btnPracticeAgain').addEventListener('click', function () {
    if (practiceStart()) go('operate');
  });
  $('#screen-practice').addEventListener('click', function (ev) {
    if (ev.target.closest('[data-action="practice-stop"]')) practiceStop('stopped');
    if (ev.target.closest('[data-action="practice-start"]')) {
      if (practiceStart()) go('operate');
    }
  });
  repaint('practice');
}
