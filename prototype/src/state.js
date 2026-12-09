/* N7TD Logger — defaults and local state.
 * Settings, the in-memory working copy, the repository handle and session
 * lookup. The working copy is a live binding: modules import `db` and read
 * whatever it currently is, and only this module may replace it. */

import { LoggerRepository } from './repository.js';
import { clone, fmtStarted } from './domain/format.js';
import { $ } from './ui/dom.js';

export const LEGACY_KEY = 'n7td-logger-prototype-v1';
export const SCREENS = ['operate', 'sessions', 'log', 'settings', 'diagnostics'];
export const MACRO_LABELS = ['CQ', '599 BK', 'TU QRZ', '73', 'QRL?', 'AGN?', 'QRS', 'QSY'];
export const DEFAULT_MACROS = {
  POTA: [
    'CQ POTA CQ POTA DE <mycall> <mycall> K',
    '<call> 599 599 BK',
    'TU 73 DE <mycall> QRZ',
    'TU 73',
    'QRL? QSY?',
    'AGN? AGN?',
    'QRS PSE',
    'PSE QSY <freq>'
  ],
  SOTA: [
    'CQ SOTA CQ SOTA DE <mycall> <mycall> K',
    '<call> 599 <ref> BK',
    'TU 73 DE <mycall> QRZ',
    'TU 73',
    'QRL? QSY?',
    'AGN? AGN?',
    'QRS PSE',
    'PSE QSY <freq>'
  ]
};
export const DEFAULT_SETTINGS = {
  myCall: 'N7TD',
  band: '20m',
  freqKhz: 14063,
  wpm: 25,
  farnsworth: 0,
  iambic: 'B',
  pitch: 700,
  volume: 3,
  sidetone: true,
  keyerPort: 'usbserial-1420',
  recordAudio: true,
  audioInput: '',
  linePadding: 0.5,
  qsoBg: '#f2ecdc',
  txColor: '#1b4e97',
  rxColor: '#125837',
  ntColor: '#7b7361',
  macros: DEFAULT_MACROS
};

export const COLOR_KEYS = ['qsoBg', 'txColor', 'rxColor', 'ntColor'];
export const COLOR_VARS = { qsoBg: '--qso-bg', txColor: '--tx-text', rxColor: '--rx-text', ntColor: '--nt-text' };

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

export function safeColor(value, fallback) {
  return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : fallback;
}

export function applyTheme() {
  var root = document.documentElement.style;
  COLOR_KEYS.forEach(function (key) {
    root.setProperty(COLOR_VARS[key], safeColor(db.settings && db.settings[key], DEFAULT_SETTINGS[key]));
  });
}

export function freshDb() {
  return {
    version: 1,
    sessions: [],
    qsos: [],
    lines: [],
    settings: clone(DEFAULT_SETTINGS),
    activeSessionId: null,
    exports: {},
    diag: []
  };
}

export function normalizeDb(raw) {
  var db = freshDb();
  if (!raw || typeof raw !== 'object') return db;
  if (Array.isArray(raw.sessions)) db.sessions = raw.sessions;
  if (Array.isArray(raw.qsos)) db.qsos = raw.qsos;
  if (Array.isArray(raw.lines)) {
    db.lines = raw.lines.filter(function (l) {
      return l && typeof l === 'object' &&
        (l.dir === 'tx' || l.dir === 'rx' || l.dir === 'nt' || l.dir === 'notice');
    }).map(function (l) {
      /* Older lines carry one timestamp, `ts`; it becomes the start and end. */
      if (l.startedAt === undefined) l.startedAt = l.ts || null;
      if (l.endedAt === undefined) l.endedAt = l.ts || null;
      delete l.ts;
      return l;
    });
  }
  if (raw.settings && typeof raw.settings === 'object') {
    db.settings = Object.assign(clone(DEFAULT_SETTINGS), raw.settings);
    /* Sync is gone from the app, so its settings go with it. */
    delete db.settings.server;
    delete db.settings.syncText;
    delete db.settings.syncCell;
    db.settings.recordAudio = db.settings.recordAudio !== false;
    db.settings.audioInput = typeof db.settings.audioInput === 'string' ? db.settings.audioInput : '';
    var padding = Number(db.settings.linePadding);
    db.settings.linePadding = isNaN(padding) ? 0.5 : Math.max(0, Math.min(2, padding));
    db.settings.macros = Object.assign(clone(DEFAULT_MACROS), raw.settings.macros || {});
    COLOR_KEYS.forEach(function (key) {
      db.settings[key] = safeColor(db.settings[key], DEFAULT_SETTINGS[key]);
    });
    db.settings.farnsworth = Math.max(0, Math.min(255, Math.round(Number(db.settings.farnsworth) || 0)));
    ['POTA', 'SOTA'].forEach(function (activity) {
      var list = Array.isArray(db.settings.macros[activity]) ? db.settings.macros[activity] : clone(DEFAULT_MACROS[activity]);
      while (list.length < 8) list.push('');
      db.settings.macros[activity] = list.slice(0, 8);
    });
  }
  db.activeSessionId = raw.activeSessionId || null;
  db.exports = raw.exports && typeof raw.exports === 'object' ? raw.exports : {};
  db.diag = Array.isArray(raw.diag) ? raw.diag.slice(-400) : [];
  return db;
}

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

export function activeSession() {
  if (!db.activeSessionId) return null;
  for (var i = 0; i < db.sessions.length; i++) {
    var s = db.sessions[i];
    if (s.id === db.activeSessionId && !s.deletedAt) return s;
  }
  return null;
}

export function sessionById(id) {
  for (var i = 0; i < db.sessions.length; i++) {
    if (db.sessions[i].id === id && !db.sessions[i].deletedAt) return db.sessions[i];
  }
  return null;
}

/* A correction is a new record that revises an older one, and the newest
 * record in the chain is what a reader sees. Resolving happens at read time,
 * so no committed line is ever rewritten. */
export function resolveLines(lines) {
  var byId = {};
  lines.forEach(function (line) { byId[line.id] = line; });
  var latest = {};
  lines.forEach(function (line) {
    if (!line.revises) latest[line.id] = line;
  });
  lines.forEach(function (line) {
    if (!line.revises) return;
    var root = line.revises;
    for (var guard = 0; guard < 64 && byId[root] && byId[root].revises; guard++) {
      root = byId[root].revises;
    }
    var current = latest[root];
    if (!current || lineStamp(line) > lineStamp(current)) latest[root] = line;
  });
  var out = [];
  lines.forEach(function (line) {
    if (line.revises) return;
    out.push(latest[line.id] || line);
  });
  return out;
}

export function lineStamp(line) {
  return String(line.createdAt || line.startedAt || '') + '|' + String(line.id || '');
}

export function sessionLines(id) {
  return resolveLines(db.lines.filter(function (l) { return l.sessionId === id; }));
}

export function sessionQsos(id) {
  return db.qsos.filter(function (q) { return q.sessionId === id && !q.deletedAt; });
}

export function sessionTitle(session) {
  if (session.myRefs && session.myRefs.length) {
    return session.myRefs.map(function (r) { return r.ref; }).join(' · ');
  }
  return 'Chase session';
}

export function exportLabel(id) {
  var at = db.exports[id];
  return at ? 'Exported ' + fmtStarted(at) : 'No export yet';
}
