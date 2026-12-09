/* Session audio, end to end on the real recorder.
 *
 * Session audio is still being built, so these are deliberately high level:
 * they protect the bookkeeping a refactor is most likely to break — a take
 * opens from the chip, chunks reach the separate audio database, pausing
 * closes the take, the take list comes back after a reload, and leaving a
 * session ends the take instead of leaking it. The audio itself is not judged,
 * only the records around it.
 *
 * Chromium runs with a fake microphone (see playwright.config.js), so a real
 * MediaRecorder and a real AudioContext are used throughout.
 */

'use strict';

const { test, expect } = require('@playwright/test');
const { collectErrors, expectNoErrors, openApp, startSession } = require('./helpers');

const CHIP = '#stationStrip [data-action="audio"]';

let errors = [];

test.beforeEach(async ({ page }) => {
  errors = collectErrors(page);
  await openApp(page);
  await startSession(page);
});

test.afterEach(async () => {
  expectNoErrors(errors);
});

/* The audio database is separate from the log by design. Read it from the page
 * so the test sees what the recorder wrote, not what the UI says about it.
 * Opening at the app's own version keeps a read from creating a storeless
 * database if it runs first. */
function audioRows(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('n7td-audio', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('takes', { keyPath: 'id' });
      const chunks = db.createObjectStore('chunks', { keyPath: 'key' });
      chunks.createIndex('takeId', 'takeId', { unique: false });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(['takes', 'chunks'], 'readonly');
      const takes = tx.objectStore('takes').getAll();
      const chunks = tx.objectStore('chunks').getAll();
      tx.oncomplete = () => {
        resolve({
          takes: (takes.result || []).map((take) => ({
            id: take.id,
            sessionId: take.sessionId,
            mimeType: take.mimeType,
            durationMs: take.durationMs,
            bytes: take.bytes,
            endedAt: take.endedAt,
            endReason: take.endReason
          })),
          chunks: (chunks.result || []).map((chunk) => ({
            key: chunk.key,
            takeId: chunk.takeId,
            seq: chunk.seq,
            fromMs: chunk.fromMs,
            toMs: chunk.toMs,
            size: chunk.blob ? chunk.blob.size : 0
          }))
        });
      };
    };
  }));
}

function activeSessionId(page) {
  return page.evaluate(() => window.__logger.db.activeSessionId);
}

/* Recording is on by default, so one click on the strip chip opens a take. */
async function startRecording(page) {
  await page.locator(CHIP).click();
  await expect(page.locator(CHIP)).toHaveAttribute('data-state', 'rec');
}

test('recording opens a take and stores chunks in its own database', async ({ page }) => {
  const sessionId = await activeSessionId(page);

  await expect(page.locator(CHIP)).toHaveAttribute('data-state', 'off');
  await expect(page.locator(CHIP)).toContainText('No audio');

  await startRecording(page);
  await expect(page.locator('#transcript')).toContainText('Recording · session audio on');

  /* The first one-second chunk opens the window; the take carries its bytes. */
  await expect.poll(async () => (await audioRows(page)).chunks.length, { timeout: 20000 })
    .toBeGreaterThan(0);

  const during = await audioRows(page);
  expect(during.takes).toHaveLength(1);
  expect(during.takes[0].bytes).toBeGreaterThan(0);
  expect(during.takes[0].sessionId).toBe(sessionId);
  expect(during.takes[0].endedAt).toBeNull();
  expect(during.takes[0].mimeType).toMatch(/^audio\//);
  expect(during.chunks.length).toBeGreaterThan(0);
  expect(during.chunks[0].fromMs).toBe(0);
  expect(during.chunks[0].size).toBeGreaterThan(0);

  /* Pausing is the one end the operator asks for: the take closes, and the
   * playback bar appears for the audio now in the session. */
  await page.locator(CHIP).click();
  await expect(page.locator(CHIP)).toHaveAttribute('data-state', 'paused');
  await expect(page.locator('#playbackBar')).toBeVisible();

  await expect.poll(async () => {
    const { takes } = await audioRows(page);
    return takes[0].endReason;
  }, { timeout: 10000 }).toBe('manual');

  const after = await audioRows(page);
  expect(after.takes[0].endedAt).toBeTruthy();
  expect(after.takes[0].durationMs).toBeGreaterThan(0);
  expect(after.chunks.every((chunk) => chunk.takeId === after.takes[0].id)).toBe(true);
  expect(after.chunks.every((chunk) => chunk.toMs != null)).toBe(true);
});

test('the take list survives a reload', async ({ page }) => {
  await startRecording(page);
  await expect.poll(async () => (await audioRows(page)).chunks.length, { timeout: 20000 })
    .toBeGreaterThan(0);

  await page.locator(CHIP).click();
  await expect(page.locator(CHIP)).toHaveAttribute('data-state', 'paused');
  await expect.poll(async () => (await audioRows(page)).takes[0].endedAt, { timeout: 10000 })
    .toBeTruthy();

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-logger-ready', '1');
  await expect(page.locator('#stationStrip')).toContainText('N7TD');

  /* Hydrating a finished take is not "recording": the chip stays paused. */
  await expect(page.locator(CHIP)).toHaveAttribute('data-state', 'paused');
  await page.locator('#input').press('Alt+4');
  await expect(page.locator('#takeList .take-row')).toHaveCount(1);
  await expect(page.locator('#audioFacts')).toContainText('Audio');
  await expect(page.locator('#audioBadge')).toHaveText('paused');
});

test('recording off in Settings records nothing', async ({ page }) => {
  await page.locator('#input').press('Alt+4');
  await expect(page.locator('#screen-settings')).toHaveClass(/is-on/);
  await page.locator('#sRecordAudio').uncheck();

  await page.locator('#input').press('Alt+1');
  await page.locator(CHIP).click();

  await expect(page.locator('#toast')).toContainText('Recording is off in Settings.');
  await expect(page.locator(CHIP)).toHaveAttribute('data-state', 'off');
  const { takes } = await audioRows(page);
  expect(takes).toEqual([]);
});

test('a finished take plays back from its stored chunks', async ({ page }) => {
  await startRecording(page);

  /* A line heard while recording carries the span the player plays. */
  await page.locator('#input').fill('TEST DE N7TD');
  await page.locator('#input').press('Enter');
  await expect(page.locator('#transcript .line.dir-rx.has-audio')).toHaveCount(1);

  await expect.poll(async () => (await audioRows(page)).chunks.length, { timeout: 20000 })
    .toBeGreaterThan(0);
  /* Let the take grow past one chunk so the clip has something to play. */
  await page.waitForTimeout(1500);

  await page.locator(CHIP).click();
  await expect(page.locator(CHIP)).toHaveAttribute('data-state', 'paused');
  await expect(page.locator('#playbackBar')).toBeVisible();
  await expect(page.locator('#playbackBar')).toContainText('Take 1 of 1');

  const play = page.locator('#playbackBar [data-audio="play"]');
  await expect(play).toHaveText('Play');
  await play.click();
  await expect(play).toHaveText('Pause');
  await expect(play).toHaveText('Play', { timeout: 15000 });
});

test('the public audio state is plain data, not the recorder', async ({ page }) => {
  await startRecording(page);
  await expect.poll(async () => (await audioRows(page)).chunks.length, { timeout: 20000 })
    .toBeGreaterThan(0);

  const state = await page.evaluate(() => JSON.parse(JSON.stringify(window.__logger.audioState)));
  expect(state.status).toBe('recording');
  expect(state.playing).toBeNull();
  expect(state.takes).toHaveLength(1);

  /* The stream, the MediaRecorder and the timers are the platform's. */
  expect(state).not.toHaveProperty('ctx');
  expect(state).not.toHaveProperty('stream');
  expect(state).not.toHaveProperty('recorder');
  expect(state).not.toHaveProperty('tick');
  expect(JSON.stringify(state)).not.toMatch(/MediaRecorder|AudioContext|currentTime/);

  await page.locator(CHIP).click();
  await expect(page.locator(CHIP)).toHaveAttribute('data-state', 'paused');
});

test('leaving a session ends the take instead of leaking it', async ({ page }) => {
  await startRecording(page);
  await expect.poll(async () => (await audioRows(page)).chunks.length, { timeout: 20000 })
    .toBeGreaterThan(0);

  await page.locator('#input').press('Alt+2');
  await expect(page.locator('#screen-sessions')).toHaveClass(/is-on/);
  await page.locator('#newMyCall').fill('N7TD');
  await page.locator('#newRefs').fill('K-5678');
  await page.locator('#btnStartSession').click();
  await expect(page.locator('#operateBody')).toBeVisible();

  await expect.poll(async () => (await audioRows(page)).takes[0].endReason, { timeout: 10000 })
    .toBe('session-left');

  const { takes } = await audioRows(page);
  expect(takes).toHaveLength(1);
  expect(takes[0].endedAt).toBeTruthy();

  /* The new session starts quiet; nothing carries over from the old take. */
  const sessionId = await activeSessionId(page);
  expect(takes.some((take) => take.sessionId === sessionId)).toBe(false);
  await expect(page.locator(CHIP)).toHaveAttribute('data-state', 'off');
  await expect(page.locator(CHIP)).toContainText('No audio');
});
