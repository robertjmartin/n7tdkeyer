/* N7TD Logger — prototype line review.
 * Select a transcript line, show its details in place of the macros and
 * composer, and edit or delete RX lines in place. Classic script; shares
 * globals with the other files. */

'use strict';

function findLineById(id) {
  for (var i = 0; i < db.lines.length; i++) {
    if (db.lines[i].id === id) return db.lines[i];
  }
  return null;
}

function lineIndexOf(lines, line) {
  for (var i = 0; i < lines.length; i++) {
    if (lines[i].id === line.id) return i;
  }
  return -1;
}

function liveQso(id) {
  for (var i = 0; i < db.qsos.length; i++) {
    if (db.qsos[i].id === id && !db.qsos[i].deletedAt) return db.qsos[i];
  }
  return null;
}

/* The logged QSO ending right before this line, if the line follows one. */
function previousQsoFor(lines, index) {
  if (index <= 0) return null;
  var prev = lines[index - 1];
  return prev.qsoId ? liveQso(prev.qsoId) : null;
}

/* Drop placeholders left behind when a new note is closed without typing. */
function pruneEmptyNotes(keepId) {
  var session = activeSession();
  if (!session) return false;
  var removed = false;
  db.lines = db.lines.filter(function (l) {
    if (l.sessionId !== session.id || l.dir !== 'nt') return true;
    if (l.id === keepId) return true;
    if (String(l.text || '').trim()) return true;
    removed = true;
    return false;
  });
  return removed;
}

function isLastOfQso(lines, index) {
  var line = lines[index];
  if (!line || !line.qsoId) return false;
  var next = lines[index + 1];
  return !next || next.qsoId !== line.qsoId;
}

function selectedLine() {
  var session = activeSession();
  if (!session || !ui.selectedLineId) return null;
  var line = findLineById(ui.selectedLineId);
  return line && line.sessionId === session.id ? line : null;
}

function selectLine(id) {
  var session = activeSession();
  if (!session) return;
  var line = findLineById(id);
  if (!line || line.sessionId !== session.id) return;
  if (pruneEmptyNotes(id)) save();
  if (ui.selectedLineId !== id) {
    ui.paneLineId = null;
    ui.paneStarted = null;
  }
  ui.selectedLineId = id;
  ui.follow = false;
  renderTranscript();
  renderLinePane(true);
  scrollSelectedIntoView();
}

function stepSelection(delta) {
  var session = activeSession();
  if (!session) return;
  var lines = sessionLines(session.id);
  if (!lines.length) return;
  var current = -1;
  for (var i = 0; i < lines.length; i++) {
    if (lines[i].id === ui.selectedLineId) { current = i; break; }
  }
  /* Normal mode: only ↑ enters review, and it starts at the most recent line.
   * ↓ has nowhere to go from the composer, so it does nothing. */
  if (current === -1) {
    if (delta > 0) return;
    selectLine(lines[lines.length - 1].id);
    focusLinePane();
    return;
  }
  var next = Math.min(lines.length - 1, Math.max(0, current + delta));
  if (next !== current) {
    selectLine(lines[next].id);
    focusLinePane();
    return;
  }
  /* Past the ends: the top holds, the bottom hands the keyboard back to the
   * composer, so the pane never traps you at the last line. */
  if (delta > 0) {
    clearLineSelection();
    return;
  }
  focusLinePane();
}

/* Keyboard first: moving the selection puts the caret straight into the pane,
 * so the line can be edited without reaching for a pointer. The caret always
 * lands at the end of the line — ready to append, and the same position no
 * matter which arrow brought you here. */
function focusLinePane() {
  keyerMuteTyping();
  var textarea = $('#lineText');
  if (textarea) {
    textarea.focus({ preventScroll: true });
    var caret = textarea.value.length;
    try { textarea.setSelectionRange(caret, caret); } catch (err) { /* ignore */ }
    return true;
  }
  /* Read-only (TX) pane: keep focus inside the pane on its first action. */
  var pane = $('#linePane');
  var button = pane ? pane.querySelector('[data-action]') : null;
  if (button) {
    button.focus({ preventScroll: true });
    return true;
  }
  return false;
}

function clearLineSelection() {
  if (pruneEmptyNotes(null)) save();
  ui.selectedLineId = null;
  ui.paneLineId = null;
  ui.paneStarted = null;
  renderLinePane(true);
  renderTranscript();
  focusInput();
}

function scrollSelectedIntoView() {
  var li = $('#transcript .line.is-selected');
  if (!li) return;
  try {
    li.scrollIntoView({ block: 'nearest' });
  } catch (err) {
    li.scrollIntoView(false);
  }
}

function renderLinePane(force) {
  var pane = $('#linePane');
  if (!pane) return;
  var line = selectedLine();
  var macros = $('#macros');
  var composer = $('#composer');

  if (macros) macros.hidden = !!line;
  if (composer) composer.hidden = !!line;
  pane.hidden = !line;

  if (!line) {
    ui.selectedLineId = null;
    ui.paneLineId = null;
    pane.innerHTML = '';
    return;
  }

  /* Keep in-progress edits when the panel is re-rendered for the same line. */
  if (!force && ui.paneLineId === line.id) return;
  ui.paneLineId = line.id;

  var session = activeSession();
  var lines = session ? sessionLines(session.id) : [];
  var index = -1;
  for (var i = 0; i < lines.length; i++) {
    if (lines[i].id === line.id) { index = i; break; }
  }
  var isLatest = index === lines.length - 1;
  var dir = String(line.dir || '').toUpperCase();
  var isOpenOpener = !!(ui.openQso && ui.openQso.openerId === line.id);
  var isOpener = !!(line.opener || isOpenOpener);
  var addQso = (!line.qsoId && !isOpener && index > 0) ? previousQsoFor(lines, index) : null;
  var dropQso = !!(line.qsoId && !isOpener && isLastOfQso(lines, index));
  var asOpener = line.dir === 'rx' && !isOpener && !line.qsoId;

  var meta = [line.src || 'typed'];
  if (isOpener) meta.push('QSO opener');
  else if (line.qsoId) meta.push('in QSO');

  var started = line.startedAt ? fmtTime(line.startedAt) : '--:--:--';
  var ended = line.endedAt ? fmtTime(line.endedAt) : '--:--:--';

  var head =
    '<div class="pane-head">' +
      '<div class="pane-who">' +
        '<span class="pane-dir" data-dir="' + esc(dir) + '">' + esc(dir) + '</span>' +
        '<span class="pane-ts mono" title="Start → end">' + esc(started + ' → ' + ended) + ' UTC</span>' +
        '<span class="pane-meta">' + esc(meta.join(' · ')) + '</span>' +
      '</div>' +
      '<div class="row">' +
        '<span class="pane-hint small muted">↑ ↓ review · Esc close</span>' +
        '<button type="button" class="btn small-btn ghost" data-action="line-close">Close</button>' +
      '</div>' +
    '</div>';

  /* QSO membership actions — attach a stray line, detach a trailing one. */
  var qsoActions = '';
  if (addQso) {
    qsoActions += '<button type="button" class="btn small-btn" data-action="line-add-qso">' +
      'Add to QSO ' + esc(addQso.call || '') + '</button>';
  }
  if (dropQso) {
    qsoActions += '<button type="button" class="btn small-btn" data-action="line-remove-qso">Remove from QSO</button>';
  }
  if (asOpener) {
    qsoActions += '<button type="button" class="btn small-btn" data-action="line-make-opener">Make QSO start</button>';
  }

  var editable = line.dir === 'rx' || line.dir === 'nt';
  var noteAction =
    '<button type="button" class="btn small-btn" data-action="line-note-after">Insert note after</button>';

  var body;
  if (editable) {
    body =
      '<textarea id="lineText" class="pane-input" rows="2" spellcheck="false" ' +
        'autocapitalize="characters" autocorrect="off" aria-label="' +
        (line.dir === 'rx' ? 'RX line text' : 'Note text') + '">' + esc(line.text) + '</textarea>' +
      '<div class="pane-actions">' +
        '<button type="button" class="btn primary" data-action="line-save">Save</button>' +
        '<button type="button" class="btn danger" data-action="line-delete">Delete</button>' +
        (line.dir === 'rx' && isLatest
          ? '<button type="button" class="btn" data-action="line-to-tx">Convert to TX &amp; send</button>'
          : '') +
        noteAction +
        qsoActions +
      '</div>';
  } else {
    var shown = esc(line.text || '');
    if (line.dir === 'tx' && line.queued && line.queued.length > (line.text || '').length) {
      shown += '<span class="pending">' + esc(line.queued.slice((line.text || '').length)) + '</span>';
    }
    body =
      '<div class="pane-text mono">' + shown + '</div>' +
      (qsoActions || noteAction
        ? '<div class="pane-actions">' + noteAction + qsoActions + '</div>'
        : '');
  }

  pane.innerHTML = head + body;
}

function saveLineEdit() {
  var line = selectedLine();
  if (!line || (line.dir !== 'rx' && line.dir !== 'nt')) return;
  var textarea = $('#lineText');
  if (!textarea) return;
  /* One line of text per line, whatever the editor was given. */
  var value = textarea.value.replace(/[\r\n]+/g, ' ').trim().toUpperCase();
  if (!value) {
    toast('A line needs some text.');
    return;
  }
  line.text = value;
  /* Timestamps record when the line happened, not when it was corrected, so
   * an edit never moves them. Only a fresh note has none to keep: it starts
   * at its first keystroke and ends when it is first saved. */
  if (!line.startedAt) {
    line.startedAt = (ui.paneStarted && ui.paneStarted.id === line.id) ? ui.paneStarted.at : nowIso();
    ui.paneStarted = null;
  }
  if (!line.endedAt) line.endedAt = nowIso();
  line.editedAt = nowIso();
  save();
  renderTranscript();
  renderLinePane(true);
  focusLinePane();
  toast('Line updated.');
}

function deleteSelectedLine() {
  var line = selectedLine();
  if (!line) return;
  if (line.dir !== 'rx' && line.dir !== 'nt') {
    toast('Only RX and note lines can be deleted.');
    return;
  }
  if (ui.openQso && ui.openQso.openerId === line.id) ui.openQso = null;
  db.lines = db.lines.filter(function (l) { return l.id !== line.id; });
  ui.selectedLineId = null;
  ui.paneLineId = null;
  save();
  renderOperate();
  focusInput();
  toast('Line deleted.');
}

function convertSelectedToTx() {
  var line = selectedLine();
  if (!line || line.dir !== 'rx') return;
  var session = activeSession();
  if (!session) return;
  var lines = sessionLines(session.id);
  if (!lines.length || lines[lines.length - 1].id !== line.id) {
    toast('Only the most recent line can be converted to TX.');
    return;
  }
  var textarea = $('#lineText');
  var value = String(textarea && textarea.value != null ? textarea.value : line.text).trim().toUpperCase();
  if (!value) {
    toast('A line needs some text.');
    return;
  }
  if (ui.sending) {
    toast('A send is already in flight.');
    return;
  }
  if (!keyerConnected()) {
    toast(keyer.state === 'opening'
      ? 'The Keyer is still connecting.'
      : 'Keyer is disconnected — choose a port in Settings.');
    return;
  }
  if (!sendText(value, line.src || 'typed')) return;

  /* The RX line is replaced by the TX line the Keyer is now sending. */
  db.lines = db.lines.filter(function (l) { return l.id !== line.id; });
  if (ui.openQso && ui.openQso.openerId === line.id) ui.openQso = null;
  ui.selectedLineId = null;
  ui.paneLineId = null;
  save();
  renderOperate();
  focusInput();
  toast('Converted to TX — sending.');
}

/* Add a note line right after the selected one; it joins that line's QSO. */
function insertNoteAfterSelected() {
  var line = selectedLine();
  var session = activeSession();
  if (!line || !session) return;
  var at = -1;
  for (var i = 0; i < db.lines.length; i++) {
    if (db.lines[i].id === line.id) { at = i; break; }
  }
  if (at < 0) return;
  var note = {
    id: uid(),
    sessionId: session.id,
    qsoId: line.qsoId || null,
    startedAt: null,
    endedAt: null,
    dir: 'nt',
    src: 'typed',
    text: '',
    band: db.settings.band,
    freqKhz: db.settings.freqKhz
  };
  db.lines.splice(at + 1, 0, note);
  ui.follow = false;
  save();
  selectLine(note.id);
  focusLinePane();
}

function addSelectedToPreviousQso() {
  var line = selectedLine();
  if (!line) return;
  var session = activeSession();
  if (!session) return;
  if (line.qsoId) {
    toast('The line is already in a QSO.');
    return;
  }
  var lines = sessionLines(session.id);
  var at = lineIndexOf(lines, line);
  var qso = previousQsoFor(lines, at);
  if (!qso) {
    toast('The line before this one is not in a QSO.');
    return;
  }
  line.qsoId = qso.id;
  save();
  renderTranscript();
  renderLinePane(true);
  scrollSelectedIntoView();
  toast('Added to QSO ' + (qso.call || '') + '.');
}

function removeSelectedFromQso() {
  var line = selectedLine();
  if (!line) return;
  var session = activeSession();
  if (!session || !line.qsoId) return;
  var lines = sessionLines(session.id);
  var at = lineIndexOf(lines, line);
  if (line.opener) {
    toast('The QSO opening line stays with its QSO.');
    return;
  }
  if (!isLastOfQso(lines, at)) {
    toast('Only the last line of a QSO can be removed.');
    return;
  }
  line.qsoId = null;
  save();
  renderTranscript();
  renderLinePane(true);
  toast('Removed from the QSO.');
}

function convertSelectedToQsoStart() {
  var line = selectedLine();
  if (!line) return;
  var session = activeSession();
  if (!session) return;
  if (line.dir !== 'rx') {
    toast('Only RX lines can start a QSO.');
    return;
  }
  if (line.opener || (ui.openQso && ui.openQso.openerId === line.id)) {
    toast('The line already starts a QSO.');
    return;
  }
  if (line.qsoId) {
    toast('Remove the line from its QSO first.');
    return;
  }
  if (ui.openQso) {
    toast('Log the open QSO before starting another.');
    return;
  }
  var call = extractCall(line.text, session.myCall);
  if (!call) {
    toast('No callsign found — the line cannot start a QSO.');
    return;
  }
  ui.openQso = { openerId: line.id, call: call };
  ui.selectedLineId = null;
  ui.paneLineId = null;
  ui.follow = true;
  save();
  renderOperate();
  focusInput();
  toast('QSO ' + call + ' started — Ctrl+Enter logs it.');
}
