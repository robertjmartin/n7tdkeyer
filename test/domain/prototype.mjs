/* Loads the prototype's own modules for the domain tests.
 *
 * The point is to test the shipped files, not a copy of them. The domain
 * modules are DOM-free, so they import cleanly into Node once the few browser
 * globals they touch at load time exist. Nothing here reimplements logic.
 */

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const PROTOTYPE_DIR = path.resolve(HERE, '..', '..', 'prototype');
export const SRC_DIR = path.join(PROTOTYPE_DIR, 'src');

/* Fixed wall clock, so ADIF and sidecar timestamps are golden-testable. */
export const FIXED_NOW = Date.UTC(2026, 11, 9, 12, 0, 0);

const RealDate = Date;

class FixedDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(FIXED_NOW);
    else super(...args);
  }
  static now() { return FIXED_NOW; }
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

let loaded = null;

export async function loadPrototype() {
  if (loaded) return loaded;

  globalThis.Date = FixedDate;
  globalThis.window = globalThis;
  globalThis.document = documentStub();
  globalThis.localStorage = storageStub();
  /* state.js registers its pagehide flush at load time. */
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};

  const load = (file) => import(pathToFileURL(path.join(SRC_DIR, file)).href);
  const [format, model, repository, state, selectors, parse, exporter] = await Promise.all([
    load('domain/format.js'), load('domain/model.js'), load('repository.js'), load('state.js'),
    load('app/selectors.js'), load('domain/parse.js'), load('domain/export/index.js')
  ]);

  const api = Object.assign({}, format, model, repository, parse, exporter, state, selectors);
  /* `db` is replaced at boot, so the harness reads it live. */
  Object.defineProperty(api, 'db', { get: () => state.db, enumerable: true });
  loaded = api;
  return api;
}
