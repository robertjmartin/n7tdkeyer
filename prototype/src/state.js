/* N7TD Logger — the working copy and the repository handle.
 *
 * The store (app/store.js) owns the state; this module re-exports the live
 * slices and keeps the persistence and theme helpers that are not transitions.
 * Record shapes and normalizers live in domain/model.js; queries live in
 * app/selectors.js. */

import { LoggerRepository } from './repository.js';
import { clone } from './domain/format.js';
import { COLOR_KEYS, COLOR_VARS, DEFAULT_SETTINGS, safeColor } from './domain/model.js';
import { db, status, ui } from './app/store.js';
import { loadLog } from './app/actions/log.js';
import { setBooted as setBootedStatus, setPersistenceReady as setPersistenceReadyStatus, setStoragePersisted as setStoragePersistedStatus } from './app/actions/status.js';
import { setToastTimer } from './app/actions/ui.js';
import { $ } from './ui/dom.js';

export { db, ui, status };

export const LEGACY_KEY = 'n7td-logger-prototype-v1';
export const SCREENS = ['operate', 'sessions', 'log', 'practice', 'settings', 'diagnostics'];
export const MACRO_LABELS = ['CQ', '599 BK', 'TU QRZ', '73', 'QRL?', 'AGN?', 'QRS', 'QSY'];

export const repo = new LoggerRepository();
let storageErrorShown = false;

/* Boot transitions go through their actions; the names stay for callers. */
export function setDb(next) { loadLog(next); }
export function setBooted(value) { setBootedStatus(value); }
export function setPersistenceReady(value) { setPersistenceReadyStatus(value); }
export function setStoragePersisted(value) { setStoragePersistedStatus(value); }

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
  if (!status.booted || !status.persistenceReady) return;
  /* The repository hashes and writes this later, in an async flush, so it must
   * not be handed the live working copy: a mutation between this call and the
   * write would change what gets persisted. */
  repo.save(clone(db)).catch(function () { /* reported through repo.onError */ });
}

/* Best effort on the way out: an action queues a write, and a reload or a
 * closed tab must not outrun it. IndexedDB cannot be written synchronously, so
 * this only asks the repository to drain what is already queued. */
window.addEventListener('pagehide', function () {
  if (status.persistenceReady) repo.flush();
});

export function toast(message) {
  var el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(ui.toastTimer);
  var timer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  setToastTimer(timer);
}
