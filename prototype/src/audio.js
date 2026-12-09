import { activeSession, sessionLines } from './app/selectors.js';
import { dateFromIso, sanitizeFilePart } from './domain/export/index.js';
import { focusLinePane, renderLinePane, selectLine, selectedLine } from './linepane.js';
import { renderLog } from './log.js';
import { renderStation } from './operate.js';
import { source } from './domain/parse.js';
import { db, toast, ui } from './state.js';
import { noticeLine, renderTranscript } from './transcript.js';
import { esc, fmtBytes, fmtDuration, fmtTime, nowIso, pad2, uid } from './domain/format.js';
import { $, downloadBlob } from './ui/dom.js';

/* N7TD Logger — prototype session audio.
 * Recording in takes, chunk storage, spans, padded playback, QSO clips and
 * audio export. Local only: audio lives in its own database, outside the log.
 * ES module: imports what it uses. */

export var AUDIO_DB = 'n7td-audio';
export var AUDIO_DB_VERSION = 1;
export var AUDIO_INTERVAL_MS = 1000;
export var AUDIO_BITS_PER_SECOND = 10000;

export var audioDb = null;

export var audioState = {
  status: 'idle',        // idle | starting | recording | stopping | unavailable
  note: '',
  takeId: null,
  startedAt: null,
  originMs: 0,
  ctx: null,
  stream: null,
  source: null,
  recorder: null,
  mimeType: '',
  firstTimecode: null,
  seq: 0,
  pendingChunk: null,
  lastFrom: 0,
  lastTo: 0,
  lastChunkAt: 0,
  durationMs: 0,
  endMs: 0,
  chunkBytes: 0,
  tick: null,
  endReason: null,
  finished: false,
  permission: 'unknown',
  devices: [],
  takes: [],
  bytes: 0,
  playing: null,
  testBusy: false,
  pendingStart: false
};

export var MORSE_CODES = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.',
  H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.',
  O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-',
  V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-',
  5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
  '/': '-..-.', '?': '..--..', '.': '.-.-.-', ',': '--..--',
  '-': '-....-', '(': '-.--.', ')': '-.--.-', '=': '-...-', '+': '.-.-.',
  ':': '---...', '_': '..--.-', '"': '.-..-.', "'": '.----.', '@': '.--.-.'
};

export var AUDIO_END_TEXT = {
  manual: 'Recording paused',
  'session-left': 'Recording stopped · left session',
  'device-lost': 'Recording stopped · input lost',
  interrupted: 'Recording stopped · phone slept',
  'app-closed': 'Recording stopped · app closed',
  error: 'Recording stopped · encoder error'
};

/* ---------------------------------------------------------------- */
/* Storage                                                           */

export function audioOpenDb() {
  if (audioDb) return Promise.resolve(audioDb);
  if (typeof indexedDB === 'undefined' || !indexedDB) {
    return Promise.reject(new Error('Audio storage is unavailable'));
  }
  return new Promise(function (resolve, reject) {
    var request;
    try {
      request = indexedDB.open(AUDIO_DB, AUDIO_DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }
    request.onupgradeneeded = function () {
      var db = request.result;
      if (!db.objectStoreNames.contains('takes')) {
        db.createObjectStore('takes', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('chunks')) {
        var chunks = db.createObjectStore('chunks', { keyPath: 'key' });
        chunks.createIndex('takeId', 'takeId', { unique: false });
      }
    };
    request.onsuccess = function () {
      audioDb = request.result;
      resolve(audioDb);
    };
    request.onerror = function () {
      reject(request.error || new Error('Audio storage failed'));
    };
  });
}

export function audioPut(storeName, value) {
  return audioOpenDb().then(function () {
    return new Promise(function (resolve, reject) {
      var request = audioDb.transaction(storeName, 'readwrite').objectStore(storeName).put(value);
      request.onsuccess = function () { resolve(); };
      request.onerror = function () { reject(request.error); };
    });
  });
}

export function audioTakeById(id) {
  for (var i = 0; i < audioState.takes.length; i++) {
    if (audioState.takes[i].id === id) return audioState.takes[i];
  }
  return null;
}

export function audioLoadSession(sessionId) {
  return audioOpenDb().then(function () {
    return new Promise(function (resolve) {
      var request = audioDb.transaction('takes', 'readonly').objectStore('takes').getAll();
      request.onsuccess = function () {
        audioState.takes = (request.result || []).filter(function (take) {
          return take && take.sessionId === sessionId;
        }).sort(function (a, b) {
          return String(a.startedAt || '').localeCompare(String(b.startedAt || ''));
        });
        audioState.bytes = audioState.takes.reduce(function (sum, take) {
          return sum + (Number(take.bytes) || 0);
        }, 0);
        resolve(audioState.takes);
      };
      request.onerror = function () { resolve(audioState.takes); };
    });
  }).catch(function () {
    audioState.takes = [];
    audioState.bytes = 0;
    return audioState.takes;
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
 * only end it can be given is the end of its last flushed chunk. */
export function audioSweep() {
  return audioOpenDb().then(function () {
    return new Promise(function (resolve) {
      var request = audioDb.transaction('takes', 'readonly').objectStore('takes').getAll();
      request.onsuccess = function () {
        var orphans = (request.result || []).filter(function (take) { return take && !take.endedAt; });
        var chain = Promise.resolve();
        orphans.forEach(function (take) {
          take.endReason = 'app-closed';
          take.endedAt = new Date(Date.parse(take.startedAt) + Math.max(0, Number(take.durationMs) || 0)).toISOString();
          chain = chain.then(function () { return audioPut('takes', take); });
        });
        chain.then(function () {
          if (orphans.some(function (take) { return take.sessionId === db.activeSessionId; })) {
            noticeLine('Recording stopped · app closed');
          }
          resolve();
        }, resolve);
      };
      request.onerror = function () { resolve(); };
    });
  }).catch(function () {});
}

export function audioTakeBlob(takeId) {
  return audioOpenDb().then(function () {
    return new Promise(function (resolve) {
      var store = audioDb.transaction('chunks', 'readonly').objectStore('chunks');
      var request = store.index('takeId').getAll(takeId);
      request.onsuccess = function () {
        var chunks = (request.result || []).sort(function (a, b) { return a.seq - b.seq; });
        var take = audioTakeById(takeId);
        if (!chunks.length) { resolve(null); return; }
        resolve(new Blob(chunks.map(function (chunk) { return chunk.blob; }), {
          type: take ? take.mimeType : 'audio/webm'
        }));
      };
      request.onerror = function () { resolve(null); };
    });
  }).catch(function () { return null; });
}

export function audioExtension(mimeType) {
  var mime = String(mimeType || '');
  if (/^audio\/mp4/i.test(mime)) return 'm4a';
  if (/^audio\/ogg/i.test(mime)) return 'ogg';
  return 'webm';
}

export function audioDownloadTake(session, take, index) {
  return audioTakeBlob(take.id).then(function (blob) {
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
  if (audioState.status !== 'recording' || !audioState.ctx) return null;
  return Math.max(0, Math.round(audioState.ctx.currentTime * 1000 - audioState.originMs));
}

export function audioMicConstraints() {
  var audio = {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    channelCount: 1
  };
  if (db.settings.audioInput) audio.deviceId = { exact: db.settings.audioInput };
  return { audio: audio };
}

export function audioPickMimeType() {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
  if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) return 'audio/webm;codecs=opus';
  if (MediaRecorder.isTypeSupported('audio/webm')) return 'audio/webm';
  return '';
}

export function audioStart() {
  var session = activeSession();
  if (!session || !db.settings.recordAudio) return Promise.resolve(false);
  /* Leaving a recording session and entering the next one overlap while the
   * old take is stopping; the new take starts as soon as it has. */
  if (audioState.status === 'stopping') {
    audioState.pendingStart = true;
    return Promise.resolve(false);
  }
  if (audioState.status === 'recording' || audioState.status === 'starting') {
    return Promise.resolve(false);
  }
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    audioState.status = 'unavailable';
    audioState.note = 'No audio';
    renderAudioSurfaces();
    return Promise.resolve(false);
  }

  audioState.status = 'starting';
  renderAudioSurfaces();

  return navigator.mediaDevices.getUserMedia(audioMicConstraints()).then(function (stream) {
    if (session.id !== db.activeSessionId) {
      stream.getTracks().forEach(function (track) { track.stop(); });
      audioState.status = 'idle';
      renderAudioSurfaces();
      return false;
    }
    var AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) throw new Error('No AudioContext');
    var ctx = new AudioCtx();
    var source = ctx.createMediaStreamSource(stream);
    var dest = ctx.createMediaStreamDestination();
    dest.channelCount = 1;
    dest.channelCountMode = 'explicit';
    source.connect(dest);

    var mime = audioPickMimeType();
    var options = { audioBitsPerSecond: AUDIO_BITS_PER_SECOND };
    if (mime) options.mimeType = mime;
    var recorder = new MediaRecorder(dest.stream, options);

    audioState.status = 'recording';
    audioState.permission = 'granted';
    audioState.stream = stream;
    audioState.ctx = ctx;
    audioState.source = source;
    audioState.recorder = recorder;
    audioState.mimeType = recorder.mimeType || mime || 'audio/webm';
    audioState.takeId = uid();
    audioState.startedAt = nowIso();
    audioState.originMs = ctx.currentTime * 1000;
    audioState.firstTimecode = null;
    audioState.seq = 0;
    audioState.pendingChunk = null;
    audioState.lastFrom = 0;
    audioState.lastTo = 0;
    audioState.lastChunkAt = performance.now();
    audioState.chunkBytes = 0;
    audioState.endMs = 0;
    audioState.endReason = null;
    audioState.finished = false;
    audioState.pendingStart = false;
    /* A new session starts its own take list; nothing from the last one is
     * shown against it. */
    if (audioState.takes.length && audioState.takes[0].sessionId !== session.id) {
      audioState.takes = [];
      audioState.bytes = 0;
    }

    var take = {
      id: audioState.takeId,
      sessionId: session.id,
      mimeType: audioState.mimeType,
      sampleRate: 48000,
      startedAt: audioState.startedAt,
      durationMs: 0,
      endedAt: null,
      endReason: null,
      bytes: 0
    };
    audioState.takes.push(take);
    audioPut('takes', take).catch(function () {});

    recorder.ondataavailable = audioChunk;
    recorder.onerror = function () { audioEndTake('error'); };
    recorder.onstop = function () { audioFinish(audioState.endReason || 'manual'); };

    /* A stopped input track is the one cause the platform reports cleanly. */
    stream.getTracks().forEach(function (track) {
      track.addEventListener('ended', function () { audioEndTake('device-lost'); });
    });
    if (typeof stream.oninactive !== 'undefined' || 'oninactive' in stream) {
      stream.oninactive = function () { audioEndTake('device-lost'); };
    }

    recorder.start(AUDIO_INTERVAL_MS);

    audioState.tick = setInterval(audioUpdateChip, 500);
    noticeLine(audioState.takes.filter(function (t) { return t.sessionId === session.id; }).length > 1
      ? 'Recording · take ' + audioState.takes.filter(function (t) { return t.sessionId === session.id; }).length
      : 'Recording · session audio on');
    renderAudioSurfaces();
    return true;
  }).catch(function () {
    audioState.status = 'unavailable';
    audioState.note = 'No audio';
    audioState.stream = null;
    audioState.recorder = null;
    renderAudioSurfaces();
    noticeLine('Recording stopped · permission refused');
    return false;
  });
}

export function audioChunk(ev) {
  /* The final chunk arrives while the recorder is stopping: keep it. */
  if (audioState.status !== 'recording' && audioState.status !== 'stopping') return;
  if (!ev || !ev.data || !ev.data.size) return;
  if (audioState.firstTimecode == null) {
    if (ev.timecode == null) {
      audioEndTake('error');
      return;
    }
    audioState.firstTimecode = ev.timecode;
  }
  var from = Math.max(0, ev.timecode - audioState.firstTimecode);

  if (audioState.pendingChunk) {
    audioState.pendingChunk.toMs = from;
    audioState.lastTo = from;
    audioPut('chunks', audioState.pendingChunk).catch(function () {});
  }

  audioState.pendingChunk = {
    key: audioState.takeId + ':' + audioState.seq,
    takeId: audioState.takeId,
    seq: audioState.seq,
    fromMs: from,
    toMs: null,
    blob: ev.data
  };
  audioState.seq += 1;
  audioState.lastFrom = from;
  audioState.lastChunkAt = performance.now();
  audioState.chunkBytes += ev.data.size;

  var take = audioTakeById(audioState.takeId);
  if (take) {
    /* The newest chunk is still open, so its end is the recording's own
     * position now; the next chunk or the take's end will close it exactly. */
    var live = audioOffsetNow();
    take.durationMs = Math.max(from, audioState.lastTo, live == null ? 0 : live);
    take.bytes = audioState.chunkBytes;
    audioPut('takes', take).catch(function () {});
  }
}

export function audioEndTake(reason) {
  if (audioState.status !== 'recording') return;
  var live = audioOffsetNow();
  audioState.endMs = live == null ? 0 : live;
  audioState.status = 'stopping';
  audioState.endReason = reason;
  var recorder = audioState.recorder;
  if (!recorder || recorder.state === 'inactive') {
    audioFinish(reason);
    return;
  }
  try {
    recorder.stop();
  } catch (err) {
    audioFinish(reason);
  }
}

export function audioFinish(reason) {
  if (audioState.finished) return;
  audioState.finished = true;
  clearInterval(audioState.tick);
  audioState.tick = null;

  var takeId = audioState.takeId;
  var pending = audioState.pendingChunk;
  var endMs = Math.max(audioState.lastTo, audioState.lastFrom, audioState.endMs);
  if (pending) {
    pending.toMs = endMs;
    audioPut('chunks', pending).catch(function () {});
  }
  audioState.pendingChunk = null;
  audioState.durationMs = endMs;

  if (audioState.stream) {
    audioState.stream.getTracks().forEach(function (track) {
      try { track.stop(); } catch (err) { /* ignore */ }
    });
  }
  if (audioState.ctx) {
    try { audioState.ctx.close(); } catch (err) { /* ignore */ }
  }

  var take = audioTakeById(takeId);
  if (take) {
    take.durationMs = endMs;
    take.bytes = audioState.chunkBytes;
    take.endReason = reason;
    take.endedAt = reason === 'app-closed'
      ? new Date(Date.parse(take.startedAt) + endMs).toISOString()
      : nowIso();
    audioPut('takes', take).catch(function () {});
  }

  var sessionId = take ? take.sessionId : db.activeSessionId;
  audioState.status = 'idle';
  audioState.takeId = null;
  audioState.recorder = null;
  audioState.ctx = null;
  audioState.source = null;
  audioState.stream = null;
  audioState.pendingChunk = null;

  var leaving = reason === 'session-left';
  if (sessionId && sessionId === db.activeSessionId && !leaving) {
    audioLoadSession(sessionId).then(function () {
      var sentence = AUDIO_END_TEXT[reason] || 'Recording stopped';
      if (reason === 'manual') sentence += ' · ' + fmtTime(nowIso()).slice(0, 5);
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

  if (audioState.pendingStart) {
    audioState.pendingStart = false;
    setTimeout(function () { audioStart(); }, 0);
  }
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
    line.audio = { take: audioState.takeId, from: Math.max(0, now - duration), to: now };
  } else {
    line.audio.to = Math.max(line.audio.to || 0, now);
  }
}

export function audioMarkRxStart() {
  if (audioState.status !== 'recording') return;
  if (ui.rxAudioFrom != null) return;
  var now = audioOffsetNow();
  if (now != null) ui.rxAudioFrom = now;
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
  var player = {
    parts: parts,
    index: 0,
    label: label || 'Line',
    mode: mode || 'line',
    el: null,
    url: null,
    part: null,
    stopped: false
  };
  audioState.playing = player;
  audioPlayNextPart(player);
  renderAudioSurfaces();
  return true;
}

export function audioPlayNextPart(player) {
  if (audioState.playing !== player || player.stopped) return;
  if (player.index >= player.parts.length) {
    audioStop();
    return;
  }
  var part = player.parts[player.index];
  player.index += 1;
  player.part = part;

  audioTakeBlob(part.take).then(function (blob) {
    if (!blob || audioState.playing !== player || player.stopped) {
      audioPlayNextPart(player);
      return;
    }
    if (player.url) URL.revokeObjectURL(player.url);
    player.url = URL.createObjectURL(blob);
    var el = new Audio(player.url);
    player.el = el;

    var started = false;
    function begin() {
      if (started) return;
      started = true;
      try { el.currentTime = Math.max(0, part.from) / 1000; } catch (err) { /* ignore */ }
      var played = el.play();
      if (played && played.catch) played.catch(function () { /* autoplay refusal is quiet */ });
      renderPlaybackBar();
    }

    el.addEventListener('loadedmetadata', begin);
    el.addEventListener('timeupdate', function () {
      if (audioState.playing !== player) return;
      if (el.currentTime * 1000 >= part.to) {
        el.pause();
        if (player.url) URL.revokeObjectURL(player.url);
        player.url = null;
        audioPlayNextPart(player);
        return;
      }
      renderPlaybackBar();
    });
    el.addEventListener('ended', function () {
      if (audioState.playing !== player) return;
      audioPlayNextPart(player);
    });
    el.addEventListener('error', function () {
      if (audioState.playing !== player) return;
      audioPlayNextPart(player);
    });
    setTimeout(begin, 60);
    renderPlaybackBar();
  });
}

export function audioStop() {
  var player = audioState.playing;
  audioState.playing = null;
  if (!player) {
    renderPlaybackBar();
    return;
  }
  player.stopped = true;
  if (player.el) {
    try { player.el.pause(); } catch (err) { /* ignore */ }
  }
  if (player.url) URL.revokeObjectURL(player.url);
  renderAudioSurfaces();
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
  ui.cursorLineId = lineId;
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
  ui.correctingId = line.id;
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

/* ---------------------------------------------------------------- */
/* Rendering                                                         */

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

  var player = audioState.playing;
  var recording = audioState.status === 'recording';
  var position = '0:00';
  var total = '0:00';
  if (player && player.part) {
    total = fmtDuration(player.part.to);
    position = player.el
      ? fmtDuration(Math.max(0, player.el.currentTime * 1000))
      : fmtDuration(player.part.from);
  } else {
    var last = audioState.takes[audioState.takes.length - 1];
    total = fmtDuration(last ? last.durationMs : 0);
  }

  var takeLabel = '';
  if (player && player.part) {
    var index = -1;
    audioState.takes.forEach(function (take, at) { if (take.id === player.part.take) index = at; });
    if (index >= 0) takeLabel = 'Take ' + (index + 1) + ' of ' + audioState.takes.length;
  } else if (audioState.takes.length) {
    takeLabel = 'Take ' + audioState.takes.length + ' of ' + audioState.takes.length;
  }

  bar.innerHTML =
    '<button type="button" class="btn small-btn" data-audio="play"' + (recording ? ' disabled' : '') + '>' +
      (player ? 'Pause' : 'Play') + '</button>' +
    '<button type="button" class="btn small-btn" data-audio="record">' +
      (recording ? 'Pause recording' : 'Resume') + '</button>' +
    '<span class="pb-pos mono">' + esc(position) + ' / ' + esc(total) + '</span>' +
    (takeLabel ? '<span class="pb-take small muted">' + esc(takeLabel) + '</span>' : '') +
    (player ? '<span class="pb-mode small">' + esc(player.label) + '</span>' : '') +
    '<span class="grow"></span>' +
    '<span class="small muted pb-hint">' + (recording ? 'Pause recording to listen back' : 'Ctrl+↑ ↓ · Ctrl+Space') + '</span>' +
    '<button type="button" class="btn small-btn ghost" data-audio="prev" title="Ctrl+↑">Prev</button>' +
    '<button type="button" class="btn small-btn ghost" data-audio="next" title="Ctrl+↓">Next</button>';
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
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    audioState.permission = 'denied';
    return Promise.resolve([]);
  }
  return navigator.mediaDevices.enumerateDevices().then(function (list) {
    audioState.devices = list.filter(function (device) { return device.kind === 'audioinput'; });
    if (audioState.devices.some(function (device) { return !!device.label; })) {
      audioState.permission = 'granted';
    }
    return audioState.devices;
  }).catch(function () {
    audioState.devices = [];
    return [];
  });
}

export function audioRequestPermission() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    audioState.permission = 'denied';
    renderAudioSettings();
    return;
  }
  navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
    stream.getTracks().forEach(function (track) { track.stop(); });
    audioState.permission = 'granted';
    return audioRefreshDevices().then(function () { renderAudioSettings(); });
  }).catch(function () {
    audioState.permission = 'denied';
    renderAudioSettings();
    toast('Microphone permission refused.');
  });
}

export function audioTest() {
  if (audioBusy()) {
    toast('Pause recording to test the input.');
    return;
  }
  if (audioState.testBusy) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
    toast('No microphone on this origin.');
    return;
  }
  audioState.testBusy = true;
  toast('Recording 5 s…');
  navigator.mediaDevices.getUserMedia(audioMicConstraints()).then(function (stream) {
    var recorder = new MediaRecorder(stream, audioPickMimeType() ? { mimeType: audioPickMimeType() } : {});
    var chunks = [];
    recorder.ondataavailable = function (ev) {
      if (ev.data && ev.data.size) chunks.push(ev.data);
    };
    recorder.onstop = function () {
      stream.getTracks().forEach(function (track) { track.stop(); });
      audioState.testBusy = false;
      if (!chunks.length) {
        toast('Nothing recorded.');
        return;
      }
      var blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      var url = URL.createObjectURL(blob);
      var el = new Audio(url);
      el.addEventListener('ended', function () { URL.revokeObjectURL(url); });
      var played = el.play();
      if (played && played.catch) {
        played.catch(function () { URL.revokeObjectURL(url); });
      }
    };
    recorder.start();
    setTimeout(function () {
      if (recorder.state !== 'inactive') recorder.stop();
    }, 5000);
  }).catch(function () {
    audioState.testBusy = false;
    toast('Microphone unavailable.');
  });
}

export function audioDeleteTakeRows(take) {
  return audioOpenDb().then(function () {
    return new Promise(function (resolve) {
      var tx = audioDb.transaction(['takes', 'chunks'], 'readwrite');
      tx.objectStore('takes').delete(take.id);
      var request = tx.objectStore('chunks').index('takeId').getAllKeys();
      request.onsuccess = function () {
        (request.result || []).forEach(function (key) {
          if (String(key).indexOf(take.id + ':') === 0) tx.objectStore('chunks').delete(key);
        });
      };
      tx.oncomplete = function () { resolve(); };
      tx.onerror = function () { resolve(); };
      tx.onabort = function () { resolve(); };
    });
  }).catch(function () {});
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
  ui.deleteArm = null;
  var chain = Promise.resolve();
  takes.forEach(function (take) {
    chain = chain.then(function () { return audioDeleteTakeRows(take); });
  });
  chain.then(function () { return audioHydrate(); }).then(function () {
    renderAudioSurfaces();
    toast('Session audio deleted.');
  });
}
