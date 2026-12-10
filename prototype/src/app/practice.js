/* N7TD Logger — practice run.
 *
 * A simulated activation: the operator's TX goes through the Keyer, and each
 * virtual reply is keyed out of the browser. Nothing is written for a reply —
 * the operator's typed copy is the only RX line — so the QSO is derived from
 * what was actually copied.
 *
 * The run is ephemeral and owned here, like the Keyer link and the audio
 * facade. The engine is driven by the store: a new line in the run's session,
 * or a TX line finishing, is the only input.
 */

import { activeSession, findLineById, openQso, sessionLines } from './selectors.js';
import { insertLine } from './actions/log.js';
import { startSession } from './actions/session.js';
import { openQsoFor, repaint } from './actions/ui.js';
import { registerSlice, subscribe } from './store.js';
import { audioLeaveSession } from '../audio.js';
import { keyerConnect, keyerConnected } from './keyer-link.js';
import { db, save, toast, ui } from '../state.js';
import { nowIso, uid } from '../domain/format.js';
import { findReport, isValidRef } from '../domain/parse.js';
import { generatePool } from '../domain/practice/operators.js';
import { mulberry32 } from '../domain/practice/random.js';
import { callInText, partialPatterns, selectResponders } from '../domain/practice/match.js';
import { matchesTurn, replyFor } from '../domain/practice/script.js';
import { checkCopy } from '../domain/practice/check.js';
import { clearCopyChecks, setCopyCheck } from './practice-checks.js';
import { keyingMs } from '../domain/practice/timing.js';
import { practiceTonePlay, practiceToneReady, practiceToneStop, practiceToneUnlock } from '../platform/audio/practice-tone.js';

export var practiceState = {
  active: false,
  sessionId: null,
  seed: 0,
  format: 'standard',
  pileup: 1,
  speed: { min: 15, max: 25 },
  pitch: { min: 500, max: 800 },
  patience: 20,
  pool: [],
  waiting: [],
  gone: [],
  activeCall: null,
  pending: null,
  step: 'cq',
  lastCheck: null,
  lastHeard: null,
  note: '',
  score: { qsos: 0, lines: 0, errors: 0 },
  summary: null,
  timers: [],
  tick: null,
  seen: null,
  awaitTx: null,
  rng: null
};

registerSlice('practice', practiceState);

/* A reload or a closed tab must not leave a scheduled reply behind. */
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', function () {
    if (practiceState.active) practiceStop('pagehide');
  });
}

function clamp(value, min, max, fallback) {
  var number = Number(value);
  if (!isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
}

function clearTimers() {
  practiceState.timers.forEach(function (id) { clearTimeout(id); });
  practiceState.timers = [];
  if (practiceState.tick) {
    clearInterval(practiceState.tick);
    practiceState.tick = null;
  }
}

function later(fn, ms) {
  var id = setTimeout(function () {
    practiceState.timers = practiceState.timers.filter(function (timer) { return timer !== id; });
    if (practiceState.active) fn();
  }, Math.max(0, ms));
  practiceState.timers.push(id);
  return id;
}

function opByCall(call) {
  var wanted = String(call || '').toUpperCase();
  for (var i = 0; i < practiceState.pool.length; i++) {
    if (practiceState.pool[i].call === wanted) return practiceState.pool[i];
  }
  return null;
}

function isWaiting(call) {
  return practiceState.waiting.some(function (entry) { return entry.call === call; });
}

/* ---------------------------------------------------------------- */
/* Start and stop                                                    */

export function practiceStart() {
  var settings = db.settings.practice || {};
  var myCall = String(db.settings.myCall || '').trim().toUpperCase();
  var activity = settings.activity === 'SOTA' ? 'SOTA' : 'POTA';
  var myRef = String(settings.myRef || '').trim().toUpperCase();

  if (!myCall) {
    toast('Set my call in Settings first.');
    return false;
  }
  if (!isValidRef(myRef, activity)) {
    toast('My ref must look like K-1234 or W7A/PE-001.');
    return false;
  }
  if (!practiceToneReady()) {
    toast('This browser has no audio — practice needs it.');
    return false;
  }
  if (ui.sending) {
    toast('Stop the send before starting practice.');
    return false;
  }
  if (openQso()) {
    toast('Log the open QSO before starting practice.');
    return false;
  }

  if (practiceState.active) practiceStop('restart');
  clearCopyChecks();
  practiceToneUnlock();
  if (!keyerConnected()) keyerConnect();
  audioLeaveSession();

  var now = nowIso();
  var session = {
    id: uid(),
    activities: [activity],
    myCall: myCall,
    myRefs: [{ type: activity, ref: myRef }],
    startedAt: now,
    notes: 'Practice run',
    practice: true,
    createdAt: now,
    updatedAt: now,
    deletedAt: null
  };
  startSession(session, myCall);

  var seed = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) & 0x7fffffff;
  var speed = {
    min: clamp(settings.speedMin, 5, 40, 15),
    max: clamp(settings.speedMax, 5, 40, 25)
  };
  var pitch = {
    min: clamp(settings.pitchMin, 300, 1000, 500),
    max: clamp(settings.pitchMax, 300, 1000, 800)
  };
  if (speed.min > speed.max) { var swapSpeed = speed.min; speed.min = speed.max; speed.max = swapSpeed; }
  if (pitch.min > pitch.max) { var swapPitch = pitch.min; pitch.min = pitch.max; pitch.max = swapPitch; }

  practiceState.active = true;
  practiceState.sessionId = session.id;
  practiceState.seed = seed;
  practiceState.format = settings.format || 'standard';
  practiceState.pileup = clamp(settings.pileup, 1, 6, 1);
  practiceState.speed = speed;
  practiceState.pitch = pitch;
  practiceState.patience = clamp(settings.patienceSec, 5, 120, 20);
  practiceState.pool = generatePool({
    seed: seed,
    size: clamp(settings.poolSize, 1, 24, 8),
    myCall: myCall,
    activity: activity,
    speed: speed,
    pitch: pitch,
    patienceSec: practiceState.patience
  });
  practiceState.waiting = [];
  practiceState.gone = [];
  practiceState.activeCall = null;
  practiceState.pending = null;
  practiceState.step = 'cq';
  practiceState.lastCheck = null;
  practiceState.lastHeard = null;
  practiceState.note = '';
  practiceState.score = { qsos: 0, lines: 0, errors: 0 };
  practiceState.summary = null;
  practiceState.seen = new Set();
  practiceState.awaitTx = null;
  practiceState.rng = mulberry32(seed ^ 0x9e3779b9);
  practiceState.timers = [];
  practiceState.tick = setInterval(function () {
    if (practiceState.active) repaint('practiceStrip');
  }, 1000);

  save();
  repaint('practice', 'practiceStrip');
  return true;
}

export function practiceStop(reason) {
  if (!practiceState.active) return;
  clearTimers();
  practiceToneStop();
  practiceState.summary = {
    qsos: practiceState.score.qsos,
    lines: practiceState.score.lines,
    errors: practiceState.score.errors,
    lost: practiceState.gone.length,
    reason: reason || 'stopped'
  };
  practiceState.active = false;
  practiceState.sessionId = null;
  practiceState.pool = [];
  practiceState.waiting = [];
  practiceState.gone = [];
  practiceState.pending = null;
  practiceState.activeCall = null;
  practiceState.step = 'cq';
  practiceState.lastCheck = null;
  practiceState.lastHeard = null;
  practiceState.note = '';
  practiceState.seen = null;
  practiceState.awaitTx = null;
  repaint('practice', 'practiceStrip', 'operate');
}

/* ---------------------------------------------------------------- */
/* The engine                                                        */

subscribe(function () {
  if (!practiceState.active) return;
  var session = activeSession();
  if (!session || session.id !== practiceState.sessionId) {
    practiceStop('session');
    return;
  }
  var lines = sessionLines(session.id);
  var fresh = [];
  lines.forEach(function (line) {
    if (practiceState.seen.has(line.id)) return;
    practiceState.seen.add(line.id);
    fresh.push(line);
  });
  fresh.forEach(handleLine);
  checkAwaitingTx();
});

function handleLine(line) {
  /* A missed line is written by this engine, not copied from the air. */
  if (line.missed) return;
  if (line.dir === 'tx') {
    missPendingBefore(line, null);
    practiceState.awaitTx = line.id;
    checkTx(line);
    return;
  }
  if (line.dir === 'rx') {
    onRx(line);
    return;
  }
  if (line.dir === 'nt') {
    missPendingBefore(line, null);
    return;
  }
  if (line.dir === 'notice') {
    var logged = /^QSO logged/.test(String(line.text || ''));
    var qso = logged ? lastQsoFor(noticeCall(line)) : null;
    missPendingBefore(line, qso ? qso.id : null);
    if (logged) onLogged(line);
  }
}

function checkAwaitingTx() {
  if (!practiceState.awaitTx) return;
  var line = findLineById(practiceState.awaitTx);
  if (!line) {
    practiceState.awaitTx = null;
    return;
  }
  checkTx(line);
}

/* A send is queued with `queued` set and `text` empty; the Keyer fills `text`
 * token by token, so `text === queued` is the completion marker. */
function checkTx(line) {
  if (!line.queued) {
    practiceState.awaitTx = null;
    return;
  }
  if (line.aborted) {
    practiceState.awaitTx = null;
    return;
  }
  if (String(line.text || '') !== String(line.queued || '')) return;
  practiceState.awaitTx = null;
  onTx(String(line.text || '').toUpperCase(), line);
}

function onTx(text, line) {
  if (!text) return;

  if (/\bAGN\b/.test(text) && practiceState.pending) {
    replay();
    return;
  }

  if (practiceState.step === 'cq') {
    if (/\bCQ\b/.test(text)) {
      startCallers();
      return;
    }
    queryCallers(text);
    return;
  }

  if (practiceState.step === 'call') {
    if (/\bCQ\b/.test(text)) {
      startCallers();
      return;
    }
    var answered = practiceState.waiting.filter(function (entry) {
      return callInText(text, entry.call);
    })[0];
    if (answered) {
      if (matchesTurn('call', text, answered.call)) {
        answerCaller(answered.call, line);
      } else {
        sendReply('AGN?', answered.call);
      }
      return;
    }
    /* A mis-copied call still answers the fist that was just heard, so the
     * exercise is about the copy, not about matching the pool. */
    var pendingOp = practiceState.pending ? opByCall(practiceState.pending.call) : null;
    if (pendingOp && !pendingOp.gone && findReport(text)) {
      answerCaller(pendingOp.call, line);
      return;
    }
    if (queryCallers(text)) return;
    practiceState.note = 'no answer';
    repaint('practiceStrip');
    return;
  }

  if (practiceState.step === 'report') {
    var op = opByCall(practiceState.activeCall);
    if (matchesTurn('report', text, practiceState.activeCall)) {
      practiceState.step = 'close';
      sendReply(replyFor(practiceState.format, 'close', op), op ? op.call : null);
      return;
    }
    sendReply('AGN?', op ? op.call : null);
  }
}

function startCallers() {
  var room = Math.max(0, practiceState.pileup - practiceState.waiting.length);
  var candidates = practiceState.pool.filter(function (op) {
    return !op.worked && !op.gone && !isWaiting(op.call);
  }).slice(0, room);
  if (!candidates.length) {
    practiceState.note = room ? 'quiet' : 'pileup full';
    repaint('practiceStrip');
    return;
  }
  practiceState.step = 'call';
  practiceState.note = '';
  queueReplies(candidates.slice(0, practiceState.pileup));
}

function queueReplies(operators) {
  var at = 0;
  operators.forEach(function (op) {
    var text = op.call;
    var keyMs = keyingMs(text, op.wpm);
    var gap = 300 + Math.round(practiceState.rng() * 500);
    at += gap;
    var startAt = at;
    at += keyMs;
    later(function () { hear(op, text); }, startAt);
  });
}

function hear(op, text) {
  /* The setting is the room in the pileup. A caller who arrives into a full
   * pileup is lost in the QRM: no reply is keyed and nothing is added, so the
   * pileup can never grow past it, whatever pattern woke the caller. */
  if (!isWaiting(op.call) && practiceState.waiting.length >= practiceState.pileup) return;
  practiceState.pending = {
    call: op.call,
    expected: text,
    wpm: op.wpm,
    pitch: op.pitch,
    at: Date.now()
  };
  practiceState.lastHeard = { call: op.call, wpm: op.wpm, pitch: op.pitch };
  practiceState.note = '';
  /* A caller who sends again is still the same caller: keep the entry and
   * restart its patience instead of stacking a second clock. */
  var entry = null;
  practiceState.waiting.forEach(function (item) {
    if (item.call === op.call) entry = item;
  });
  if (!entry) {
    entry = { call: op.call, until: 0, timer: null };
    practiceState.waiting.push(entry);
  }
  if (entry.timer) clearTimeout(entry.timer);
  entry.until = Date.now() + op.patienceMs;
  entry.timer = later(function () { expire(op.call); }, op.patienceMs);
  practiceTonePlay(text, op.wpm, op.pitch, 0.12);
  repaint('practiceStrip');
}

function expire(call) {
  var at = -1;
  practiceState.waiting.forEach(function (entry, index) {
    if (entry.call === call) at = index;
  });
  if (at < 0) return;
  practiceState.waiting.splice(at, 1);
  if (practiceState.gone.indexOf(call) < 0) practiceState.gone.push(call);
  var op = opByCall(call);
  if (op) op.gone = true;
  practiceState.note = call + ' gone';
  repaint('practiceStrip');
}

function answerCaller(call, line) {
  var op = opByCall(call);
  if (!op) return;
  practiceState.waiting = practiceState.waiting.filter(function (entry) {
    return entry.call !== call;
  });
  practiceState.activeCall = call;
  practiceState.step = 'report';
  practiceState.note = '';
  /* The operator's answer opens the QSO, so Ctrl+Enter logs it and the bar
   * derives the call, report and ref from the transcript. */
  if (line) openQsoFor(line.id);
  sendReply(replyFor(practiceState.format, 'report', op), op.call);
  repaint('qsoBar', 'banner');
}

function sendReply(text, call) {
  var op = opByCall(call) || {};
  var wpm = op.wpm || 20;
  var pitch = op.pitch || 700;
  practiceState.pending = {
    call: call,
    expected: text,
    wpm: wpm,
    pitch: pitch,
    at: Date.now()
  };
  practiceState.lastHeard = { call: call, wpm: wpm, pitch: pitch };
  practiceTonePlay(text, wpm, pitch, 0.12);
  repaint('practiceStrip');
}

function replay() {
  var pending = practiceState.pending;
  if (!pending) return;
  practiceTonePlay(pending.expected, pending.wpm, pending.pitch, 0.12);
  repaint('practiceStrip');
}

/* `KJ?` asks every caller whose call matches the pattern to send their call
 * again, including one already waiting in the pileup — that is how a partly
 * copied call is finished. `?` alone asks the whole band. The pattern is
 * anchored at both ends, so a partial never wakes a caller who does not
 * match, and a full call without `?` is an answer, not a query. */
function queryCallers(text) {
  var patterns = partialPatterns(text, db.settings.myCall).filter(function (pattern) {
    return pattern.indexOf('?') >= 0;
  });
  if (!patterns.length) return false;
  var operators = selectResponders(practiceState.pool, patterns, practiceState.waiting, practiceState.pileup);
  if (!operators.length) {
    practiceState.note = 'no answer';
    repaint('practiceStrip');
    return true;
  }
  practiceState.step = 'call';
  practiceState.note = '';
  queueReplies(operators);
  return true;
}

/* A reply that was heard but never typed is still traffic: the operator's next
 * TX, note or log closes the chance to copy it, so the line is inserted where
 * it belonged with `missed: true`. The text is what was sent — the transcript
 * draws every token as missed from that flag, and `deriveQso` ignores the line
 * so an uncopied report can never fill a QSO. `pending` is kept (marked) so an
 * `AGN` still replays it and a later copy still gets its own check. */
function missPendingBefore(line, qsoId) {
  var pending = practiceState.pending;
  if (!pending || pending.missed) return null;
  pending.missed = true;
  var at = pending.at ? new Date(pending.at).toISOString() : nowIso();
  var missed = {
    id: uid(),
    sessionId: practiceState.sessionId,
    qsoId: qsoId || null,
    startedAt: at,
    endedAt: at,
    dir: 'rx',
    src: 'practice',
    text: pending.expected,
    missed: true,
    band: db.settings.band,
    freqKhz: db.settings.freqKhz
  };
  var index = db.lines.length;
  for (var i = 0; i < db.lines.length; i++) {
    if (db.lines[i].id === line.id) { index = i; break; }
  }
  insertLine(index, missed);
  return missed;
}

function noticeCall(line) {
  var parts = String(line.text || '').split('·');
  return parts.length > 1 ? parts[1].trim().toUpperCase() : '';
}

function lastQsoFor(call) {
  var wanted = String(call || '').toUpperCase();
  for (var i = db.qsos.length - 1; i >= 0; i--) {
    if (!db.qsos[i].deletedAt && String(db.qsos[i].call || '').toUpperCase() === wanted) return db.qsos[i];
  }
  return null;
}

function onRx(line) {
  if (line.revises) {
    var last = practiceState.lastCheck;
    if (!last || line.revises !== last.lineId) return;
    var corrected = checkCopy(last.expected, line.text);
    practiceState.score.errors += corrected.mistakes.length - last.mistakes.length;
    recordCheck(line, last.expected, corrected);
    repaint('transcript', 'practiceStrip');
    return;
  }
  if (!practiceState.pending) return;
  var result = checkCopy(practiceState.pending.expected, line.text);
  recordCheck(line, practiceState.pending.expected, result);
  practiceState.score.lines += 1;
  practiceState.score.errors += result.mistakes.length;
  practiceState.pending = null;
  repaint('transcript', 'practiceStrip');
}

/* The check belongs to the line the operator committed, so the transcript can
 * draw it there — and it stays there after the QSO is logged. */
function recordCheck(line, expected, result) {
  var check = {
    lineId: line.id,
    expected: expected,
    received: line.text,
    accuracy: result.accuracy,
    mistakes: result.mistakes,
    marks: result.marks
  };
  practiceState.lastCheck = check;
  setCopyCheck(line.id, check);
  return check;
}

function onLogged(line) {
  var call = noticeCall(line);
  var op = opByCall(call);
  if (op) op.worked = true;
  practiceState.waiting = practiceState.waiting.filter(function (entry) {
    return entry.call !== call;
  });
  practiceState.score.qsos += 1;
  practiceState.step = 'cq';
  practiceState.activeCall = null;
  practiceState.pending = null;
  practiceState.lastCheck = null;
  practiceState.note = '';
  repaint('practiceStrip');
}
