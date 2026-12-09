/* N7TD Logger — audio playback.
 * Platform layer: WebM parts played in order, clipped to the resolved span.
 * The <audio> element, object URLs and its timers stay private; callers see a
 * plain serialisable playing record and a position. No DOM lookups, no
 * working copy. */

import { audioTakeBlob } from './audio-repository.js';

/* options: { takeById(id): take | null, emit(event) } */
export function Player(options) {
  this.options = options || {};
  this._parts = [];
  this._index = 0;
  this._label = '';
  this._mode = 'line';
  this._el = null;
  this._url = null;
  this._part = null;
  this._playing = false;
}

Player.prototype.emitChange = function () {
  if (typeof this.options.emit === 'function') this.options.emit({ type: 'change' });
};

/* Everything the screens need, and nothing that cannot be serialised. */
Player.prototype.playing = function () {
  if (!this._playing || !this._part) return null;
  return {
    take: this._part.take,
    from: this._part.from,
    to: this._part.to,
    label: this._label
  };
};

Player.prototype.mode = function () { return this._mode; };

Player.prototype.partTake = function () {
  return this._part ? this._part.take : null;
};

Player.prototype.positionMs = function () {
  if (this._el) return Math.max(0, this._el.currentTime * 1000);
  return this._part ? this._part.from : 0;
};

Player.prototype.totalMs = function () {
  return this._part ? this._part.to : 0;
};

Player.prototype.play = function (parts, label, mode) {
  this.stop();
  var self = this;
  this._parts = (parts || []).filter(Boolean);
  if (!this._parts.length) return false;
  this._index = 0;
  this._label = label || 'Line';
  this._mode = mode || 'line';
  this._playing = true;
  this.playNext();
  this.emitChange();
  return true;
};

Player.prototype.playNext = function () {
  var self = this;
  if (!this._playing) return;
  if (this._index >= this._parts.length) {
    this.stop();
    return;
  }
  var part = this._parts[this._index];
  this._index += 1;
  this._part = part;

  var take = this.options.takeById ? this.options.takeById(part.take) : null;
  audioTakeBlob(part.take, take ? take.mimeType : '').then(function (blob) {
    if (!blob || !self._playing) {
      self.playNext();
      return;
    }
    if (self._url) URL.revokeObjectURL(self._url);
    self._url = URL.createObjectURL(blob);
    var el = new Audio(self._url);
    self._el = el;

    var started = false;
    function begin() {
      if (started) return;
      started = true;
      try { el.currentTime = Math.max(0, part.from) / 1000; } catch (err) { /* ignore */ }
      var played = el.play();
      if (played && played.catch) played.catch(function () { /* autoplay refusal is quiet */ });
      self.emitChange();
    }

    el.addEventListener('loadedmetadata', begin);
    el.addEventListener('timeupdate', function () {
      if (!self._playing) return;
      if (el.currentTime * 1000 >= part.to) {
        el.pause();
        if (self._url) URL.revokeObjectURL(self._url);
        self._url = null;
        self.playNext();
        return;
      }
      self.emitChange();
    });
    el.addEventListener('ended', function () {
      if (!self._playing) return;
      self.playNext();
    });
    el.addEventListener('error', function () {
      if (!self._playing) return;
      self.playNext();
    });
    setTimeout(begin, 60);
    self.emitChange();
  });
};

Player.prototype.stop = function () {
  var wasPlaying = this._playing;
  this._playing = false;
  if (this._el) {
    try { this._el.pause(); } catch (err) { /* ignore */ }
  }
  if (this._url) URL.revokeObjectURL(this._url);
  this._url = null;
  this._el = null;
  this._part = null;
  this._parts = [];
  this._index = 0;
  if (wasPlaying) this.emitChange();
};

/* One blob played once: the microphone test, not a span of a take. */
Player.prototype.playBlob = function (blob) {
  if (!blob) return false;
  var url = URL.createObjectURL(blob);
  var el = new Audio(url);
  el.addEventListener('ended', function () { URL.revokeObjectURL(url); });
  var played = el.play();
  if (played && played.catch) {
    played.catch(function () { URL.revokeObjectURL(url); });
  }
  return true;
};
