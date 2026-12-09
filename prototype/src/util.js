/* N7TD Logger — prototype helpers.
 * DOM lookup, ids, UTC formatting, escaping and downloads. Classic
 * scripts with no build step, so these declarations are globals. */

export function $(sel) { return document.querySelector(sel); }

export function $$(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

export function clone(value) { return JSON.parse(JSON.stringify(value)); }

export function uid() {
  if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
}

export function nowIso() { return new Date().toISOString(); }

export function pad2(n) { return n < 10 ? '0' + n : String(n); }

export function fmtTime(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '--:--:--';
  return pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds());
}

export function fmtDateTime(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) +
    ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds());
}

export function fmtStarted(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) +
    ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + 'Z';
}

export function compactTime(iso) {
  var d = new Date(iso);
  return pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds());
}

export function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

export function downloadBlob(name, blob) {
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
}

export function download(name, content, type) {
  downloadBlob(name, new Blob([content], { type: type || 'text/plain;charset=utf-8' }));
}

export function fmtDuration(ms) {
  var total = Math.max(0, Math.round(Number(ms) || 0) / 1000);
  var h = Math.floor(total / 3600);
  var m = Math.floor((total % 3600) / 60);
  var s = Math.floor(total % 60);
  if (h) return h + ':' + pad2(m) + ':' + pad2(s);
  return m + ':' + pad2(s);
}

export function fmtBytes(bytes) {
  var n = Number(bytes) || 0;
  if (n <= 0) return '0 MB';
  if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}