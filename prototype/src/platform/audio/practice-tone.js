/* N7TD Logger — practice tone.
 * Platform layer: the simulated operator's signal. It is the RX the operator
 * copies, so it is scheduled on the AudioContext clock rather than with
 * setTimeout, and every scheduled oscillator is stopped on a run change. */

import { MORSE_CODES } from '../../domain/keyer-text.js';

var context = null;
var scheduled = [];

export function practiceToneReady() {
  return typeof window !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext);
}

function audioContext() {
  if (!context) {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    context = new Ctx();
  }
  if (context.state === 'suspended') context.resume();
  return context;
}

/* Called from the Start click, so the context is created inside a user
 * gesture and later scheduled tones are allowed to play. */
export function practiceToneUnlock() {
  if (!practiceToneReady()) return;
  audioContext();
}

/* Returns the keying time in milliseconds, so the caller can line the line
 * up with the audio it just scheduled. */
export function practiceTonePlay(text, wpm, pitch, volume) {
  if (!practiceToneReady()) return 0;
  var ctx = audioContext();
  var unit = 1.2 / Math.max(5, Number(wpm) || 25);
  var level = Math.max(0, Math.min(1, Number(volume) || 0.25));
  var master = ctx.createGain();
  master.gain.value = level;
  master.connect(ctx.destination);

  var at = ctx.currentTime + 0.04;
  var started = at;
  var tokens = String(text == null ? '' : text).toUpperCase().split(/\s+/).filter(Boolean);

  tokens.forEach(function (token, tokenIndex) {
    if (tokenIndex) at += 7 * unit;
    var chars = token.replace(/[<>]/g, '');
    for (var i = 0; i < chars.length; i++) {
      var code = MORSE_CODES[chars.charAt(i)];
      if (!code) continue;
      if (i) at += 3 * unit;
      for (var j = 0; j < code.length; j++) {
        var duration = (code.charAt(j) === '-' ? 3 : 1) * unit;
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = Math.max(300, Math.min(1000, Number(pitch) || 700));
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(1, at + 0.004);
        gain.gain.setValueAtTime(1, at + Math.max(0.005, duration - 0.004));
        gain.gain.linearRampToValueAtTime(0, at + duration);
        osc.connect(gain);
        gain.connect(master);
        osc.start(at);
        osc.stop(at + duration + 0.01);
        scheduled.push(osc);
        at += duration + unit;
      }
    }
  });

  return Math.round((at - started) * 1000);
}

export function practiceToneStop() {
  scheduled.forEach(function (osc) {
    try { osc.stop(); } catch (err) { /* already stopped */ }
  });
  scheduled = [];
}
