/* N7TD Logger — prototype diagnostics.
 * The raw monitor and the Keyer hand commands.
 * Classic script; shares globals with the other files. */

'use strict';

function diag(dir, text) {
  db.diag.push({ ts: nowIso(), dir: dir, text: text });
  if (db.diag.length > 400) db.diag = db.diag.slice(-400);
  save();
  if (ui.screen === 'diagnostics') renderDiagnostics();
}

function bootDiag() {
  if (!db.diag.length) {
    db.diag.push({ ts: nowIso(), dir: '<', text: 'ID N7TDL-Keyer v1.0' });
    db.diag.push({ ts: nowIso(), dir: '<', text: 'READY' });
    save();
  }
}

function renderDiagnostics() {
  var log = $('#diagLog');
  if (!log) return;
  var s = db.settings;
  $('#diagMeta').textContent = (s.keyerPort ? s.keyerPort : 'no port') + ' · 19200 8N1 · ' +
    s.wpm + ' WPM · mode ' + s.iambic + ' · ' + (ui.sending ? 'sending' : 'idle');
  $('#syncMeta').textContent = 'Sync — placeholder; no account in this prototype.';
  $('#btnConnect').textContent = s.keyerPort ? 'Disconnect' : 'Connect';

  log.innerHTML = db.diag.map(function (line) {
    var cls = line.dir === 'TX' ? 'tx' : (line.dir === '<' && /ERR/.test(line.text) ? 'er' : '');
    return '<div class="diag-line ' + cls + '"><span class="dts">' + esc(fmtTime(line.ts)) + '</span>' +
      '<span class="dir">' + esc(line.dir) + '</span>' + esc(line.text) + '</div>';
  }).join('');
  log.scrollTop = log.scrollHeight;
}

function handleDiagCommand(raw) {
  var value = String(raw || '').trim();
  if (!value) return;
  diag('>', value);
  var upper = value.toUpperCase();

  if (upper === 'ID?') {
    diag('<', 'ID N7TDL-Keyer v1.0');
  } else if (upper === 'PING') {
    diag('<', 'PONG');
  } else if (upper === 'CFG?') {
    diag('<', 'CFG SPD ' + db.settings.wpm + ' MODE ' + db.settings.iambic +
      ' SIDE ' + (db.settings.sidetone ? 1 : 0) + ' PITCH ' + db.settings.pitch + ' VOL ' + db.settings.volume);
  } else if (/^SPD\s+\d+$/.test(upper)) {
    var speed = Number(upper.split(/\s+/)[1]);
    if (speed >= 5 && speed <= 50) {
      db.settings.wpm = speed;
      save();
      diag('<', 'OK SPD ' + speed);
    } else {
      diag('<', 'ERR SPD RANGE');
    }
  } else if (upper === 'STOP') {
    stopSend();
    diag('<', 'OK STOP');
  } else if (/^SEND\s+.+$/.test(upper)) {
    if (!activeSession()) {
      diag('<', 'ERR NO_SESSION');
    } else if (!db.settings.keyerPort) {
      diag('<', 'ERR NO_KEYER');
    } else {
      diag('<', 'OK SEND');
      sendText(value.replace(/^send\s+/i, ''), 'keyed');
    }
  } else {
    diag('<', 'ERR UNKNOWN_CMD');
  }
}