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
