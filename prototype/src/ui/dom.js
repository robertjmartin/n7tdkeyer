/* N7TD Logger — DOM and download helpers.
 * The only place that touches the document outside a component. */

export function $(sel) { return document.querySelector(sel); }

export function $$(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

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
