/* N7TD Logger — prototype entry point.
 * Screen navigation and boot. Loaded last; the other files share
 * the globals declared here and in the screen modules. */

'use strict';

function go(screen) {
  if (SCREENS.indexOf(screen) === -1) return;
  ui.screen = screen;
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
var storagePersisted = null;

function requestPersistentStorage() {
  if (!navigator.storage || !navigator.storage.persist) return;
  navigator.storage.persisted()
    .then(function (already) { return already || navigator.storage.persist(); })
    .then(function (granted) {
      storagePersisted = !!granted;
      if (ui.screen === 'diagnostics') renderDiagnostics();
    })
    .catch(function () { /* the log still works without it */ });
}

function finishBoot() {
  applyTheme();
  if (!activeSession()) db.activeSessionId = null;
  ui.screen = activeSession() ? 'operate' : 'sessions';
  booted = true;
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

function boot() {
  var legacy = readLegacyDb();

  return repo.open()
    .then(function () { return repo.load(); })
    .then(function (snapshot) {
      persistenceReady = true;
      var hasLog = !!(snapshot && (
        (snapshot.sessions && snapshot.sessions.length) ||
        (snapshot.qsos && snapshot.qsos.length) ||
        (snapshot.lines && snapshot.lines.length)
      ));

      if (snapshot && (!legacy || hasLog)) {
        db = normalizeDb(snapshot);
        clearLegacyDb();
      } else if (legacy) {
        db = normalizeDb(legacy);
        return repo.save(db).then(clearLegacyDb);
      } else {
        db = normalizeDb(snapshot);
      }
    })
    .catch(function (err) {
      console.error(err);
      if (legacy) db = normalizeDb(legacy);
      persistenceReady = false;
      toast('Local database unavailable — this session works, but it will not persist.');
    })
    .then(finishBoot);
}

boot();
