/* The Keyer client on a fake transport.
 *
 * The client is the half of the Keyer link that must not know about the page:
 * it reads frames, keeps the send queue and reports events. This test replays
 * the frames the simulated adapter would produce and checks the events the app
 * layer turns into transcript ink, aborts and notices.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..', '..', 'prototype', 'src');
const load = (file) => import(pathToFileURL(path.join(SRC, file)).href);

const protocol = await load('platform/keyer/protocol.js');
const clientModule = await load('platform/keyer/client.js');
const text = await load('domain/keyer-text.js');
const serial = await load('serial.js');

const { CMD, EVT, PROTOCOL_VERSION } = protocol;
const { KeyerClient } = clientModule;

const SETTINGS = { wpm: 25, iambic: 'B', sidetone: true, pitch: 700, volume: 3, farnsworth: 0 };

/* The transport contract from serial.js, recording what the app writes and
 * feeding encoded frames back the way a port would. */
function fakeTransport() {
  const frames = [];
  const decoder = new serial.Decoder();
  return {
    kind: 'fake',
    label: 'Fake port',
    onBytes: null,
    onClose: null,
    open() { return Promise.resolve(this); },
    close() { return Promise.resolve(); },
    write(bytes) { frames.push(...decoder.push(bytes)); },
    feed(op, payload) { this.onBytes(serial.encode(op, payload || [])); },
    frames() { return frames.slice(); },
    last() { return frames[frames.length - 1]; }
  };
}

async function connect(settings) {
  const events = [];
  const transport = fakeTransport();
  const client = new KeyerClient({
    settings: () => settings || SETTINGS,
    canPaddle: () => true,
    emit: (event) => events.push(event)
  });
  client.connect(transport);
  await Promise.resolve();
  transport.feed(EVT.READY, [PROTOCOL_VERSION]);
  return { client, transport, events };
}

function item(lineId, value) {
  const chunk = text.keyerChunks(value)[0];
  return { lineId: lineId, text: chunk.text, tokens: chunk.tokens };
}

test('a READY frame makes the app write its settings', async () => {
  const { client, transport } = await connect();
  assert.equal(client.state, 'ready');

  const ops = transport.frames().map((frame) => frame.op);
  assert.deepEqual(ops.slice(0, 6), [CMD.SPD, CMD.MODE_B, CMD.SIDE_ON, CMD.TONE, CMD.VOL, CMD.FSPD]);
  assert.equal(transport.frames()[0].payload[0], 25);
  assert.equal(transport.frames()[5].payload[0], 0xff, 'Farnsworth off is the off byte');
  assert.ok(ops.includes(CMD.ID));
  assert.ok(ops.includes(CMD.CFG_GET));
});

test('a Keyer on another protocol version is refused, not guessed at', async () => {
  const { client, transport, events } = await connect();
  transport.feed(EVT.READY, [PROTOCOL_VERSION + 1]);
  assert.equal(client.state, 'error');
  assert.equal(client.adapter, null);
  const error = events.find((event) => event.type === 'error');
  assert.equal(error.kind, 'protocol');
  assert.equal(error.version, PROTOCOL_VERSION + 1);
});

test('a send is written, inked token by token and finished', async () => {
  const { client, transport, events } = await connect();
  const send = item('line-1', 'CQ DE N7TD');
  client.enqueue([send]);

  const written = transport.frames().filter((frame) => frame.op === CMD.SEND);
  assert.equal(written.length, 1);
  const id = written[0].payload[0];
  assert.deepEqual(Array.from(written[0].payload.slice(1)), send.tokens.map((token) => token.b));

  transport.feed(EVT.TXAPP, [id, 1, send.tokens[0].b, send.tokens.length - 1]);
  const progress = events.find((event) => event.type === 'send-progress');
  assert.equal(progress.lineId, 'line-1');
  assert.equal(progress.ink.charAt(0), '1');
  assert.equal(progress.ink.charAt(1), '0');
  assert.equal(progress.text, 'C');

  transport.feed(EVT.TXAPP, [id, send.tokens.length, send.tokens[send.tokens.length - 1].b, 0]);
  const done = events.find((event) => event.type === 'send-done');
  assert.equal(done.kind, 'sent');
  assert.equal(done.text, 'CQ DE N7TD');
  assert.equal(client.sends.length, 0);
});

test('operator stop abandons the queue and counts what was never keyed', async () => {
  const { client, transport, events } = await connect();
  const send = item('line-1', 'PARIS PARIS');
  client.enqueue([send]);

  const id = transport.frames().find((frame) => frame.op === CMD.SEND).payload[0];
  transport.feed(EVT.TXAPP, [id, 1, send.tokens[0].b, send.tokens.length - 1]);

  const result = client.stop();
  assert.equal(result.stopping, true);
  assert.equal(result.left, send.text.length - 1);
  assert.equal(transport.last().op, CMD.STOP);

  const abandoned = events.find((event) => event.type === 'abandoned');
  assert.equal(abandoned.sends.length, 1);
  assert.equal(abandoned.sends[0].lineId, 'line-1');
  assert.equal(abandoned.sends[0].text, 'P');
  assert.equal(abandoned.sends[0].length, send.tokens.length);
  assert.equal(client.sends.length, 0);
  assert.equal(client.pending.length, 0);
});

test('a send over the token limit splits at a space', () => {
  const long = ('PARIS ').repeat(30).trim();
  const chunks = text.keyerChunks(long);
  assert.ok(chunks.length > 1);
  chunks.forEach((chunk) => assert.ok(chunk.tokens.length <= text.SEND_TOKENS));
  /* The space a chunk is split at becomes the join between the two lines. */
  assert.equal(chunks.map((chunk) => chunk.text).join(' '), long);
  assert.equal(text.keyerTokens('HELLO #'), null, 'a character the Keyer cannot send');
});

test('paddle timing measures the pause, not the interval', () => {
  /* A unit at 25 WPM is 48 ms; a character's element gap is included. */
  assert.equal(clientModule.paddleKeyedMs('E', 25), 96);
  const gap = 2 * 48 + clientModule.paddleKeyedMs('T', 25) + 300;
  assert.equal(clientModule.paddlePauseMs(gap, 'T', 25), 300);
  assert.equal(clientModule.paddlePauseMs(gap, '#', 25), 0);
  assert.ok(clientModule.paddleIdleMs(25) > clientModule.PADDLE_IDLE_MS);
});

test('the keyer modules touch no DOM, no storage and no working copy', () => {
  const files = [
    'platform/keyer/client.js',
    'platform/keyer/protocol.js',
    'domain/keyer-text.js'
  ];
  files.forEach((file) => {
    const source = fs.readFileSync(path.join(SRC, file), 'utf8');
    assert.equal(/\b(document|window|navigator|localStorage)\b/.test(source), false,
      file + ' references a browser global');
    assert.equal(/from ['"][^'"]*(ui\/|state\.js|selectors\.js)/.test(source), false,
      file + ' imports the UI or the working copy');
  });
});
