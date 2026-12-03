# N7TD Logger — prototype

Notes and implementation details for this prototype live here.

## Run it

Serve the folder over HTTP from this directory:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000/>.

Serve it rather than opening `index.html` as a file: IndexedDB (the local log
store) is restricted on `file://` origins in most browsers. No build step and no
runtime dependencies are needed.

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

## The Keyer link

The Keyer is a real serial link, not a stand-in. `js/serial.js` is the only
place that touches `navigator.serial`; `js/keyerlink.js` speaks
[`keyer_protocol.md`](../keyer_protocol.md) over it, and the wire format exists
in exactly those two files and the firmware's `core/`. The simulated adapter
answers the same commands with the same event grammar as
`core/protocol.cpp`, so the page works and its parser is exercised without
hardware.

- **Settings → Keyer → Port.** `USB serial — choose on connect` opens the
  browser's port picker; `simulated · …` is the hardware-free adapter.
- **Connect** from the Keyer chip on Operate or the button on Diagnostics.
- **Paddle Mute** in the top row (`Ctrl-M`) keeps the paddle quiet by hand,
  whatever the fields say. The button is filled while the operator's mute is
  on and tinted while typing is the reason, so the paddle's state never has to
  be guessed at.
- **WebSerial** needs Chromium (Chrome, Edge, Opera) on a secure origin —
  `localhost` counts. Firefox, Safari and iOS cannot open the port; typing, the
  log and exports are unaffected.
- **Opening the Nano's port resets it**, so the app waits for `READY` and
  retries `ID?` every 2 s before reporting no answer. That is the Rev A
  property in [`plan.md`](../plan.md), not a fault.
- **Every command and event appears in the Diagnostics monitor**, so a loopback
  or a real contact can be read back line by line.

What lands in the transcript is what actually went out: a queued line is grey,
each `TX` event inks one more token, `DONE` completes it, and an `ABORT` (stop,
paddle pre-emption, pulled cable) leaves the confirmed prefix with the rest
grey. Paddle characters arrive as `TX 0 … PADDLE` with no `SEND` behind them
and are collected into their own line; a 400 ms to 2 s pause between
characters is the only evidence of a word gap, and a longer one ends the line.

Typing mutes the paddle. While the composer holds text (or a transcript line
has an unsaved edit) the app sends `MUTE on`: the firmware keeps reading the dit
and dah contacts and decoding them, but the radio is never keyed and a host
send is never pre-empted. Each swallowed character still comes back as
`TX 0 … MUTEPADDLE`, so the monitor shows what was ignored and the operator gets
one line about it instead of silently losing presses. The line going quiet
sends `MUTE off`; `CFG?` reports the state. The manual mute is independent:
it holds through an empty composer, is re-sent after a Keyer reboot, and a
paddle press still reports as `MUTEPADDLE`.

To exercise the link headlessly, select `simulated · usbserial-1420` in the
port picker and connect, then drive the page over the DevTools endpoint:
`Runtime.evaluate` can set `#sPort` and dispatch `change`, click
`[data-action="keyer"]`, send with `Shift+Enter`, and read `#diagLog`,
`#transcript` and `db.lines`. The paddle path is fed the same way, with
`keyerLine('< TX 0 K PADDLE')` and, muted, `keyerLine('< TX 0 K MUTEPADDLE')`.
