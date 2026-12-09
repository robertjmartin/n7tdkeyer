import { USB_PORT, keyer, keyerLabel, keyerWrite } from './keyerlink.js';
import { db, save, storagePersisted, ui } from './state.js';
import { esc, fmtTime, nowIso } from './domain/format.js';
import { $ } from './ui/dom.js';

/* N7TD Logger — prototype diagnostics.
 * The raw monitor and the Keyer hand commands.
 * Classic script; shares globals with the other files. */

export function diag(dir, text) {
  db.diag.push({ ts: nowIso(), dir: dir, text: text });
  if (db.diag.length > 400) db.diag = db.diag.slice(-400);
  save();
  if (ui.screen === 'diagnostics') renderDiagnostics();
}

/* Whether the browser promised to keep the log when storage runs low. */
export function storageLabel() {
  if (storagePersisted === null) return 'storage unknown';
  return storagePersisted ? 'storage persistent' : 'storage best-effort';
}

export function renderDiagnostics() {
  var log = $('#diagLog');
  if (!log) return;
  var s = db.settings;
  var port = keyer.adapter
    ? keyer.adapter.label
    : (s.keyerPort === USB_PORT ? 'USB serial'
      : (s.keyerPort ? 'Simulated · ' + s.keyerPort : 'no port'));
  var state = keyerLabel() + (keyer.note ? ' — ' + keyer.note : '');
  $('#diagMeta').textContent = port + ' · 19200 8N1 · ' + s.wpm + ' WPM · mode ' + s.iambic +
    ' · ' + state + ' · ' + (ui.sending ? 'sending' : 'idle') + ' · ' + storageLabel();
  $('#btnConnect').textContent = keyer.adapter ? 'Disconnect' : 'Connect';

  log.innerHTML = db.diag.map(function (line) {
    var cls = line.dir === '>' ? 'tx' : (line.dir === '<' && /ERR/.test(line.text) ? 'er' : '');
    return '<div class="diag-line ' + cls + '"><span class="dts">' + esc(fmtTime(line.ts)) + '</span>' +
      '<span class="dir">' + esc(line.dir) + '</span>' + esc(line.text) + '</div>';
  }).join('');
  log.scrollTop = log.scrollHeight;
}

/* The monitor sends the named command the operator typed; keyerlink turns it
 * into a frame, and the reply that comes back is the Keyer's. */
export function handleDiagCommand(raw) {
  var value = String(raw || '').trim();
  if (!value) return;
  if (keyer.state === 'off' || keyer.state === 'error') {
    diag('>', value);
    diag('<', 'ERR NO_KEYER');
    return;
  }
  if (!keyerWrite(value)) diag('<', 'ERR UNKNOWN_CMD ' + value.toUpperCase());
}