/* N7TD Logger — prototype operate.
 * Banner, station strip, QSO bar and macros.
 * Classic script; shares globals with the other files. */

'use strict';

function openDerived() {
  var session = activeSession();
  if (!session || !ui.openQso) return null;
  var opener = null;
  for (var i = 0; i < db.lines.length; i++) {
    if (db.lines[i].id === ui.openQso.openerId) { opener = db.lines[i]; break; }
  }
  if (!opener) return null;
  var lines = sessionLines(session.id);
  var at = lines.indexOf(opener);
  if (at < 0) return null;
  return deriveQso(opener, lines.slice(at + 1), session);
}

function renderOperate() {
  var session = activeSession();
  $('#operateGate').hidden = !!session;
  $('#operateBody').hidden = !session;
  if (!session) return;
  renderBanner();
  renderStation();
  renderTranscript();
  renderQsoBar();
  renderMacros();
  updateComposer();
  renderLinePane();
}

function renderBanner() {
  var qso = ui.openQso;
  $('#modeName').textContent = qso ? 'QSO' : 'CQ';
  var sub = qso ? (qso.call || '…') : '';
  if (ui.sending) sub += (sub ? ' · sending' : 'sending');
  $('#modeSub').textContent = sub;
}

function renderStation() {
  var session = activeSession();
  if (!session) return;
  var refs = session.myRefs && session.myRefs.length
    ? session.myRefs.map(function (r) { return r.ref; }).join(' · ')
    : 'Chase';
  var state = keyerChipState();
  var keyerText = 'Disconnected';
  if (state === 'sending') keyerText = 'Sending';
  else if (state === 'ready') keyerText = 'Ready';
  else if (state === 'error') keyerText = 'Error';
  else if (keyer.state === 'opening') keyerText = 'Connecting';
  var keyerTitle = keyer.adapter
    ? keyer.adapter.label + ' — click to disconnect'
    : state === 'error'
      ? (keyer.note || 'Keyer error') + ' — click to retry'
      : 'Keyer disconnected — click to connect the port in Settings';
  /* Farnsworth is the gap speed, so it reads next to the character speed:
   * 15/5 WPM is 15 WPM characters with 5 WPM spacing, and off is just 15. */
  var speed = db.settings;
  var keyerSub = state === 'ready'
    ? speed.wpm + (Number(speed.farnsworth) > 0 ? '/' + speed.farnsworth : '') + ' WPM'
    : '';

  $('#stationStrip').innerHTML =
    '<div class="stat"><label>Call</label><b>' + esc(session.myCall) + '</b></div>' +
    '<div class="stat refs"><label>Refs</label><b>' + esc(refs) + '</b></div>' +
    '<div class="stat"><label>Band</label><b>' + esc(db.settings.band) + '</b></div>' +
    '<div class="stat"><label>Freq</label><b>' + esc((db.settings.freqKhz / 1000).toFixed(3)) + '</b></div>' +
    '<button type="button" class="chip" data-action="keyer" data-state="' + state + '" title="' + esc(keyerTitle) + '">' +
      '<span class="dot"></span><span class="ks-value">Keyer ' + keyerText + '</span>' +
      '<span class="ks-sub">' + esc(keyerSub) + '</span>' +
    '</button>' +
    '<button type="button" class="chip" data-action="sync" data-state="off" title="No account — sync is a placeholder in this prototype">' +
      '<span class="dot"></span><span class="ks-value">Sync</span><span class="ks-sub">Sign in</span>' +
    '</button>';
}

function provenance(source) {
  if (!source) return '';
  if (source.opener || source.label) return 'the opening line';
  return (source.dir ? source.dir.toUpperCase() + ' ' : '') + fmtTime(source.ts);
}

function renderQsoBar() {
  var bar = $('#qsoBar');
  if (!bar) return;
  if (!ui.openQso) {
    bar.hidden = true;
    bar.innerHTML = '';
    pinTranscriptToLatest();
    return;
  }
  var derived = openDerived();
  if (!derived) {
    ui.openQso = null;
    bar.hidden = true;
    pinTranscriptToLatest();
    return;
  }
  ui.openQso.call = derived.call || ui.openQso.call;
  bar.hidden = false;

  var rows = '';
  function row(label, value, source, className) {
    rows += '<div class="qb-row' + (className ? ' ' + className : '') + '">' +
      '<div class="qb-label">' + esc(label) + '</div>' +
      '<div class="qb-value">' + value + '</div>' +
      '<div class="qb-src">' + esc(source || '') + '</div></div>';
  }

  row('Call', esc(derived.call || '—'), '');
  row('RST sent',
    esc(derived.rstSentRaw) + (derived.rstSentSource ? '' : '<span class="default">default</span>'),
    provenance(derived.rstSentSource) || 'default');
  if (derived.rstRcvdRaw) row('RST rcvd', esc(derived.rstRcvdRaw), provenance(derived.rstRcvdSource));
  if (derived.theirState) row('State', esc(derived.theirState), provenance(derived.theirStateSource));
  if (derived.theirGrid) row('Grid', esc(derived.theirGrid), provenance(derived.theirGridSource));
  derived.theirRefs.forEach(function (ref) {
    row('Ref',
      '<span class="tagref">' + esc(ref.type) + '</span>' + esc(ref.ref),
      (ref.dir ? ref.dir.toUpperCase() + ' ' : '') + fmtTime(ref.ts));
  });

  bar.innerHTML =
    '<div class="qb-head"><span class="qb-title">QSO ' + esc(derived.call || '') + '</span>' +
    '<span class="qb-hint">Parsed from the transcript — nothing to fill in. Ctrl+Enter logs it.</span></div>' +
    rows;
  pinTranscriptToLatest();
}

function renderMacros() {
  var session = activeSession();
  var wrap = $('#macros');
  if (!session || !wrap) return;
  var activity = (session.activities && session.activities[0]) || 'POTA';
  var macros = db.settings.macros[activity] || db.settings.macros.POTA;
  var html = '';
  for (var i = 0; i < 8; i++) {
    html += '<button type="button" class="macro" data-macro="' + i + '" title="' + esc(macros[i] || '') + '">' +
      '<span class="key">Ctrl ' + (i + 1) + '</span>' +
      '<span class="label">' + esc(MACRO_LABELS[i]) + '</span></button>';
  }
  wrap.innerHTML = html;
}

function updateComposer() {
  var input = $('#input');
  if (!input) return;
  input.placeholder = ui.openQso ? 'Type what you hear…' : 'Type call + your report (559)…';
  resetPill();
}

function focusInput() {
  keyerMuteTyping();
  if (!activeSession() || ui.screen !== 'operate' || ui.selectedLineId) return;
  var input = $('#input');
  if (input) input.focus({ preventScroll: true });
}

function resetPill() {
  var pill = $('#dirPill');
  if (!pill) return;
  pill.textContent = 'RX';
  pill.dataset.dir = 'RX';
}

function updatePill(ev) {
  var pill = $('#dirPill');
  if (!pill || ui.screen !== 'operate' || !activeSession()) return;
  var dir = 'RX';
  if (ev && ev.shiftKey && (ev.ctrlKey || ev.metaKey)) dir = 'NT';
  else if (ev && ev.shiftKey) dir = 'TX';
  else if (ev && (ev.ctrlKey || ev.metaKey) && !ui.openQso) dir = 'QSO';
  pill.textContent = dir;
  pill.dataset.dir = dir;
}