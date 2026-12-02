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

function sendText(text, source) {
  var session = activeSession();
  if (!session) {
    toast('No session — enter one on Sessions.');
    return false;
  }
  var value = String(text == null ? '' : text).trim();
  if (!value) return false;
  if (!db.settings.keyerPort) {
    toast('Keyer is disconnected — choose a port in Settings.');
    return false;
  }
  if (ui.sending) {
    toast('A send is already in flight.');
    return false;
  }

  var line = {
    id: uid(),
    sessionId: session.id,
    qsoId: null,
    startedAt: null,
    endedAt: null,
    dir: 'tx',
    src: source || 'typed',
    text: '',
    queued: value,
    band: db.settings.band,
    freqKhz: db.settings.freqKhz
  };
  db.lines.push(line);
  var sending = { lineId: line.id, timer: null };
  ui.sending = sending;
  save();
  renderTranscript();
  renderStation();
  renderBanner();

  var interval = Math.max(14, Math.round(1200 / Math.max(5, Number(db.settings.wpm) || 25)));
  var position = 0;
  var total = value.length;
  sending.timer = setInterval(function () {
    position += 1;
    if (!line.startedAt) line.startedAt = nowIso();
    line.text = value.slice(0, position);
    line.endedAt = nowIso();
    if (position >= total) {
      clearInterval(sending.timer);
      line.text = value;
      ui.sending = null;
      save();
    }
    renderTranscript();
    renderStation();
    renderBanner();
    renderQsoBar();
  }, interval);
  return true;
}

function stopSend() {
  if (!ui.sending) return false;
  clearInterval(ui.sending.timer);
  var line = null;
  for (var i = 0; i < db.lines.length; i++) {
    if (db.lines[i].id === ui.sending.lineId) { line = db.lines[i]; break; }
  }
  ui.sending = null;
  var remaining = line ? Math.max(0, noteLength(line.queued) - noteLength(line.text)) : 0;
  save();
  if (remaining) {
    toast(remaining + ' character' + (remaining === 1 ? '' : 's') + ' not sent.');
  }
  renderOperate();
  focusInput();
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
  if (ui.sending) {
    toast('Stop the send before changing the Keyer.');
    return;
  }
  db.settings.keyerPort = db.settings.keyerPort ? '' : 'usbserial-1420';
  save();
  diag('>', db.settings.keyerPort ? 'KEYER CONNECT ' + db.settings.keyerPort : 'KEYER DISCONNECT');
  renderStation();
  if (ui.screen === 'settings') renderSettings();
  if (ui.screen === 'diagnostics') renderDiagnostics();
  focusInput();
  toast(db.settings.keyerPort ? 'Simulated Keyer connected.' : 'Keyer disconnected — typing still works.');
}

function commitRx() {
  var input = $('#input');
  if (!input) return;
  commitLine('rx', input.value, 'typed');
  focusInput();
}