/* N7TD Logger — prototype composer.
 * Open and log QSOs, notes, macros and the simulated Keyer.
 * Classic script; shares globals with the other files. */

'use strict';

function act() {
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
    ui.openQso = { openerId: line.id, call: call };
    save();
    renderOperate();
    focusInput();
    return;
  }

  if (text) commitLine('rx', text, 'typed');
  logQso();
}

function logQso() {
  var session = activeSession();
  if (!session || !ui.openQso) return;
  var opener = null;
  for (var i = 0; i < db.lines.length; i++) {
    if (db.lines[i].id === ui.openQso.openerId) { opener = db.lines[i]; break; }
  }
  if (!opener) {
    ui.openQso = null;
    renderOperate();
    return;
  }

  var lines = sessionLines(session.id);
  var at = lines.indexOf(opener);
  var after = lines.slice(at + 1);
  var d = deriveQso(opener, after, session);

  if (!d.call) {
    toast('No callsign found — the QSO was not logged.');
    ui.openQso = null;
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
  db.qsos.push(qso);

  for (var j = at; j < lines.length; j++) {
    lines[j].qsoId = qso.id;
  }
  opener.opener = true;
  ui.openQso = null;
  ui.exportAnyway = false;
  save();

  renderOperate();
  focusInput();
  toast('Logged ' + qso.call);
}

/* The whole text is written into the transcript grey the moment it queues, and
 * each TXAPP from the Keyer inks one more token black — the screen then says
 * this went out, not this was typed and handed over. Sends queue: the Keyer
 * holds a buffer of them and keys one at a time, so several TX lines can be in
 * flight at once and each keeps its own ink. */
function sendText(text, source) {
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
    db.lines.push(line);
    return { lineId: line.id, text: chunk.text, tokens: chunk.tokens };
  });
  if (!items.length) return false;

  save();
  renderTranscript();
  renderStation();
  renderBanner();
  keyerEnqueue(items);
  return true;
}

function stopSend() {
  if (!ui.sending) return false;
  keyerStopSend();
  renderOperate();
  return true;
}

function sendTyped() {
  var input = $('#input');
  var text = input.value.trim();
  if (!text) {
    toast('Type a line to send.');
    return;
  }
  if (sendText(text, 'typed')) {
    input.value = '';
    ui.rxStartedAt = null;
    resetPill();
    renderComposerOnly();
    focusInput();
  }
}

function renderComposerOnly() {
  updateComposer();
}

function sendNote() {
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

function sendMacro(index) {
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

function toggleKeyer() {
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

function commitRx() {
  var input = $('#input');
  if (!input) return;
  commitLine('rx', input.value, 'typed');
  focusInput();
}