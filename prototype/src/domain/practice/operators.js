/* N7TD Logger — virtual operators.
 * Domain layer: pure. A pool is generated from a seed and the run's ranges,
 * so the same run always meets the same fists. */

import { STATES } from '../parse.js';
import { int, mulberry32, pick } from './random.js';

var FIRST = [
  'K', 'N', 'W',
  'KA', 'KB', 'KC', 'KD', 'KE', 'KF', 'KG', 'KI', 'KJ', 'KK', 'KM', 'KN',
  'KO', 'KP', 'KQ', 'KR', 'KS', 'KT', 'KU', 'KV', 'KW', 'KX', 'KY', 'KZ',
  'AA', 'AB', 'AC', 'AD', 'AE', 'AF', 'AG', 'AI', 'AJ', 'AK', 'AL'
];

var LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
var STATE_LIST = Array.from(STATES);
var GRIDS = ['DM79', 'CN87', 'EM12', 'FN31', 'DM43', 'CM97', 'EN52', 'FM18', 'DM04', 'CN85', 'EM10', 'FN42'];
var NAMES = ['BOB', 'JIM', 'ANN', 'DAVE', 'SUE', 'TOM', 'LIZ', 'RAY', 'PAT', 'JOE', 'MEG', 'SAM'];
var QTHS = ['DENVER', 'BOULDER', 'TUCSON', 'AUSTIN', 'SEATTLE', 'BOSTON', 'ATLANTA', 'RENO', 'SALEM', 'TULSA', 'OMAHA', 'FRESNO'];

function makeCall(rng) {
  var first = pick(rng, FIRST);
  var digit = int(rng, 0, 9);
  var length = int(rng, 2, 3);
  var suffix = '';
  for (var i = 0; i < length; i++) suffix += LETTERS.charAt(int(rng, 0, LETTERS.length - 1));
  return first + digit + suffix;
}

/* Most callers in a real pileup are hunters, not activators, so only about
 * one in twenty answers with a park or summit ref; everyone else sends their
 * state code. `null` means no park. */
var PARK_CHANCE = 0.05;

function makeRef(rng, activity) {
  if (rng() >= PARK_CHANCE) return null;
  if (activity === 'SOTA') {
    return { type: 'SOTA', ref: 'W7A/PE-' + String(int(rng, 1, 999)).padStart(3, '0') };
  }
  return { type: 'POTA', ref: 'K-' + int(rng, 1000, 9999) };
}

/* `speed` and `pitch` are `{ min, max }`; `patienceSec` is the run's window.
 * Every operator draws its own values, so a pileup is not one fist repeated. */
export function generatePool(options) {
  var opts = options || {};
  var rng = mulberry32(opts.seed || 1);
  var size = Math.max(1, Math.min(24, Number(opts.size) || 8));
  var myCall = String(opts.myCall || '').toUpperCase();
  var activity = opts.activity === 'SOTA' ? 'SOTA' : 'POTA';
  var speed = opts.speed || { min: 15, max: 25 };
  var pitch = opts.pitch || { min: 500, max: 800 };
  var patienceSec = Math.max(5, Math.min(120, Number(opts.patienceSec) || 20));

  var pool = [];
  var seen = new Set([myCall]);
  var guard = 0;
  while (pool.length < size && guard < size * 40) {
    guard += 1;
    var call = makeCall(rng);
    if (seen.has(call)) continue;
    seen.add(call);
    pool.push({
      call: call,
      ref: makeRef(rng, activity),
      state: pick(rng, STATE_LIST),
      grid: pick(rng, GRIDS),
      name: pick(rng, NAMES),
      qth: pick(rng, QTHS),
      rst: '559',
      wpm: int(rng, speed.min, speed.max),
      pitch: Math.round(int(rng, pitch.min, pitch.max) / 10) * 10,
      patienceMs: Math.round(patienceSec * 1000 * (0.8 + rng() * 0.4)),
      worked: false,
      gone: false
    });
  }
  return pool;
}
