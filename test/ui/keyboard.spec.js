/* Keyboard model and focus rules.
 *
 * These are the invariants in prototype/AGENTS.md, exercised in the real page:
 * the composer, arrows into and out of review, the caret, saves, screens and
 * the one composer field that must never carry a placeholder.
 */

'use strict';

const { test, expect } = require('@playwright/test');
const {
  collectErrors,
  expectNoErrors,
  openApp,
  startSession,
  awaitPersisted
} = require('./helpers');

let errors = [];

test.beforeEach(async ({ page }) => {
  errors = collectErrors(page);
  await openApp(page);
  await startSession(page);
});

test.afterEach(async () => {
  expectNoErrors(errors);
});

test('the composer carries no placeholder in either mode', async ({ page }) => {
  const input = page.locator('#input');
  expect(await input.getAttribute('placeholder')).toBeNull();
  await input.fill('KN7ABC');
  await input.press('Control+Enter');
  await expect(page.locator('#modeName')).toHaveText('QSO');
  expect(await input.getAttribute('placeholder')).toBeNull();
});

test('typing is uppercased and Enter commits an RX line', async ({ page }) => {
  const input = page.locator('#input');
  await input.fill('kn7abc 599');
  await expect(input).toHaveValue('KN7ABC 599');

  await input.press('Enter');
  await expect(page.locator('#transcript')).toContainText('KN7ABC 599');
  await expect(input).toHaveValue('');
  await expect(input).toBeFocused();
  await expect(page.locator('#dirPill')).toHaveText('RX');
});

test('Ctrl+Enter opens a QSO, the next one logs it', async ({ page }) => {
  const input = page.locator('#input');

  await input.fill('KN7ABC 599 599');
  await input.press('Control+Enter');

  await expect(page.locator('#modeName')).toHaveText('QSO');
  await expect(page.locator('#modeSub')).toHaveText('KN7ABC');
  await expect(page.locator('#qsoBar')).toBeVisible();
  await expect(page.locator('#qsoBar')).toContainText('Parsed from the transcript');
  await expect(page.locator('#transcript')).toContainText('QSO opened · KN7ABC');

  await input.fill('KN7ABC 579 DM42');
  await input.press('Control+Enter');

  await expect(page.locator('#qsoBar')).toBeHidden();
  await expect(page.locator('#modeName')).toHaveText('CQ');
  await expect(page.locator('#transcript')).toContainText('QSO logged · KN7ABC');
  await expect(page.locator('#toast')).toContainText('Logged KN7ABC');
  await expect(input).toBeFocused();
});

test('Shift+Enter sends, and reports a disconnected Keyer', async ({ page }) => {
  const input = page.locator('#input');
  await input.fill('CQ TEST DE N7TD');
  await input.press('Shift+Enter');
  await expect(page.locator('#toast')).toContainText('Keyer is disconnected');
  /* Nothing was sent, so the line is still in the composer. */
  await expect(input).toHaveValue('CQ TEST DE N7TD');
});

test('Ctrl+1 macros are live and report a disconnected Keyer', async ({ page }) => {
  await page.locator('#input').press('Control+1');
  await expect(page.locator('#toast')).toContainText('Keyer is disconnected');
});

test('the up arrow enters review, caret at the end, focus in the pane', async ({ page }) => {
  const input = page.locator('#input');
  await input.fill('KN7ABC 599');
  await input.press('Enter');

  await input.press('ArrowUp');
  /* The newest line is the RX line itself. */
  await expect(page.locator('#linePane')).toBeVisible();
  await expect(page.locator('#composer')).toBeHidden();
  await expect(page.locator('#lineText')).toBeFocused();
  const caret = await page.evaluate(() => {
    const el = document.getElementById('lineText');
    return [el.selectionStart, el.selectionEnd, el.value.length];
  });
  expect(caret[0]).toBe(caret[2]);
  expect(caret[1]).toBe(caret[2]);
});

test('arrows step through the log and keep the caret at the end', async ({ page }) => {
  const input = page.locator('#input');
  await input.fill('FIRST LINE DE KN7ABC');
  await input.press('Enter');
  await input.fill('SECOND LINE DE KN7ABC');
  await input.press('Enter');

  await input.press('ArrowUp');
  await expect(page.locator('#lineText')).toHaveValue('SECOND LINE DE KN7ABC');

  const first = await page.locator('#transcript .line.is-selected').getAttribute('data-line-id');
  await page.locator('#lineText').press('ArrowUp');
  await expect(page.locator('#lineText')).toHaveValue('FIRST LINE DE KN7ABC');
  const second = await page.locator('#transcript .line.is-selected').getAttribute('data-line-id');
  expect(second).not.toBe(first);

  const caret = await page.evaluate(() => {
    const el = document.getElementById('lineText');
    return el.selectionStart === el.value.length;
  });
  expect(caret).toBe(true);
});

test('dirty text keeps the arrows for the caret', async ({ page }) => {
  const input = page.locator('#input');
  await input.fill('FIRST LINE DE KN7ABC');
  await input.press('Enter');
  await input.fill('SECOND LINE DE KN7ABC');
  await input.press('Enter');

  await input.press('ArrowUp');
  const before = await page.locator('#transcript .line.is-selected').getAttribute('data-line-id');

  await page.locator('#lineText').press('End');
  await page.keyboard.type(' EXTRA');
  await expect(page.locator('#lineText')).toHaveValue('SECOND LINE DE KN7ABC EXTRA');

  await page.locator('#lineText').press('ArrowUp');
  const after = await page.locator('#transcript .line.is-selected').getAttribute('data-line-id');
  expect(after).toBe(before);
  await expect(page.locator('#lineText')).toHaveValue('SECOND LINE DE KN7ABC EXTRA');
});

test('Esc leaves review and returns to the composer', async ({ page }) => {
  const input = page.locator('#input');
  await input.fill('KN7ABC 599');
  await input.press('Enter');
  await input.press('ArrowUp');
  await expect(page.locator('#linePane')).toBeVisible();

  await page.locator('#lineText').press('Escape');
  await expect(page.locator('#linePane')).toBeHidden();
  await expect(page.locator('#composer')).toBeVisible();
  await expect(page.locator('#input')).toBeFocused();
});

test('the down arrow past the last line hands the keyboard back', async ({ page }) => {
  const input = page.locator('#input');
  await input.fill('KN7ABC 599');
  await input.press('Enter');
  await input.press('ArrowUp');

  await page.locator('#lineText').press('ArrowDown');
  await expect(page.locator('#linePane')).toBeHidden();
  await expect(page.locator('#input')).toBeFocused();
});

test('saving an edit appends a correction and refocuses the editor', async ({ page }) => {
  const input = page.locator('#input');
  await input.fill('KN7ABC 599');
  await input.press('Enter');
  await input.press('ArrowUp');

  await page.locator('#lineText').press('End');
  await page.keyboard.type(' AGN');
  await page.locator('#lineText').press('Enter');

  await expect(page.locator('#toast')).toContainText('Correction saved.');
  /* One transcript row, now the correction: the original record is still in
   * the log and the chain resolves to the newer one. */
  await expect(page.locator('#transcript .line')).toHaveCount(1);
  await expect(page.locator('#transcript .line.is-corrected')).toContainText('KN7ABC 599 AGN');
  await expect(page.locator('#transcript .line button.corrected')).toBeVisible();
  await expect(page.locator('#lineText')).toBeFocused();

  /* Known defect, locked so it cannot change unnoticed: the selection still
   * points at the superseded record, so the pane keeps showing the old text
   * and the row loses its selected highlight. Fix deliberately (W2.4). */
  await expect(page.locator('#lineText')).toHaveValue('KN7ABC 599');
});

test('a note can be inserted after a line and saved in place', async ({ page }) => {
  const input = page.locator('#input');
  await input.fill('KN7ABC 599');
  await input.press('Enter');
  await input.press('ArrowUp');

  await page.locator('[data-action="line-note-after"]').click();
  await expect(page.locator('#lineText')).toBeFocused();
  await page.keyboard.type('strong signal');
  await page.locator('#lineText').press('Enter');

  await expect(page.locator('#toast')).toContainText('Line updated.');
  await expect(page.locator('#transcript')).toContainText('STRONG SIGNAL');
});

test('Alt+1…5 switch screens from the keyboard', async ({ page }) => {
  const screens = [
    ['Alt+2', 'sessions'],
    ['Alt+3', 'log'],
    ['Alt+4', 'settings'],
    ['Alt+5', 'diagnostics'],
    ['Alt+1', 'operate']
  ];
  for (const [key, screen] of screens) {
    await page.locator('#input').press(key);
    await expect(page.locator('#screen-' + screen)).toHaveClass(/is-on/);
  }
});

test('Tab does not escape the composer', async ({ page }) => {
  const input = page.locator('#input');
  await input.press('Tab');
  await expect(input).toBeFocused();
});

test('a logged QSO survives a reload', async ({ page }) => {
  const input = page.locator('#input');
  await input.fill('KN7ABC 599 599');
  await input.press('Control+Enter');
  await input.fill('KN7ABC 579 DM42');
  await input.press('Control+Enter');
  await expect(page.locator('#toast')).toContainText('Logged KN7ABC');

  await awaitPersisted(page);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-logger-ready', '1');
  await expect(page.locator('#operateBody')).toBeVisible();
  await expect(page.locator('#transcript')).toContainText('QSO logged · KN7ABC');

  await page.locator('#input').press('Alt+3');
  await expect(page.locator('#screen-log')).toHaveClass(/is-on/);
  await expect(page.locator('#qsoBody tr')).toHaveCount(1);
  await expect(page.locator('#qsoBody')).toContainText('KN7ABC');
});
