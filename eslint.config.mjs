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
 * The second rule below keeps state writes in app/actions/* (W2.1). `ui` and
 * `status` are frozen after every transition, so a write that slips past the
 * rule still throws at runtime; the log is too large to freeze and is guarded
 * by the rule alone.
 *
 * Debt still open (not yet enforceable, listed so it is not forgotten):
 *   - src/audio.js imported by app/keyer-link.js, operate.js, settings.js,
 *     log.js: the audio facade stays at the root until W2.3 routes its
 *     renderers through the shell. The facade itself imports
 *     ui/audio-panel.js, which is the crossing W2.3 closes.
 *   - ui/audio-panel.js imports ../state.js and ../audio.js: read-only, and
 *     the crossing W2.3 closes when the audio renderers move behind the shell.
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
  },
  {
    /* The store's slices are written through app/actions only. `log` is the
     * working copy, `ui` and `status` are frozen after each transition, so a
     * write that slips past this rule still throws at runtime. domain/model.js
     * builds a fresh log from a raw snapshot; its `db` is a local value, not
     * the store, and is exempt. */
    files: ['prototype/src/**/*.js'],
    ignores: [
      'prototype/src/app/actions/**',
      'prototype/src/app/store.js',
      'prototype/src/domain/**'
    ],
    rules: {
      'no-restricted-syntax': ['error',
        {
          selector: "AssignmentExpression[left.object.name='db']",
          message: 'Write the log through app/actions/log.js.'
        },
        {
          selector: "AssignmentExpression[left.object.object.name='db']",
          message: 'Write the log through app/actions/log.js.'
        },
        {
          selector: "UpdateExpression[argument.object.name='db']",
          message: 'Write the log through app/actions/log.js.'
        },
        {
          selector: "CallExpression[callee.object.object.name='db'][callee.property.name=/^(push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin)$/]",
          message: 'Write the log through app/actions/log.js.'
        },
        {
          selector: "AssignmentExpression[left.object.name='ui']",
          message: 'Write view state through app/actions/ui.js.'
        },
        {
          selector: "AssignmentExpression[left.object.object.name='ui']",
          message: 'Write view state through app/actions/ui.js.'
        },
        {
          selector: "UpdateExpression[argument.object.name='ui']",
          message: 'Write view state through app/actions/ui.js.'
        },
        {
          selector: "AssignmentExpression[left.object.name='status']",
          message: 'Write status through app/actions/status.js.'
        }
      ]
    }
  }
];
