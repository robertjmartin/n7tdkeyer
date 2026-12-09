/* Screen-reader behaviour of the transcript.
 *
 * The list used to be `aria-live="polite"`, so every re-render re-announced up
 * to 400 lines. One hidden status line now speaks only the line that arrived.
 */

'use strict';

const { test, expect } = require('@playwright/test');
const { collectErrors, expectNoErrors, openApp, startSession } = require('./helpers');

let errors = [];

test.beforeEach(async ({ page }) => {
  errors = collectErrors(page);
  await openApp(page);
  await startSession(page);
});

test.afterEach(async () => {
  expectNoErrors(errors);
});

test('the transcript is not a live region', async ({ page }) => {
  await expect(page.locator('#transcript')).not.toHaveAttribute('aria-live', /.+/);
  await expect(page.locator('#transcript')).toHaveAttribute('aria-label', 'Transcript');
});

test('only the newest line is announced, and a re-render stays quiet', async ({ page }) => {
  const live = page.locator('#liveRegion');
  await expect(live).toHaveAttribute('role', 'status');
  await expect(live).toHaveAttribute('aria-live', 'polite');

  const input = page.locator('#input');
  await input.fill('KN7ABC 599');
  await input.press('Enter');
  await expect(live).toHaveText('RX KN7ABC 599');

  /* Selecting a line re-renders the transcript; nothing new was said. */
  await input.press('ArrowUp');
  await expect(page.locator('#linePane')).toBeVisible();
  await expect(live).toHaveText('RX KN7ABC 599');

  /* A notice speaks as itself, without a direction tag. */
  await page.locator('#lineText').press('Escape');
  await input.fill('KN7ABC 599 599');
  await input.press('Control+Enter');
  await expect(live).toHaveText('QSO opened · KN7ABC');
});
