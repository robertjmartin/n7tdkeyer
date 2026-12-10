/* N7TD Logger — record shapes, defaults and normalizers.
 * Domain layer: pure. A normalizer returns a new log and never mutates or
 * deletes from the object it was given. */

import { clone } from './format.js';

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
  macros: DEFAULT_MACROS,
  practice: {
    activity: 'POTA',
    myRef: 'K-1234',
    format: 'standard',
    pileup: 1,
    poolSize: 8,
    speedMin: 15,
    speedMax: 25,
    pitchMin: 500,
    pitchMax: 800,
    patienceSec: 20
  }
};

export const COLOR_KEYS = ['qsoBg', 'txColor', 'rxColor', 'ntColor'];
export const COLOR_VARS = { qsoBg: '--qso-bg', txColor: '--tx-text', rxColor: '--rx-text', ntColor: '--nt-text' };

export function safeColor(value, fallback) {
  return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : fallback;
}

function clampInt(value, min, max, fallback) {
  var number = Number(value);
  if (!isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
}

/* The practice run's controls are stored with the settings, so a run starts
 * with the ranges the operator last chose. */
export function normalizePractice(raw) {
  var p = raw && typeof raw === 'object' ? raw : {};
  var out = {
    activity: p.activity === 'SOTA' ? 'SOTA' : 'POTA',
    myRef: typeof p.myRef === 'string' && p.myRef.trim() ? p.myRef.trim().toUpperCase() : 'K-1234',
    format: ['minimal', 'standard', 'chatty'].indexOf(p.format) >= 0 ? p.format : 'standard',
    pileup: clampInt(p.pileup, 1, 6, 1),
    poolSize: clampInt(p.poolSize, 1, 24, 8),
    speedMin: clampInt(p.speedMin, 5, 40, 15),
    speedMax: clampInt(p.speedMax, 5, 40, 25),
    pitchMin: clampInt(p.pitchMin, 300, 1000, 500),
    pitchMax: clampInt(p.pitchMax, 300, 1000, 800),
    patienceSec: clampInt(p.patienceSec, 5, 120, 20)
  };
  if (out.speedMin > out.speedMax) {
    var speed = out.speedMin;
    out.speedMin = out.speedMax;
    out.speedMax = speed;
  }
  if (out.pitchMin > out.pitchMax) {
    var pitch = out.pitchMin;
    out.pitchMin = out.pitchMax;
    out.pitchMax = pitch;
  }
  return out;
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
  if (Array.isArray(raw.sessions)) {
    db.sessions = raw.sessions.map(function (session) {
      if (!session || !session.practice) return session;
      return Object.assign({}, session, { practice: true });
    });
  }
  if (Array.isArray(raw.qsos)) db.qsos = raw.qsos;
  if (Array.isArray(raw.lines)) {
    db.lines = raw.lines.filter(function (l) {
      return l && typeof l === 'object' &&
        (l.dir === 'tx' || l.dir === 'rx' || l.dir === 'nt' || l.dir === 'notice');
    }).map(function (l) {
      /* Older lines carry one timestamp, `ts`; it becomes the start and end.
       * The record is copied, never edited in place. */
      var line = Object.assign({}, l);
      if (line.startedAt === undefined) line.startedAt = line.ts || null;
      if (line.endedAt === undefined) line.endedAt = line.ts || null;
      delete line.ts;
      return line;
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
    db.settings.practice = normalizePractice(db.settings.practice);
  }
  db.activeSessionId = raw.activeSessionId || null;
  db.exports = raw.exports && typeof raw.exports === 'object' ? raw.exports : {};
  db.diag = Array.isArray(raw.diag) ? raw.diag.slice(-400) : [];
  return db;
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
