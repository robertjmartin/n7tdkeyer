import { activeSession, findLineById } from '../../../app/selectors.js';
import { audioCorrect, audioMarkRxStart, audioPause, audioPlayLine, audioReplaySelected, audioReviewMove, audioReviewToggle, audioSetCursor, audioStart, audioState, audioStop, lineHasAudio, toggleAudio } from '../../../audio.js';
import { act, commitRx, sendMacro, sendNote, sendTyped, stopSend, toggleKeyer } from '../../../composer.js';
import { keyerMuteTyping } from '../../../app/keyer-link.js';
import { addSelectedToPreviousQso, clearLineSelection, convertSelectedToQsoStart, convertSelectedToTx, deleteSelectedLine, insertNoteAfterSelected, removeSelectedFromQso, saveLineEdit, selectLine, selectedLine, stepSelection } from '../../../linepane.js';
import { resetPill, updatePill } from '../../../operate.js';
import { nowIso } from '../../../domain/format.js';
import { clearRxStarted, focusOn, setFollow, setPaneStarted, setRxStarted } from '../../../app/actions/ui.js';
import { ui } from '../../../state.js';
import { $ } from '../../dom.js';

/* N7TD Logger — Operate screen bindings.
 * The composer, macros, station strip, playback bar, transcript and line pane.
 * Only this screen's controls are bound here; the shared key map is in
 * ui/shell/keyboard.js. */

export function bindOperate() {
  $('#input').addEventListener('input', function (ev) {
    var input = ev.target;
    var start = input.selectionStart;
    var end = input.selectionEnd;
    var upper = input.value.toUpperCase();
    if (upper !== input.value) {
      input.value = upper;
      try { input.setSelectionRange(start, end); } catch (err) { /* ignore */ }
    }
    /* RX/NT start time: the first keystroke of the line being typed, on the
     * audio clock as well as the wall clock. */
    if (input.value.trim()) {
      if (!ui.rxStartedAt) {
        setRxStarted(nowIso());
        audioMarkRxStart();
      }
    } else {
      clearRxStarted();
    }
    keyerMuteTyping();
  });

  $('#input').addEventListener('keydown', function (ev) {
    if (ui.screen !== 'operate') return;
    var key = ev.key;
    var modifier = ev.ctrlKey || ev.metaKey;

    if (key === 'Tab') {
      ev.preventDefault();
      return;
    }
    if (key === 'Enter') {
      ev.preventDefault();
      if (modifier && ev.shiftKey) sendNote();
      else if (ev.shiftKey && !modifier) sendTyped();
      else if (modifier) act();
      else commitRx();
      return;
    }
    if (key === 'Escape') {
      ev.preventDefault();
      if (!stopSend()) {
        if (audioState.playing) audioStop();
        else $('#input').value = '';
      }
      clearRxStarted();
      resetPill();
      keyerMuteTyping();
      return;
    }
    if (modifier && key === ' ') {
      ev.preventDefault();
      if (ev.shiftKey) audioCorrect();
      else audioReviewToggle();
      return;
    }
    if (modifier && /^[1-8]$/.test(key)) {
      ev.preventDefault();
      sendMacro(Number(key) - 1);
      return;
    }
    if (/^F[1-8]$/.test(key)) {
      ev.preventDefault();
      sendMacro(Number(key.slice(1)) - 1);
      return;
    }
    updatePill(ev);
  });

  $('#input').addEventListener('blur', resetPill);

  $('#composer').addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (ui.screen === 'operate') commitRx();
  });

  $('#macros').addEventListener('click', function (ev) {
    var button = ev.target.closest('[data-macro]');
    if (button) sendMacro(Number(button.dataset.macro));
  });

  $('#operateBody').addEventListener('click', function (ev) {
    if (ev.target.closest('.line, #linePane, button, a, input, select, textarea, form')) return;
    var selection = window.getSelection();
    if (selection && String(selection).length) return;
    focusOn('input');
  });

  $('#stationStrip').addEventListener('click', function (ev) {
    var button = ev.target.closest('[data-action]');
    if (!button) return;
    if (button.dataset.action === 'keyer') toggleKeyer();
    if (button.dataset.action === 'audio') toggleAudio();
  });

  $('#playbackBar').addEventListener('click', function (ev) {
    var button = ev.target.closest('[data-audio]');
    if (!button) return;
    var action = button.dataset.audio;
    if (action === 'play') {
      if (audioState.playing) audioStop();
      else audioReviewToggle();
    }
    if (action === 'record') {
      if (audioState.status === 'recording') audioPause();
      else audioStart();
    }
    if (action === 'prev') audioReviewMove(-1);
    if (action === 'next') audioReviewMove(1);
  });

  $('#transcript').addEventListener('click', function (ev) {
    var was = ev.target.closest('[data-was]');
    if (was) {
      ev.preventDefault();
      var note = was.parentNode ? was.parentNode.querySelector('.was') : null;
      if (note) note.hidden = !note.hidden;
      return;
    }
    var li = ev.target.closest('.line');
    if (!li || !li.dataset.lineId) return;
    if (li.classList.contains('is-notice')) return;
    selectLine(li.dataset.lineId);
    var line = findLineById(li.dataset.lineId);
    if (line && lineHasAudio(line)) {
      audioSetCursor(line.id);
      audioPlayLine(line);
    }
  });

  $('#linePane').addEventListener('click', function (ev) {
    var button = ev.target.closest('[data-action]');
    if (!button) return;
    var action = button.dataset.action;
    if (action === 'line-close') clearLineSelection();
    if (action === 'line-save') saveLineEdit();
    if (action === 'line-delete') deleteSelectedLine();
    if (action === 'line-to-tx') convertSelectedToTx();
    if (action === 'line-add-qso') addSelectedToPreviousQso();
    if (action === 'line-remove-qso') removeSelectedFromQso();
    if (action === 'line-make-opener') convertSelectedToQsoStart();
    if (action === 'line-note-after') insertNoteAfterSelected();
    if (action === 'line-replay') audioReplaySelected();
  });

  $('#linePane').addEventListener('input', function (ev) {
    var input = ev.target;
    if (input.id !== 'lineText') return;
    var start = input.selectionStart;
    var end = input.selectionEnd;
    var upper = input.value.toUpperCase();
    /* Transcript lines are one line each — paste with breaks collapses. */
    var clean = upper.replace(/[\r\n]+/g, ' ');
    if (clean !== input.value) {
      input.value = clean;
      try {
        if (clean === upper) input.setSelectionRange(start, end);
        else input.setSelectionRange(clean.length, clean.length);
      } catch (err) { /* ignore */ }
    }
    /* A note written in the pane starts at its first keystroke. */
    var paneLine = selectedLine();
    if (paneLine && !paneLine.startedAt && input.value.trim() &&
        !(ui.paneStarted && ui.paneStarted.id === paneLine.id)) {
      setPaneStarted({ id: paneLine.id, at: nowIso() });
    }
    keyerMuteTyping();
  });

  $('#linePane').addEventListener('keydown', function (ev) {
    if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
      ev.preventDefault();
      saveLineEdit(true);
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key === ' ') {
      ev.preventDefault();
      audioReplaySelected();
      return;
    }
    if (ev.target.id !== 'lineText') return;
    /* Enter saves; Shift+Enter is not a break — nothing here is multi-line. */
    if (ev.key === 'Enter') {
      ev.preventDefault();
      saveLineEdit();
      return;
    }
    if ((ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') ||
        ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;

    var input = ev.target;
    var line = selectedLine();
    /* Unsaved text: the arrows belong to the caret, not to navigation. */
    if (line && input.value.trim().toUpperCase() !== String(line.text || '').toUpperCase()) return;
    if (input.selectionStart !== input.selectionEnd) return;
    /* One line of text: the arrows always step through the log, like a list.
     * Multi-line notes keep the arrows for the caret until its edge. */
    var singleLine = input.value.indexOf('\n') === -1;
    var atEdge = ev.key === 'ArrowUp'
      ? input.selectionStart === 0
      : input.selectionStart === input.value.length;
    if (!singleLine && !atEdge) return;
    ev.preventDefault();
    stepSelection(ev.key === 'ArrowUp' ? -1 : 1);
  });

  $('#transcript').addEventListener('scroll', function () {
    var list = $('#transcript');
    var nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 28;
    setFollow(nearBottom);
    $('#jumpLatest').hidden = nearBottom;
  });

  $('#jumpLatest').addEventListener('click', function () {
    setFollow(true);
    var list = $('#transcript');
    list.scrollTop = list.scrollHeight;
    $('#jumpLatest').hidden = true;
    focusOn('input');
  });
}
