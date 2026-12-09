# AGENTS.md — prototype

Guidance for anyone (human or agent) changing this prototype.

## Keyboard first

The app must be fully operable from the keyboard. A pointer is never required.

- Every action has a key or a focusable control: arrows to move through the
  transcript, `Enter` to commit/save, `Esc` to close or stop, `Ctrl+1…8` and
  `F1…F8` for macros, `Alt+1…5` for screens.
- Moving the selection moves focus with it. After navigating to a line with the
  arrow keys, the edit box is focused with the caret at the end of the line, so
  typing appends — never leave focus on `body`, never require a second keystroke
  to start editing, and do not vary the caret position by direction.
- Selection is a mode, not a trap. `↓` past the last line returns to the normal
  composer; `Esc` always leaves the pane. `↑` at the top simply stays put.
- Only `↑` enters review from the composer — it selects the most recent line.
  `↓` in normal mode has nowhere to go and does nothing.
- Transcript lines are **single-line**. `Enter` and `Shift+Enter` both save in
  the line editor, and typed or pasted newlines collapse to spaces. Do not add
  a break key or a multi-line editor. Notes annotate one point in the log.
- When a panel re-renders after an action (save, insert, delete), put focus back
  on the control the user was working in, so a re-render never dumps focus to the
  document body.
- Arrow keys inside the line editor always step the selection: it behaves
  like a list. Never navigate away from unsaved edits — while the text is dirty
  the arrows belong to the caret.
- Keep the focus ring visible (`:focus-visible` styles in `styles.css`). Do not
  add `outline: 0` without an equally clear replacement.
- No focus traps. Any element that can receive focus must be reachable and
  exitable with the keyboard.
- Do not add button-only features. If a new control appears, it should be a real
  `<button>`/`<input>`/`<select>` that Tab and Enter already work on.

## Keep the UX clean

The interface should stay quiet and let the log be the content.

- **Prefer empty space over descriptive labels.** Do not add captions, hints,
  helper text, or explanatory sentences when the control, the layout, or the
  surrounding data already makes the meaning clear. A blank gap is better than
  a label that restates what is on screen.
- When you are tempted to explain a feature in the UI, explain it in a doc or a
  commit message instead. Only a genuinely non-obvious, destructive, or
  irreversible action earns a short inline note.
- Delete stale hints. If a hint becomes redundant (for example because a button
  now says the same thing), remove the hint rather than rewording it.
- No visible instructional chrome: no banners, onboarding tips, or one-line
  tutorials that persist in the interface.
- Keep labels to the minimum noun or verb that names the thing (`Save`,
  `Close`, `TX`, `RX`). No sentences, no trailing explanations, no arrows to
  "where to go next".
- One primary action per area. Secondary actions stay ghost/small and stay out
  of the way until needed.

## Keep it a prototype

- ES modules in `src/`, no runtime dependencies. Vite is dev tooling only
  (`npm run dev`, `npm run build`); the page must keep working from any static
  server.
- Match the existing visual language in `styles.css` (muted/small classes for
  secondary text) instead of introducing new patterns.
- State of the log lives in IndexedDB via `src/state.js`; render through the
  existing modules rather than adding parallel paths. Only `state.js` replaces
  the working copy (`setDb`), and only `app.js` calls that.
- Modules import what they use by name; there are no globals except the
  `window.__logger` handle the tests drive.
- `README.md` covers running the page and headless Chromium screenshots.
- The behaviour suite lives at the repo root: `npm test` (domain, no browser)
  and `npm run test:ui` (the real page). It must stay green, and
  `docs/behavior-checklist.md` is the list of rules it protects. A change that
  needs a checklist rule to move is a design change, not a refactor.
