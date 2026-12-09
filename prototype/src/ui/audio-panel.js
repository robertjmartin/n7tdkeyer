/* N7TD Logger — audio surfaces.
 * The station-strip chip, the Settings audio section, the take list and the
 * playback bar. They read the public audio state and nothing else; recording
 * and playback stay in the platform modules.
 */

import { audioState } from '../audio.js';
import { activeSession } from '../app/selectors.js';
import { db, ui } from '../state.js';
import { esc, fmtBytes, fmtDuration, fmtTime, pad2 } from '../domain/format.js';
import { $ } from './dom.js';

export function audioFactsText() {
  var total = 0;
  var bytes = 0;
  audioState.takes.forEach(function (take) {
    total += Number(take.durationMs) || 0;
    bytes += Number(take.bytes) || 0;
  });
  if (!audioState.takes.length) return 'No audio for this session';
  return 'Audio ' + fmtDuration(total) + ' · ' + fmtBytes(bytes);
}

export function audioElapsedText() {
  if (!audioState.startedAt) return '00:00';
  var ms = Math.max(0, Date.now() - Date.parse(audioState.startedAt));
  var total = Math.floor(ms / 1000);
  return pad2(Math.floor(total / 60)) + ':' + pad2(total % 60);
}

export function audioChipText() {
  if (audioState.status === 'recording') return 'REC ' + audioElapsedText();
  if (audioState.status === 'unavailable') return 'No audio';
  if (audioState.takes.length) return 'Paused';
  return 'No audio';
}

export function audioChipSubText() {
  if (audioState.status === 'recording') return 'Pause';
  if (audioState.status === 'unavailable') return 'Mic off';
  if (audioState.takes.length) return 'Resume';
  return '';
}

export function audioChipState() {
  if (audioState.status === 'recording') return 'rec';
  if (audioState.status === 'unavailable') return 'off';
  return audioState.takes.length ? 'paused' : 'off';
}

export function audioChipHtml() {
  var state = audioChipState();
  var title = audioState.status === 'recording'
    ? 'Session audio is recording — click to pause'
    : audioState.takes.length
      ? 'Recording paused — click to resume'
      : 'No audio for this session';
  return '<button type="button" class="chip" data-action="audio" data-state="' + state + '" title="' + esc(title) + '">' +
    '<span class="dot"></span><span class="ks-value">' + esc(audioChipText()) + '</span>' +
    '<span class="ks-sub">' + esc(audioChipSubText()) + '</span>' +
  '</button>';
}

export function audioUpdateChip() {
  var chip = document.querySelector('#stationStrip [data-action="audio"]');
  if (!chip) return;
  chip.dataset.state = audioChipState();
  chip.title = audioState.status === 'recording'
    ? 'Session audio is recording — click to pause'
    : audioState.takes.length
      ? 'Recording paused — click to resume'
      : 'No audio for this session';
  var value = chip.querySelector('.ks-value');
  var sub = chip.querySelector('.ks-sub');
  if (value) value.textContent = audioChipText();
  if (sub) sub.textContent = audioChipSubText();
}

export function audioEndLabel(reason) {
  var labels = {
    manual: 'paused',
    'session-left': 'left session',
    'device-lost': 'input lost',
    interrupted: 'phone slept',
    'app-closed': 'app closed',
    error: 'encoder error'
  };
  return labels[reason] || (reason ? reason : 'recording');
}

export function renderAudioSettings() {
  var record = $('#sRecordAudio');
  if (record) record.checked = db.settings.recordAudio !== false;

  var select = $('#sAudioInput');
  var permit = $('#btnMicPermit');
  if (select) {
    var options = '<option value="">Default input</option>';
    audioState.devices.forEach(function (device, index) {
      if (!device.deviceId) return;
      options += '<option value="' + esc(device.deviceId) + '">' +
        esc(device.label || 'Input ' + (index + 1)) + '</option>';
    });
    select.innerHTML = options;
    select.value = db.settings.audioInput || '';
    select.disabled = audioState.permission !== 'granted' && !audioState.devices.some(function (d) { return d.label; });
  }
  if (permit) permit.hidden = audioState.permission !== 'unknown';

  var pad = $('#sPad');
  if (pad) {
    pad.value = db.settings.linePadding;
    var out = $('#sPadVal');
    if (out) out.textContent = Number(db.settings.linePadding).toFixed(1) + ' s';
  }

  var facts = $('#audioFacts');
  if (facts) facts.textContent = audioFactsText();

  var badge = $('#audioBadge');
  if (badge) {
    badge.textContent = audioState.status === 'recording'
      ? 'recording'
      : audioState.takes.length ? 'paused' : 'off';
  }

  var remove = $('#btnAudioDeleteAll');
  if (remove) {
    var session = activeSession();
    var armed = !!(ui.deleteArm && session && ui.deleteArm.id === 'audio:' + session.id);
    remove.textContent = armed ? 'Confirm delete audio' : "Delete this session's audio";
    remove.classList.toggle('danger', armed);
  }

  renderTakeList();
}

export function renderTakeList() {
  var wrap = $('#takeList');
  if (!wrap) return;
  var session = activeSession();
  if (!session || !audioState.takes.length) {
    wrap.innerHTML = '';
    return;
  }
  wrap.innerHTML = audioState.takes.slice().reverse().map(function (take) {
    var index = audioState.takes.indexOf(take) + 1;
    return '<div class="take-row">' +
      '<span class="take-name mono">Take ' + index + '</span>' +
      '<span class="small muted">' + esc(fmtTime(take.startedAt)) + ' · ' +
        esc(fmtDuration(take.durationMs)) + ' · ' + esc(fmtBytes(take.bytes || 0)) + '</span>' +
      '<span class="small">' + esc(audioEndLabel(take.endReason)) + '</span>' +
      '<button type="button" class="btn small-btn ghost" data-action="delete-take" data-id="' +
        esc(take.id) + '">Delete</button>' +
    '</div>';
  }).join('');
}

export function renderPlaybackBar() {
  var bar = $('#playbackBar');
  if (!bar) return;
  var session = activeSession();
  var hasTakes = audioState.takes.length > 0;
  if (!session || (!hasTakes && audioState.status !== 'recording')) {
    bar.hidden = true;
    bar.innerHTML = '';
    return;
  }
  bar.hidden = false;

  var playing = audioState.playing;
  var recording = audioState.status === 'recording';
  var position = '0:00';
  var total = '0:00';
  if (playing) {
    total = fmtDuration(playing.to);
    position = fmtDuration(audioState.positionMs);
  } else {
    var last = audioState.takes[audioState.takes.length - 1];
    total = fmtDuration(last ? last.durationMs : 0);
  }

  var takeLabel = '';
  if (playing) {
    var index = -1;
    audioState.takes.forEach(function (take, at) { if (take.id === playing.take) index = at; });
    if (index >= 0) takeLabel = 'Take ' + (index + 1) + ' of ' + audioState.takes.length;
  } else if (audioState.takes.length) {
    takeLabel = 'Take ' + audioState.takes.length + ' of ' + audioState.takes.length;
  }

  bar.innerHTML =
    '<button type="button" class="btn small-btn" data-audio="play"' + (recording ? ' disabled' : '') + '>' +
      (playing ? 'Pause' : 'Play') + '</button>' +
    '<button type="button" class="btn small-btn" data-audio="record">' +
      (recording ? 'Pause recording' : 'Resume') + '</button>' +
    '<span class="pb-pos mono">' + esc(position) + ' / ' + esc(total) + '</span>' +
    (takeLabel ? '<span class="pb-take small muted">' + esc(takeLabel) + '</span>' : '') +
    (playing ? '<span class="pb-mode small">' + esc(playing.label) + '</span>' : '') +
    '<span class="grow"></span>' +
    '<span class="small muted pb-hint">' + (recording ? 'Pause recording to listen back' : 'Ctrl+↑ ↓ · Ctrl+Space') + '</span>' +
    '<button type="button" class="btn small-btn ghost" data-audio="prev" title="Ctrl+↑">Prev</button>' +
    '<button type="button" class="btn small-btn ghost" data-audio="next" title="Ctrl+↓">Next</button>';
}
