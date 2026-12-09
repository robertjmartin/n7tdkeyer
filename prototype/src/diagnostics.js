import { USB_PORT, keyer, keyerLabel, keyerWrite } from './app/keyer-link.js';
import { addDiag } from './app/actions/log.js';
import { repaint } from './app/actions/ui.js';
import { db, save, status, ui } from './state.js';
import { esc, fmtTime, nowIso } from './domain/format.js';
import { $ } from './ui/dom.js';

/* N7TD Logger — prototype diagnostics.
 * The raw monitor and the Keyer hand commands.
 * ES module: imports what it uses. */

export function diag(dir, text) {
  addDiag({ ts: nowIso(), dir: dir, text: text });
  save();
  if (ui.screen === 'diagnostics') repaint('diagnostics');
}

/* Whether the browser promised to keep the log when storage runs low. */
export function storageLabel() {
  if (status.storagePersisted === null) return 'storage unknown';
  return status.storagePersisted ? 'storage persistent' : 'storage best-effort';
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

/* The monitor sends the named command the operator typed; the Keyer client
 * turns it into a frame, and the reply that comes back is the Keyer's. */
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