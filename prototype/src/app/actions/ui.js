/* N7TD Logger — view-state actions.
 *
 * Every write to `state.ui` lives here. A patch replaces the slice, so the
 * store can freeze it after the transition and a direct write throws.
 */

import { dispatch } from '../store.js';

function patch(fields) {
  dispatch(function (state) {
    state.ui = Object.assign({}, state.ui, fields);
  });
}

export function setScreen(screen) { patch({ screen: screen }); }

export function setOpenQso(openQso) { patch({ openQso: openQso }); }
export function openQsoFor(openerId, call) { patch({ openQso: { openerId: openerId, call: call } }); }
export function setOpenQsoCall(call) {
  dispatch(function (state) {
    if (!state.ui.openQso) return;
    state.ui = Object.assign({}, state.ui, {
      openQso: { openerId: state.ui.openQso.openerId, call: call }
    });
  });
}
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
