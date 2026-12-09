import { activeSession, findLineById, lineIndexOf, previousQsoFor, sessionLines } from './app/selectors.js';
import { lineHasAudio } from './audio.js';
import { sendText } from './composer.js';
import { keyer, keyerConnected, keyerMuteTyping } from './app/keyer-link.js';
import { txInkHtml } from './ui/components/tx-ink.js';
import { focusInput, renderOperate } from './operate.js';
import { extractCall } from './domain/parse.js';
import { correctLine as correctLineAction, deleteLine as deleteLineAction } from './app/actions/line.js';
import { insertLine, removeLine, removeLines, updateLine } from './app/actions/log.js';
import { clearOpenQso, closeReview, openQsoFor, openReview, selectForReview, setFollow, setPaneLine, setPaneStarted } from './app/actions/ui.js';
import { dispatch } from './app/store.js';
import { db, save, toast, ui } from './state.js';
import { correctionRoot, renderTranscript } from './transcript.js';
import { esc, fmtTime, nowIso, uid } from './domain/format.js';
import { $ } from './ui/dom.js';

/* N7TD Logger — prototype line review.
 * Select a transcript line, show its details in place of the macros and
 * composer, and edit or delete RX lines in place. */

/* Drop placeholders left behind when a new note is closed without typing. */
export function pruneEmptyNotes(keepId) {
  var session = activeSession();
  if (!session) return false;
  var empty = [];
  db.lines.forEach(function (l) {
    if (l.sessionId !== session.id || l.dir !== 'nt') return;
    if (l.id === keepId) return;
    if (String(l.text || '').trim()) return;
    empty.push(l.id);
  });
  if (empty.length) removeLines(empty);
  return empty.length > 0;
}

export function isLastOfQso(lines, index) {
  var line = lines[index];
  if (!line || !line.qsoId) return false;
  var next = lines[index + 1];
  return !next || next.qsoId !== line.qsoId;
}

export function selectedLine() {
  var session = activeSession();
  if (!session || !ui.selectedLineId) return null;
  var line = findLineById(ui.selectedLineId);
  return line && line.sessionId === session.id ? line : null;
}

export function selectLine(id) {
  var session = activeSession();
  if (!session) return;
  var line = findLineById(id);
  if (!line || line.sessionId !== session.id) return;
  if (pruneEmptyNotes(id)) save();
  if (ui.selectedLineId !== id) openReview(id);
  else selectForReview(id);
  setFollow(false);
  renderTranscript();
  renderLinePane(true);
  scrollSelectedIntoView();
}

export function stepSelection(delta) {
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
export function focusLinePane() {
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

export function clearLineSelection() {
  if (pruneEmptyNotes(null)) save();
  closeReview();
  renderLinePane(true);
  renderTranscript();
  focusInput();
}

export function scrollSelectedIntoView() {
  var li = $('#transcript .line.is-selected');
  if (!li) return;
  try {
    li.scrollIntoView({ block: 'nearest' });
  } catch (err) {
    li.scrollIntoView(false);
  }
}

export function renderLinePane(force) {
  var pane = $('#linePane');
  if (!pane) return;
  var line = selectedLine();
  var macros = $('#macros');
  var composer = $('#composer');

  if (macros) macros.hidden = !!line;
  if (composer) composer.hidden = !!line;
  pane.hidden = !line;

  if (!line) {
    if (ui.selectedLineId || ui.paneLineId) closeReview();
    pane.innerHTML = '';
    return;
  }

  /* Keep in-progress edits when the panel is re-rendered for the same line. */
  if (!force && ui.paneLineId === line.id) return;
  setPaneLine(line.id);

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
  if (line.revises) meta.push('corrected');
  var correcting = ui.correctingId === line.id;

  var started = line.startedAt ? fmtTime(line.startedAt) : '--:--:--';
  var ended = line.endedAt ? fmtTime(line.endedAt) : '--:--:--';

  var head =
    '<div class="pane-head">' +
      '<div class="pane-who">' +
        '<span class="pane-dir" data-dir="' + esc(dir) + '">' + esc(dir) + '</span>' +
        (correcting ? '<span class="pane-flag">CORRECTING</span>' : '') +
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
  var replayAction = lineHasAudio(line)
    ? '<button type="button" class="btn small-btn" data-action="line-replay" title="Ctrl+Space">Replay</button>'
    : '';
  var was = correctionRoot(line);

  var body;
  if (editable) {
    body =
      (was ? '<div class="pane-was small muted">Was <span class="mono">' + esc(was.text) + '</span></div>' : '') +
      '<textarea id="lineText" class="pane-input" rows="2" spellcheck="false" ' +
        'autocapitalize="characters" autocorrect="off" aria-label="' +
        (line.dir === 'rx' ? 'RX line text' : 'Note text') + '">' + esc(line.text) + '</textarea>' +
      '<div class="pane-actions">' +
        '<button type="button" class="btn primary" data-action="line-save">Save</button>' +
        replayAction +
        '<button type="button" class="btn danger" data-action="line-delete">Delete</button>' +
        (line.dir === 'rx' && isLatest
          ? '<button type="button" class="btn" data-action="line-to-tx">Convert to TX &amp; send</button>'
          : '') +
        noteAction +
        qsoActions +
      '</div>';
  } else {
    var shown = line.dir === 'tx' && line.queued
      ? txInkHtml(line)
      : esc(line.text || '');
    body =
      '<div class="pane-text mono">' + shown + '</div>' +
      ((qsoActions || noteAction || replayAction)
        ? '<div class="pane-actions">' + replayAction + noteAction + qsoActions + '</div>'
        : '');
  }

  pane.innerHTML = head + body;
}

/* An RX correction is appended, never written over the line it corrects: it
 * keeps that line's span, so the audio that was heard is still the audio the
 * correction points at. `applyToQso` also re-derives a logged QSO. */
export function saveLineEdit(applyToQso) {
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

  if (line.dir === 'rx') {
    dispatch(correctLineAction, { lineId: line.id, text: value, applyToQso: applyToQso });
    return;
  }

  /* A note is edited in place: it is not copy, and it carries no audio. */
  var fields = { text: value };
  /* Timestamps record when the line happened, not when it was corrected, so
   * an edit never moves them. Only a fresh note has none to keep: it starts
   * at its first keystroke and ends when it is first saved. */
  if (!line.startedAt) {
    fields.startedAt = (ui.paneStarted && ui.paneStarted.id === line.id) ? ui.paneStarted.at : nowIso();
    setPaneStarted(null);
  }
  if (!line.endedAt) fields.endedAt = nowIso();
  fields.editedAt = nowIso();
  updateLine(line.id, fields);
  save();
  renderTranscript();
  renderLinePane(true);
  focusLinePane();
  toast('Line updated.');
}

export function deleteSelectedLine() {
  var line = selectedLine();
  if (!line) return;
  if (line.dir !== 'rx' && line.dir !== 'nt') {
    toast('Only RX and note lines can be deleted.');
    return;
  }
  dispatch(deleteLineAction, line.id);
}

export function convertSelectedToTx() {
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
  if (!keyerConnected()) {
    toast(keyer.state === 'opening'
      ? 'The Keyer is still connecting.'
      : 'Keyer is disconnected — choose a port in Settings.');
    return;
  }
  if (!sendText(value, line.src || 'typed')) return;

  /* The RX line is replaced by the TX line the Keyer is now sending. */
  removeLine(line.id);
  if (ui.openQso && ui.openQso.openerId === line.id) clearOpenQso();
  closeReview();
  save();
  renderOperate();
  focusInput();
  toast('Converted to TX — sending.');
}

/* Add a note line right after the selected one; it joins that line's QSO. */
export function insertNoteAfterSelected() {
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
  insertLine(at + 1, note);
  setFollow(false);
  save();
  selectLine(note.id);
  focusLinePane();
}

export function addSelectedToPreviousQso() {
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
  updateLine(line.id, { qsoId: qso.id });
  save();
  renderTranscript();
  renderLinePane(true);
  scrollSelectedIntoView();
  toast('Added to QSO ' + (qso.call || '') + '.');
}

export function removeSelectedFromQso() {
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
  updateLine(line.id, { qsoId: null });
  save();
  renderTranscript();
  renderLinePane(true);
  toast('Removed from the QSO.');
}

export function convertSelectedToQsoStart() {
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
  openQsoFor(line.id, call);
  selectForReview(null);
  setPaneLine(null);
  setFollow(true);
  save();
  renderOperate();
  focusInput();
  toast('QSO ' + call + ' started — Ctrl+Enter logs it.');
}
