/* N7TD Logger — the store.
 *
 * One owner for the working copy and the view state. Modules read `db`, `ui`
 * and `status` through state.js (live bindings) or getState(); they write only
 * through app/actions/*. A transition runs one action, then hands listeners the
 * state it settled on.
 *
 * The `ui` and `status` slices are frozen after every transition, so a write
 * that bypasses an action throws instead of quietly working. The log is not
 * frozen: it holds the whole transcript, and line ink is updated in place while
 * a send keys. Its writes are kept inside actions by the lint rule in
 * eslint.config.mjs.
 */

import { freshDb } from '../domain/model.js';

const INITIAL_UI = {
  screen: 'sessions',
  openQso: null,
  sending: null,
  follow: true,
  selectedLineId: null,
  paneLineId: null,
  rxStartedAt: null,
  rxAudioFrom: null,
  cursorLineId: null,
  correctingId: null,
  paneStarted: null,
  editQsoId: null,
  deleteArm: null,
  exportAnyway: false,
  toastTimer: null
};

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  Object.keys(value).forEach(function (key) { deepFreeze(value[key]); });
  return value;
}

const state = {
  log: freshDb(),
  ui: deepFreeze(Object.assign({}, INITIAL_UI)),
  keyer: null,
  audio: null,
  status: deepFreeze({ booted: false, persistenceReady: false, storagePersisted: null })
};

/* Live bindings: state.js re-exports these, so every reader sees the current
 * slice after a transition replaces one. */
export let db = state.log;
export let ui = state.ui;
export let status = state.status;

let listeners = [];
let running = false;
let revision = 0;

export function getState() { return state; }

/* Every transition bumps the revision. Selectors key their index on it, so a
 * read after a write sees the new log without any caller invalidating a cache. */
export function getRevision() { return revision; }

/* Slices owned outside app/ (the Keyer link and the audio facade own their
 * state) register themselves here so getState() is the whole picture. */
export function registerSlice(name, value) { state[name] = value; }

export function dispatch(action, payload) {
  if (running) throw new Error('A store action may not dispatch another action.');
  var effects = [];
  running = true;
  try {
    effects = action(state, payload) || [];
  } finally {
    running = false;
  }
  revision += 1;
  state.ui = deepFreeze(state.ui);
  state.status = deepFreeze(state.status);
  db = state.log;
  ui = state.ui;
  status = state.status;
  listeners.slice().forEach(function (listener) { listener(state, effects); });
  return effects;
}

export function subscribe(listener) {
  listeners.push(listener);
  return function unsubscribe() {
    listeners = listeners.filter(function (item) { return item !== listener; });
  };
}
