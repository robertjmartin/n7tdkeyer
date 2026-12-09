import { activeSession, findLineById, openDerived, sessionLines } from './app/selectors.js';
import { go } from './app.js';
import { keyer, keyerConnect, keyerConnected, keyerDisconnect, keyerEnqueue, keyerStopSend } from './app/keyer-link.js';
import { keyerChunks } from './domain/keyer-text.js';
import { focusInput, renderBanner, renderOperate, renderStation, resetPill, updateComposer } from './operate.js';
import { deriveQso, extractCall, resolveMacro, source } from './domain/parse.js';
import { addLines, commitQso } from './app/actions/log.js';
import { clearOpenQso, openQsoFor, setExportAnyway, setRxStarted } from './app/actions/ui.js';
import { db, save, toast, ui } from './state.js';
import { commitLine, noticeLine, renderTranscript } from './transcript.js';
import { compactTime, nowIso, uid } from './domain/format.js';
import { $ } from './ui/dom.js';

/* N7TD Logger — prototype composer.
 * Open and log QSOs, notes, macros and the simulated Keyer.
 * ES module: imports what it uses. */

export function act() {
  var session = activeSession();
  if (!session) {
    toast('No session — enter one on Sessions.');
    return;
  }
  var input = $('#input');
  var text = input.value.trim();

  if (!ui.openQso) {
    if (!text) {
      toast('Type the other station’s call first.');
      return;
    }
    var line = commitLine('rx', text, 'typed');
    var call = extractCall(text, session.myCall);
    if (!call) {
      toast('No callsign found — the line is kept as RX.');
      focusInput();
      return;
    }
    openQsoFor(line.id, call);
    noticeLine('QSO opened · ' + call);
    save();
    renderOperate();
    focusInput();
    return;
  }

  if (text) commitLine('rx', text, 'typed');
  logQso();
}

export function logQso() {
  var session = activeSession();
  if (!session || !ui.openQso) return;
  var opener = null;
  for (var i = 0; i < db.lines.length; i++) {
    if (db.lines[i].id === ui.openQso.openerId) { opener = db.lines[i]; break; }
  }
  if (!opener) {
    clearOpenQso();
    renderOperate();
    return;
  }

  var lines = sessionLines(session.id);
  var at = -1;
  lines.forEach(function (line, index) { if (line.id === opener.id) at = index; });
  if (at < 0) {
    clearOpenQso();
    renderOperate();
    return;
  }
  var after = lines.slice(at + 1);
  var d = deriveQso(opener, after, session);

  if (!d.call) {
    toast('No callsign found — the QSO was not logged.');
    clearOpenQso();
    renderOperate();
    return;
  }

  var now = nowIso();
  var openedAt = opener.startedAt || now;
  var qso = {
    id: uid(),
    sessionId: session.id,
    call: d.call,
    rstSent: d.rstSent,
    rstRcvd: d.rstRcvd || '',
    dateUtc: openedAt.slice(0, 10),
    timeOnUtc: compactTime(openedAt),
    timeOffUtc: compactTime(now),
    freqKhz: opener.freqKhz != null ? opener.freqKhz : db.settings.freqKhz,
    band: opener.band || db.settings.band,
    mode: 'CW',
    theirRefs: d.theirRefs.map(function (r) { return { type: r.type, ref: r.ref }; }),
    theirState: d.theirState,
    theirGrid: d.theirGrid,
    name: null,
    qth: null,
    comment: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null
  };

  /* One span per take the QSO carried on in, in the order it met them: a
   * break inside a contact gives it two parts, never a hole. */
  var spans = [];
  var byTake = {};
  for (var k = at; k < lines.length; k++) {
    var item = lines[k];
    if (item.dir === 'notice' || !item.audio) continue;
    var span = byTake[item.audio.take];
    if (!span) {
      span = { take: item.audio.take, from: item.audio.from, to: item.audio.to };
      byTake[item.audio.take] = span;
      spans.push(span);
    } else {
      span.from = Math.min(span.from, item.audio.from);
      span.to = Math.max(span.to, item.audio.to);
    }
  }
  qso.audio = spans;
  commitQso(qso, lines.slice(at).filter(function (line) {
    return line.dir !== 'notice';
  }).map(function (line) {
    return line.id;
  }), opener.id);
  clearOpenQso();
  setExportAnyway(false);
  save();

  noticeLine('QSO logged · ' + qso.call);
  renderOperate();
  focusInput();
  toast('Logged ' + qso.call);
}

/* The whole text is written into the transcript grey the moment it queues, and
 * each TXAPP from the Keyer inks one more token black — the screen then says
 * this went out, not this was typed and handed over. Sends queue: the Keyer
 * holds a buffer of them and keys one at a time, so several TX lines can be in
 * flight at once and each keeps its own ink. */
export function sendText(text, source) {
  var session = activeSession();
  if (!session) {
    toast('No session — enter one on Sessions.');
    return false;
  }
  var value = String(text == null ? '' : text).replace(/\s+/g, ' ').trim().toUpperCase();
  if (!value) return false;
  if (!keyerConnected()) {
    toast(keyer.state === 'opening'
      ? 'The Keyer is still connecting.'
      : 'Keyer is disconnected — choose a port in Settings.');
    return false;
  }

  /* A send over the token limit is split, and each split SEND is its own
   * transcript line, so two commands read as two lines. */
  var chunks = keyerChunks(value);
  if (!chunks) {
    toast('That text has a character the Keyer cannot send.');
    return false;
  }
  var lines = [];
  var items = chunks.map(function (chunk) {
    var line = {
      id: uid(),
      sessionId: session.id,
      qsoId: null,
      startedAt: null,
      endedAt: null,
      dir: 'tx',
      src: source || 'typed',
      text: '',
      queued: chunk.text,
      band: db.settings.band,
      freqKhz: db.settings.freqKhz
    };
    lines.push(line);
    return { lineId: line.id, text: chunk.text, tokens: chunk.tokens };
  });
  if (!items.length) return false;
  addLines(lines);

  save();
  renderTranscript();
  renderStation();
  renderBanner();
  keyerEnqueue(items);
  return true;
}

export function stopSend() {
  if (!ui.sending) return false;
  var lineId = ui.sending.lineId;
  keyerStopSend();
  var line = findLineById(lineId);
  if (line && line.aborted) {
    var total = String(line.queued || '').length;
    var sent = String(line.text || '').length;
    var left = Math.max(0, total - sent);
    if (left) noticeLine('Send stopped · ' + left + ' of ' + total + ' characters unkeyed');
  }
  renderOperate();
  return true;
}

export function sendTyped() {
  var input = $('#input');
  var text = input.value.trim();
  if (!text) {
    toast('Type a line to send.');
    return;
  }
  if (sendText(text, 'typed')) {
    input.value = '';
    setRxStarted(null);
    resetPill();
    renderComposerOnly();
    focusInput();
  }
}

export function renderComposerOnly() {
  updateComposer();
}

export function sendNote() {
  var input = $('#input');
  var text = input.value.trim();
  if (!text) {
    toast('Type a note first.');
    return;
  }
  commitLine('nt', text, 'typed');
  resetPill();
  focusInput();
}

export function sendMacro(index) {
  var session = activeSession();
  if (!session) {
    toast('No session — enter one on Sessions.');
    return;
  }
  var activity = (session.activities && session.activities[0]) || 'POTA';
  var template = (db.settings.macros[activity] || db.settings.macros.POTA)[index];
  if (!template) {
    toast('Macro ' + (index + 1) + ' is empty.');
    return;
  }
  var derived = openDerived();
  var text = resolveMacro(template, {
    call: derived ? derived.call : '',
    mycall: session.myCall,
    ref: session.myRefs && session.myRefs[0] ? session.myRefs[0].ref : '',
    rst: derived ? derived.rstSentRaw : '',
    freq: db.settings.freqKhz
  });
  sendText(text, 'macro');
  focusInput();
}

export function toggleKeyer() {
  if (keyer.adapter) {
    keyerDisconnect();
    focusInput();
    toast('Keyer disconnected — typing still works.');
    return;
  }
  if (ui.sending) {
    toast('Stop the send before changing the Keyer.');
    return;
  }
  if (!db.settings.keyerPort) {
    go('settings');
    setTimeout(function () {
      var select = $('#sPort');
      if (select) select.focus();
    }, 30);
    return;
  }
  keyerConnect();
  focusInput();
}

export function commitRx() {
  var input = $('#input');
  if (!input) return;
  commitLine('rx', input.value, 'typed');
  focusInput();
}