/* W2.3: the render-count probe.
 *
 * Repaints are named by effects and counted by the shell. A commit may repaint
 * the transcript and the QSO bar; a review step may repaint the pane and the
 * two rows whose selection changed, and must not rebuild the list.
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

test('one commit repaints the transcript and the QSO bar only', async ({ page }) => {
  await page.evaluate(() => window.__logger.resetRenderCounts());

  const input = page.locator('#input');
  await input.fill('KN7ABC 599');
  await input.press('Enter');
  await expect(page.locator('#transcript')).toContainText('KN7ABC 599');

  const counts = await page.evaluate(() => window.__logger.renderCounts());
  expect(counts).toEqual({ transcript: 1, qsoBar: 1 });
});

test('stepping through review does not rebuild the transcript', async ({ page }) => {
  const input = page.locator('#input');
  await input.fill('FIRST LINE DE KN7ABC');
  await input.press('Enter');
  await input.fill('SECOND LINE DE KN7ABC');
  await input.press('Enter');
  await input.press('ArrowUp');

  await page.evaluate(() => {
    window.__logger.resetRenderCounts();
    window.__transcriptMutations = 0;
    window.__classMutations = 0;
    window.__transcriptObserver = new MutationObserver((records) => {
      records.forEach((record) => {
        if (record.type === 'childList') window.__transcriptMutations += 1;
        else window.__classMutations += 1;
      });
    });
    window.__transcriptObserver.observe(document.getElementById('transcript'), {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class']
    });
  });

  await page.locator('#lineText').press('ArrowUp');
  await expect(page.locator('#lineText')).toHaveValue('FIRST LINE DE KN7ABC');

  const probe = await page.evaluate(() => {
    window.__transcriptObserver.disconnect();
    return {
      mutations: window.__transcriptMutations,
      classMutations: window.__classMutations,
      counts: window.__logger.renderCounts()
    };
  });

  expect(probe.mutations).toBe(0);
  /* The row that lost the selection and the row that gained it. */
  expect(probe.classMutations).toBe(2);
  expect(probe.counts.transcript).toBeUndefined();
  expect(probe.counts.transcriptSelection).toBe(1);
  expect(probe.counts.linePane).toBe(1);
});
