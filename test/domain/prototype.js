/* Loads the prototype's own sources into a Node VM.
 *
 * The point is to test the shipped files, not a copy of them: the domain
 * modules are already DOM-free (util.js only *calls* DOM helpers), so they run
 * here with a clock and a document stub. Nothing in this harness reimplements
 * prototype logic.
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PROTOTYPE_DIR = path.resolve(__dirname, '..', '..', 'prototype');
const JS_DIR = path.join(PROTOTYPE_DIR, 'js');

/* Fixed wall clock, so ADIF and sidecar timestamps are golden-testable. */
const FIXED_NOW = Date.UTC(2026, 11, 9, 12, 0, 0);

/* Files are loaded in index.html order, minus the ones that render. */
const DOMAIN_FILES = ['util.js', 'repository.js', 'state.js', 'parse.js', 'export.js'];

function fixedDate() {
  return class FixedDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(FIXED_NOW);
      else super(...args);
    }
    static now() { return FIXED_NOW; }
  };
}

function documentStub() {
  return {
    documentElement: { style: { setProperty() {} }, dataset: {} },
    body: { appendChild() {}, removeChild() {} },
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({ style: {}, appendChild() {} }),
    addEventListener() {},
    removeEventListener() {}
  };
}

function storageStub() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key)
  };
}

function loadPrototype(files) {
  const sandbox = {
    console,
    TextEncoder,
    URL,
    Date: fixedDate(),
    setTimeout,
    clearTimeout,
    document: documentStub(),
    localStorage: storageStub(),
    /* state.js registers its pagehide flush at load time. */
    addEventListener() {},
    removeEventListener() {}
  };
  /* state.js opens `new window.LoggerRepository()` at load time. */
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  const context = vm.createContext(sandbox);
  (files || DOMAIN_FILES).forEach((file) => {
    const source = fs.readFileSync(path.join(JS_DIR, file), 'utf8');
    vm.runInContext(source, context, { filename: file });
  });
  return context;
}

module.exports = { loadPrototype, FIXED_NOW, PROTOTYPE_DIR, JS_DIR, DOMAIN_FILES };
