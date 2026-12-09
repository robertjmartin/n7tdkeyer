import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/* The dependency rule in refactor-plan.md §4 is only real if the check fails
 * on a bad import. Each test lints a snippet through stdin, so nothing is
 * written into src/ and the probe cannot leak into a build. */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const eslint = path.join(root, 'node_modules/eslint/bin/eslint.js');

function lint(source, filename) {
  return spawnSync(process.execPath, [eslint, '--stdin', '--stdin-filename', filename], {
    cwd: root,
    input: source,
    encoding: 'utf8'
  });
}

function assertRejected(source, filename, rule) {
  var result = lint(source, filename);
  assert.equal(result.status, 1, 'expected a lint error for ' + filename + '\n' + result.stdout);
  assert.match(result.stdout, new RegExp(rule || 'no-restricted-paths'));
}

test('domain may not import the UI', function () {
  assertRejected("import { $ } from '../ui/dom.js';\nexport const probe = $;\n", 'prototype/src/domain/probe.js');
});

test('domain may not import platform', function () {
  assertRejected("import { Player } from '../platform/audio/player.js';\nexport const probe = Player;\n", 'prototype/src/domain/probe.js');
});

test('platform may not import the UI', function () {
  assertRejected("import { $ } from '../ui/dom.js';\nexport const probe = $;\n", 'prototype/src/platform/probe.js');
});

test('platform may not import app', function () {
  assertRejected("import { activeSession } from '../app/selectors.js';\nexport const probe = activeSession;\n", 'prototype/src/platform/probe.js');
});

test('ui may not import platform', function () {
  assertRejected("import { Player } from '../platform/audio/player.js';\nexport const probe = Player;\n", 'prototype/src/ui/probe.js');
});

test('app may not import ui (except the dom helper)', function () {
  assertRejected("import { bindOperate } from '../ui/screens/operate/bind.js';\nexport const probe = bindOperate;\n", 'prototype/src/app/probe.js');
});

test('a legal same-layer import passes', function () {
  var result = lint("import { pad2 } from './format.js';\nexport const probe = pad2;\n", 'prototype/src/domain/probe.js');
  assert.equal(result.status, 0, result.stdout);
});

/* W2.1: the store's slices are written only through app/actions. */

test('a module may not write the log', function () {
  assertRejected("import { db } from './state.js';\nexport function probe() { db.lines = []; }\n", 'prototype/src/composer.js', 'no-restricted-syntax');
});

test('a module may not push straight into the log', function () {
  assertRejected("import { db } from './state.js';\nexport function probe(line) { db.lines.push(line); }\n", 'prototype/src/composer.js', 'no-restricted-syntax');
});

test('a module may not write the view state', function () {
  assertRejected("import { ui } from '../../../state.js';\nexport function probe() { ui.screen = 'log'; }\n", 'prototype/src/ui/screens/log/bind.js', 'no-restricted-syntax');
});

test('an action may write its slice', function () {
  var result = lint("export function probe(db) { db.lines = []; }\n", 'prototype/src/app/actions/probe.js');
  assert.equal(result.status, 0, result.stdout);
});
