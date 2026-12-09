/* N7TD Logger — module entry point.
 * Boots the app, then publishes the small handle the behaviour suite drives.
 * Nothing else reads it; the app itself never touches `window`. */

import './app.js';
import { subscribe } from './app/store.js';
import { audioState } from './audio.js';
import { db, repo, save } from './state.js';
import { renderCounts, resetRenderCounts, runEffects } from './ui/shell/render.js';

/* The shell runs what an action asked for; the store only passes it along. */
subscribe(runEffects);

window.__logger = {
  get db() { return db; },
  get audioState() { return audioState; },
  repo: repo,
  save: save,
  flush: function () { return repo.flush(); },
  renderCounts: renderCounts,
  resetRenderCounts: resetRenderCounts
};
