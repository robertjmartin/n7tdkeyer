/* Behaviour suite for the prototype.
 *
 * Drives the real page in headless Chromium so the keyboard model, focus
 * handling and persistence are checked as the operator experiences them.
 * Uses the system Chromium so no browser download is needed.
 */

'use strict';

const { defineConfig } = require('@playwright/test');

const PORT = 8137;

module.exports = defineConfig({
  testDir: './test/ui',
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  expect: { timeout: 5000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:' + PORT,
    acceptDownloads: true,
    trace: 'off',
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
      /* Session audio needs a microphone. Chromium's fake input lets the audio
       * tests record a real stream and save real chunks; the UI flags keep the
       * permission prompt out of the way. No other test depends on a mic. */
      args: [
        '--no-sandbox',
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream'
      ]
    }
  },
  webServer: {
    command: 'python3 -m http.server ' + PORT + ' --bind 127.0.0.1 --directory prototype',
    url: 'http://127.0.0.1:' + PORT + '/',
    reuseExistingServer: true,
    timeout: 20000
  }
});
