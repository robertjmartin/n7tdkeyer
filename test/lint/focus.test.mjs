/* W2.5: focus is an effect, never a timer.
 *
 * `setTimeout(focusInput, 0)` and its cousins were ordering workarounds. The
 * shell now restores focus after a repaint, so the scan below is the guard: a
 * timer that focuses something is a regression in the focus policy.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = path.join(root, 'prototype', 'src');

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return files(full);
    return entry.name.endsWith('.js') ? [full] : [];
  });
}

test('no timer is used to move focus', () => {
  for (const file of files(src)) {
    const source = fs.readFileSync(file, 'utf8');
    const offense = /setTimeout\([\s\S]{0,240}?\.focus\(/.exec(source);
    assert.equal(offense, null, path.relative(root, file) + ' focuses from a timer');
  }
});
