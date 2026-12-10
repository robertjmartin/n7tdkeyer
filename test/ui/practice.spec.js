/* Practice mode: a whole run in the browser.
 *
 * Start a run, send a CQ over the simulated Keyer, hear a pileup, answer one
 * caller, copy their report with a mistake, close and log the QSO. The tone
 * itself is not audible in headless Chromium; the scheduled reply is asserted
 * through the practice slice.
 */

'use strict';

const { test, expect } = require('@playwright/test');
const { collectErrors, expectNoErrors, openApp } = require('./helpers');

let errors = [];

test.beforeEach(async ({ page }) => {
  errors = collectErrors(page);
  await openApp(page);
});

test.afterEach(async () => {
  expectNoErrors(errors);
});

async function setRange(page, selector, value) {
  await page.locator(selector).evaluate((el, next) => {
    el.value = String(next);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

test('a pileup of one never hears a second caller', async ({ page }) => {
  test.setTimeout(60000);

  const tab = page.locator('.tab[data-screen="practice"]');
  await tab.click();
  await setRange(page, '#pPileup', 1);
  await setRange(page, '#pPool', 8);
  await setRange(page, '#pPatience', 60);
  await page.locator('#btnPracticeStart').click();
  await expect(page.locator('#stationStrip')).toContainText('Ready', { timeout: 10000 });

  await page.locator('#input').fill('CQ POTA DE N7TD N7TD K');
  await page.locator('#input').press('Shift+Enter');
  await expect(page.locator('#practiceStrip')).toContainText('1 waiting', { timeout: 20000 });

  /* `?` asks the whole band, but the pileup has room for one caller. */
  await page.locator('#input').fill('?');
  await page.locator('#input').press('Shift+Enter');
  await page.waitForTimeout(3000);
  const waiting = await page.evaluate(() => window.__logger.practiceState.waiting.length);
  expect(waiting).toBe(1);
});

test('a practice run hears callers, checks a copy and logs the QSO', async ({ page }) => {
  test.setTimeout(90000);

  await page.locator('.tab[data-screen="practice"]').click();
  await expect(page.locator('#screen-practice')).toHaveClass(/is-on/);

  await setRange(page, '#pPileup', 2);
  await setRange(page, '#pPool', 2);
  await setRange(page, '#pPatience', 60);
  await page.locator('#btnPracticeStart').click();

  await expect(page.locator('#operateBody')).toBeVisible();
  await expect(page.locator('#practiceStrip')).toBeVisible();
  await expect(page.locator('#practiceStrip')).toContainText('ready');
  await expect(page.locator('#stationStrip')).toContainText('Ready', { timeout: 10000 });

  await page.locator('#input').fill('CQ POTA DE N7TD N7TD K');
  await page.locator('#input').press('Shift+Enter');

  await expect(page.locator('#practiceStrip')).toContainText('2 waiting', { timeout: 20000 });
  const waiting = await page.evaluate(() => window.__logger.practiceState.waiting.map((entry) => entry.call));
  expect(waiting.length).toBe(2);

  /* A bare `?` asks the whole band again: the callers already in the pileup
   * send their calls once more and their patience clocks restart. */
  const before = await page.evaluate(() => window.__logger.practiceState.waiting.map((entry) => entry.until));
  await page.locator('#input').fill('?');
  await page.locator('#input').press('Shift+Enter');
  await page.waitForFunction((prev) => {
    const state = window.__logger.practiceState;
    return state.waiting.length === 2 &&
      state.waiting.every((entry, i) => entry.until !== prev[i]);
  }, before, { timeout: 20000 });

  const call = waiting[0];
  await page.locator('#input').fill(call + ' 559 559 BK');
  await page.locator('#input').press('Shift+Enter');

  /* The last re-sent call was still unheard when the answer was sent, so it
   * is written back as an RX line marked missed — text kept, not copied. */
  const missedLine = page.locator('#transcript .line.dir-rx.is-missed').last();
  await expect(missedLine).toContainText('[' + waiting[1] + ']');

  await expect(page.locator('#practiceStrip')).toContainText('copy their report', { timeout: 15000 });
  const expected = await page.evaluate(() => window.__logger.practiceState.pending.expected);
  /* Most callers are hunters, so the exchange token is usually a state. */
  expect(expected).toMatch(/^GA UR 559 559 \S+ BK$/);

  await page.locator('#input').fill(expected.replace(' BK', ''));
  await page.locator('#input').press('Enter');
  await expect(page.locator('#practiceStrip')).toContainText('Copy');
  await expect(page.locator('#practiceStrip')).toContainText('missing');

  const copyLine = page.locator('#transcript .line.dir-rx').last();
  await expect(copyLine.locator('.copy-missing')).toHaveText('[BK]');
  await expect(copyLine).toContainText('559');

  await page.locator('#input').fill('TU 73');
  await page.locator('#input').press('Shift+Enter');
  await expect(page.locator('#practiceStrip')).toContainText('log it', { timeout: 15000 });

  /* Logging with the close still uncopied closes the chance to type it, so
   * the close is written back as a missed RX line owned by the new QSO. */
  const close = await page.evaluate(() => window.__logger.practiceState.pending.expected);
  await page.locator('#input').press('Control+Enter');

  await expect(page.locator('#transcript')).toContainText('QSO logged');
  const missedClose = page.locator('#transcript .line.dir-rx.is-missed').last();
  await expect(missedClose).toContainText('[' + close.split(/\s+/)[0] + ']');

  const logged = await page.evaluate(() => {
    const lines = window.__logger.db.lines.filter((line) => line.missed);
    const last = lines[lines.length - 1];
    return { text: last.text, qsoId: last.qsoId };
  });
  expect(logged.text).toBe(close);
  expect(logged.qsoId).toBeTruthy();

  const score = await page.evaluate(() => window.__logger.practiceState.score);
  expect(score.qsos).toBe(1);
  expect(score.lines).toBe(1);
  expect(score.errors).toBe(1);
});
