/* N7TD Logger — Practice screen and the Operate strip.
 * The screen holds the controls; the strip is the only new chrome on Operate
 * and exists only while a run is active. */

import { practiceState } from '../../../app/practice.js';
import { db } from '../../../state.js';
import { esc } from '../../../domain/format.js';
import { $ } from '../../dom.js';

function setValue(selector, value) {
  var el = $(selector);
  if (!el || document.activeElement === el) return;
  el.value = value;
}

function setText(selector, value) {
  var el = $(selector);
  if (el) el.textContent = value;
}

export function renderPractice() {
  var settings = db.settings.practice;
  setValue('#pActivity', settings.activity);
  setValue('#pCall', db.settings.myCall);
  setValue('#pRef', settings.myRef);
  setValue('#pFormat', settings.format);
  setValue('#pPileup', settings.pileup);
  setValue('#pPool', settings.poolSize);
  setValue('#pSpeedMin', settings.speedMin);
  setValue('#pSpeedMax', settings.speedMax);
  setValue('#pPitchMin', settings.pitchMin);
  setValue('#pPitchMax', settings.pitchMax);
  setValue('#pPatience', settings.patienceSec);

  setText('#pPileupVal', String(settings.pileup));
  setText('#pPoolVal', String(settings.poolSize));
  setText('#pSpeedMinVal', settings.speedMin + ' WPM');
  setText('#pSpeedMaxVal', settings.speedMax + ' WPM');
  setText('#pPitchMinVal', settings.pitchMin + ' Hz');
  setText('#pPitchMaxVal', settings.pitchMax + ' Hz');
  setText('#pPatienceVal', settings.patienceSec + ' s');

  var setup = $('#practiceSetup');
  var run = $('#practiceRun');
  if (setup) setup.hidden = practiceState.active;
  if (run) run.hidden = !practiceState.active && !practiceState.summary;
  setText('#practiceBadge', practiceState.active ? 'live' : 'idle');
  setText('#practiceRunBadge', practiceState.active ? 'live' : 'stopped');

  var facts = $('#practiceRunFacts');
  if (facts) {
    if (practiceState.active) {
      facts.textContent = practiceState.format + ' · pileup ' + practiceState.pileup +
        ' · ' + practiceState.speed.min + '–' + practiceState.speed.max + ' WPM' +
        ' · ' + practiceState.pitch.min + '–' + practiceState.pitch.max + ' Hz' +
        ' · patience ' + practiceState.patience + ' s' +
        ' · ' + practiceState.waiting.length + ' waiting';
    } else {
      facts.textContent = 'No run.';
    }
  }

  var summary = $('#practiceSummary');
  if (summary) {
    var s = practiceState.summary;
    summary.innerHTML = s
      ? '<p class="hint-line">QSOs <b>' + s.qsos + '</b> · lines copied <b>' + s.lines +
        '</b> · wrong tokens <b>' + s.errors + '</b> · callers lost <b>' + s.lost + '</b></p>'
      : '';
  }

  var again = $('#btnPracticeAgain');
  if (again) again.hidden = practiceState.active || !practiceState.summary;
}

function shortestClock() {
  if (!practiceState.waiting.length) return null;
  var soonest = Infinity;
  practiceState.waiting.forEach(function (entry) {
    if (entry.until < soonest) soonest = entry.until;
  });
  return Math.max(0, Math.ceil((soonest - Date.now()) / 1000));
}

export function renderPracticeStrip() {
  var el = $('#practiceStrip');
  if (!el) return;
  if (!practiceState.active) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  el.hidden = false;

  var bits = ['<span class="ps-title">Practice</span>'];
  if (practiceState.step === 'cq') bits.push('<span class="ps-state">ready</span>');
  else if (practiceState.step === 'call') bits.push('<span class="ps-state">' + practiceState.waiting.length + ' waiting</span>');
  else if (practiceState.step === 'report') bits.push('<span class="ps-state">copy their report</span>');
  else if (practiceState.step === 'close') bits.push('<span class="ps-state">log it</span>');

  var clock = shortestClock();
  if (clock != null && practiceState.step === 'call') {
    bits.push('<span class="ps-clock">' + clock + 's</span>');
  }
  if (practiceState.note) bits.push('<span class="ps-note">' + esc(practiceState.note) + '</span>');
  if (practiceState.lastHeard) {
    bits.push('<span class="ps-heard">' + esc(practiceState.lastHeard.call) + ' · ' +
      practiceState.lastHeard.wpm + ' WPM · ' + practiceState.lastHeard.pitch + ' Hz</span>');
  }
  if (practiceState.lastCheck) {
    var check = practiceState.lastCheck;
    var got = check.received ? check.received.trim().split(/\s+/).filter(Boolean).length : 0;
    var want = check.expected ? check.expected.split(/\s+/).length : 0;
    bits.push('<span class="ps-check">Copy ' + got + '/' + want + ' · ' +
      Math.round(check.accuracy * 100) + '%</span>');
    check.mistakes.slice(0, 4).forEach(function (mistake) {
      /* A missed token is the same blue chip the transcript draws, so a partial
       * miss and a wholly missed line read alike. */
      bits.push('<span class="ps-miss' + (mistake.kind === 'missing' ? ' is-missing' : '') + '">' +
        esc(mistake.kind) + ' ' + esc(mistake.expected || mistake.got || '') + '</span>');
    });
  }
  el.innerHTML = bits.join('');
}
