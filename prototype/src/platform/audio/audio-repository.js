/* N7TD Logger — audio storage.
 * Platform layer: takes and their chunks in their own IndexedDB database,
 * outside the log. It knows records, not screens: callers get takes back and
 * decide what to show. No DOM, no working copy, no notices. */

export var AUDIO_DB = 'n7td-audio';
export var AUDIO_DB_VERSION = 1;

export var audioDb = null;

export function audioOpenDb() {
  if (audioDb) return Promise.resolve(audioDb);
  if (typeof indexedDB === 'undefined' || !indexedDB) {
    return Promise.reject(new Error('Audio storage is unavailable'));
  }
  return new Promise(function (resolve, reject) {
    var request;
    try {
      request = indexedDB.open(AUDIO_DB, AUDIO_DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }
    request.onupgradeneeded = function () {
      var db = request.result;
      if (!db.objectStoreNames.contains('takes')) {
        db.createObjectStore('takes', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('chunks')) {
        var chunks = db.createObjectStore('chunks', { keyPath: 'key' });
        chunks.createIndex('takeId', 'takeId', { unique: false });
      }
    };
    request.onsuccess = function () {
      audioDb = request.result;
      resolve(audioDb);
    };
    request.onerror = function () {
      reject(request.error || new Error('Audio storage failed'));
    };
  });
}

export function audioPut(storeName, value) {
  return audioOpenDb().then(function () {
    return new Promise(function (resolve, reject) {
      var request = audioDb.transaction(storeName, 'readwrite').objectStore(storeName).put(value);
      request.onsuccess = function () { resolve(); };
      request.onerror = function () { reject(request.error); };
    });
  });
}

/* A session's takes in the order they were recorded. */
export function audioTakesForSession(sessionId) {
  return audioOpenDb().then(function () {
    return new Promise(function (resolve) {
      var request = audioDb.transaction('takes', 'readonly').objectStore('takes').getAll();
      request.onsuccess = function () {
        resolve((request.result || []).filter(function (take) {
          return take && take.sessionId === sessionId;
        }).sort(function (a, b) {
          return String(a.startedAt || '').localeCompare(String(b.startedAt || ''));
        }));
      };
      request.onerror = function () { resolve([]); };
    });
  }).catch(function () { return []; });
}

export function audioTakeBlob(takeId, mimeType) {
  return audioOpenDb().then(function () {
    return new Promise(function (resolve) {
      var store = audioDb.transaction('chunks', 'readonly').objectStore('chunks');
      var request = store.index('takeId').getAll(takeId);
      request.onsuccess = function () {
        var chunks = (request.result || []).sort(function (a, b) { return a.seq - b.seq; });
        if (!chunks.length) { resolve(null); return; }
        resolve(new Blob(chunks.map(function (chunk) { return chunk.blob; }), {
          type: mimeType || 'audio/webm'
        }));
      };
      request.onerror = function () { resolve(null); };
    });
  }).catch(function () { return null; });
}

/* A take still open at the next start was cut off by the app going away: the
 * only end it can be given is the end of its last flushed chunk. Returns the
 * takes that were closed, so the caller can say so where it belongs. */
export function audioSweepOrphans() {
  return audioOpenDb().then(function () {
    return new Promise(function (resolve) {
      var request = audioDb.transaction('takes', 'readonly').objectStore('takes').getAll();
      request.onsuccess = function () {
        var orphans = (request.result || []).filter(function (take) { return take && !take.endedAt; });
        var chain = Promise.resolve();
        orphans.forEach(function (take) {
          take.endReason = 'app-closed';
          take.endedAt = new Date(Date.parse(take.startedAt) + Math.max(0, Number(take.durationMs) || 0)).toISOString();
          chain = chain.then(function () { return audioPut('takes', take); });
        });
        chain.then(function () { resolve(orphans); }, function () { resolve(orphans); });
      };
      request.onerror = function () { resolve([]); };
    });
  }).catch(function () { return []; });
}

export function audioDeleteTakeRows(take) {
  return audioOpenDb().then(function () {
    return new Promise(function (resolve) {
      var tx = audioDb.transaction(['takes', 'chunks'], 'readwrite');
      tx.objectStore('takes').delete(take.id);
      var request = tx.objectStore('chunks').index('takeId').getAllKeys();
      request.onsuccess = function () {
        (request.result || []).forEach(function (key) {
          if (String(key).indexOf(take.id + ':') === 0) tx.objectStore('chunks').delete(key);
        });
      };
      tx.oncomplete = function () { resolve(); };
      tx.onerror = function () { resolve(); };
      tx.onabort = function () { resolve(); };
    });
  }).catch(function () {});
}
