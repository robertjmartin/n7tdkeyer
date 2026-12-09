/* Vite for the prototype: dev server on the same port the behaviour suite
 * uses, and a static production build in dist/ that runs from any path. */

import { defineConfig } from 'vite';

export default defineConfig({
  root: 'prototype',
  base: './',
  server: { port: 8137, strictPort: true },
  build: { outDir: '../dist', emptyOutDir: true }
});
