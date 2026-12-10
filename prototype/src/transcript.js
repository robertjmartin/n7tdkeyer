import { activeSession, findLineById, isOpener, openQso, sessionLines } from './app/selectors.js';
import { repaint } from './app/actions/ui.js';
import { audioRxSpan, lineHasAudio } from './audio.js';
import { txInkHtml } from './ui/components/tx-ink.js';
import { copyInkHtml, missedInkHtml } from './ui/components/copy-ink.js';
import { copyCheckFor } from './app/practice-checks.js';
import { resetPill } from './operate.js';
import { commitLine as commitLineAction } from './app/actions/line.js';
import { addLine } from './app/actions/log.js';
import { dispatch } from './app/store.js';
import { db, save, ui } from './state.js';
import { esc, fmtTime, nowIso, uid } from './domain/format.js';
import { $ } from './ui/dom.js';

/* N7TD Logger — prototype transcript.
 * Append a line, render the capped window, follow lateness.
 * ES module: imports what it uses. */

/* The list is not a live region: a re-render would re-announce the whole
 * window. One hidden status line speaks only the line that just arrived. */
export var announcedSessionId = null;
export var announcedLineId = null;

/* The app speaking for itself, never traffic: no source tag, no audio span,
 * never parsed, never in a QSO, never uppercased. */
export function noticeLine(text) {
  var session = activeSession();
  if (!session || !String(text || '').trim()) return null;
  var now = nowIso();
  var line = {
    id: uid(),
    sessionId: session.id,
    qsoId: null,
    startedAt: now,
    endedAt: now,
    dir: 'notice',
    text: String(text).trim(),
    band: db.settings.band,
    freqKhz: db.settings.freqKhz
  };
  addLine(line);
  save();
  if (ui.screen === 'operate') repaint('transcript');
  return line;
}

/* The record the correction chain ends at, for showing what was first heard. */
export function correctionRoot(line) {
  var root = line;
  for (var guard = 0; guard < 64 && root && root.revises; guard++) {
    root = findLineById(root.revises);
  }
  return root && root !== line ? root : null;
}

export function commitLine(dir, text, src) {
  var session = activeSession();
  if (!session) return null;
  var value = String(text == null ? '' : text).trim();
  if (!value) return null;
  if (dir === 'rx' || dir === 'nt' || src === 'typed') value = value.toUpperCase();
  var endedAt = nowIso();
  var line = {
    id: uid(),
    sessionId: session.id,
    qsoId: null,
    startedAt: dir === 'tx' ? endedAt : (ui.rxStartedAt || endedAt),
    endedAt: endedAt,
    dir: dir,
    src: src || 'typed',
    text: value,
    band: db.settings.band,
    freqKhz: db.settings.freqKhz
  };
  if (dir === 'rx') {
    var span = audioRxSpan();
    if (span) line.audio = span;
  }
  dispatch(commitLineAction, line);
  var input = $('#input');
  if (input) input.value = '';
  resetPill();
  return line;
}

export function renderTranscript() {
  var session = activeSession();
  var list = $('#transcript');
  if (!session || !list) return;
  var all = sessionLines(session.id);
  var visible = all.slice(-400);
  var offset = all.length - visible.length;
  var open = openQso();
  var openOpenerIndex = -1;
  if (open) {
    for (var oi = 0; oi < all.length; oi++) {
      if (all[oi].id === open.openerId) { openOpenerIndex = oi; break; }
    }
  }
  var groups = visible.map(function (line, i) {
    if (line.qsoId) return 'qso:' + line.qsoId;
    if (open && openOpenerIndex >= 0 && offset + i >= openOpenerIndex) {
      return 'open:' + open.openerId;
    }
    return null;
  });
  var frag = document.createDocumentFragment();

  if (all.length > visible.length) {
    var truncated = document.createElement('li');
    truncated.className = 'transcript-empty';
    truncated.textContent = '… earlier lines are in this session but outside the render window.';
    frag.appendChild(truncated);
  }

  if (!visible.length) {
    var empty = document.createElement('li');
    empty.className = 'transcript-empty';
    empty.textContent = 'No traffic yet. Type a call and report, then Ctrl+Enter opens a QSO.';
    frag.appendChild(empty);
  }

  visible.forEach(function (line, i) {
    var li = document.createElement('li');
    var opener = isOpener(line);
    var group = groups[i];
    li.className = 'line dir-' + line.dir;
    li.dataset.lineId = line.id;
    if (opener) li.classList.add('is-opener');
    if (line.dir === 'notice') li.classList.add('is-notice');
    if (line.missed) li.classList.add('is-missed');
    if (line.revises) li.classList.add('is-corrected');
    if (lineHasAudio(line)) li.classList.add('has-audio');
    if (line.id === ui.cursorLineId) li.classList.add('is-cursor');
    if (line.id === ui.selectedLineId) li.classList.add('is-selected');
    if (group) {
      li.classList.add('in-qso');
      if (i === 0 || groups[i - 1] !== group) li.classList.add('qso-start');
      if (i === visible.length - 1 || groups[i + 1] !== group) li.classList.add('qso-end');
    }

    var gutter = document.createElement('span');
    gutter.className = 'gutter';
    gutter.textContent = opener ? 'QSO' : (line.dir === 'notice' ? '' : line.dir.toUpperCase());
    li.appendChild(gutter);

    var ts = document.createElement('span');
    ts.className = 'ts';
    ts.textContent = fmtTime(line.startedAt);
    li.appendChild(ts);

    var text = document.createElement('span');
    text.className = 'text';
    var check = line.dir === 'rx' ? copyCheckFor(line.id) : null;
    var html = null;
    if (line.dir === 'tx' && line.queued) html = txInkHtml(line);
    else if (line.missed) html = missedInkHtml(line.text);
    else if (check) html = copyInkHtml(line.text, check);
    if (html == null) text.textContent = line.text;
    else text.innerHTML = html;
    if (line.revises && correctionRoot(line)) {
      var was = correctionRoot(line);
      text.innerHTML = (html == null ? esc(line.text) : html) +
        ' <button type="button" class="corrected" data-was="' + esc(line.id) + '" title="Show what was first heard">corrected</button>' +
        '<span class="was" hidden>was: ' + esc(was.text) + '</span>';
    }
    li.appendChild(text);
    frag.appendChild(li);
  });

  var wasAtBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 28;
  var previousTop = list.scrollTop;
  list.innerHTML = '';
  list.appendChild(frag);

  if (ui.follow || wasAtBottom) {
    list.scrollTop = list.scrollHeight;
    $('#jumpLatest').hidden = true;
  } else {
    list.scrollTop = previousTop;
    $('#jumpLatest').hidden = false;
  }

  announceNewest(session.id, visible);
}

/* A selection move changes two rows, not the window: repaint the classes in
 * place so review-mode arrows never rebuild the list. */
export function renderTranscriptSelection() {
  var list = $('#transcript');
  if (!list) return;
  Array.prototype.forEach.call(list.querySelectorAll('.line'), function (li) {
    li.classList.toggle('is-selected', li.dataset.lineId === ui.selectedLineId);
    li.classList.toggle('is-cursor', li.dataset.lineId === ui.cursorLineId);
  });
}

/* Entering a session is not news, so the region is primed silently; after
 * that only a line that was not there before is spoken. */
export function announceNewest(sessionId, visible) {
  var newest = visible.length ? visible[visible.length - 1] : null;
  if (announcedSessionId !== sessionId) {
    announcedSessionId = sessionId;
    announcedLineId = newest ? newest.id : null;
    return;
  }
  if (!newest || newest.id === announcedLineId) return;
  announcedLineId = newest.id;
  var live = $('#liveRegion');
  if (!live) return;
  live.textContent = newest.dir === 'notice'
    ? newest.text
    : newest.dir.toUpperCase() + ' ' + newest.text;
}

export function pinTranscriptToLatest() {
  var list = $('#transcript');
  if (!list || !ui.follow) return;
  list.scrollTop = list.scrollHeight;
  var jump = $('#jumpLatest');
  if (jump) jump.hidden = true;
}