import { activeSession, findLineById } from './selectors.js';
import { audioTxToken } from '../audio.js';
import { diag, renderDiagnostics } from '../diagnostics.js';
import { selectedLine } from '../linepane.js';
import { focusInput, renderBanner, renderQsoBar, renderStation } from '../operate.js';
import { SimulatedAdapter, WebSerialAdapter } from '../serial.js';
import { renderSettings } from '../settings.js';
import { addLine, clearLineFields, removeLine, updateLine, updateSettings } from './actions/log.js';
import { setSending } from './actions/ui.js';
import { registerSlice } from './store.js';
import { db, save, toast, ui } from '../state.js';
import { noticeLine, renderTranscript } from '../transcript.js';
import { KeyerClient } from '../platform/keyer/client.js';
import { PROTOCOL_VERSION } from '../platform/keyer/protocol.js';
import { nowIso, uid } from '../domain/format.js';
import { $ } from '../ui/dom.js';

/* N7TD Logger — app side of the Keyer link.
 *
 * The client in platform/keyer talks the protocol and emits events; this
 * module is the only place that turns those events into transcript lines, a
 * saved log and repainted screens. It is also where the two DOM reads live:
 * the composer and the line editor say whether the operator is typing, which
 * is the client's only reason to mute the paddle.
 */

/* The Keyer setting that means a real port rather than the simulator. */
export var USB_PORT = '__usb';

export var keyer = new KeyerClient({
  settings: function () { return db.settings; },
  canPaddle: function () { return !!activeSession(); },
  emit: handleEvent
});

registerSlice('keyer', keyer);

export function keyerConnected() { return keyer.state === 'ready'; }

export function keyerLabel() {
  if (keyer.state === 'ready') return 'Ready';
  if (keyer.state === 'opening') return 'Connecting';
  if (keyer.state === 'error') return 'Error';
  return 'Off';
}

export function keyerChipState() {
  if (ui.sending) return 'sending';
  if (keyer.state === 'ready') return 'ready';
  if (keyer.state === 'error') return 'error';
  return 'off';
}

export function keyerRender() {
  renderPaddleMute();
  if (ui.screen === 'operate' && activeSession()) {
    renderStation();
    renderBanner();
  }
  if (ui.screen === 'settings') renderSettings();
  if (ui.screen === 'diagnostics') renderDiagnostics();
}

/* ---------------------------------------------------------------- */
/* Events from the client                                            */

function handleEvent(event) {
  switch (event.type) {
  case 'change':
    keyerRender();
    return;
  case 'ready':
    /* The settings went out with MUTE off; put the operator's mute back on. */
    keyerMuteTyping();
    return;
  case 'mute':
    renderPaddleMute();
    return;
  case 'frame':
    diag(event.dir, event.text);
    return;
  case 'speed':
    applySpeed(event.wpm);
    return;
  case 'send-progress':
    onSendProgress(event);
    return;
  case 'sends-started':
    onSendsStarted(event);
    return;
  case 'send-done':
    onSendDone(event);
    return;
  case 'sends-refused':
    onSendsRefused(event);
    return;
  case 'pending-dropped':
    onPendingDropped(event);
    return;
  case 'abandoned':
    onAbandoned(event);
    return;
  case 'aborted':
    onAborted(event);
    return;
  case 'send-refused':
    toast('The Keyer refused that send — ' +
      event.name.replace(/_/g, ' ').toLowerCase() + '.');
    return;
  case 'muted-paddle':
    toast('Paddle muted — nothing keyed.');
    return;
  case 'error':
    onError(event);
    return;
  case 'paddle-char':
    onPaddleChar(event);
    return;
  case 'paddle-end':
    onPaddleEnd(event);
    return;
  }
}

function onError(event) {
  if (event.kind === 'open') {
    diag('<', 'ERR OPEN ' + event.message);
    toast('Could not open the Keyer port — ' + event.message + '.');
    return;
  }
  if (event.kind === 'lost') {
    diag('<', 'ERR PORT_LOST ' + event.message);
    toast('The Keyer port was lost.');
    return;
  }
  if (event.kind === 'no-answer') {
    diag('<', 'ERR NO_ANSWER');
    toast('The Keyer did not answer — check the port and the firmware.');
    return;
  }
  if (event.kind === 'protocol') {
    diag('<', 'ERR PROTOCOL ' + event.version);
    toast('The Keyer speaks protocol ' + event.version + ' — this app speaks ' + PROTOCOL_VERSION + '.');
  }
}

/* A SPD event is the Keyer telling the app its speed; the setting follows it
 * so the next reconnect writes the speed the operator last saw. */
function applySpeed(wpm) {
  if (!(wpm >= 1 && wpm <= 255)) return;
  if (db.settings.wpm === wpm) return;
  updateSettings({ wpm: wpm });
  save();
  if (ui.screen === 'settings') renderSettings();
  keyerRender();
}

function syncSending() {
  setSending(keyer.sends.length ? { lineId: keyer.sends[0].lineId } : null);
}

function onSendsStarted(event) {
  event.sends.forEach(function (item) {
    if (findLineById(item.lineId)) updateLine(item.lineId, { ink: item.ink });
  });
  syncSending();
  save();
  keyerRender();
  if (ui.screen === 'operate') renderTranscript();
}

function onSendProgress(event) {
  var line = findLineById(event.lineId);
  if (!line) return;
  var fields = { ink: event.ink, text: event.text, endedAt: nowIso() };
  if (!line.startedAt) fields.startedAt = fields.endedAt;
  updateLine(line.id, fields);
  /* The confirmation is the end of this token: the line's audio window runs
   * from the first element keyed to the last one confirmed. */
  audioTxToken(line, event.token);
  if (ui.screen === 'operate') renderTranscript();
}

function onSendDone(event) {
  var line = findLineById(event.lineId);
  if (line) {
    var endedAt = nowIso();
    if (event.kind === 'sent') {
      updateLine(line.id, {
        text: String(line.queued || ''),
        startedAt: line.startedAt || endedAt,
        endedAt: endedAt
      });
      clearLineFields(line.id, ['ink', 'aborted']);
    } else {
      var fields = { text: event.text, endedAt: endedAt };
      /* A stopped send leaves the rest of its text unsent for good. */
      if (event.text.length < event.length) fields.aborted = true;
      if (!line.startedAt) fields.startedAt = endedAt;
      updateLine(line.id, fields);
    }
    save();
  }

  syncSending();
  keyerRender();
  if (ui.screen === 'operate') {
    renderTranscript();
    renderQsoBar();
  }
}

function onSendsRefused(event) {
  event.lineIds.forEach(function (id) {
    var line = findLineById(id);
    if (!line) return;
    var endedAt = nowIso();
    updateLine(id, { text: '', aborted: true, startedAt: line.startedAt || endedAt, endedAt: endedAt });
  });
  save();
}

function onPendingDropped(event) {
  event.items.forEach(function (item) {
    var line = findLineById(item.lineId);
    if (!line) return;
    var endedAt = nowIso();
    updateLine(item.lineId, { text: '', aborted: true, startedAt: line.startedAt || endedAt, endedAt: endedAt });
  });
}

function onAbandoned(event) {
  event.sends.forEach(function (item) {
    var line = findLineById(item.lineId);
    if (!line) return;
    var endedAt = nowIso();
    var fields = { text: item.text, startedAt: line.startedAt || endedAt, endedAt: endedAt };
    if (item.text.length < item.length) fields.aborted = true;
    updateLine(item.lineId, fields);
  });
  event.pending.forEach(function (item) {
    var line = findLineById(item.lineId);
    if (!line) return;
    var endedAt = nowIso();
    updateLine(item.lineId, { text: '', aborted: true, startedAt: line.startedAt || endedAt, endedAt: endedAt });
  });
  syncSending();
  if (event.sends.length) save();
}

function onAborted(event) {
  if (event.tracked && event.reason === 0) noticeLine('Send stopped · paddle took over');
  if (!event.dropped) return;
  /* Stopping or a paddle pre-empt empties the Keyer's queue, so the sends
   * already on the wire each get their own ABORT. The app's own waiting items
   * lose their send too: they must not stay grey as if still queued. */
  syncSending();
  keyerRender();
  if (ui.screen === 'operate') renderTranscript();
}

function onPaddleChar(event) {
  var session = activeSession();
  if (!session) return;

  var lineId = event.lineId;
  if (event.start) {
    var fresh = {
      id: uid(),
      sessionId: session.id,
      qsoId: null,
      startedAt: nowIso(),
      endedAt: null,
      dir: 'tx',
      src: 'paddle',
      text: '',
      band: db.settings.band,
      freqKhz: db.settings.freqKhz
    };
    addLine(fresh);
    keyer.setPaddleLine(fresh.id);
    lineId = fresh.id;
  }

  var line = findLineById(lineId);
  if (line) {
    updateLine(line.id, {
      text: String(line.text || '') + (event.space ? ' ' : '') + event.token,
      endedAt: nowIso()
    });
    audioTxToken(line, event.token);
  }
  if (ui.screen === 'operate') renderTranscript();
}

function onPaddleEnd(event) {
  var line = findLineById(event.lineId);
  if (!line) return;
  var text = String(line.text || '').replace(/\s+$/, '');
  if (!text) {
    removeLine(line.id);
  } else {
    updateLine(line.id, { text: text, endedAt: nowIso() });
  }
  save();
  if (ui.screen === 'operate') {
    renderTranscript();
    renderQsoBar();
  }
}

/* ---------------------------------------------------------------- */
/* Paddle mute                                                       */

/* Either reason mutes the paddle: the operator's own toggle holds until they
 * turn it off, typing holds for as long as there is unsaved text. */
export function keyerMuteTyping() {
  var input = $('#input');
  var typing = !!(input && String(input.value || '').trim());
  var pane = typing ? null : $('#lineText');
  var line = pane ? selectedLine() : null;
  if (line) {
    typing = String(pane.value || '').trim().toUpperCase() !==
      String(line.text || '').toUpperCase();
  }
  keyer.setTyping(typing);
}

export function togglePaddleMute() {
  keyer.toggleManualMute();
  keyerMuteTyping();
}

export function renderPaddleMute() {
  var button = $('#btnPaddleMute');
  if (!button) return;
  button.setAttribute('aria-pressed', keyer.muteManual ? 'true' : 'false');
  button.dataset.auto = keyer.mute && !keyer.muteManual ? 'true' : 'false';
}

/* ---------------------------------------------------------------- */
/* Connection and sends, as the screens call them                    */

export function keyerConnect() {
  var setting = db.settings.keyerPort || '';
  if (!setting) {
    keyer.reset();
    return;
  }
  if (keyer.adapter) return;

  var adapter;
  if (setting === USB_PORT) {
    if (!WebSerialAdapter.supported()) {
      /* `navigator.serial` is absent on any page that is not a secure
       * context, so a LAN address looks like a browser without WebSerial. */
      var insecure = typeof window !== 'undefined' && window.isSecureContext === false;
      keyer.fail(insecure ? 'WebSerial needs localhost or HTTPS' : 'no WebSerial in this browser');
      diag('<', insecure ? 'ERR INSECURE_ORIGIN' : 'ERR NO_WEBSERIAL');
      toast(insecure
        ? 'WebSerial needs a secure page — open http://localhost:8000/ on this machine.'
        : 'This browser has no WebSerial — use Chrome or Edge on desktop.');
      return;
    }
    adapter = new WebSerialAdapter();
  } else {
    adapter = new SimulatedAdapter(setting);
  }

  keyer.connect(adapter);
}

export function keyerDisconnect() {
  keyer.disconnect();
}

export function keyerSetting(line) {
  keyer.setting(line);
}

export function keyerWrite(line) {
  return keyer.write(line);
}

export function keyerEnqueue(items) {
  keyer.enqueue(items);
}

/* Operator stop: the Keyer's own ABORT is what freezes each line, but the
 * screen must not wait a round trip to hand the keyboard back. */
export function keyerStopSend() {
  var result = keyer.stop();
  if (result.left) {
    toast(result.left + ' character' + (result.left === 1 ? '' : 's') + ' not sent.');
  }
  if (result.stopping) {
    keyerRender();
    if (ui.screen === 'operate') renderTranscript();
  }
  focusInput();
  return result.stopping;
}
