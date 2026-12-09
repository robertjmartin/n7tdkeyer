/* Shared helpers for the behaviour suite.
 *
 * IndexedDB is per browser context, so every test starts from an empty log.
 */

'use strict';

const { expect } = require('@playwright/test');

/* Anything the page reports as an error is a failure: the prototype has no
 * expected console noise. */
function collectErrors(page) {
  const errors = [];
  page.on('pageerror', (err) => errors.push('pageerror: ' + err.message));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const url = (msg.location() && msg.location().url) || '';
    /* The prototype ships no favicon, so the browser's automatic request
     * 404s on every load. That is the only tolerated console error. */
    if (url.endsWith('/favicon.ico')) return;
    errors.push('console: ' + msg.text() + ' @ ' + url);
  });
  return errors;
}

function expectNoErrors(errors) {
  expect(errors).toEqual([]);
}

async function openApp(page) {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-logger-ready', '1');
}

async function startSession(page, options) {
  const opts = options || {};
  const call = opts.call || 'N7TD';
  const theirRef = opts.ref || 'K-1234';

  await expect(page.locator('#screen-sessions')).toHaveClass(/is-on/);
  await page.locator('#newMyCall').fill(call);
  await page.locator('#newRefs').fill(theirRef);
  await page.locator('#btnStartSession').click();

  await expect(page.locator('#operateBody')).toBeVisible();
  await expect(page.locator('#input')).toBeFocused();
}

/* save() is asynchronous and the page has no unload flush, so a reload can
 * outrun the write. Wait for the repository to drain before reloading. */
async function awaitPersisted(page) {
  await page.evaluate(() => (window.repo && window.repo.flush ? window.repo.flush() : null));
}

async function composerFill(page, text) {
  await page.locator('#input').fill(text);
}

async function openQso(page, text) {
  await composerFill(page, text);
  await page.locator('#input').press('Control+Enter');
}

async function logOpenQso(page, text) {
  await composerFill(page, text);
  await page.locator('#input').press('Control+Enter');
}

/* Step up into review until the pane shows an editable line. */
async function selectEditableLine(page) {
  for (let i = 0; i < 12; i++) {
    await page.locator('#input').press('ArrowUp');
    const editable = await page.locator('#lineText').count();
    if (editable) return;
  }
  throw new Error('no editable line reached by the up arrow');
}

async function selectedLineId(page) {
  return page.locator('#transcript .line.is-selected').first().getAttribute('data-line-id');
}

async function caretAtEnd(page) {
  return page.evaluate(() => {
    const el = document.getElementById('lineText');
    if (!el) return null;
    return { start: el.selectionStart, end: el.selectionEnd, length: el.value.length };
  });
}

module.exports = {
  collectErrors,
  expectNoErrors,
  openApp,
  startSession,
  awaitPersisted,
  composerFill,
  openQso,
  logOpenQso,
  selectEditableLine,
  selectedLineId,
  caretAtEnd
};
