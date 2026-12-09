/* Persistence contracts.
 *
 * The repository hashes and writes a snapshot later, in an async flush, so the
 * working copy must not be what it holds. And a page that is going away must
 * ask the repository to drain what an action just queued.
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

async function logQso(page) {
  const input = page.locator('#input');
  await input.fill('KN7ABC 599 599');
  await input.press('Control+Enter');
  await input.fill('KN7ABC 579 DM42');
  await input.press('Control+Enter');
  await expect(page.locator('#toast')).toContainText('Logged KN7ABC');
}

test('a save writes a snapshot, not a live reference', async ({ page }) => {
  await logQso(page);

  /* Save, then mutate the working copy before the async write runs. What was
   * saved is what must be persisted. */
  await page.evaluate(() => {
    window.__logger.save();
    window.__logger.db.qsos[0].call = 'MUTATED';
    return window.__logger.flush();
  });

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-logger-ready', '1');
  await page.locator('#input').press('Alt+3');
  await expect(page.locator('#qsoBody')).toContainText('KN7ABC');
  await expect(page.locator('#qsoBody')).not.toContainText('MUTATED');
});

test('pagehide asks the repository to drain', async ({ page }) => {
  const calls = await page.evaluate(() => {
    let count = 0;
    const repo = window.__logger.repo;
    const original = repo.flush;
    repo.flush = function () {
      count += 1;
      return original.call(repo);
    };
    window.dispatchEvent(new Event('pagehide'));
    return count;
  });
  expect(calls).toBe(1);
});
