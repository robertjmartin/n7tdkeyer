/* Boot, empty state and session entry. */

'use strict';

const { test, expect } = require('@playwright/test');
const { collectErrors, expectNoErrors, openApp, startSession } = require('./helpers');

let errors = [];

test.beforeEach(async ({ page }) => {
  errors = collectErrors(page);
});

test.afterEach(async () => {
  expectNoErrors(errors);
});

test('boots into Sessions with an empty, explainable log', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#screen-sessions')).toHaveClass(/is-on/);
  await expect(page.locator('#activeSession')).toContainText('No active session');
  await expect(page.locator('#sessionList')).toContainText('No other sessions yet');
  await expect(page.locator('#bootStatus')).toHaveCount(0);
});

test('a session starts in Operate with the composer focused', async ({ page }) => {
  await openApp(page);
  await startSession(page);
  await expect(page.locator('#screen-operate')).toHaveClass(/is-on/);
  await expect(page.locator('#stationStrip')).toContainText('N7TD');
  await expect(page.locator('#stationStrip')).toContainText('K-1234');
  await expect(page.locator('#transcript')).toContainText('No traffic yet');
  await expect(page.locator('#input')).toBeFocused();
});

test('my call is required before a session starts', async ({ page }) => {
  await openApp(page);
  await page.locator('#newMyCall').fill('');
  await page.locator('#btnStartSession').click();
  await expect(page.locator('#toast')).toContainText('My call is required.');
  await expect(page.locator('#screen-sessions')).toHaveClass(/is-on/);
});

test('Diagnostics reports the storage persistence answer', async ({ page }) => {
  await openApp(page);
  await page.locator('#tabs [data-screen="diagnostics"]').click();
  await expect(page.locator('#diagMeta')).toContainText(/storage (persistent|best-effort)/);
});

test('Operate shows a gate and offers the way back with no session', async ({ page }) => {
  await openApp(page);
  await page.locator('#tabs [data-screen="operate"]').click();
  await expect(page.locator('#operateGate')).toBeVisible();
  await expect(page.locator('#operateGate')).toContainText('Enter a session first');
  await page.locator('#operateGate [data-go="sessions"]').click();
  await expect(page.locator('#screen-sessions')).toHaveClass(/is-on/);
});
