/* N7TD Logger — prototype UI and local state.
 * Local-first in IndexedDB through LoggerRepository; sync and the Keyer are
 * simulated placeholders.
 */
(function () {
  'use strict';

  var Core = window.Core;
  var LEGACY_KEY = 'n7td-logger-prototype-v1';
  var SCREENS = ['operate', 'sessions', 'log', 'settings', 'diagnostics'];
  var MACRO_LABELS = ['CQ', '599 BK', 'TU QRZ', '73', 'QRL?', 'AGN?', 'QRS', 'QSY'];
  var DEFAULT_MACROS = {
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
  var DEFAULT_SETTINGS = {
    myCall: 'N7TD',
    band: '20m',
    freqKhz: 14063,
    wpm: 25,
    iambic: 'B',
    pitch: 700,
    volume: 3,
    sidetone: true,
    keyerPort: 'usbserial-1420',
    server: 'https://sync.n7td.app',
    syncText: true,
    syncCell: false,
    qsoBg: '#f2ecdc',
    txColor: '#1b4e97',
    rxColor: '#125837',
    ntColor: '#7b7361',
    macros: DEFAULT_MACROS
  };

  var COLOR_KEYS = ['qsoBg', 'txColor', 'rxColor', 'ntColor'];
  var COLOR_VARS = { qsoBg: '--qso-bg', txColor: '--tx-text', rxColor: '--rx-text', ntColor: '--nt-text' };

  function safeColor(value, fallback) {
    return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : fallback;
  }

  function applyTheme() {
    var root = document.documentElement.style;
    COLOR_KEYS.forEach(function (key) {
      root.setProperty(COLOR_VARS[key], safeColor(db.settings && db.settings[key], DEFAULT_SETTINGS[key]));
    });
  }

  function $(sel) { return document.querySelector(sel); }
  function $$(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function uid() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
  }
  function nowIso() { return new Date().toISOString(); }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function fmtTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '--:--:--';
    return pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds());
  }
  function fmtDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) +
      ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds());
  }
  function fmtStarted(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) +
      ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + 'Z';
  }
  function compactTime(iso) {
    var d = new Date(iso);
    return pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds());
  }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function freshDb() {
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

  function normalizeDb(raw) {
    var db = freshDb();
    if (!raw || typeof raw !== 'object') return db;
    if (Array.isArray(raw.sessions)) db.sessions = raw.sessions;
    if (Array.isArray(raw.qsos)) db.qsos = raw.qsos;
    if (Array.isArray(raw.lines)) {
      db.lines = raw.lines.filter(function (l) { return l && l.dir !== 'notice'; });
    }
    if (raw.settings && typeof raw.settings === 'object') {
      db.settings = Object.assign(clone(DEFAULT_SETTINGS), raw.settings);
      db.settings.macros = Object.assign(clone(DEFAULT_MACROS), raw.settings.macros || {});
      COLOR_KEYS.forEach(function (key) {
        db.settings[key] = safeColor(db.settings[key], DEFAULT_SETTINGS[key]);
      });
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

  function readLegacyDb() {
    try {
      var raw = localStorage.getItem(LEGACY_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (err) {
      return null;
    }
  }

  function clearLegacyDb() {
    try { localStorage.removeItem(LEGACY_KEY); } catch (err) { /* ignore */ }
  }

  var repo = new window.LoggerRepository();
  var persistenceReady = false;
  var booted = false;
  var storageErrorShown = false;
  var db = freshDb();
  var ui = {
    screen: 'sessions',
    openQso: null,
    sending: null,
    follow: true,
    editQsoId: null,
    deleteArm: null,
    exportAnyway: false,
    toastTimer: null
  };

  repo.onError = function (err) {
    if (storageErrorShown) return;
    storageErrorShown = true;
    console.error(err);
    toast('Could not save to IndexedDB — the log is in memory for this session.');
  };

  function save() {
    if (!booted || !persistenceReady) return;
    repo.save(db).catch(function () { /* reported through repo.onError */ });
  }

  function toast(message) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  function download(name, content, type) {
    var blob = new Blob([content], { type: type || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  /* ------------------------------- state helpers --------------------------- */

  function activeSession() {
    if (!db.activeSessionId) return null;
    for (var i = 0; i < db.sessions.length; i++) {
      var s = db.sessions[i];
      if (s.id === db.activeSessionId && !s.deletedAt) return s;
    }
    return null;
  }

  function sessionById(id) {
    for (var i = 0; i < db.sessions.length; i++) {
      if (db.sessions[i].id === id && !db.sessions[i].deletedAt) return db.sessions[i];
    }
    return null;
  }

  function sessionLines(id) {
    return db.lines.filter(function (l) { return l.sessionId === id; });
  }

  function sessionQsos(id) {
    return db.qsos.filter(function (q) { return q.sessionId === id && !q.deletedAt; });
  }

  function sessionTitle(session) {
    if (session.myRefs && session.myRefs.length) {
      return session.myRefs.map(function (r) { return r.ref; }).join(' · ');
    }
    return 'Chase session';
  }

  function exportLabel(id) {
    var at = db.exports[id];
    return at ? 'Exported ' + fmtStarted(at) : 'No export yet';
  }

  function openDerived() {
    var session = activeSession();
    if (!session || !ui.openQso) return null;
    var opener = null;
    for (var i = 0; i < db.lines.length; i++) {
      if (db.lines[i].id === ui.openQso.openerId) { opener = db.lines[i]; break; }
    }
    if (!opener) return null;
    var lines = sessionLines(session.id);
    var at = lines.indexOf(opener);
    if (at < 0) return null;
    return Core.deriveQso(opener, lines.slice(at + 1), session);
  }

  function focusInput() {
    if (!activeSession() || ui.screen !== 'operate') return;
    var input = $('#input');
    if (input) input.focus({ preventScroll: true });
  }

  function resetPill() {
    var pill = $('#dirPill');
    if (!pill) return;
    pill.textContent = 'RX';
    pill.dataset.dir = 'RX';
  }

  function updatePill(ev) {
    var pill = $('#dirPill');
    if (!pill || ui.screen !== 'operate' || !activeSession()) return;
    var dir = 'RX';
    if (ev && ev.shiftKey && (ev.ctrlKey || ev.metaKey)) dir = 'NT';
    else if (ev && ev.shiftKey) dir = 'TX';
    else if (ev && (ev.ctrlKey || ev.metaKey) && !ui.openQso) dir = 'QSO';
    pill.textContent = dir;
    pill.dataset.dir = dir;
  }

  /* -------------------------------- navigation ---------------------------- */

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

  /* -------------------------------- transcript ---------------------------- */

  function commitLine(dir, text, src) {
    var session = activeSession();
    if (!session) return null;
    var value = String(text == null ? '' : text).trim();
    if (!value) return null;
    if (dir === 'rx' || dir === 'nt' || src === 'typed') value = value.toUpperCase();
    var line = {
      id: uid(),
      sessionId: session.id,
      qsoId: null,
      ts: nowIso(),
      dir: dir,
      src: src || 'typed',
      text: value,
      band: db.settings.band,
      freqKhz: db.settings.freqKhz
    };
    db.lines.push(line);
    save();
    var input = $('#input');
    if (input) input.value = '';
    renderTranscript();
    renderBanner();
    renderQsoBar();
    resetPill();
    return line;
  }

  function renderTranscript() {
    var session = activeSession();
    var list = $('#transcript');
    if (!session || !list) return;
    var all = sessionLines(session.id);
    var visible = all.slice(-400);
    var offset = all.length - visible.length;
    var openOpenerIndex = -1;
    if (ui.openQso) {
      for (var oi = 0; oi < all.length; oi++) {
        if (all[oi].id === ui.openQso.openerId) { openOpenerIndex = oi; break; }
      }
    }
    var groups = visible.map(function (line, i) {
      if (line.qsoId) return 'qso:' + line.qsoId;
      if (ui.openQso && openOpenerIndex >= 0 && offset + i >= openOpenerIndex) {
        return 'open:' + ui.openQso.openerId;
      }
      return null;
    });
    var frag = document.createDocumentFragment();

    if (all.length > visible.length) {
      var truncated = document.createElement('li');
      truncated.className = 'transcript-empty';
      truncated.textContent = '… earlier lines are in this session but outside the render window.';
      frag.appendChild(truncated);
    }

    if (!visible.length) {
      var empty = document.createElement('li');
      empty.className = 'transcript-empty';
      empty.textContent = 'No traffic yet. Type a call and report, then Ctrl+Enter opens a QSO.';
      frag.appendChild(empty);
    }

    visible.forEach(function (line, i) {
      var li = document.createElement('li');
      var opener = line.opener || (ui.openQso && ui.openQso.openerId === line.id);
      var group = groups[i];
      li.className = 'line dir-' + line.dir;
      if (opener) li.classList.add('is-opener');
      if (group) {
        li.classList.add('in-qso');
        if (i === 0 || groups[i - 1] !== group) li.classList.add('qso-start');
        if (i === visible.length - 1 || groups[i + 1] !== group) li.classList.add('qso-end');
      }

      var gutter = document.createElement('span');
      gutter.className = 'gutter';
      gutter.textContent = opener ? 'QSO' : line.dir.toUpperCase();
      li.appendChild(gutter);

      var ts = document.createElement('span');
      ts.className = 'ts';
      ts.textContent = fmtTime(line.ts);
      li.appendChild(ts);

      var text = document.createElement('span');
      text.className = 'text';
      if (line.dir === 'tx' && line.queued) {
        var sent = document.createElement('span');
        sent.textContent = line.text || '';
        text.appendChild(sent);
        if (line.queued.length > (line.text || '').length) {
          var pending = document.createElement('span');
          pending.className = 'pending';
          pending.textContent = line.queued.slice((line.text || '').length);
          text.appendChild(pending);
        }
      } else {
        text.textContent = line.text;
      }
      li.appendChild(text);

      var src = document.createElement('span');
      src.className = 'src';
      src.textContent = line.src;
      li.appendChild(src);
      frag.appendChild(li);
    });

    var wasAtBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 28;
    var previousTop = list.scrollTop;
    list.innerHTML = '';
    list.appendChild(frag);

    if (ui.follow || wasAtBottom) {
      list.scrollTop = list.scrollHeight;
      $('#jumpLatest').hidden = true;
    } else {
      list.scrollTop = previousTop;
      $('#jumpLatest').hidden = false;
    }
  }

  /* The QSO bar changes the transcript's height after renderTranscript() has
   * already scrolled it. Re-pin once the bar has its final size. */
  function pinTranscriptToLatest() {
    var list = $('#transcript');
    if (!list || !ui.follow) return;
    list.scrollTop = list.scrollHeight;
    var jump = $('#jumpLatest');
    if (jump) jump.hidden = true;
  }

  /* --------------------------------- operate ------------------------------ */

  function renderOperate() {
    var session = activeSession();
    $('#operateGate').hidden = !!session;
    $('#operateBody').hidden = !session;
    if (!session) return;
    renderBanner();
    renderStation();
    renderTranscript();
    renderQsoBar();
    renderMacros();
    updateComposer();
  }

  function renderBanner() {
    var qso = ui.openQso;
    $('#modeName').textContent = qso ? 'QSO' : 'CQ';
    var sub = qso ? 'with ' + (qso.call || '…') : 'not in a QSO';
    if (ui.sending) sub += ' · sending';
    $('#modeSub').textContent = sub;
    $('#actLabel').textContent = qso ? 'logs the QSO' : 'opens a QSO';
  }

  function renderStation() {
    var session = activeSession();
    if (!session) return;
    var refs = session.myRefs && session.myRefs.length
      ? session.myRefs.map(function (r) { return r.ref; }).join(' · ')
      : 'Chase';
    var keyerOn = !!db.settings.keyerPort;
    var state = ui.sending ? 'sending' : (keyerOn ? 'ready' : 'off');
    var keyerText = ui.sending ? 'Sending' : (keyerOn ? 'Ready' : 'Disconnected');
    var keyerTitle = keyerOn
      ? 'Simulated Keyer on ' + db.settings.keyerPort + ' — click to disconnect'
      : 'Keyer disconnected — click to connect the simulated port';

    $('#stationStrip').innerHTML =
      '<div class="stat"><label>Call</label><b>' + esc(session.myCall) + '</b></div>' +
      '<div class="stat refs"><label>Refs</label><b>' + esc(refs) + '</b></div>' +
      '<div class="stat"><label>Band</label><b>' + esc(db.settings.band) + '</b></div>' +
      '<div class="stat"><label>Freq</label><b>' + esc((db.settings.freqKhz / 1000).toFixed(3)) + '</b></div>' +
      '<button type="button" class="chip" data-action="keyer" data-state="' + state + '" title="' + esc(keyerTitle) + '">' +
        '<span class="dot"></span><span class="ks-value">Keyer ' + keyerText + '</span>' +
        '<span class="ks-sub">' + (keyerOn ? esc(db.settings.wpm + ' WPM') : '') + '</span>' +
      '</button>' +
      '<button type="button" class="chip" data-action="sync" data-state="off" title="No account — sync is a placeholder in this prototype">' +
        '<span class="dot"></span><span class="ks-value">Sync</span><span class="ks-sub">Sign in</span>' +
      '</button>';
  }

  function provenance(source) {
    if (!source) return '';
    if (source.opener || source.label) return 'the opening line';
    return (source.dir ? source.dir.toUpperCase() + ' ' : '') + fmtTime(source.ts);
  }

  function renderQsoBar() {
    var bar = $('#qsoBar');
    if (!bar) return;
    if (!ui.openQso) {
      bar.hidden = true;
      bar.innerHTML = '';
      pinTranscriptToLatest();
      return;
    }
    var derived = openDerived();
    if (!derived) {
      ui.openQso = null;
      bar.hidden = true;
      pinTranscriptToLatest();
      return;
    }
    ui.openQso.call = derived.call || ui.openQso.call;
    bar.hidden = false;

    var rows = '';
    function row(label, value, source, className) {
      rows += '<div class="qb-row' + (className ? ' ' + className : '') + '">' +
        '<div class="qb-label">' + esc(label) + '</div>' +
        '<div class="qb-value">' + value + '</div>' +
        '<div class="qb-src">' + esc(source || '') + '</div></div>';
    }

    row('Call', esc(derived.call || '—'), '');
    row('RST sent',
      esc(derived.rstSentRaw) + (derived.rstSentSource ? '' : '<span class="default">default</span>'),
      provenance(derived.rstSentSource) || 'default');
    if (derived.rstRcvdRaw) row('RST rcvd', esc(derived.rstRcvdRaw), provenance(derived.rstRcvdSource));
    if (derived.theirState) row('State', esc(derived.theirState), provenance(derived.theirStateSource));
    if (derived.theirGrid) row('Grid', esc(derived.theirGrid), provenance(derived.theirGridSource));
    derived.theirRefs.forEach(function (ref) {
      row('Ref',
        '<span class="tagref">' + esc(ref.type) + '</span>' + esc(ref.ref),
        (ref.dir ? ref.dir.toUpperCase() + ' ' : '') + fmtTime(ref.ts));
    });

    bar.innerHTML =
      '<div class="qb-head"><span class="qb-title">QSO ' + esc(derived.call || '') + '</span>' +
      '<span class="qb-hint">Parsed from the transcript — nothing to fill in. Ctrl+Enter logs it.</span></div>' +
      rows;
    pinTranscriptToLatest();
  }

  function renderMacros() {
    var session = activeSession();
    var wrap = $('#macros');
    if (!session || !wrap) return;
    var activity = (session.activities && session.activities[0]) || 'POTA';
    var macros = db.settings.macros[activity] || db.settings.macros.POTA;
    var html = '';
    for (var i = 0; i < 8; i++) {
      html += '<button type="button" class="macro" data-macro="' + i + '" title="' + esc(macros[i] || '') + '">' +
        '<span class="key">Ctrl ' + (i + 1) + '</span>' +
        '<span class="label">' + esc(MACRO_LABELS[i]) + '</span></button>';
    }
    wrap.innerHTML = html;
  }

  function updateComposer() {
    var input = $('#input');
    if (!input) return;
    input.placeholder = ui.openQso ? 'Type what you hear…' : 'Type call + your report (559)…';
    resetPill();
  }

  function noteLength(text) {
    return String(text || '').length;
  }

  function act() {
    var session = activeSession();
    if (!session) {
      toast('No session — enter one on Sessions.');
      return;
    }
    var input = $('#input');
    var text = input.value.trim();

    if (!ui.openQso) {
      if (!text) {
        toast('Type the other station’s call first.');
        return;
      }
      var line = commitLine('rx', text, 'typed');
      var call = Core.extractCall(text, session.myCall);
      if (!call) {
        toast('No callsign found — the line is kept as RX.');
        focusInput();
        return;
      }
      ui.openQso = { openerId: line.id, call: call };
      save();
      renderOperate();
      focusInput();
      return;
    }

    if (text) commitLine('rx', text, 'typed');
    logQso();
  }

  function logQso() {
    var session = activeSession();
    if (!session || !ui.openQso) return;
    var opener = null;
    for (var i = 0; i < db.lines.length; i++) {
      if (db.lines[i].id === ui.openQso.openerId) { opener = db.lines[i]; break; }
    }
    if (!opener) {
      ui.openQso = null;
      renderOperate();
      return;
    }

    var lines = sessionLines(session.id);
    var at = lines.indexOf(opener);
    var after = lines.slice(at + 1);
    var d = Core.deriveQso(opener, after, session);

    if (!d.call) {
      toast('No callsign found — the QSO was not logged.');
      ui.openQso = null;
      renderOperate();
      return;
    }

    var now = nowIso();
    var qso = {
      id: uid(),
      sessionId: session.id,
      call: d.call,
      rstSent: d.rstSent,
      rstRcvd: d.rstRcvd || '',
      dateUtc: opener.ts.slice(0, 10),
      timeOnUtc: compactTime(opener.ts),
      timeOffUtc: compactTime(now),
      freqKhz: opener.freqKhz != null ? opener.freqKhz : db.settings.freqKhz,
      band: opener.band || db.settings.band,
      mode: 'CW',
      theirRefs: d.theirRefs.map(function (r) { return { type: r.type, ref: r.ref }; }),
      theirState: d.theirState,
      theirGrid: d.theirGrid,
      name: null,
      qth: null,
      comment: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null
    };
    db.qsos.push(qso);

    for (var j = at; j < lines.length; j++) {
      lines[j].qsoId = qso.id;
    }
    opener.opener = true;
    ui.openQso = null;
    ui.exportAnyway = false;
    save();

    renderOperate();
    focusInput();
    toast('Logged ' + qso.call);
  }

  function sendText(text, source) {
    var session = activeSession();
    if (!session) {
      toast('No session — enter one on Sessions.');
      return false;
    }
    var value = String(text == null ? '' : text).trim();
    if (!value) return false;
    if (!db.settings.keyerPort) {
      toast('Keyer is disconnected — choose a port in Settings.');
      return false;
    }
    if (ui.sending) {
      toast('A send is already in flight.');
      return false;
    }

    var line = {
      id: uid(),
      sessionId: session.id,
      qsoId: null,
      ts: nowIso(),
      dir: 'tx',
      src: source || 'typed',
      text: '',
      queued: value,
      band: db.settings.band,
      freqKhz: db.settings.freqKhz
    };
    db.lines.push(line);
    var sending = { lineId: line.id, timer: null };
    ui.sending = sending;
    save();
    renderTranscript();
    renderStation();
    renderBanner();

    var interval = Math.max(14, Math.round(1200 / Math.max(5, Number(db.settings.wpm) || 25)));
    var position = 0;
    var total = value.length;
    sending.timer = setInterval(function () {
      position += 1;
      line.text = value.slice(0, position);
      if (position >= total) {
        clearInterval(sending.timer);
        line.text = value;
        ui.sending = null;
        save();
      }
      renderTranscript();
      renderStation();
      renderBanner();
      renderQsoBar();
    }, interval);
    return true;
  }

  function stopSend() {
    if (!ui.sending) return false;
    clearInterval(ui.sending.timer);
    var line = null;
    for (var i = 0; i < db.lines.length; i++) {
      if (db.lines[i].id === ui.sending.lineId) { line = db.lines[i]; break; }
    }
    ui.sending = null;
    var remaining = line ? Math.max(0, noteLength(line.queued) - noteLength(line.text)) : 0;
    save();
    if (remaining) {
      toast(remaining + ' character' + (remaining === 1 ? '' : 's') + ' not sent.');
    }
    renderOperate();
    focusInput();
    return true;
  }

  function sendTyped() {
    var input = $('#input');
    var text = input.value.trim();
    if (!text) {
      toast('Type a line to send.');
      return;
    }
    if (sendText(text, 'typed')) {
      input.value = '';
      resetPill();
      renderComposerOnly();
      focusInput();
    }
  }

  function renderComposerOnly() {
    updateComposer();
  }

  function sendNote() {
    var input = $('#input');
    var text = input.value.trim();
    if (!text) {
      toast('Type a note first.');
      return;
    }
    commitLine('nt', text, 'typed');
    resetPill();
    focusInput();
  }

  function sendMacro(index) {
    var session = activeSession();
    if (!session) {
      toast('No session — enter one on Sessions.');
      return;
    }
    var activity = (session.activities && session.activities[0]) || 'POTA';
    var template = (db.settings.macros[activity] || db.settings.macros.POTA)[index];
    if (!template) {
      toast('Macro ' + (index + 1) + ' is empty.');
      return;
    }
    var derived = openDerived();
    var text = Core.resolveMacro(template, {
      call: derived ? derived.call : '',
      mycall: session.myCall,
      ref: session.myRefs && session.myRefs[0] ? session.myRefs[0].ref : '',
      rst: derived ? derived.rstSentRaw : '',
      freq: db.settings.freqKhz
    });
    sendText(text, 'macro');
    focusInput();
  }

  function toggleKeyer() {
    if (ui.sending) {
      toast('Stop the send before changing the Keyer.');
      return;
    }
    db.settings.keyerPort = db.settings.keyerPort ? '' : 'usbserial-1420';
    save();
    diag('>', db.settings.keyerPort ? 'KEYER CONNECT ' + db.settings.keyerPort : 'KEYER DISCONNECT');
    renderStation();
    if (ui.screen === 'settings') renderSettings();
    if (ui.screen === 'diagnostics') renderDiagnostics();
    focusInput();
    toast(db.settings.keyerPort ? 'Simulated Keyer connected.' : 'Keyer disconnected — typing still works.');
  }

  /* --------------------------------- sessions ----------------------------- */

  function renderSessions() {
    var session = activeSession();
    var activeWrap = $('#activeSession');
    var listWrap = $('#sessionList');

    if (session) {
      activeWrap.innerHTML =
        '<article class="session-card">' +
          '<div class="session-top"><div><span class="badge active">Active</span> <strong>' + esc(sessionTitle(session)) + '</strong></div>' +
            '<span class="muted small">Started ' + esc(fmtStarted(session.startedAt)) + '</span></div>' +
          '<div class="session-facts">' +
            '<span>Activities <b>' + esc((session.activities || []).join(' · ')) + '</b></span>' +
            '<span>QSOs <b>' + sessionQsos(session.id).length + '</b></span>' +
            '<span class="' + (db.exports[session.id] ? 'ok-text' : 'warn-text') + '">' + esc(exportLabel(session.id)) + '</span>' +
          '</div>' +
          '<div class="session-notes">' +
            '<label class="field"><span>Notes</span><input data-session-notes="' + esc(session.id) + '" value="' + esc(session.notes || '') + '" placeholder="Activation notes — optional"></label>' +
          '</div>' +
          '<div class="row" style="margin-top:.65rem">' +
            '<button type="button" class="btn primary" data-action="operate">Operate</button>' +
            '<button type="button" class="btn" data-action="export-active">Export</button>' +
          '</div>' +
        '</article>';
    } else {
      activeWrap.innerHTML = '<p class="empty-note">No active session. Start one below, or enter one from the list.</p>';
    }

    var others = db.sessions.filter(function (s) { return !s.deletedAt && s.id !== db.activeSessionId; });
    others.sort(function (a, b) { return String(b.startedAt).localeCompare(String(a.startedAt)); });

    if (!others.length) {
      listWrap.innerHTML = '<h2 style="margin:1rem 0 .5rem">Past sessions</h2><p class="empty-note">No other sessions yet.</p>';
    } else {
      var html = '<h2 style="margin:1rem 0 .5rem">Past sessions</h2><div class="session-list">';
      others.forEach(function (s) {
        var qsos = sessionQsos(s.id).length;
        var armed = ui.deleteArm && ui.deleteArm.id === s.id;
        html += '<article class="session-row">' +
          '<div class="session-main"><div class="session-title">' + esc(sessionTitle(s)) + '</div>' +
            '<div class="session-facts">' +
              '<span>Activities <b>' + esc((s.activities || []).join(' · ')) + '</b></span>' +
              '<span>Started ' + esc(fmtStarted(s.startedAt)) + '</span>' +
              '<span>QSOs <b>' + qsos + '</b></span>' +
              '<span class="' + (db.exports[s.id] ? 'ok-text' : 'warn-text') + '">' + esc(exportLabel(s.id)) + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="row">' +
            '<button type="button" class="btn small-btn" data-action="enter-session" data-id="' + esc(s.id) + '">Enter</button>' +
            '<button type="button" class="btn small-btn" data-action="export-session" data-id="' + esc(s.id) + '">Export</button>' +
            '<button type="button" class="btn small-btn ' + (armed ? 'danger' : 'ghost') + '" data-action="delete-session" data-id="' + esc(s.id) + '">' +
              (armed ? 'Confirm delete (' + qsos + ' QSO' + (qsos === 1 ? '' : 's') + ')' : 'Delete') +
            '</button>' +
          '</div>' +
        '</article>';
      });
      html += '</div>';
      listWrap.innerHTML = html;
    }

    var callInput = $('#newMyCall');
    if (callInput && document.activeElement !== callInput) callInput.value = db.settings.myCall || '';
    var checked = $$('#newActivities input:checked');
    if (!checked.length && $$('#newActivities input[value="POTA"]')[0]) {
      $$('#newActivities input[value="POTA"]')[0].checked = true;
    }
    updateRefHint();
    renderExportNudge();
  }

  function updateRefHint() {
    var activities = $$('#newActivities input:checked').map(function (el) { return el.value; });
    var hint = $('#newRefHint');
    if (!hint) return;
    if (!activities.length) {
      hint.textContent = 'Choose at least one activity.';
      return;
    }
    var bits = activities.map(function (a) {
      return a === 'POTA' ? 'POTA: K-1234, VE-5678' : 'SOTA: W7A/PE-001';
    });
    hint.textContent = bits.join(' · ') + '. Format-only — a bad ref is flagged at export, never blocked.';
  }

  function renderExportNudge() {
    var nudge = $('#exportNudge');
    var session = activeSession();
    if (!nudge) return;
    if (!session || db.exports[session.id]) {
      nudge.hidden = true;
      nudge.innerHTML = '';
      return;
    }
    nudge.hidden = false;
    nudge.innerHTML = '<span>The current session <b>' + esc(sessionTitle(session)) + '</b> · ' +
      sessionQsos(session.id).length + ' QSOs has no export.</span>' +
      '<button type="button" class="btn small-btn" data-action="export-active">Export it first</button>';
  }

  function startSession() {
    var session = activeSession();
    if (session && ui.openQso) {
      toast('Log the open QSO before changing sessions.');
      return;
    }
    if (ui.sending) {
      toast('Stop the send before changing sessions.');
      return;
    }
    var myCall = $('#newMyCall').value.trim().toUpperCase();
    var activities = $$('#newActivities input:checked').map(function (el) { return el.value; });
    var refs = Core.parseRefs($('#newRefs').value, activities[0]);
    var notes = $('#newNotes').value.trim();

    if (!myCall) {
      toast('My call is required.');
      $('#newMyCall').focus();
      return;
    }
    if (!activities.length) {
      toast('Choose at least one activity.');
      return;
    }

    var myRefs = refs.map(function (r) {
      var type = Core.refType(r.ref) || activities[0];
      return { type: type, ref: r.ref };
    });

    var now = nowIso();
    var newSession = {
      id: uid(),
      activities: activities,
      myCall: myCall,
      myRefs: myRefs,
      startedAt: now,
      notes: notes || null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null
    };
    db.sessions.push(newSession);
    db.activeSessionId = newSession.id;
    db.settings.myCall = myCall;
    ui.openQso = null;
    ui.editQsoId = null;
    ui.exportAnyway = false;
    var input = $('#input');
    if (input) input.value = '';
    resetPill();
    save();
    $('#newRefs').value = '';
    $('#newNotes').value = '';
    go('operate');
    toast('Session started.');
  }

  function enterSession(id) {
    if (ui.openQso) {
      toast('Log the open QSO before changing sessions.');
      return;
    }
    if (ui.sending) {
      toast('Stop the send before changing sessions.');
      return;
    }
    var session = sessionById(id);
    if (!session) return;
    db.activeSessionId = session.id;
    ui.openQso = null;
    ui.editQsoId = null;
    ui.exportAnyway = false;
    var input = $('#input');
    if (input) input.value = '';
    resetPill();
    save();
    go('operate');
    toast('Entered ' + sessionTitle(session));
  }

  function armDeleteSession(id) {
    var now = Date.now();
    if (ui.deleteArm && ui.deleteArm.id === id && now - ui.deleteArm.at < 5000) {
      deleteSession(id);
      return;
    }
    ui.deleteArm = { id: id, at: now };
    renderSessions();
    setTimeout(function () {
      if (ui.deleteArm && ui.deleteArm.id === id) {
        ui.deleteArm = null;
        if (ui.screen === 'sessions') renderSessions();
      }
    }, 5000);
  }

  function deleteSession(id) {
    var session = sessionById(id);
    if (!session) return;
    if (session.id === db.activeSessionId && ui.openQso) {
      toast('Log the open QSO before deleting its session.');
      return;
    }
    var now = nowIso();
    session.deletedAt = now;
    session.updatedAt = now;
    db.qsos.forEach(function (q) {
      if (q.sessionId === id && !q.deletedAt) {
        q.deletedAt = now;
        q.updatedAt = now;
      }
    });
    if (db.activeSessionId === id) db.activeSessionId = null;
    ui.deleteArm = null;
    save();
    renderSessions();
    toast('Session deleted — transcript lines are kept.');
  }

  function exportSession(id, options) {
    options = options || {};
    var session = sessionById(id);
    if (!session) return;
    var qsos = sessionQsos(id);
    var files = [];
    if (options.adif !== false) {
      files = Core.buildAdif(session, qsos);
      files.forEach(function (file, index) {
        setTimeout(function () { download(file.name, file.content, 'text/plain;charset=utf-8'); }, index * 300);
      });
    }
    if (options.json !== false) {
      var sidecar = Core.buildTranscript(session, qsos, sessionLines(id));
      setTimeout(function () {
        download(sidecar.name, sidecar.content, 'application/json');
      }, (options.adif !== false ? files.length * 300 : 0) + 40);
    }
    db.exports[id] = nowIso();
    save();
    if (ui.screen === 'sessions') renderSessions();
    if (ui.screen === 'log') renderLog();
    toast('Export started.');
  }

  /* ----------------------------------- log -------------------------------- */

  function currentLogList() {
    var session = activeSession();
    if (!session) return [];
    var term = ($('#logSearch') && $('#logSearch').value || '').trim().toLowerCase();
    return sessionQsos(session.id).filter(function (q) {
      if (!term) return true;
      var refs = (q.theirRefs || []).map(function (r) { return r.ref; }).join(' ');
      var hay = [q.call, q.band, q.freqKhz, q.rstSent, q.rstRcvd, q.theirState, q.theirGrid, q.dateUtc, refs].join(' ').toLowerCase();
      return hay.indexOf(term) !== -1;
    }).sort(function (a, b) {
      return String(b.dateUtc + b.timeOnUtc).localeCompare(String(a.dateUtc + a.timeOnUtc));
    });
  }

  function renderLog() {
    var session = activeSession();
    $('#logGate').hidden = !!session;
    $('#logBody').hidden = !session;
    if (!session) return;

    $('#logSession').textContent = (session.activities || []).join(' · ') + ' · ' +
      sessionTitle(session) + ' · ' + session.myCall;

    var qsos = sessionQsos(session.id);
    $('#logSummary').innerHTML =
      '<div class="session-facts" style="margin:0">' +
        '<span>Activities <b>' + esc((session.activities || []).join(' · ')) + '</b></span>' +
        '<span>My refs <b>' + esc(sessionTitle(session)) + '</b></span>' +
        '<span>QSOs <b>' + qsos.length + '</b></span>' +
        '<span>Started <b>' + esc(fmtStarted(session.startedAt)) + '</b></span>' +
      '</div>' +
      '<p class="small ' + (db.exports[session.id] ? 'ok-text' : 'warn-text') + '" style="margin:.5rem 0 0">' +
        esc(exportLabel(session.id)) + ' — export is the primary backup.' +
      '</p>';

    var lint = Core.lintRefs(session, qsos);
    var lintBox = $('#lintBox');
    if (!lint.length) {
      lintBox.hidden = true;
      lintBox.innerHTML = '';
    } else {
      lintBox.hidden = false;
      lintBox.innerHTML =
        '<b>Ref check</b> — these refs do not match their activity pattern. Format-only validation never blocks a QSO.' +
        '<ul>' + lint.map(function (item) {
          return '<li>' + esc(item.where) + ': <code>' + esc(item.ref) + '</code> (' + esc(item.type) + ')</li>';
        }).join('') + '</ul>' +
        '<button type="button" class="btn small-btn" data-action="export-anyway">Export anyway</button>';
    }

    renderLogTable();
  }

  function renderLogTable() {
    var session = activeSession();
    if (!session) return;
    var body = $('#qsoBody');
    var rows = currentLogList();
    var html = '';

    rows.forEach(function (q) {
      if (ui.editQsoId === q.id) {
        html += '<tr class="edit-row"><td colspan="7">' + editFormHtml(q, session) + '</td></tr>';
        return;
      }
      var refs = (q.theirRefs || []).map(function (r) {
        var bad = !Core.isValidRef(r.ref, r.type);
        return '<span class="' + (bad ? 'ref-bad' : '') + '">' + esc(r.ref) + '</span>';
      }).join(' · ');
      html += '<tr>' +
        '<td class="mono">' + esc(q.dateUtc + ' ' + q.timeOnUtc) + '</td>' +
        '<td class="mono">' + esc(q.call) + '</td>' +
        '<td class="mono">' + esc(q.band || '—') + '</td>' +
        '<td class="mono">' + esc(q.freqKhz != null ? (Number(q.freqKhz) / 1000).toFixed(3) : '—') + '</td>' +
        '<td class="mono' + (!q.rstRcvd ? ' warn' : '') + '">' + esc(q.rstSent || '—') + ' / ' + esc(q.rstRcvd || '—') + '</td>' +
        '<td class="mono">' + (refs || '—') + '</td>' +
        '<td class="actions-cell">' +
          '<button type="button" class="btn small-btn" data-action="edit-qso" data-id="' + esc(q.id) + '">Edit</button> ' +
          '<button type="button" class="btn small-btn ghost" data-action="delete-qso" data-id="' + esc(q.id) + '">Delete</button>' +
        '</td>' +
      '</tr>';
    });

    body.innerHTML = html;
    var empty = $('#logEmpty');
    empty.hidden = rows.length > 0;
    empty.textContent = sessionQsos(session.id).length
      ? 'No QSOs match. Every transcript line is still there — CQ chatter is never exported.'
      : 'No QSOs in this session yet. Every transcript line is still here and stays out of the ADIF.';
  }

  function editFormHtml(q, session) {
    var refs = (q.theirRefs || []).map(function (r) { return r.ref; }).join(' ');
    return '<form class="edit-form" data-edit-id="' + esc(q.id) + '">' +
      '<div class="edit-grid">' +
        '<label class="field"><span>Call</span><input name="call" value="' + esc(q.call) + '" spellcheck="false"></label>' +
        '<label class="field"><span>RST sent</span><input name="rstSent" value="' + esc(q.rstSent) + '" spellcheck="false"></label>' +
        '<label class="field"><span>RST rcvd</span><input name="rstRcvd" value="' + esc(q.rstRcvd || '') + '" spellcheck="false"></label>' +
        '<label class="field"><span>State</span><input name="state" value="' + esc(q.theirState || '') + '" maxlength="2" spellcheck="false"></label>' +
        '<label class="field"><span>Grid</span><input name="grid" value="' + esc(q.theirGrid || '') + '" maxlength="6" spellcheck="false"></label>' +
        '<label class="field"><span>Their refs</span><input name="refs" value="' + esc(refs) + '" spellcheck="false"></label>' +
        '<label class="field"><span>Comment</span><input name="comment" value="' + esc(q.comment || '') + '"></label>' +
      '</div>' +
      '<div class="row">' +
        '<button type="button" class="btn ghost" data-action="cancel-edit">Cancel</button>' +
        '<button type="submit" class="btn primary">Save</button>' +
      '</div>' +
    '</form>';
  }

  function saveQsoEdit(form) {
    var id = form.dataset.editId;
    var qso = null;
    for (var i = 0; i < db.qsos.length; i++) {
      if (db.qsos[i].id === id) { qso = db.qsos[i]; break; }
    }
    if (!qso) return;
    var data = new FormData(form);
    var call = String(data.get('call') || '').trim().toUpperCase();
    if (!call) {
      toast('A callsign is required.');
      return;
    }
    var session = activeSession();
    var fallback = session && session.activities && session.activities[0] ? session.activities[0] : 'POTA';

    qso.call = call;
    qso.rstSent = Core.normalizeReport(data.get('rstSent') || '599');
    var rcvd = String(data.get('rstRcvd') || '').trim();
    qso.rstRcvd = rcvd ? Core.normalizeReport(rcvd) : '';
    qso.theirState = String(data.get('state') || '').trim().toUpperCase() || null;
    qso.theirGrid = String(data.get('grid') || '').trim().toUpperCase() || null;
    qso.theirRefs = Core.parseRefs(data.get('refs') || '', fallback);
    qso.comment = String(data.get('comment') || '').trim() || null;
    qso.updatedAt = nowIso();
    ui.editQsoId = null;
    ui.exportAnyway = false;
    save();
    renderLog();
    toast('QSO updated.');
  }

  function deleteQso(id) {
    var qso = null;
    for (var i = 0; i < db.qsos.length; i++) {
      if (db.qsos[i].id === id) { qso = db.qsos[i]; break; }
    }
    if (!qso) return;
    qso.deletedAt = nowIso();
    qso.updatedAt = qso.deletedAt;
    save();
    renderLog();
    toast('QSO deleted — transcript lines stay.');
  }

  function exportActiveAdif() {
    var session = activeSession();
    if (!session) return;
    var lint = Core.lintRefs(session, sessionQsos(session.id));
    if (lint.length && !ui.exportAnyway) {
      ui.exportAnyway = true;
      renderLog();
      toast('Ref check needs a look — press “Export anyway”.');
      return;
    }
    ui.exportAnyway = false;
    exportSession(session.id, { adif: true, json: false });
  }

  /* --------------------------------- settings ----------------------------- */

  function buildMacroEditors() {
    var wrap = $('#macroEditors');
    if (!wrap) return;
    var html = '';
    ['POTA', 'SOTA'].forEach(function (activity) {
      html += '<div class="macro-group"><h3>' + activity + '</h3><div class="macro-edit-grid">';
      for (var i = 0; i < 8; i++) {
        html += '<div class="macro-edit"><span class="fkey">F' + (i + 1) + '</span>' +
          '<input data-activity="' + activity + '" data-index="' + i + '" value="' +
          esc((db.settings.macros[activity] || [])[i] || '') + '" spellcheck="false"></div>';
      }
      html += '</div></div>';
    });
    wrap.innerHTML = html;

    wrap.addEventListener('input', function (ev) {
      var input = ev.target.closest('input[data-activity]');
      if (!input) return;
      var activity = input.dataset.activity;
      var index = Number(input.dataset.index);
      db.settings.macros[activity][index] = input.value;
      save();
      if (ui.screen === 'operate') renderMacros();
    });
  }

  function renderSettings() {
    var s = db.settings;
    $('#sCall').value = s.myCall;
    $('#sBand').value = s.band;
    $('#sFreq').value = s.freqKhz;
    $('#sPort').value = s.keyerPort || '';
    $('#sWpm').value = s.wpm;
    $('#sWpmVal').textContent = s.wpm + ' WPM';
    $('#sPitch').value = s.pitch;
    $('#sPitchVal').textContent = s.pitch + ' Hz';
    $('#sVol').value = s.volume;
    $('#sVolVal').textContent = s.volume + ' / 5';
    $('#sSide').checked = !!s.sidetone;
    $('#sSyncText').checked = !!s.syncText;
    $('#sSyncCell').checked = !!s.syncCell;
    $('#sServer').value = s.server;
    COLOR_KEYS.forEach(function (key) {
      var input = $('#sColor-' + key);
      if (!input) return;
      input.value = s[key];
      var out = $('#sColorVal-' + key);
      if (out) out.textContent = s[key].toUpperCase();
    });
    $('#sModeA').classList.toggle('is-on', s.iambic === 'A');
    $('#sModeB').classList.toggle('is-on', s.iambic === 'B');
    $('#keyerBadge').textContent = s.keyerPort ? 'simulated · ' + s.keyerPort : 'typing only';
  }

  function bindSettings() {
    $('#sCall').addEventListener('input', function (ev) {
      ev.target.value = ev.target.value.toUpperCase();
      db.settings.myCall = ev.target.value.trim();
      save();
    });
    $('#sBand').addEventListener('input', function (ev) {
      db.settings.band = ev.target.value.trim().toUpperCase();
      save();
    });
    $('#sFreq').addEventListener('input', function (ev) {
      var value = Number(ev.target.value);
      if (!isNaN(value) && value > 0) {
        db.settings.freqKhz = value;
        save();
      }
    });
    $('#sPort').addEventListener('change', function (ev) {
      if (ui.sending) stopSend();
      db.settings.keyerPort = ev.target.value;
      save();
      renderSettings();
      diag('>', db.settings.keyerPort ? 'KEYER CONNECT ' + db.settings.keyerPort : 'KEYER DISCONNECT');
    });
    $('#sModeA').addEventListener('click', function () {
      db.settings.iambic = 'A';
      save();
      renderSettings();
      diag('>', 'MODE A');
    });
    $('#sModeB').addEventListener('click', function () {
      db.settings.iambic = 'B';
      save();
      renderSettings();
      diag('>', 'MODE B');
    });
    $('#sWpm').addEventListener('input', function (ev) {
      db.settings.wpm = Number(ev.target.value);
      save();
      $('#sWpmVal').textContent = db.settings.wpm + ' WPM';
      diag('>', 'SPD ' + db.settings.wpm);
    });
    $('#sPitch').addEventListener('input', function (ev) {
      db.settings.pitch = Number(ev.target.value);
      save();
      $('#sPitchVal').textContent = db.settings.pitch + ' Hz';
    });
    $('#sVol').addEventListener('input', function (ev) {
      db.settings.volume = Number(ev.target.value);
      save();
      $('#sVolVal').textContent = db.settings.volume + ' / 5';
    });
    $('#sSide').addEventListener('change', function (ev) {
      db.settings.sidetone = ev.target.checked;
      save();
    });
    $('#sSyncText').addEventListener('change', function (ev) {
      db.settings.syncText = ev.target.checked;
      save();
    });
    $('#sSyncCell').addEventListener('change', function (ev) {
      db.settings.syncCell = ev.target.checked;
      save();
    });
    $('#sServer').addEventListener('input', function (ev) {
      db.settings.server = ev.target.value.trim();
      save();
    });
    COLOR_KEYS.forEach(function (key) {
      var input = $('#sColor-' + key);
      if (!input) return;
      input.addEventListener('input', function () {
        db.settings[key] = safeColor(input.value, DEFAULT_SETTINGS[key]);
        applyTheme();
        renderSettings();
        save();
      });
    });
    var reset = $('#btnColorReset');
    if (reset) reset.addEventListener('click', function () {
      COLOR_KEYS.forEach(function (key) { db.settings[key] = DEFAULT_SETTINGS[key]; });
      applyTheme();
      renderSettings();
      save();
      toast('Transcript colours reset.');
    });
    $('#btnCreateAcct').addEventListener('click', function () {
      toast('Sync is a placeholder in this prototype — nothing is uploaded.');
    });
    $('#btnSignIn').addEventListener('click', function () {
      toast('Sync is a placeholder in this prototype — nothing is uploaded.');
    });
  }

  /* ------------------------------- diagnostics ---------------------------- */

  function diag(dir, text) {
    db.diag.push({ ts: nowIso(), dir: dir, text: text });
    if (db.diag.length > 400) db.diag = db.diag.slice(-400);
    save();
    if (ui.screen === 'diagnostics') renderDiagnostics();
  }

  function bootDiag() {
    if (!db.diag.length) {
      db.diag.push({ ts: nowIso(), dir: '<', text: 'ID N7TDL-Keyer v1.0' });
      db.diag.push({ ts: nowIso(), dir: '<', text: 'READY' });
      save();
    }
  }

  function renderDiagnostics() {
    var log = $('#diagLog');
    if (!log) return;
    var s = db.settings;
    $('#diagMeta').textContent = (s.keyerPort ? s.keyerPort : 'no port') + ' · 19200 8N1 · ' +
      s.wpm + ' WPM · mode ' + s.iambic + ' · ' + (ui.sending ? 'sending' : 'idle');
    $('#syncMeta').textContent = 'Sync — placeholder; no account in this prototype.';
    $('#btnConnect').textContent = s.keyerPort ? 'Disconnect' : 'Connect';

    log.innerHTML = db.diag.map(function (line) {
      var cls = line.dir === 'TX' ? 'tx' : (line.dir === '<' && /ERR/.test(line.text) ? 'er' : '');
      return '<div class="diag-line ' + cls + '"><span class="dts">' + esc(fmtTime(line.ts)) + '</span>' +
        '<span class="dir">' + esc(line.dir) + '</span>' + esc(line.text) + '</div>';
    }).join('');
    log.scrollTop = log.scrollHeight;
  }

  function handleDiagCommand(raw) {
    var value = String(raw || '').trim();
    if (!value) return;
    diag('>', value);
    var upper = value.toUpperCase();

    if (upper === 'ID?') {
      diag('<', 'ID N7TDL-Keyer v1.0');
    } else if (upper === 'PING') {
      diag('<', 'PONG');
    } else if (upper === 'CFG?') {
      diag('<', 'CFG SPD ' + db.settings.wpm + ' MODE ' + db.settings.iambic +
        ' SIDE ' + (db.settings.sidetone ? 1 : 0) + ' PITCH ' + db.settings.pitch + ' VOL ' + db.settings.volume);
    } else if (/^SPD\s+\d+$/.test(upper)) {
      var speed = Number(upper.split(/\s+/)[1]);
      if (speed >= 5 && speed <= 50) {
        db.settings.wpm = speed;
        save();
        diag('<', 'OK SPD ' + speed);
      } else {
        diag('<', 'ERR SPD RANGE');
      }
    } else if (upper === 'STOP') {
      stopSend();
      diag('<', 'OK STOP');
    } else if (/^SEND\s+.+$/.test(upper)) {
      if (!activeSession()) {
        diag('<', 'ERR NO_SESSION');
      } else if (!db.settings.keyerPort) {
        diag('<', 'ERR NO_KEYER');
      } else {
        diag('<', 'OK SEND');
        sendText(value.replace(/^send\s+/i, ''), 'keyed');
      }
    } else {
      diag('<', 'ERR UNKNOWN_CMD');
    }
  }

  /* ---------------------------------- events ------------------------------ */

  function bindGlobalEvents() {
    $('#tabs').addEventListener('click', function (ev) {
      var tab = ev.target.closest('.tab');
      if (tab) go(tab.dataset.screen);
    });

    document.addEventListener('click', function (ev) {
      var goto = ev.target.closest('[data-go]');
      if (goto) go(goto.dataset.go);
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.altKey && !ev.ctrlKey && !ev.metaKey) {
        var map = { Digit1: 'operate', Digit2: 'sessions', Digit3: 'log', Digit4: 'settings', Digit5: 'diagnostics' };
        if (map[ev.code]) {
          ev.preventDefault();
          go(map[ev.code]);
          return;
        }
      }
      if (ev.key === 'Shift' || ev.key === 'Control' || ev.key === 'Meta') updatePill(ev);
    });

    document.addEventListener('keyup', function (ev) {
      if (ev.key === 'Shift' || ev.key === 'Control' || ev.key === 'Meta') updatePill(ev);
    });

    window.addEventListener('blur', resetPill);

    $('#input').addEventListener('input', function (ev) {
      var input = ev.target;
      var start = input.selectionStart;
      var end = input.selectionEnd;
      var upper = input.value.toUpperCase();
      if (upper !== input.value) {
        input.value = upper;
        try { input.setSelectionRange(start, end); } catch (err) { /* ignore */ }
      }
    });

    $('#input').addEventListener('keydown', function (ev) {
      if (ui.screen !== 'operate') return;
      var key = ev.key;
      var modifier = ev.ctrlKey || ev.metaKey;

      if (key === 'Tab') {
        ev.preventDefault();
        return;
      }
      if (key === 'Enter') {
        ev.preventDefault();
        if (modifier && ev.shiftKey) sendNote();
        else if (ev.shiftKey && !modifier) sendTyped();
        else if (modifier) act();
        else commitRx();
        return;
      }
      if (key === 'Escape') {
        ev.preventDefault();
        if (!stopSend()) {
          $('#input').value = '';
        }
        resetPill();
        return;
      }
      if (modifier && /^[1-8]$/.test(key)) {
        ev.preventDefault();
        sendMacro(Number(key) - 1);
        return;
      }
      if (/^F[1-8]$/.test(key)) {
        ev.preventDefault();
        sendMacro(Number(key.slice(1)) - 1);
        return;
      }
      updatePill(ev);
    });

    $('#input').addEventListener('blur', resetPill);

    $('#composer').addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (ui.screen === 'operate') commitRx();
    });

    $('#macros').addEventListener('click', function (ev) {
      var button = ev.target.closest('[data-macro]');
      if (button) sendMacro(Number(button.dataset.macro));
    });

    $('#operateBody').addEventListener('click', function (ev) {
      if (ev.target.closest('button, a, input, select, textarea, form')) return;
      var selection = window.getSelection();
      if (selection && String(selection).length) return;
      focusInput();
    });

    $('#stationStrip').addEventListener('click', function (ev) {
      var button = ev.target.closest('[data-action]');
      if (!button) return;
      if (button.dataset.action === 'keyer') toggleKeyer();
      if (button.dataset.action === 'sync') {
        go('settings');
        setTimeout(function () { $('#acctEmail').focus(); }, 30);
      }
    });

    $('#transcript').addEventListener('scroll', function () {
      var list = $('#transcript');
      var nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 28;
      ui.follow = nearBottom;
      $('#jumpLatest').hidden = nearBottom;
    });

    $('#jumpLatest').addEventListener('click', function () {
      ui.follow = true;
      var list = $('#transcript');
      list.scrollTop = list.scrollHeight;
      $('#jumpLatest').hidden = true;
      focusInput();
    });

    /* sessions */
    $('#newSessionForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      startSession();
    });
    $('#newActivities').addEventListener('change', function () {
      updateRefHint();
      renderExportNudge();
    });
    $('#screen-sessions').addEventListener('click', function (ev) {
      var button = ev.target.closest('[data-action]');
      if (!button) return;
      var action = button.dataset.action;
      if (action === 'operate') go('operate');
      if (action === 'export-active' || action === 'export-session') {
        var id = action === 'export-active' ? (activeSession() || {}).id : button.dataset.id;
        if (id) exportSession(id);
      }
      if (action === 'enter-session') enterSession(button.dataset.id);
      if (action === 'delete-session') armDeleteSession(button.dataset.id);
    });
    $('#screen-sessions').addEventListener('input', function (ev) {
      var notes = ev.target.closest('[data-session-notes]');
      if (!notes) return;
      var session = sessionById(notes.dataset.sessionNotes);
      if (!session) return;
      session.notes = notes.value || null;
      session.updatedAt = nowIso();
      save();
    });

    /* log */
    $('#logSearch').addEventListener('input', function () {
      renderLogTable();
    });
    $('#btnExportAdif').addEventListener('click', exportActiveAdif);
    $('#btnExportJson').addEventListener('click', function () {
      var session = activeSession();
      if (session) exportSession(session.id, { adif: false, json: true });
    });
    $('#screen-log').addEventListener('click', function (ev) {
      var button = ev.target.closest('[data-action]');
      if (!button) return;
      var action = button.dataset.action;
      if (action === 'export-anyway') {
        ui.exportAnyway = true;
        exportActiveAdif();
      }
      if (action === 'edit-qso') {
        ui.editQsoId = button.dataset.id;
        renderLogTable();
        setTimeout(function () {
          var input = $('.edit-form input[name="call"]');
          if (input) input.focus();
        }, 0);
      }
      if (action === 'cancel-edit') {
        ui.editQsoId = null;
        renderLogTable();
      }
      if (action === 'delete-qso') deleteQso(button.dataset.id);
    });
    $('#screen-log').addEventListener('submit', function (ev) {
      var form = ev.target.closest('form[data-edit-id]');
      if (!form) return;
      ev.preventDefault();
      saveQsoEdit(form);
    });
    $('#screen-log').addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && ev.target.closest('form[data-edit-id]')) {
        ev.preventDefault();
        ui.editQsoId = null;
        renderLogTable();
      }
    });

    /* diagnostics */
    $('#diagForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var input = $('#diagInput');
      handleDiagCommand(input.value);
      input.value = '';
      input.focus();
    });
    $('#btnConnect').addEventListener('click', toggleKeyer);
    $('#btnDiagClear').addEventListener('click', function () {
      db.diag = [];
      save();
      renderDiagnostics();
    });

    bindSettings();
  }

  function commitRx() {
    var input = $('#input');
    if (!input) return;
    commitLine('rx', input.value, 'typed');
    focusInput();
  }

  /* ----------------------------------- boot -------------------------------- */

  function finishBoot() {
    applyTheme();
    if (!activeSession()) db.activeSessionId = null;
    ui.screen = activeSession() ? 'operate' : 'sessions';
    booted = true;
    buildMacroEditors();
    bindGlobalEvents();
    bootDiag();
    go(ui.screen);
    renderSettings();
    renderDiagnostics();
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
})();
