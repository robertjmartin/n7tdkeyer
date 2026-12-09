/* N7TD Logger — the working copy and the repository handle.
 *
 * `db` is a live binding: modules import it and read whatever it currently is,
 * and only this module replaces it (through `setDb`, called by app.js at boot).
 * Record shapes and normalizers live in domain/model.js; queries live in
 * app/selectors.js. */

import { LoggerRepository } from './repository.js';
import { clone } from './domain/format.js';
import { COLOR_KEYS, COLOR_VARS, DEFAULT_SETTINGS, freshDb, safeColor } from './domain/model.js';
import { $ } from './ui/dom.js';

export const LEGACY_KEY = 'n7td-logger-prototype-v1';
export const SCREENS = ['operate', 'sessions', 'log', 'settings', 'diagnostics'];
export const MACRO_LABELS = ['CQ', '599 BK', 'TU QRZ', '73', 'QRL?', 'AGN?', 'QRS', 'QSY'];

export const repo = new LoggerRepository();
export let persistenceReady = false;
export let booted = false;
export let storagePersisted = null;
let storageErrorShown = false;
export let db = freshDb();
export const ui = {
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

/* Only this module replaces the working copy; everyone else mutates it. */
export function setDb(next) { db = next; }
export function setBooted(value) { booted = value; }
export function setPersistenceReady(value) { persistenceReady = value; }
export function setStoragePersisted(value) { storagePersisted = value; }

repo.onError = function (err) {
  if (storageErrorShown) return;
  storageErrorShown = true;
  console.error(err);
  toast('Could not save to IndexedDB — the log is in memory for this session.');
};

export function applyTheme() {
  var root = document.documentElement.style;
  COLOR_KEYS.forEach(function (key) {
    root.setProperty(COLOR_VARS[key], safeColor(db.settings && db.settings[key], DEFAULT_SETTINGS[key]));
  });
}

/* The pre-IndexedDB log is imported once and then removed. Remove this path
 * after 2027-06-09, when no browser should still hold one (W6.5). */
export function readLegacyDb() {
  try {
    var raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (err) {
    return null;
  }
}

export function clearLegacyDb() {
  try { localStorage.removeItem(LEGACY_KEY); } catch (err) { /* ignore */ }
}

export function save() {
  if (!booted || !persistenceReady) return;
  /* The repository hashes and writes this later, in an async flush, so it must
   * not be handed the live working copy: a mutation between this call and the
   * write would change what gets persisted. */
  repo.save(clone(db)).catch(function () { /* reported through repo.onError */ });
}

/* Best effort on the way out: an action queues a write, and a reload or a
 * closed tab must not outrun it. IndexedDB cannot be written synchronously, so
 * this only asks the repository to drain what is already queued. */
window.addEventListener('pagehide', function () {
  if (persistenceReady) repo.flush();
});

export function toast(message) {
  var el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(ui.toastTimer);
  ui.toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
}
