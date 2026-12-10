/* N7TD Logger — the single render pipeline.
 *
 * The one effect consumer. An action names containers; this module maps each
 * name to the module that owns it. No other module chooses what a change
 * repaints, and nothing here calls another screen's handler logic.
 *
 * `paint` is the same map for code that is not an action (boot, screen
 * navigation, platform events), so every repaint goes through one place.
 */

import { renderDiagnostics } from '../../diagnostics.js';
import { renderLinePane } from '../../linepane.js';
import { renderLog, renderLogTable } from '../../log.js';
import { focusInput, focusLinePane, restoreControl } from './focus.js';
import { renderBanner, renderOperate, renderQsoBar, renderStation, renderMacros } from '../../operate.js';
import { renderSessions } from '../../sessions.js';
import { renderSettings } from '../../settings.js';
import { save, toast } from '../../state.js';
import { renderTranscript, renderTranscriptSelection } from '../../transcript.js';
import { renderAudioSettings, renderPlaybackBar } from '../audio-panel.js';
import { renderPractice, renderPracticeStrip } from '../screens/practice/render.js';

const RENDER = {
  operate: function () {
    renderOperate();
    renderTranscript();
    renderPlaybackBar();
    renderLinePane(true);
    renderPracticeStrip();
  },
  sessions: renderSessions,
  log: renderLog,
  logTable: renderLogTable,
  settings: renderSettings,
  diagnostics: renderDiagnostics,
  transcript: renderTranscript,
  transcriptSelection: renderTranscriptSelection,
  banner: renderBanner,
  station: renderStation,
  qsoBar: renderQsoBar,
  macros: renderMacros,
  linePane: function () { renderLinePane(true); },
  playbackBar: renderPlaybackBar,
  audioSettings: renderAudioSettings,
  practice: renderPractice,
  practiceStrip: renderPracticeStrip
};

const FOCUS = {
  input: focusInput,
  linePane: focusLinePane
};

var counts = {};

export function paint(containers) {
  (containers || []).forEach(function (name) {
    var render = RENDER[name];
    if (!render) return;
    counts[name] = (counts[name] || 0) + 1;
    render();
  });
}

export function renderCounts() { return Object.assign({}, counts); }
export function resetRenderCounts() { counts = {}; }

export function runEffects(state, effects) {
  (effects || []).forEach(function (effect) {
    if (effect.type === 'render') {
      paint(effect.containers);
      return;
    }
    if (effect.type === 'toast') {
      toast(effect.message);
      return;
    }
    if (effect.type === 'focus') {
      if (FOCUS[effect.target]) FOCUS[effect.target]();
      return;
    }
    if (effect.type === 'restore') {
      restoreControl(effect.selector);
      return;
    }
    if (effect.type === 'persist') save();
  });
}
