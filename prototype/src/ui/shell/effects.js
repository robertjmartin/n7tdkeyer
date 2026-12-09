/* N7TD Logger — the effect executor.
 *
 * The one place that turns effect values into repaints, focus, toasts and
 * saves. Actions name what must happen; this module knows how. W2.3 narrows
 * this to the single render pipeline.
 */

import { focusLinePane, renderLinePane } from '../../linepane.js';
import { renderLog } from '../../log.js';
import { focusInput, renderBanner, renderOperate, renderQsoBar } from '../../operate.js';
import { renderDiagnostics } from '../../diagnostics.js';
import { renderSessions } from '../../sessions.js';
import { renderSettings } from '../../settings.js';
import { save, toast } from '../../state.js';
import { renderTranscript } from '../../transcript.js';

const RENDER = {
  operate: renderOperate,
  sessions: renderSessions,
  log: renderLog,
  settings: renderSettings,
  diagnostics: renderDiagnostics,
  transcript: renderTranscript,
  banner: renderBanner,
  qsoBar: renderQsoBar,
  linePane: function () { renderLinePane(true); }
};

const FOCUS = {
  input: focusInput,
  linePane: focusLinePane
};

export function runEffects(state, effects) {
  (effects || []).forEach(function (effect) {
    if (effect.type === 'render') {
      effect.containers.forEach(function (name) {
        if (RENDER[name]) RENDER[name]();
      });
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
    if (effect.type === 'persist') save();
  });
}
