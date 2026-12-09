/* The Keyer link, end to end, over the simulated adapter.
 *
 * This is the path a refactor is most likely to break: serial framing, the
 * handshake, the send queue, TXAPP ink and the diagnostics monitor. The
 * simulated adapter answers the same frames the firmware does, so no hardware
 * is involved.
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

async function connectSimulatedKeyer(page) {
  await page.locator('#input').press('Alt+4');
  await expect(page.locator('#screen-settings')).toHaveClass(/is-on/);

  /* 50 WPM keeps the simulated keying short enough for a test. */
  await page.locator('#sWpm').evaluate((el) => {
    el.value = '50';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('#sPort').selectOption('usbserial-1420');
  await expect(page.locator('#keyerBadge')).toContainText('ready', { timeout: 10000 });
}

test('the simulated Keyer connects and reports ready', async ({ page }) => {
  await connectSimulatedKeyer(page);
  await expect(page.locator('#keyerBadge')).toContainText('simulated · ready');

  await page.locator('#input').press('Alt+1');
  await expect(page.locator('#stationStrip [data-action="keyer"]')).toHaveAttribute('data-state', 'ready');
  await expect(page.locator('#stationStrip')).toContainText('Keyer Ready');
  await expect(page.locator('#stationStrip')).toContainText('50 WPM');
});

test('a send is keyed, inked and logged as a TX line', async ({ page }) => {
  await connectSimulatedKeyer(page);
  await page.locator('#input').press('Alt+1');

  const input = page.locator('#input');
  await input.fill('CQ TEST DE N7TD');
  await input.press('Shift+Enter');

  /* The line exists immediately, grey, and is inked as TXAPP frames arrive. */
  await expect(page.locator('#transcript .line.dir-tx')).toHaveCount(1);
  await expect(page.locator('#transcript .line.dir-tx')).toContainText('CQ TEST DE N7TD');
  await expect(page.locator('#transcript .line.dir-tx .pending')).toHaveCount(0, { timeout: 20000 });

  /* Nothing is left in flight, and the composer is ready for the next line. */
  await expect(page.locator('#stationStrip [data-action="keyer"]')).toHaveAttribute('data-state', 'ready');
  await expect(input).toHaveValue('');
  await expect(input).toBeFocused();
});

test('the frame monitor shows both directions of the exchange', async ({ page }) => {
  await connectSimulatedKeyer(page);
  await page.locator('#input').press('Alt+1');

  await page.locator('#input').fill('TEST DE N7TD');
  await page.locator('#input').press('Shift+Enter');
  await expect(page.locator('#transcript .line.dir-tx .pending')).toHaveCount(0, { timeout: 20000 });

  await page.locator('#input').press('Alt+5');
  await expect(page.locator('#screen-diagnostics')).toHaveClass(/is-on/);
  await expect(page.locator('#diagLog')).toContainText('SEND');
  await expect(page.locator('#diagLog')).toContainText('TXAPP');
  await expect(page.locator('#diagLog')).toContainText('READY');
});
