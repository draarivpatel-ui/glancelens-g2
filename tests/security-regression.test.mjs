import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

import { createG2Transport } from '../src/g2-bridge.js';
import { normalizeAiBaseUrl } from '../js/ai-endpoint.js';
import { validateAgenda, validateFlashDeck } from '../js/deck.js';
import { validatePageSpec } from '../js/budget.js';
import { findChromeExecutable } from '../scripts/chrome-path.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

test('denied WebView storage falls back without crashing', async () => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { value: {}, configurable: true, writable: true });
  Object.defineProperty(globalThis.window, 'localStorage', {
    configurable: true,
    get() { throw new Error('storage denied'); },
  });
  try {
    const transport = createG2Transport();
    await transport.storageSet('security-regression', 'ok');
    assert.equal(await transport.storageGet('security-regression'), 'ok');
    transport.dispose();
  } finally {
    if (prior) Object.defineProperty(globalThis, 'window', prior);
    else delete globalThis.window;
  }
});

test('transport initialization is idempotent', async () => {
  const entries = [];
  const transport = createG2Transport({ log: (entry) => entries.push(entry) });
  const kinds = await Promise.all([transport.init(), transport.init(), transport.init()]);
  assert.deepEqual(kinds, ['sim-mock', 'sim-mock', 'sim-mock']);
  assert.equal(entries.filter((entry) => entry.type === 'transport').length, 1);
  transport.dispose();
});

test('AI endpoint validation rejects malformed and credential-bearing URLs', () => {
  assert.throws(() => normalizeAiBaseUrl('not a url'), /full URL/);
  assert.throws(() => normalizeAiBaseUrl('https://user:secret@example.com'), /credentials/);
  assert.throws(() => normalizeAiBaseUrl('https://example.com/api?key=1'), /query or fragment/);
  assert.throws(() => normalizeAiBaseUrl('javascript:alert(1)'), /https/);
});

test('AI endpoint validation requires TLS except loopback development', () => {
  assert.throws(() => normalizeAiBaseUrl('http://192.0.2.10/v1'), /localhost/);
  assert.equal(normalizeAiBaseUrl('http://127.0.0.1:11434/v1/'), 'http://127.0.0.1:11434/v1');
  assert.equal(normalizeAiBaseUrl('https://api.example.com/v1/'), 'https://api.example.com/v1');
});

test('agenda validation rejects NaN sprint lengths', () => {
  const result = validateAgenda({ sprintMinutes: Number.NaN, tasks: [{ title: 'task' }] });
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /sprintMinutes/);
});

test('flash deck import sanitizes non-finite SM2 fields', () => {
  const result = validateFlashDeck({
    cards: [{ front: 'q', back: 'a', sm2: { reps: Infinity, lapses: NaN, ease: Infinity, intervalDays: Infinity, dueAt: NaN } }],
  }, 1000);
  assert.equal(result.ok, true);
  const card = result.deck.cards[0];
  assert.equal(card.reps, 0);
  assert.equal(card.lapses, 0);
  assert.equal(card.ease, 2.5);
  assert.equal(card.intervalDays, 0);
  assert.equal(card.dueAt, 0);
});

test('page spec validation rejects malformed objects and non-finite geometry', () => {
  assert.deepEqual(validatePageSpec(null), ['page: spec must be an object']);
  const spec = {
    containerTotalNum: 1,
    textObjects: [{
      containerID: 1,
      containerName: 'hud',
      xPosition: Number.NaN,
      yPosition: 0,
      width: 100,
      height: 20,
      isEventCapture: 1,
      content: 'hello',
    }],
    listObjects: [],
    imageObjects: [],
  };
  const errors = validatePageSpec(spec);
  assert.ok(errors.some((error) => error.includes('xPosition out of range')));
  spec.textObjects[0].xPosition = 0;
  spec.textObjects[0].content = { injected: true };
  assert.ok(validatePageSpec(spec).some((error) => error.includes('content must be a string')));
});

test('runtime companion does not use raw localStorage or parse HTML', () => {
  const companion = read('src/companion.js');
  const preview = read('src/preview.js');
  assert.equal(/\blocalStorage\b/.test(companion), false);
  assert.equal(/\.innerHTML\s*=/.test(companion), false);
  assert.equal(/\.innerHTML\s*=/.test(preview), false);
});

test('dev server rejects malformed escape sequences and traversal', async (t) => {
  const child = spawn(process.execPath, [path.join(root, 'scripts/serve.mjs'), '--port', '0'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill('SIGTERM'));
  let stdout = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  const deadline = Date.now() + 5000;
  while (!/PORT=(\d+)/.test(stdout) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const port = Number((stdout.match(/PORT=(\d+)/) || [])[1]);
  assert.ok(port > 0, 'server reported an ephemeral port');
  const bad = await fetch(`http://127.0.0.1:${port}/%ZZ`);
  assert.equal(bad.status, 400);
  const traversal = await fetch(`http://127.0.0.1:${port}/..%2F..%2Fetc%2Fpasswd`);
  assert.equal(traversal.status, 403);
  const outsideDir = mkdtempSync(path.join(os.tmpdir(), 'glancelens-outside-'));
  const outsideFile = path.join(outsideDir, 'secret.txt');
  const linkPath = path.join(root, '.tmp-dev-server-outside-link');
  writeFileSync(outsideFile, 'outside the web root');
  try {
    symlinkSync(outsideFile, linkPath, 'file');
    const escaped = await fetch(`http://127.0.0.1:${port}/.tmp-dev-server-outside-link`);
    assert.equal(escaped.status, 403);
  } finally {
    rmSync(linkPath, { force: true });
    rmSync(outsideDir, { recursive: true, force: true });
  }
  child.kill('SIGTERM');
  await once(child, 'exit');
});

test('demo tooling has no eval execution path', () => {
  assert.equal(/\beval\s*\(/.test(read('scripts/record-demo.mjs')), false);
});

test('Chrome lookup accepts explicit configuration and PATH entries', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'glancelens-chrome-test-'));
  try {
    const bin = path.join(dir, 'chrome');
    writeFileSync(bin, '#!/bin/sh\nexit 0\n');
    chmodSync(bin, 0o755);
    assert.equal(findChromeExecutable({ env: { GLANCELENS_CHROME: bin, PATH: '' } }), bin);
    assert.equal(findChromeExecutable({ env: { PATH: dir } }), bin);
    assert.throws(
      () => findChromeExecutable({ env: { GLANCELENS_CHROME: path.join(dir, 'missing'), PATH: '' } }),
      /not executable/
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('browser audit tooling uses dynamic loopback CDP ports and no wildcard origin', () => {
  const audit = read('scripts/cdp-audit.mjs');
  const recorder = read('scripts/record-demo.mjs');
  assert.equal(audit.includes('--remote-debugging-port=0'), true);
  assert.equal(audit.includes('--remote-allow-origins'), false);
  assert.equal(audit.includes('19877'), false);
  assert.equal(audit.includes("'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'"), false);
  assert.equal(recorder.includes("'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'"), false);
  assert.match(read('scripts/chrome-path.mjs'), /GLANCELENS_CHROME/);
});
