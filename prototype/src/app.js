import { activeSession } from './app/selectors.js';
import { setActiveSessionId } from './app/actions/log.js';
import { setScreen } from './app/actions/ui.js';
import { clone } from './domain/format.js';
import { normalizeDb } from './domain/model.js';
/* N7TD Logger — entry orchestration.
 * Screen navigation and boot. The only module that replaces the working copy,
 * and it does so through state.js's setters. */

import { audioHydrate, audioRefreshDevices, audioSweep, renderAudioSettings } from './audio.js';
import { renderDiagnostics } from './diagnostics.js';
import { bindGlobalEvents } from './ui/shell/bind.js';
import { renderLog } from './log.js';
import { focusInput, renderOperate } from './operate.js';
import { renderSessions } from './sessions.js';
import { buildMacroEditors, renderSettings } from './settings.js';
import { SCREENS, applyTheme, clearLegacyDb, db, readLegacyDb, repo, setBooted, setDb, setPersistenceReady, setStoragePersisted, toast, ui } from './state.js';
import { $, $$ } from './ui/dom.js';

export function go(screen) {
  if (SCREENS.indexOf(screen) === -1) return;
  setScreen(screen);
  $$('.screen').forEach(function (el) {
    el.classList.toggle('is-on', el.dataset.screen === screen);
  });
  $$('.tab').forEach(function (el) {
    el.classList.toggle('is-on', el.dataset.screen === screen);
  });

  if (screen === 'operate') renderOperate();
  else if (screen === 'sessions') renderSessions();
  else if (screen === 'log') renderLog();
  else if (screen === 'settings') renderSettings();
  else if (screen === 'diagnostics') renderDiagnostics();

  if (screen === 'operate') setTimeout(focusInput, 0);
}

/* logger.md requires the log to be kept as persistent storage where the
 * browser allows it. Ask once per boot and report the answer in Diagnostics;
 * a refusal is not an error, the log still works. */
export function requestPersistentStorage() {
  if (!navigator.storage || !navigator.storage.persist) return;
  navigator.storage.persisted()
    .then(function (already) { return already || navigator.storage.persist(); })
    .then(function (granted) {
      setStoragePersisted(!!granted);
      if (ui.screen === 'diagnostics') renderDiagnostics();
    })
    .catch(function () { /* the log still works without it */ });
}

export function finishBoot() {
  applyTheme();
  if (!activeSession()) setActiveSessionId(null);
  setScreen(activeSession() ? 'operate' : 'sessions');
  setBooted(true);
  buildMacroEditors();
  bindGlobalEvents();
  go(ui.screen);
  renderSettings();
  renderDiagnostics();
  audioRefreshDevices().then(function () {
    if (ui.screen === 'settings') renderAudioSettings();
  });
  audioSweep().then(function () { return audioHydrate(); });
  requestPersistentStorage();
  var status = $('#bootStatus');
  if (status) status.remove();
  document.documentElement.dataset.loggerReady = '1';
}

export function boot() {
  var legacy = readLegacyDb();

  return repo.open()
    .then(function () { return repo.load(); })
    .then(function (loaded) {
      var snapshot = loaded ? loaded.snapshot : null;
      setPersistenceReady(true);
      var hasLog = !!(snapshot && (
        (snapshot.sessions && snapshot.sessions.length) ||
        (snapshot.qsos && snapshot.qsos.length) ||
        (snapshot.lines && snapshot.lines.length)
      ));

      if (snapshot && (!legacy || hasLog)) {
        setDb(normalizeDb(snapshot));
        clearLegacyDb();
        /* A migrated log is written back so the store carries the version. */
        if (loaded.applied.length) return repo.save(clone(db));
      } else if (legacy) {
        setDb(normalizeDb(legacy));
        return repo.save(db).then(clearLegacyDb);
      } else {
        setDb(normalizeDb(snapshot));
      }
    })
    .catch(function (err) {
      console.error(err);
      if (legacy) setDb(normalizeDb(legacy));
      setPersistenceReady(false);
      toast('Local database unavailable — this session works, but it will not persist.');
    })
    .then(finishBoot);
}

boot();
