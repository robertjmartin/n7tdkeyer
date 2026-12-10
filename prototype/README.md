# N7TD Logger — prototype

Notes and implementation details for this prototype live here.

## Run it

The page is a set of ES modules in `src/` with no runtime dependencies. Use
Vite for development:

```sh
npm install      # once: dev tooling only
npm run dev      # http://127.0.0.1:8137/
```

`python3 -m http.server 8000` from this directory also works — the modules load
as they are. The app is never opened as a `file://` page: IndexedDB (the local
log store) is restricted on `file://` origins in most browsers.

`npm run build` writes a static, tree-shaken bundle to `dist/` (about 37 kB
gzipped) that runs from any static server. `main.js` boots the app and is the
only module the page loads by name.

```
src/
  main.js          entry: boots, and exposes the handle the tests use
  app.js           screens and boot
  app/store.js     state slices, dispatch, subscribe, revision; one writer per transition
  app/actions/*.js the only modules that write state (ui, log, line, qso, session, status)
  app/effects.js   what an action asks the shell to do (render/toast/focus/restore/save)
  app/changes.js   the change journal every write records, and its replay reducer
  app/selectors.js every read the screens need; the index's public face
  app/session-index.js  per-revision lookups: byId, positions, session lines, opener
  ui/shell/render.js   the one effect consumer and render map
  ui/shell/focus.js    focus policy: input, line pane, restore a control
  state.js         live slices, persistence, theme, repository handle
  repository.js    IndexedDB log store with diff-and-commit
  serial.js        the Keyer transport seam and its frame codec
  domain/keyer-text.js        CW text, tokens, prosigns and the morse table
  platform/keyer/protocol.js  opcodes, frame text, named commands
  platform/keyer/client.js    connection, send queue, paddle timing, mute
  app/keyer-link.js           the client's events applied to the log
  ui/components/tx-ink.js     the transcript's TX ink
  domain/parse.js  calls, refs, reports, grid, derivation
  domain/export/   ADIF, transcript sidecar, ref lint
  audio.js         audio state: recording and playback wired to the log
  platform/audio/audio-repository.js  takes and chunks in their own database
  platform/audio/recorder.js  getUserMedia, MediaRecorder, chunks, takes
  platform/audio/player.js    span playback with a private <audio> element
  platform/audio/devices.js   inputs, permission, the five-second test
  ui/audio-panel.js           chip, Settings section, take list, playback bar
  operate/transcript/linepane/composer/sessions/log/settings/diagnostics
                   the screens and their components
  ui/shell/bind.js            the one entry that binds events at boot
  ui/shell/keyboard.js        the global key map (Alt+1…5, Ctrl+M, arrows)
  ui/screens/*/bind.js        each screen's own controls
  domain/format.js            formatting, escaping, ids, clone
```

The layer rule, the boot sequence, the action → effect → render path and the
module-by-module responsibilities are in
[`../docs/app-structure.md`](../docs/app-structure.md).

## Behaviour tests

From the repository root (dev tooling only — the prototype still has no runtime
dependencies):

```sh
npm install          # once: Playwright's test runner
npm test             # domain: parsing, derivation, ADIF, corrections (no browser)
npm run lint         # the dependency rule in refactor-plan.md §4
npm run test:ui      # the real page in headless Chromium: keyboard, focus, Keyer
npm run test:all     # both
```

`npm test` imports the prototype's own `src/` modules into Node, so it tests the
shipped code rather than a copy. ADIF and sidecar output is compared byte for
byte against `test/fixtures/golden/`; regenerate deliberately with
`npm run test:update` and review the diff.

`npm run test:ui` starts its own static server on port 8137 and drives
`/usr/bin/chromium` (override with `CHROMIUM_PATH`). It covers the rules in
[`../docs/behavior-checklist.md`](../docs/behavior-checklist.md): the composer,
arrows into and out of review, the caret, saves, screen keys, persistence across
a reload, and a full send over the simulated Keyer.

## Headless browser testing

This is the setup for exercising the real page (including IndexedDB) on the
Debian VM. Headless Chromium needs no desktop or X server, so it works over
SSH. The commands below are host setup only — the prototype itself stays
dependency-free.

Install Chromium (Debian 13; `chromium` is the package name):

```sh
sudo apt-get update
sudo apt-get install -y chromium
chromium --version
```

### Launch and screenshot

A one-shot `chromium --screenshot` captures at the page's load event, before
the prototype's asynchronous IndexedDB boot finishes, so it usually catches
"Loading local log…". Launch Chromium with the DevTools endpoint instead and
wait for `data-logger-ready`:

```sh
rm -rf /tmp/prototype-profile
chromium --headless --disable-gpu --remote-debugging-port=9222 \
  --user-data-dir=/tmp/prototype-profile \
  --window-size=1280,900 http://localhost:8000/ &
```

With the [server](#run-it) running, save this as `/tmp/prototype-shot.js` and
run it with Node 22+ (no npm packages needed):

```js
const fs = require('fs');

(async () => {
  const targets = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg.result);
      pending.delete(msg.id);
    }
  };
  await new Promise((resolve) => (ws.onopen = resolve));
  const send = (method, params = {}) => new Promise((resolve) => {
    const callId = ++id;
    pending.set(callId, resolve);
    ws.send(JSON.stringify({ id: callId, method, params }));
  });

  await send('Page.enable');
  for (let i = 0; i < 50; i++) {
    const { result } = await send('Runtime.evaluate', {
      expression: "document.documentElement.dataset.loggerReady === '1'",
      returnByValue: true,
    });
    if (result.value) break;
    await new Promise((r) => setTimeout(r, 100));
  }

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('/tmp/prototype.png', Buffer.from(shot.data, 'base64'));
  console.log('wrote /tmp/prototype.png');
  ws.close();
})();
```

```sh
node /tmp/prototype-shot.js
```

The `rm -rf` above gives every launch a clean IndexedDB. Drop that line to keep
the log across launches; reusing the same `--user-data-dir` and running
`Page.reload` plus the ready check verifies that a session, QSO and transcript
survive.

The same endpoint drives scripted interaction: `Runtime.evaluate` can click and
type in the real page before you take the screenshot.

`--no-sandbox` is only needed where Chromium's sandbox is unavailable (common on
VMs and in containers); try without it first. Screenshots are files on the VM;
copy them back with `scp` if you want to view them locally.

## Session audio

Recording is real, not simulated. `src/audio.js` calls `getUserMedia` with
echo cancellation, noise suppression and AGC switched off, routes the stream
through an `AudioContext` so line offsets come from the audio clock, and feeds
`MediaRecorder` Opus in WebM at about 10 kbps in one-second chunks. Audio lives
in its own IndexedDB database, `n7td-audio` (`takes` and `chunks`), never in the
log's database, and the bytes never enter a transcript sidecar.

- **Recording never starts itself.** Starting or entering a session leaves the
  recorder idle and the station-strip cell reads `No audio`; the cell (or the
  playback bar's record button) is the only thing that begins the first take.
- **A take is the recording between pauses.** `Pause recording` in the playback
  bar or the station-strip audio cell ends the take; `Resume` starts a new one
  with a new id and its own zero. Every start and stop writes an italic notice
  line, and an unasked stop records why it ended (`input lost`, `phone slept`,
  `app closed`, `encoder error`). A take left open by a crash is closed as
  `app closed` at the next start, with its end set to the last flushed chunk.
- **Every RX and TX line carries an `audio` span.** On RX it is the first to
  last keystroke; on TX it is the first Keyer confirmation minus the character's
  duration, so the span starts at key-down and ends at key-up. `NT` and notice
  lines carry none. A QSO carries one span per take it crossed.
- **Playback needs the recorder paused**, because with the browser's speech
  processing off the speaker feeds the microphone. `Ctrl`+`↑`/`↓` steps the
  review cursor and plays each line, `Ctrl`+`Space` plays continuously from the
  cursor, `Esc` stops, and `Ctrl`+`Shift`+`Space` opens the correction editor.
- **`Line padding`** in Settings (default 0.5 s) widens every span at playback
  time; the stored offset never changes. Playback the QSO from a Log row, or
  export each take from the Log header.
- Microphone permission and `enumerateDevices` labels are permission-bound; the
  Settings input list offers `Allow microphone to list inputs` until the grant,
  and `Test` records five seconds to a scratch buffer and plays it back.

To exercise audio headlessly, launch Chromium with a fake device and the
permission already granted:

```sh
chromium --headless --disable-gpu --remote-debugging-port=9222 \
  --user-data-dir=/tmp/prototype-profile \
  --use-fake-ui-for-media-stream --use-fake-device-for-media-stream \
  --window-size=1280,900 http://localhost:8000/
```

Then read the state through the module handle: `window.__logger.db.lines`,
`__logger.db.qsos`, and the audio state exported by `src/audio.js`, over
`Runtime.evaluate`, as in the screenshot harness above.

## The Keyer link

The Keyer is a real serial link, not a stand-in. `src/serial.js` is the only
place that touches `navigator.serial`, and it carries bytes plus the frame
codec: `0x7E | OP | LEN | payload | CRC8`. `src/platform/keyer/protocol.js`
names the opcodes and `src/platform/keyer/client.js` speaks
[`keyer_protocol_v2.md`](../keyer_protocol_v2.md) over it, emitting events that
`src/app/keyer-link.js` turns into transcript lines and saves. The
simulated adapter decodes and answers the same frames `core/dispatch.cpp`
does, so the page works and the app's own decoder is exercised without
hardware.

- **Settings → Keyer → Port.** `USB serial — choose on connect` opens the
  browser's port picker; `simulated · …` is the hardware-free adapter.
- **Connect** from the Keyer chip on Operate or the button on Diagnostics.
- **Paddle Mute** in the top row (`Ctrl-M`) keeps the paddle quiet by hand,
  whatever the fields say. The button is filled while the operator's mute is
  on and tinted while typing is the reason, so the paddle's state never has to
  be guessed at.
- **Farnsworth** in Settings is `FSPD`: characters keep the Speed setting and
  the gaps between them stretch to the slower speed. `off` writes `FF`.
- **WebSerial** needs Chromium (Chrome, Edge, Opera) on a secure origin —
  `localhost` counts. Firefox, Safari and iOS cannot open the port; typing, the
  log and exports are unaffected.
- **Opening the Nano's port resets it**, so the app waits for `READY` and
  retries `ID` every 2 s before reporting no answer. That is the Rev A property
  in [`plan.md`](../plan.md), not a fault. The Keyer's config is RAM-only, so
  every `READY` is a new boot and the app writes its saved `SPD`, `MODE`,
  `SIDE`, `TONE`, `VOL` and `FSPD` again — a reconnect never leaves the board
  on the firmware defaults. A Keyer that reports another protocol version is
  disconnected rather than guessed at.
- **Every frame appears in the Diagnostics monitor** as its name and fields,
  and the hand commands there (`ID`, `CFG`, `SPD 30`, `FSPD 15`, `SEND TEST`,
  `STOP`) are encoded through the same codec.

What lands in the transcript is what actually went out: a queued line is grey,
each `TXAPP` inks one more token, the frame with `rem 0` completes it, and an
`ABORT` (stop, paddle pre-emption, pulled cable) leaves the confirmed part dark
with the rest grey. Sends carry an id and queue in the Keyer's 512-byte buffer,
so several TX lines can be in flight at once; each has its own id, `seq` and
`rem`, and inks its own transcript line. The app keeps the same byte budget and
writes the next `SEND` when a completion frees room. A send over the 119-token
limit is split at a space, and each split is its own id, its own `seq` and its
own line.

Paddle characters arrive as `TXKEY` with no `SEND` behind them and are
collected into their own line. Each one is reported when it has finished
keying, so the app takes the character's own keying time and the previous
letter gap off the interval between frames: 400 ms or more of actual pause is
the only evidence of a word gap, and a 5 s one ends the line.

Typing mutes the paddle. While the composer holds text (or a transcript line
has an unsaved edit) the app sends `MUTE_ON`: the firmware keeps reading the dit
and dah contacts and decoding them, but the radio is never keyed and a host
send is never pre-empted. Each swallowed character still comes back as
`TXMUTED`, so the monitor shows what was ignored and the operator gets one line
about it instead of silently losing presses. The line going quiet sends
`MUTE_OFF`; `CFG` reports the state. The manual mute is independent: it holds
through an empty composer, is re-sent after a Keyer reboot, and a paddle press
still reports as `TXMUTED`.

To exercise the link headlessly, select `simulated · usbserial-1420` in the
port picker and connect, then drive the page over the DevTools endpoint:
`Runtime.evaluate` can set `#sPort` and dispatch `change`, click
`[data-action="keyer"]`, send with `Shift+Enter`, and read `#diagLog`,
`#transcript` and `db.lines`. The paddle path is fed the same way, with
`keyerInFrame({ op: 0x91, payload: new Uint8Array([0x4B]) })` and, muted,
`keyerInFrame({ op: 0x92, payload: new Uint8Array([0x4B]) })`.
