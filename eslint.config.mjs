import importPlugin from 'eslint-plugin-import';

/* N7TD Logger — lint.
 *
 * The one rule enforced here is the dependency rule in refactor-plan.md §4:
 *
 *   ui ──▶ app ──▶ domain          app ──▶ platform
 *                        domain ──▶ (nothing)
 *
 * Module paths are still partly flat: state.js, audio.js, the screen render
 * modules and serial.js sit at src/ until Phase 2 moves them. The rule is
 * therefore staged — it enforces every layer-to-layer direction that is
 * already meaningful, and the two known crossings left by earlier work are
 * listed below with the item that removes them.
 *
 * Debt still open (not yet enforceable, listed so it is not forgotten):
 *   - src/audio.js imported by app/keyer-link.js, operate.js, settings.js,
 *     log.js: the audio facade stays at the root until W2.3 routes its
 *     renderers through the shell. The facade itself imports
 *     ui/audio-panel.js, which is the crossing W2.3 closes.
 *   - ui/audio-panel.js imports ../state.js and ../audio.js: a read-only
 *     facade until the store arrives in W2.1.
 *   - src/serial.js is a platform module at the root; the platform zone
 *     excepts it until it moves to platform/serial/.
 */

export default [
  {
    ignores: ['dist/**', 'node_modules/**', 'mockup/**']
  },
  {
    files: ['prototype/src/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module'
    },
    plugins: { import: importPlugin },
    rules: {
      'import/no-restricted-paths': ['error', {
        basePath: 'prototype/src',
        zones: [
          /* domain is pure: it may import nothing but domain. */
          {
            target: './domain',
            from: ['./app', './platform', './ui', './main.js', './app.js', './repository.js', './serial.js', './state.js', './audio.js', './composer.js', './diagnostics.js', './linepane.js', './log.js', './operate.js', './sessions.js', './settings.js', './transcript.js']
          },
          /* platform may import domain and platform; serial.js is the one
           * root module it still reaches (it becomes platform/serial/). */
          {
            target: './platform',
            from: ['./app', './ui', './main.js', './app.js', './audio.js', './composer.js', './diagnostics.js', './linepane.js', './log.js', './operate.js', './repository.js', './sessions.js', './settings.js', './state.js', './transcript.js']
          },
          /* ui may read app and domain; never platform directly. */
          {
            target: './ui',
            from: ['./platform']
          },
          /* Nothing imports ui. app/keyer-link.js still reads the DOM helper
           * from ui/dom.js; W2.3 moves that read into the shell. */
          {
            target: './app',
            from: ['./ui'],
            except: ['./dom.js']
          }
        ]
      }]
    }
  }
];
