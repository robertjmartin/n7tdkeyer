import { activeSession, sessionLines } from './app/selectors.js';
import { dateFromIso, sanitizeFilePart } from './domain/export/index.js';
import { focusLinePane, renderLinePane, selectLine, selectedLine } from './linepane.js';
import { renderLog } from './log.js';
import { renderStation } from './operate.js';
import { source } from './domain/parse.js';
import { setLineAudio } from './app/actions/log.js';
import { setCorrecting, setCursorLine, setDeleteArm, setRxAudioFrom } from './app/actions/ui.js';
import { registerSlice } from './app/store.js';
import { db, toast, ui } from './state.js';
import { MORSE_CODES } from './domain/keyer-text.js';
import { audioDeleteTakeRows, audioSweepOrphans, audioTakeBlob, audioTakesForSession } from './platform/audio/audio-repository.js';
import { Devices } from './platform/audio/devices.js';
import { Player } from './platform/audio/player.js';
import { Recorder } from './platform/audio/recorder.js';
import { audioChipHtml, audioFactsText, audioUpdateChip, renderAudioSettings, renderPlaybackBar } from './ui/audio-panel.js';

/* The surfaces live in ui/audio-panel.js; the screens still reach them through
 * this module, which owns the audio state. */
export { audioChipHtml, audioFactsText, renderAudioSettings, renderPlaybackBar };
import { noticeLine, renderTranscript } from './transcript.js';
import { fmtTime, nowIso } from './domain/format.js';
import { $, downloadBlob } from './ui/dom.js';

/* N7TD Logger — prototype session audio.
 * Recording in takes, chunk storage, spans, padded playback, QSO clips and
 * audio export. Local only: audio lives in its own database, outside the log.
 * ES module: imports what it uses. */

/* Recording, playback and the microphone are platform modules now. This
 * module is where their events become log lines and screens, so the public
 * state is a plain facade over them: no MediaRecorder, no <audio> element and
 * no timers leak into it, and it serialises cleanly. */

var recorder = new Recorder({
  settings: function () { return db.settings; },
  activeSessionId: function () { return db.activeSessionId; },
  emit: onRecorder
});
var devices = new Devices({
  settings: function () { return db.settings; },
  busy: function () { return recorder.busy(); },
  emit: onDevices
});
var player = new Player({
  takeById: audioTakeById,
  emit: onPlayer
});

/* Leaving a recording session and entering the next one overlap while the
 * old take is stopping; the new take starts as soon as it has. */
var pendingStart = false;

export var audioState = {
  get status() { return recorder.status; },
  get note() { return recorder.note; },
  get takeId() { return recorder.takeId; },
  get startedAt() { return recorder.startedAt; },
  get endReason() { return recorder.endReason; },
  get playing() { return player.playing(); },
  get permission() { return devices.permission; },
  get devices() { return devices.devices; },
  get testBusy() { return devices.testBusy; },
  get positionMs() { return player.positionMs(); },
  takes: [],
  bytes: 0
};

registerSlice('audio', audioState);


export var AUDIO_END_TEXT = {
  manual: 'Recording paused',
  'session-left': 'Recording stopped · left session',
  'device-lost': 'Recording stopped · input lost',
  interrupted: 'Recording stopped · phone slept',
  'app-closed': 'Recording stopped · app closed',
  error: 'Recording stopped · encoder error'
};

/* ---------------------------------------------------------------- */
/* Platform events                                                   */

function onRecorder(event) {
  if (event.type === 'change') { renderAudioSurfaces(); return; }
  if (event.type === 'tick') { audioUpdateChip(); return; }
  if (event.type === 'started') { onTakeStarted(event); return; }
  if (event.type === 'take-updated') { syncTake(event.take); return; }
  if (event.type === 'finished') { onTakeFinished(event); return; }
  if (event.type === 'denied') {
    noticeLine('Recording stopped · permission refused');
    renderAudioSurfaces();
  }
}

function onTakeStarted(event) {
  var take = event.take;
  /* A new session starts its own take list; nothing from the last one is
   * shown against it. */
  if (audioState.takes.length && audioState.takes[0].sessionId !== take.sessionId) {
    audioState.takes = [];
    audioState.bytes = 0;
  }
  audioState.takes.push(take);
  var count = audioState.takes.length;
  noticeLine(count > 1 ? 'Recording · take ' + count : 'Recording · session audio on');
  renderAudioSurfaces();
}

function syncTake(take) {
  for (var i = 0; i < audioState.takes.length; i++) {
    if (audioState.takes[i].id === take.id) { audioState.takes[i] = take; break; }
  }
}

function onTakeFinished(event) {
  var leaving = event.endReason === 'session-left';
  if (event.sessionId && event.sessionId === db.activeSessionId && !leaving) {
    audioLoadSession(event.sessionId).then(function () {
      var sentence = AUDIO_END_TEXT[event.endReason] || 'Recording stopped';
      if (event.endReason === 'manual') sentence += ' · ' + fmtTime(nowIso()).slice(0, 5);
      noticeLine(sentence);
      renderAudioSurfaces();
    });
  } else {
    /* The take belongs to a session that is no longer active: the new session
     * must not inherit its chip, its playback bar or its span lookups. */
    audioState.takes = [];
    audioState.bytes = 0;
    renderAudioSurfaces();
  }

  if (pendingStart) {
    pendingStart = false;
    setTimeout(function () { audioStart(); }, 0);
  }
}

function onDevices(event) {
  if (event.type === 'permission') {
    if (ui.screen === 'settings') renderAudioSettings();
    return;
  }
  if (event.type === 'permission-denied') { toast('Microphone permission refused.'); return; }
  if (event.type === 'test-busy') { toast('Pause recording to test the input.'); return; }
  if (event.type === 'test-started') { toast('Recording 5 s…'); return; }
  if (event.type === 'test-unavailable') { toast('No microphone on this origin.'); return; }
  if (event.type === 'test-empty') { toast('Nothing recorded.'); return; }
  if (event.type === 'test-error') { toast('Microphone unavailable.'); return; }
  if (event.type === 'test-blob') { player.playBlob(event.blob); }
}

function onPlayer() {
  if (ui.screen === 'operate') renderPlaybackBar();
  else if (ui.screen === 'settings') renderAudioSettings();
  else if (ui.screen === 'log') renderLog();
}

/* ---------------------------------------------------------------- */
/* Storage                                                           */

export function audioTakeById(id) {
  for (var i = 0; i < audioState.takes.length; i++) {
    if (audioState.takes[i].id === id) return audioState.takes[i];
  }
  return null;
}

export function audioLoadSession(sessionId) {
  return audioTakesForSession(sessionId).then(function (takes) {
    audioState.takes = takes;
    audioState.bytes = takes.reduce(function (sum, take) {
      return sum + (Number(take.bytes) || 0);
    }, 0);
    return takes;
  });
}

export function audioHydrate() {
  var session = activeSession();
  if (!session) {
    audioState.takes = [];
    audioState.bytes = 0;
    renderAudioSurfaces();
    return Promise.resolve(audioState.takes);
  }
  return audioLoadSession(session.id).then(function (takes) {
    renderAudioSurfaces();
    return takes;
  });
}

/* A take still open at the next start was cut off by the app going away: the
 * repository closes it and the log gets one notice about it. */
export function audioSweep() {
  return audioSweepOrphans().then(function (orphans) {
    if (orphans.some(function (take) { return take.sessionId === db.activeSessionId; })) {
      noticeLine('Recording stopped · app closed');
    }
  });
}

export function audioExtension(mimeType) {
  var mime = String(mimeType || '');
  if (/^audio\/mp4/i.test(mime)) return 'm4a';
  if (/^audio\/ogg/i.test(mime)) return 'ogg';
  return 'webm';
}

export function audioDownloadTake(session, take, index) {
  return audioTakeBlob(take.id, take.mimeType).then(function (blob) {
    if (!blob) return false;
    var firstRef = session.myRefs && session.myRefs[0] ? session.myRefs[0].ref : 'audio';
    var name = 'n7td-' + dateFromIso(session.startedAt) + '-' + sanitizeFilePart(firstRef) +
      '-t' + (index || 1) + '.' + audioExtension(take.mimeType);
    downloadBlob(name, blob);
    return true;
  });
}

/* ---------------------------------------------------------------- */
/* Recording                                                         */

/* The audio clock that feeds the encoder, never the wall clock. */
export function audioOffsetNow() {
  return recorder.offsetNow();
}

export function audioStart() {
  var session = activeSession();
  if (!session || !db.settings.recordAudio) return Promise.resolve(false);
  /* Leaving a recording session and entering the next one overlap while the
   * old take is stopping; the new take starts as soon as it has. */
  if (recorder.status === 'stopping') {
    pendingStart = true;
    return Promise.resolve(false);
  }
  return recorder.start(session.id).then(function (started) {
    if (started) {
      devices.permission = 'granted';
      renderAudioSurfaces();
    }
    return started;
  });
}

export function audioEndTake(reason) {
  recorder.end(reason);
}

export function audioPause() {
  audioEndTake('manual');
}

export function audioLeaveSession() {
  audioStop();
  if (audioState.status === 'recording') {
    noticeLine('Recording stopped · left session');
    audioEndTake('session-left');
  }
}

/* ---------------------------------------------------------------- */
/* Spans                                                             */

export function audioCharDurationMs(char, wpm) {
  var pattern = MORSE_CODES[String(char || '').charAt(0).toUpperCase()];
  if (!pattern) return 0;
  var units = 0;
  for (var i = 0; i < pattern.length; i++) {
    units += pattern.charAt(i) === '-' ? 3 : 1;
    if (i < pattern.length - 1) units += 1;
  }
  return Math.round(units * (1200 / Math.max(5, Number(wpm) || 25)));
}

/* A TXAPP or TXKEY arrives when the token finished keying, so the window's
 * start is that moment minus the character's own duration at the speed the
 * app pushed. Every later confirmation moves the end. */
export function audioTxToken(line, text) {
  if (!line || audioState.status !== 'recording' || !audioState.takeId) return;
  var duration = audioCharDurationMs(text, db.settings.wpm);
  if (!duration) return;
  var now = audioOffsetNow();
  if (now == null) return;
  if (!line.audio || line.audio.take !== audioState.takeId) {
    setLineAudio(line.id, { take: audioState.takeId, from: Math.max(0, now - duration), to: now });
  } else {
    setLineAudio(line.id, {
      take: line.audio.take,
      from: line.audio.from,
      to: Math.max(line.audio.to || 0, now)
    });
  }
}

export function audioMarkRxStart() {
  if (audioState.status !== 'recording') return;
  if (ui.rxAudioFrom != null) return;
  var now = audioOffsetNow();
  if (now != null) setRxAudioFrom(now);
}

export function audioRxSpan() {
  if (audioState.status !== 'recording' || !audioState.takeId) return null;
  var to = audioOffsetNow();
  var from = ui.rxAudioFrom;
  if (to == null) return null;
  if (from == null) from = to;
  return {
    take: audioState.takeId,
    from: Math.max(0, Math.min(from, to)),
    to: Math.max(from, to)
  };
}

export function lineHasAudio(line) {
  return !!(line && line.audio && line.audio.take && audioTakeById(line.audio.take));
}

/* One resolver, used by every playback path and the clip export: the stored
 * span is the exact window, playback widens it by the padding setting and
 * clamps it to its own take. */
export function audioResolveSpan(span) {
  if (!span || !span.take) return null;
  var take = audioTakeById(span.take);
  if (!take) return null;
  var padding = Math.max(0, Math.min(2, Number(db.settings.linePadding) || 0)) * 1000;
  var duration = Math.max(Number(take.durationMs) || 0, Number(span.to) || 0);
  var from = Math.max(0, (Number(span.from) || 0) - padding);
  var to = Math.min(duration, (span.to == null ? duration : Number(span.to)) + padding);
  if (to <= from) to = Math.min(duration, from + 250);
  return { take: take.id, from: from, to: to };
}

export function audioLineParts(line) {
  var part = audioResolveSpan(line && line.audio);
  return part ? [part] : [];
}

export function audioQsoParts(qso) {
  var out = [];
  ((qso && qso.audio) || []).forEach(function (span) {
    var part = audioResolveSpan(span);
    if (part) out.push(part);
  });
  return out;
}

export function audioQsoClipMs(qso) {
  return audioQsoParts(qso).reduce(function (sum, part) {
    return sum + Math.max(0, part.to - part.from);
  }, 0);
}

export function audioSessionParts(startLine) {
  var session = activeSession();
  if (!session) return [];
  var lines = sessionLines(session.id);
  var at = 0;
  lines.forEach(function (line, index) { if (startLine && line.id === startLine.id) at = index; });

  var first = null;
  var firstIndex = -1;
  for (var i = at; i < lines.length; i++) {
    if (lineHasAudio(lines[i])) { first = lines[i]; firstIndex = i; break; }
  }
  if (!first) return [];

  var take = audioTakeById(first.audio.take);
  var firstPart = audioResolveSpan(first.audio);
  var parts = [];
  if (take && firstPart) {
    parts.push({ take: take.id, from: firstPart.from, to: Math.max(firstPart.to, Number(take.durationMs) || 0) });
  }

  var seen = {};
  if (take) seen[take.id] = true;
  for (var j = firstIndex; j < lines.length; j++) {
    var line = lines[j];
    if (!lineHasAudio(line) || seen[line.audio.take]) continue;
    var next = audioTakeById(line.audio.take);
    if (!next) continue;
    seen[next.id] = true;
    parts.push({ take: next.id, from: 0, to: Math.max(Number(next.durationMs) || 0, Number(line.audio.to) || 0) });
  }
  return parts;
}

/* ---------------------------------------------------------------- */
/* Playback                                                          */

export function audioBusy() {
  return audioState.status === 'recording' || audioState.status === 'stopping' || audioState.status === 'starting';
}

export function audioPlayParts(parts, label, mode) {
  if (audioBusy()) {
    toast('Pause recording to listen back.');
    return false;
  }
  parts = (parts || []).filter(Boolean);
  if (!parts.length) {
    toast('No audio for that line.');
    return false;
  }
  audioStop();
  if (!player.play(parts, label, mode)) return false;
  renderAudioSurfaces();
  return true;
}

export function audioStop() {
  var wasPlaying = !!player.playing();
  player.stop();
  if (!wasPlaying) renderPlaybackBar();
  else renderAudioSurfaces();
}

export function audioPlayLine(line) {
  return audioPlayParts(audioLineParts(line), 'Line', 'line');
}

export function audioPlayQso(qso) {
  return audioPlayParts(audioQsoParts(qso), 'QSO', 'qso');
}

/* ---------------------------------------------------------------- */
/* Review cursor and corrections                                     */

export function audioSetCursor(lineId) {
  setCursorLine(lineId);
  if (ui.screen === 'operate') renderTranscript();
}

export function audioReviewMove(delta) {
  var session = activeSession();
  if (!session) return;
  var lines = sessionLines(session.id).filter(lineHasAudio);
  if (!lines.length) {
    toast('No audio in this session.');
    return;
  }
  var at = -1;
  lines.forEach(function (line, index) { if (line.id === ui.cursorLineId) at = index; });
  var next = at === -1
    ? (delta > 0 ? 0 : lines.length - 1)
    : Math.min(lines.length - 1, Math.max(0, at + delta));
  audioSetCursor(lines[next].id);
  audioPlayLine(lines[next]);
}

export function audioReviewToggle() {
  if (audioState.playing) {
    audioStop();
    return;
  }
  var session = activeSession();
  if (!session) return;
  var lines = sessionLines(session.id).filter(lineHasAudio);
  if (!lines.length) {
    toast('No audio in this session.');
    return;
  }
  var start = null;
  lines.forEach(function (line) { if (line.id === ui.cursorLineId) start = line; });
  if (!start) start = lines[lines.length - 1];
  audioPlayParts(audioSessionParts(start), 'Session', 'session');
}

export function audioCorrect() {
  var session = activeSession();
  if (!session) return;
  var lines = sessionLines(session.id);
  if (!lines.length) return;
  var line = null;
  lines.forEach(function (item) { if (item.id === ui.cursorLineId) line = item; });
  if (!line) line = lines[lines.length - 1];
  if (!line) return;
  if (line.dir !== 'rx') {
    toast('Only RX lines can be corrected.');
    return;
  }
  if (ui.sending) {
    toast('Stop the send before correcting.');
    return;
  }
  setCorrecting(line.id);
  audioSetCursor(line.id);
  selectLine(line.id);
  renderLinePane(true);
  focusLinePane();
}

export function audioReplaySelected() {
  var line = selectedLine();
  if (!line) return;
  if (!lineHasAudio(line)) {
    toast('No audio for this line.');
    return;
  }
  audioPlayLine(line);
}

export function toggleAudio() {
  if (audioState.status === 'recording') {
    audioPause();
    return;
  }
  if (!db.settings.recordAudio) {
    toast('Recording is off in Settings.');
    return;
  }
  if (!activeSession()) return;
  audioStart();
}

export function renderAudioSurfaces() {
  if (ui.screen === 'operate') {
    renderStation();
    renderPlaybackBar();
  }
  if (ui.screen === 'settings') renderAudioSettings();
  if (ui.screen === 'log') renderLog();
}

/* ---------------------------------------------------------------- */
/* Inputs, test and deletion                                         */

export function audioRefreshDevices() {
  return devices.refresh();
}

export function audioRequestPermission() {
  devices.request();
}

export function audioTest() {
  devices.test();
}

export function audioDeleteTake(id) {
  var take = audioTakeById(id);
  if (!take) return;
  audioStop();
  audioDeleteTakeRows(take).then(function () {
    return audioHydrate();
  }).then(function () {
    renderAudioSettings();
    toast('Take deleted.');
  });
}

export function audioDeleteSessionAudio() {
  var session = activeSession();
  if (!session) return;
  audioStop();
  var takes = audioState.takes.slice();
  if (!takes.length) {
    toast('This session has no audio.');
    return;
  }
  setDeleteArm(null);
  var chain = Promise.resolve();
  takes.forEach(function (take) {
    chain = chain.then(function () { return audioDeleteTakeRows(take); });
  });
  chain.then(function () { return audioHydrate(); }).then(function () {
    renderAudioSurfaces();
    toast('Session audio deleted.');
  });
}
