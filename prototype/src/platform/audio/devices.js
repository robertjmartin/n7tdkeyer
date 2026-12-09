/* N7TD Logger — audio devices.
 * Platform layer: enumerate inputs, ask for permission and record a five
 * second input test. It reports what happened as events; the app decides what
 * to say and the player plays the test back. No DOM, no working copy. */

export var AUDIO_TEST_MS = 5000;

/* Mono, no processing: this is a radio's audio, not a phone call. */
export function micConstraints(settings) {
  var audio = {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    channelCount: 1
  };
  if (settings && settings.audioInput) audio.deviceId = { exact: settings.audioInput };
  return { audio: audio };
}

export function pickMimeType() {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
  if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) return 'audio/webm;codecs=opus';
  if (MediaRecorder.isTypeSupported('audio/webm')) return 'audio/webm';
  return '';
}

/* options: { settings(), busy(): boolean, emit(event) } */
export function Devices(options) {
  this.options = options || {};
  this.permission = 'unknown';
  this.devices = [];
  this.testBusy = false;
}

Devices.prototype.emit = function (event) {
  if (typeof this.options.emit === 'function') this.options.emit(event);
};

Devices.prototype.refresh = function () {
  var self = this;
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    this.permission = 'denied';
    return Promise.resolve([]);
  }
  return navigator.mediaDevices.enumerateDevices().then(function (list) {
    self.devices = list.filter(function (device) { return device.kind === 'audioinput'; });
    if (self.devices.some(function (device) { return !!device.label; })) {
      self.permission = 'granted';
    }
    return self.devices;
  }).catch(function () {
    self.devices = [];
    return [];
  });
};

Devices.prototype.request = function () {
  var self = this;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    this.permission = 'denied';
    this.emit({ type: 'permission' });
    return;
  }
  navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
    stream.getTracks().forEach(function (track) { track.stop(); });
    self.permission = 'granted';
    return self.refresh().then(function () { self.emit({ type: 'permission' }); });
  }).catch(function () {
    self.permission = 'denied';
    self.emit({ type: 'permission-denied' });
    self.emit({ type: 'permission' });
  });
};

/* The input test is five seconds of audio the operator hears back: it answers
 * "is the mic where I think it is" without touching the log. */
Devices.prototype.test = function () {
  var self = this;
  if (this.options.busy && this.options.busy()) {
    this.emit({ type: 'test-busy' });
    return;
  }
  if (this.testBusy) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
    this.emit({ type: 'test-unavailable' });
    return;
  }

  this.testBusy = true;
  this.emit({ type: 'test-started' });
  navigator.mediaDevices.getUserMedia(micConstraints(this.options.settings && this.options.settings())).then(function (stream) {
    var mime = pickMimeType();
    var recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : {});
    var chunks = [];
    recorder.ondataavailable = function (ev) {
      if (ev.data && ev.data.size) chunks.push(ev.data);
    };
    recorder.onstop = function () {
      stream.getTracks().forEach(function (track) { track.stop(); });
      self.testBusy = false;
      if (!chunks.length) {
        self.emit({ type: 'test-empty' });
        return;
      }
      self.emit({
        type: 'test-blob',
        blob: new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
      });
    };
    recorder.start();
    setTimeout(function () {
      if (recorder.state !== 'inactive') recorder.stop();
    }, AUDIO_TEST_MS);
  }).catch(function () {
    self.testBusy = false;
    self.emit({ type: 'test-error' });
  });
};
