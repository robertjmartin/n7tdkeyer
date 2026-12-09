/* N7TD Logger — view-state actions.
 *
 * Every write to `state.ui` lives here. A patch replaces the slice, so the
 * store can freeze it after the transition and a direct write throws.
 */

import { focus, persist, render } from '../effects.js';
import { dispatch } from '../store.js';

function patch(fields) {
  dispatch(function (state) {
    state.ui = Object.assign({}, state.ui, fields);
  });
}

export function setScreen(screen) { patch({ screen: screen }); }

export function setOpenQso(openQso) { patch({ openQso: openQso }); }
/* The open QSO is identified by its opener only; the call is derived by
 * app/selectors.js from that line (F6). */
export function openQsoFor(openerId) { patch({ openQso: { openerId: openerId } }); }
export function clearOpenQso() { patch({ openQso: null }); }

export function setSending(sending) { patch({ sending: sending }); }

export function setEditQso(id) { patch({ editQsoId: id }); }
export function setExportAnyway(on) { patch({ exportAnyway: !!on }); }

export function setRxStarted(startedAt) { patch({ rxStartedAt: startedAt }); }
export function setRxAudioFrom(from) { patch({ rxAudioFrom: from }); }
export function clearRxStarted() { patch({ rxStartedAt: null, rxAudioFrom: null }); }

export function setFollow(on) { patch({ follow: !!on }); }

export function openReview(id) {
  patch({
    selectedLineId: id,
    paneLineId: null,
    paneStarted: null,
    correctingId: null
  });
}
export function selectForReview(id) { patch({ selectedLineId: id }); }
export function closeReview() {
  patch({
    selectedLineId: null,
    paneLineId: null,
    paneStarted: null,
    correctingId: null
  });
}
export function setPaneLine(id) { patch({ paneLineId: id }); }
export function setPaneStarted(started) { patch({ paneStarted: started }); }
export function setCorrecting(id) { patch({ correctingId: id }); }

export function setCursorLine(id) { patch({ cursorLineId: id }); }

export function setDeleteArm(arm) { patch({ deleteArm: arm }); }
export function setToastTimer(timer) { patch({ toastTimer: timer }); }

/* ---------------------------------------------------------------- */
/* Repaint, focus and persistence, for code that is not an action.
 * It still goes through a transition, so the shell is the only executor.
 * ---------------------------------------------------------------- */

export function repaint() {
  var containers = Array.prototype.slice.call(arguments);
  dispatch(function () { return containers.map(function (name) { return render(name); }); });
}

export function focusOn(target) {
  dispatch(function () { return [focus(target)]; });
}

export function focusControl(selector) {
  dispatch(function () { return [{ type: 'restore', selector: selector }]; });
}

export function persistNow() {
  dispatch(function () { return [persist()]; });
}
