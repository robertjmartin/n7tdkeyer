/* N7TD Logger — prototype transcript.
 * Append a line, render the capped window, follow lateness.
 * Classic script; shares globals with the other files. */

'use strict';

function commitLine(dir, text, src) {
  var session = activeSession();
  if (!session) return null;
  var value = String(text == null ? '' : text).trim();
  if (!value) return null;
  if (dir === 'rx' || dir === 'nt' || src === 'typed') value = value.toUpperCase();
  var endedAt = nowIso();
  var line = {
    id: uid(),
    sessionId: session.id,
    qsoId: null,
    startedAt: dir === 'tx' ? endedAt : (ui.rxStartedAt || endedAt),
    endedAt: endedAt,
    dir: dir,
    src: src || 'typed',
    text: value,
    band: db.settings.band,
    freqKhz: db.settings.freqKhz
  };
  db.lines.push(line);
  ui.rxStartedAt = null;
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
    li.dataset.lineId = line.id;
    if (opener) li.classList.add('is-opener');
    if (line.id === ui.selectedLineId) li.classList.add('is-selected');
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
    ts.textContent = fmtTime(line.startedAt);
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

function pinTranscriptToLatest() {
  var list = $('#transcript');
  if (!list || !ui.follow) return;
  list.scrollTop = list.scrollHeight;
  var jump = $('#jumpLatest');
  if (jump) jump.hidden = true;
}