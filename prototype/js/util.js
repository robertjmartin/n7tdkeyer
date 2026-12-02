/* N7TD Logger — prototype helpers.
 * DOM lookup, ids, UTC formatting, escaping and downloads. Classic
 * scripts with no build step, so these declarations are globals. */

'use strict';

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