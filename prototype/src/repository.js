import { nowIso } from './domain/format.js';

/* N7TD Logger — prototype repository.
 *
 * The app keeps a working copy in memory and calls save(snapshot). The
 * repository diffs that snapshot against what it last wrote and commits only
 * changed records to IndexedDB, in one transaction. Audio has its own
 * database in audio.js, outside the log.
 */

export var DB_NAME = 'n7td-logger';
export var DB_VERSION = 1;
export var STORES = ['sessions', 'qsos', 'lines', 'settings', 'meta'];

/* The log's own version, carried in the meta record. A log written before the
 * version existed is version 0. Shape fixes that leave the envelope alone stay
 * in domain/model.js's normalizeDb; this list is for changes to the stored
 * records themselves. */
export var SCHEMA_VERSION = 1;

export var MIGRATIONS = [
  {
    from: 0,
    to: 1,
    /* v0 is the same records without a version stamp. */
    up: function (snapshot) { return Object.assign({}, snapshot, { schemaVersion: 1 }); }
  }
];

/* Take a raw snapshot forward to SCHEMA_VERSION in memory, purely. Returns the
 * snapshot, the version it started at and the steps applied, so the caller can
 * report and re-save. A log from a newer version is left as it is. */
export function migrate(raw) {
  var snapshot = Object.assign({}, raw);
  var fromVersion = Number(snapshot.schemaVersion) || 0;
  var applied = [];
  var current = fromVersion;
  while (current < SCHEMA_VERSION) {
    var step = null;
    for (var i = 0; i < MIGRATIONS.length; i++) {
      if (MIGRATIONS[i].from === current) { step = MIGRATIONS[i]; break; }
    }
    if (!step) throw new Error('No migration from schema version ' + current);
    snapshot = step.up(snapshot);
    applied.push(step.from + '→' + step.to);
    current = step.to;
  }
  return { snapshot: snapshot, fromVersion: fromVersion, applied: applied };
}

export function hash(value) { return JSON.stringify(value); }

export function LoggerRepository(options) {
  options = options || {};
  this.name = options.name || DB_NAME;
  this.version = options.version || DB_VERSION;
  this.db = null;
  this.onError = null;
  this._pending = null;
  this._running = null;
  this._last = {
    sessions: new Map(),
    qsos: new Map(),
    lines: new Map(),
    settingsHash: null,
    metaHash: null
  };
}

LoggerRepository.prototype.open = function () {
  var self = this;
  if (this.db) return Promise.resolve(this);
  if (typeof indexedDB === 'undefined' || !indexedDB) {
    return Promise.reject(new Error('IndexedDB is unavailable'));
  }

  return new Promise(function (resolve, reject) {
    /* IndexedDB calls back in a moment, or not at all: on a file:// page
     * Chrome leaves open() pending forever. Without this guard boot would
     * wait on "Loading local log…" indefinitely. */
    var settled = false;
    var timer = setTimeout(function () {
      if (settled) return;
      settled = true;
      reject(new Error('IndexedDB did not respond'));
    }, 3000);
    function settle(fn, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    }

    var request;
    try {
      request = indexedDB.open(self.name, self.version);
    } catch (err) {
      settle(reject, err);
      return;
    }

    request.onupgradeneeded = function () {
      var db = request.result;
      if (!db.objectStoreNames.contains('sessions')) {
        db.createObjectStore('sessions', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('qsos')) {
        var qsos = db.createObjectStore('qsos', { keyPath: 'id' });
        qsos.createIndex('sessionId', 'sessionId', { unique: false });
      }
      if (!db.objectStoreNames.contains('lines')) {
        var lines = db.createObjectStore('lines', { keyPath: 'id' });
        lines.createIndex('sessionId', 'sessionId', { unique: false });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };

    request.onsuccess = function () {
      if (settled) {
        /* Arrived after the timeout — close it so the fallback stays clean. */
        try { request.result.close(); } catch (err) { /* ignore */ }
        return;
      }
      self.db = request.result;
      self.db.onversionchange = function () {
        self.db.close();
        self.db = null;
      };
      settle(resolve, self);
    };
    request.onerror = function () {
      settle(reject, request.error || new Error('IndexedDB open failed'));
    };
    request.onblocked = function () {
      settle(reject, new Error('IndexedDB open is blocked by another tab'));
    };
  });
};

LoggerRepository.prototype.load = function () {
  var self = this;
  if (!this.db) return Promise.reject(new Error('Repository is not open'));

  return new Promise(function (resolve, reject) {
    var tx = self.db.transaction(STORES, 'readonly');
    var result = {};
    var names = ['sessions', 'qsos', 'lines', 'settings', 'meta'];

    names.forEach(function (name) {
      var request = tx.objectStore(name).getAll();
      request.onsuccess = function () { result[name] = request.result || []; };
    });

    tx.oncomplete = function () {
      var sessions = result.sessions || [];
      var qsos = result.qsos || [];
      var lines = result.lines || [];
      var settingsRecords = result.settings || [];
      var metaRecords = result.meta || [];
      var settingsRecord = settingsRecords[0] || null;
      var metaRecord = metaRecords[0] || null;
      var meta = metaRecord && metaRecord.value ? metaRecord.value : {};

      lines.sort(function (a, b) {
        var ao = a._order == null ? Number.MAX_SAFE_INTEGER : a._order;
        var bo = b._order == null ? Number.MAX_SAFE_INTEGER : b._order;
        if (ao !== bo) return ao - bo;
        return String(a.startedAt || '').localeCompare(String(b.startedAt || ''));
      });
      lines.forEach(function (line) { delete line._order; });

      var raw = {
        schemaVersion: Number(meta.schemaVersion) || 0,
        sessions: sessions,
        qsos: qsos,
        lines: lines,
        settings: settingsRecord ? settingsRecord.value : null,
        activeSessionId: meta.activeSessionId || null,
        exports: meta.exports && typeof meta.exports === 'object' ? meta.exports : {},
        diag: Array.isArray(meta.diag) ? meta.diag : []
      };

      var migrated = migrate(raw);
      var empty = !sessions.length && !qsos.length && !lines.length && !settingsRecord && !metaRecord;
      self._setIndex(migrated.snapshot);
      resolve(empty ? null : migrated);
    };
    tx.onerror = function () {
      reject(tx.error || new Error('Could not read the local log'));
    };
    tx.onabort = function () {
      reject(tx.error || new Error('Reading the local log was aborted'));
    };
  });
};

LoggerRepository.prototype._setIndex = function (snapshot) {
  var sessions = snapshot.sessions || [];
  var qsos = snapshot.qsos || [];
  var lines = snapshot.lines || [];
  var meta = metaFrom(snapshot);

  this._last.sessions = new Map(sessions.map(function (session) {
    return [session.id, { hash: hash(session) }];
  }));
  this._last.qsos = new Map(qsos.map(function (qso) {
    return [qso.id, { hash: hash(qso) }];
  }));
  this._last.lines = new Map(lines.map(function (line, index) {
    return [line.id, { hash: hash(line), order: index }];
  }));
  this._last.settingsHash = snapshot.settings ? hash(snapshot.settings) : null;
  this._last.metaHash = hash(meta);
};

export function metaFrom(snapshot) {
  return {
    schemaVersion: snapshot.schemaVersion || SCHEMA_VERSION,
    activeSessionId: snapshot.activeSessionId || null,
    exports: snapshot.exports && typeof snapshot.exports === 'object' ? snapshot.exports : {},
    diag: Array.isArray(snapshot.diag) ? snapshot.diag : []
  };
}

export function diff(records, last, withOrder) {
  var changed = [];
  var next = new Map();
  var seen = new Set();

  records.forEach(function (record, index) {
    seen.add(record.id);
    var h = hash(record);
    var previous = last.get(record.id);
    var changedRecord = !previous || previous.hash !== h || (withOrder && previous.order !== index);
    next.set(record.id, withOrder ? { hash: h, order: index } : { hash: h });
    if (changedRecord) changed.push({ record: record, order: index });
  });

  var removed = [];
  last.forEach(function (_value, id) {
    if (!seen.has(id)) removed.push(id);
  });

  return { changed: changed, removed: removed, next: next };
}

LoggerRepository.prototype._persist = function (snapshot) {
  var self = this;
  if (!this.db) return Promise.reject(new Error('Repository is not open'));

  var sessions = snapshot.sessions || [];
  var qsos = snapshot.qsos || [];
  var lines = snapshot.lines || [];
  var settings = snapshot.settings || null;
  var meta = metaFrom(snapshot);

  var sessionDiff = diff(sessions, this._last.sessions, false);
  var qsoDiff = diff(qsos, this._last.qsos, false);
  var lineDiff = diff(lines, this._last.lines, true);
  var settingsHash = settings ? hash(settings) : null;
  var metaHash = hash(meta);
  var settingsChanged = settingsHash !== this._last.settingsHash;
  var metaChanged = metaHash !== this._last.metaHash;

  if (!sessionDiff.changed.length && !sessionDiff.removed.length &&
      !qsoDiff.changed.length && !qsoDiff.removed.length &&
      !lineDiff.changed.length && !lineDiff.removed.length &&
      !settingsChanged && !metaChanged) {
    return Promise.resolve();
  }

  return new Promise(function (resolve, reject) {
    var tx = self.db.transaction(STORES, 'readwrite');
    var stores = {};
    STORES.forEach(function (name) { stores[name] = tx.objectStore(name); });
    var changedAt = nowIso();

    sessionDiff.changed.forEach(function (item) {
      stores.sessions.put(item.record);
    });
    sessionDiff.removed.forEach(function (id) {
      stores.sessions.delete(id);
    });

    qsoDiff.changed.forEach(function (item) {
      stores.qsos.put(item.record);
    });
    qsoDiff.removed.forEach(function (id) {
      stores.qsos.delete(id);
    });

    lineDiff.changed.forEach(function (item) {
      var record = Object.assign({}, item.record, { _order: item.order });
      stores.lines.put(record);
    });
    lineDiff.removed.forEach(function (id) {
      stores.lines.delete(id);
    });

    if (settingsChanged) {
      if (settings) {
        stores.settings.put({ key: 'station', value: settings });
      } else {
        stores.settings.delete('station');
      }
    }

    if (metaChanged) {
      stores.meta.put({ key: 'app', value: meta });
    }

    tx.oncomplete = function () {
      self._last.sessions = sessionDiff.next;
      self._last.qsos = qsoDiff.next;
      self._last.lines = lineDiff.next;
      self._last.settingsHash = settingsHash;
      self._last.metaHash = metaHash;
      resolve();
    };
    tx.onerror = function () {
      reject(tx.error || new Error('Could not save the local log'));
    };
    tx.onabort = function () {
      reject(tx.error || new Error('Saving the local log was aborted'));
    };
  });
};

/* Save the latest snapshot. Calls made while a write is in flight collapse
 * into one follow-up write, so keystrokes cannot queue an unbounded backlog. */
LoggerRepository.prototype.save = function (snapshot) {
  this._pending = snapshot;
  if (!this._running) this._running = this._drain();
  return this._running;
};

LoggerRepository.prototype.flush = function () {
  /* A queued snapshot with no write in flight still has to be written: the
   * caller is usually a page that is going away. */
  if (!this._running && this._pending) this._running = this._drain();
  return this._running || Promise.resolve();
};

LoggerRepository.prototype._drain = function () {
  var self = this;
  function step() {
    if (!self._pending) {
      self._running = null;
      return Promise.resolve();
    }
    var snapshot = self._pending;
    self._pending = null;
    return self._persist(snapshot).then(step, function (err) {
      self._pending = null;
      self._running = null;
      if (typeof self.onError === 'function') self.onError(err);
      throw err;
    });
  }
  return step();
};

