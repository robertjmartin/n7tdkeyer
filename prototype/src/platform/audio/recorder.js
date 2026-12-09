/* N7TD Logger — audio recorder.
 * Platform layer: getUserMedia, MediaRecorder and the take it is writing.
 * Chunks go to the audio repository as they arrive, so a lost tab keeps what
 * was flushed. The stream, MediaRecorder and timers stay private; the public
 * state is plain data and every change is an event.
 *
 *   { type: 'change' }
 *   { type: 'started', take }
 *   { type: 'take-updated', take }
 *   { type: 'tick' }
 *   { type: 'finished', take, endReason, sessionId }
 *   { type: 'denied' }
 */

import { nowIso, uid } from '../../domain/format.js';
import { audioPut } from './audio-repository.js';
import { micConstraints, pickMimeType } from './devices.js';

export var AUDIO_INTERVAL_MS = 1000;
export var AUDIO_BITS_PER_SECOND = 10000;

/* options: { settings(), activeSessionId(), emit(event) } */
export function Recorder(options) {
  this.options = options || {};
  this.status = 'idle';   // idle | starting | recording | stopping | unavailable
  this.note = '';
  this.takeId = null;
  this.startedAt = null;
  this.endReason = null;
  this.take = null;
  this.sessionId = null;
  this._originMs = 0;
  this._ctx = null;
  this._stream = null;
  this._source = null;
  this._recorder = null;
  this._mimeType = '';
  this._firstTimecode = null;
  this._seq = 0;
  this._pendingChunk = null;
  this._lastFrom = 0;
  this._lastTo = 0;
  this._chunkBytes = 0;
  this._endMs = 0;
  this._tick = null;
  this._finished = false;
}

Recorder.prototype.emit = function (event) {
  if (typeof this.options.emit === 'function') this.options.emit(event);
};

Recorder.prototype.state = function () {
  return {
    status: this.status,
    note: this.note,
    takeId: this.takeId,
    startedAt: this.startedAt,
    endReason: this.endReason
  };
};

Recorder.prototype.busy = function () {
  return this.status === 'recording' || this.status === 'stopping' || this.status === 'starting';
};

/* The audio clock that feeds the encoder, never the wall clock. */
Recorder.prototype.offsetNow = function () {
  if (this.status !== 'recording' || !this._ctx) return null;
  return Math.max(0, Math.round(this._ctx.currentTime * 1000 - this._originMs));
};

Recorder.prototype.start = function (sessionId) {
  var self = this;
  if (this.status === 'recording' || this.status === 'starting' || this.status === 'stopping') {
    return Promise.resolve(false);
  }
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    this.status = 'unavailable';
    this.note = 'No audio';
    this.emit({ type: 'change' });
    return Promise.resolve(false);
  }

  this.status = 'starting';
  this.emit({ type: 'change' });

  return navigator.mediaDevices.getUserMedia(micConstraints(this.options.settings && this.options.settings()))
    .then(function (stream) {
      if (self.options.activeSessionId && sessionId !== self.options.activeSessionId()) {
        stream.getTracks().forEach(function (track) { track.stop(); });
        self.status = 'idle';
        self.emit({ type: 'change' });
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

      var mime = pickMimeType();
      var recorderOptions = { audioBitsPerSecond: AUDIO_BITS_PER_SECOND };
      if (mime) recorderOptions.mimeType = mime;
      var recorder = new MediaRecorder(dest.stream, recorderOptions);

      self.status = 'recording';
      self._stream = stream;
      self._ctx = ctx;
      self._source = source;
      self._recorder = recorder;
      self._mimeType = recorder.mimeType || mime || 'audio/webm';
      self.takeId = uid();
      self.startedAt = nowIso();
      self.sessionId = sessionId;
      self.endReason = null;
      self._originMs = ctx.currentTime * 1000;
      self._firstTimecode = null;
      self._seq = 0;
      self._pendingChunk = null;
      self._lastFrom = 0;
      self._lastTo = 0;
      self._chunkBytes = 0;
      self._endMs = 0;
      self._finished = false;

      var take = {
        id: self.takeId,
        sessionId: sessionId,
        mimeType: self._mimeType,
        sampleRate: 48000,
        startedAt: self.startedAt,
        durationMs: 0,
        endedAt: null,
        endReason: null,
        bytes: 0
      };
      self.take = take;
      audioPut('takes', take).catch(function () {});

      recorder.ondataavailable = function (ev) { self.chunk(ev); };
      recorder.onerror = function () { self.end('error'); };
      recorder.onstop = function () { self.finish(self.endReason || 'manual'); };

      /* A stopped input track is the one cause the platform reports cleanly. */
      stream.getTracks().forEach(function (track) {
        track.addEventListener('ended', function () { self.end('device-lost'); });
      });
      if (typeof stream.oninactive !== 'undefined' || 'oninactive' in stream) {
        stream.oninactive = function () { self.end('device-lost'); };
      }

      recorder.start(AUDIO_INTERVAL_MS);

      self._tick = setInterval(function () { self.emit({ type: 'tick' }); }, 500);
      self.emit({ type: 'started', take: take });
      self.emit({ type: 'change' });
      return true;
    })
    .catch(function () {
      self.status = 'unavailable';
      self.note = 'No audio';
      self._stream = null;
      self._recorder = null;
      self.emit({ type: 'denied' });
      self.emit({ type: 'change' });
      return false;
    });
};

Recorder.prototype.chunk = function (ev) {
  /* The final chunk arrives while the recorder is stopping: keep it. */
  if (this.status !== 'recording' && this.status !== 'stopping') return;
  if (!ev || !ev.data || !ev.data.size) return;
  if (this._firstTimecode == null) {
    if (ev.timecode == null) {
      this.end('error');
      return;
    }
    this._firstTimecode = ev.timecode;
  }
  var from = Math.max(0, ev.timecode - this._firstTimecode);

  if (this._pendingChunk) {
    this._pendingChunk.toMs = from;
    this._lastTo = from;
    audioPut('chunks', this._pendingChunk).catch(function () {});
  }

  this._pendingChunk = {
    key: this.takeId + ':' + this._seq,
    takeId: this.takeId,
    seq: this._seq,
    fromMs: from,
    toMs: null,
    blob: ev.data
  };
  this._seq += 1;
  this._lastFrom = from;
  this._chunkBytes += ev.data.size;

  var take = this.take;
  if (take) {
    /* The newest chunk is still open, so its end is the recording's own
     * position now; the next chunk or the take's end will close it exactly. */
    var live = this.offsetNow();
    take.durationMs = Math.max(from, this._lastTo, live == null ? 0 : live);
    take.bytes = this._chunkBytes;
    audioPut('takes', take).catch(function () {});
    this.emit({ type: 'take-updated', take: take });
  }
};

Recorder.prototype.end = function (reason) {
  if (this.status !== 'recording') return;
  var live = this.offsetNow();
  this._endMs = live == null ? 0 : live;
  this.status = 'stopping';
  this.endReason = reason;
  this.emit({ type: 'change' });
  var recorder = this._recorder;
  if (!recorder || recorder.state === 'inactive') {
    this.finish(reason);
    return;
  }
  try {
    recorder.stop();
  } catch (err) {
    this.finish(reason);
  }
};

Recorder.prototype.finish = function (reason) {
  if (this._finished) return;
  this._finished = true;
  clearInterval(this._tick);
  this._tick = null;

  var take = this.take;
  var endMs = Math.max(this._lastTo, this._lastFrom, this._endMs);
  if (this._pendingChunk) {
    this._pendingChunk.toMs = endMs;
    audioPut('chunks', this._pendingChunk).catch(function () {});
  }
  this._pendingChunk = null;

  if (this._stream) {
    this._stream.getTracks().forEach(function (track) {
      try { track.stop(); } catch (err) { /* ignore */ }
    });
  }
  if (this._ctx) {
    try { this._ctx.close(); } catch (err) { /* ignore */ }
  }

  if (take) {
    take.durationMs = endMs;
    take.bytes = this._chunkBytes;
    take.endReason = reason;
    take.endedAt = reason === 'app-closed'
      ? new Date(Date.parse(take.startedAt) + endMs).toISOString()
      : nowIso();
    audioPut('takes', take).catch(function () {});
  }

  var sessionId = take ? take.sessionId : this.sessionId;
  this.status = 'idle';
  this.takeId = null;
  this._recorder = null;
  this._ctx = null;
  this._source = null;
  this._stream = null;
  this.take = null;

  this.emit({ type: 'finished', take: take, endReason: reason, sessionId: sessionId });
  this.emit({ type: 'change' });
};

Recorder.prototype.pause = function () {
  this.end('manual');
};
