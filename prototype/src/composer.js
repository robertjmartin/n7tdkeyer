import { activeSession, findLineById, openDerived } from './app/selectors.js';
import { go } from './app.js';
import { keyer, keyerConnect, keyerConnected, keyerDisconnect, keyerEnqueue, keyerStopSend } from './app/keyer-link.js';
import { keyerChunks } from './domain/keyer-text.js';
import { focusInput, renderBanner, renderOperate, renderStation, resetPill, updateComposer } from './operate.js';
import { extractCall, resolveMacro, source } from './domain/parse.js';
import { addLines } from './app/actions/log.js';
import { logQso as logQsoAction } from './app/actions/qso.js';
import { openQsoFor, setRxStarted } from './app/actions/ui.js';
import { dispatch } from './app/store.js';
import { db, save, toast, ui } from './state.js';
import { commitLine, noticeLine, renderTranscript } from './transcript.js';
import { nowIso, uid } from './domain/format.js';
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
  dispatch(logQsoAction);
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