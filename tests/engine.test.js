import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createG2Transport } from '../src/g2-bridge.js';
import { createHudEngine } from '../src/hud-engine.js';
import { hydrateState } from '../js/deck.js';

const NOW = 1_000_000;
let clock = NOW;

function rig(state) {
  const transport = createG2Transport({ sdk: null });
  const renders = [];
  const persists = [];
  const engine = createHudEngine({
    transport,
    onRender: (spec, s) => renders.push({ spec, mode: s.mode }),
    onPersist: (s) => persists.push(s),
    now: () => clock,
  });
  return { transport, engine, renders, persists };
}

test('mock transport initializes as sim-mock in node', async () => {
  const t = createG2Transport({ sdk: null });
  const kind = await t.init();
  assert.equal(kind, 'sim-mock');
  assert.equal(t.kind, 'sim-mock');
});

test('full session: start, gestures, modes, shutdown', async () => {
  clock = NOW;
  const { transport, engine, renders } = rig(hydrateState(null, NOW));
  await engine.start(hydrateState(null, NOW));

  assert.equal(renders.length, 1);
  assert.equal(renders[0].mode, 'home');
  assert.equal(renders[0].spec.listObjects.length, 1);

  // menu switch into cuecard via raw event
  await engine.inject({ menuItemClickEvent: { itemID: 1 } });
  assert.equal(engine.getState().mode, 'cuecard');
  const last = renders[renders.length - 1];
  assert.equal(last.spec.textObjects.length, 2);
  assert.equal(last.spec.textObjects[1].isEventCapture, 1);
  assert.equal(last.spec.textObjects[1].content.includes('CARD 1/'), true);

  // tap via raw sys event toggles the pacer
  await engine.inject({ sysEvent: { eventType: 0, eventSource: 1 } });
  assert.equal(engine.getState().cue.running, true);

  // scroll via raw text event moves the card
  await engine.inject({ textEvent: { eventType: 2 } });
  assert.equal(engine.getState().cue.index, 1);

  // menu item 9 shuts the page down with the system dialog
  await engine.inject({ menuItemClickEvent: { itemID: 9 } });
  const stats = transport.stats();
  assert.equal(stats.errors, 0);
  assert.equal(stats.recent.includes('shutDownPageContainer'), true);
  assert.equal(stats.calls >= 4, true);
});

test('transport call order: create then rebuild then upgrade', async () => {
  clock = NOW;
  const { transport, engine } = rig(hydrateState(null, NOW));
  await engine.start(hydrateState(null, NOW));
  await engine.inject({ menuItemClickEvent: { itemID: 3 } }); // rebuild into flash
  await engine.inject({ sysEvent: { eventType: 0, eventSource: 1 } }); // tap -> upgrade
  const stats = transport.stats();
  const order = stats.recent;
  assert.equal(order.includes('createStartUpPageContainer'), true);
  assert.equal(order.includes('rebuildPageContainer'), true);
  assert.equal(order.includes('textContainerUpgrade'), true);
  assert.equal(order[0], 'createStartUpPageContainer');
});

test('persist effect fires on state change', async () => {
  clock = NOW;
  const { engine, persists } = rig(hydrateState(null, NOW));
  await engine.start(hydrateState(null, NOW));
  await engine.inject({ menuItemClickEvent: { itemID: 1 } });
  await engine.inject({ sysEvent: { eventType: 0, eventSource: 1 } });
  assert.equal(persists.length >= 1, true);
});

test('mock storage round-trips values', async () => {
  const t = createG2Transport({ sdk: null });
  await t.init();
  await t.storageSet('k1', 'v1');
  assert.equal(await t.storageGet('k1'), 'v1');
  assert.equal(await t.storageGet('nope'), null);
});

test('emit fan-out reaches every listener', async () => {
  const t = createG2Transport({ sdk: null });
  await t.init();
  let a = 0;
  let b = 0;
  t.onEvent(() => a++);
  t.onEvent(() => b++);
  t.emit({ sysEvent: { eventType: 0 } });
  t.emit({ sysEvent: { eventType: 3 } });
  assert.equal(a, 2);
  assert.equal(b, 2);
});

test('tick pushes an upgrade only when something changed', async () => {
  clock = NOW;
  const { engine, renders } = rig(hydrateState(null, NOW));
  const s = hydrateState(null, NOW);
  s.mode = 'cuecard';
  await engine.start(s);
  const before = renders.length;
  assert.equal(await engine.tick(), false); // paused: no change
  await engine.inject({ sysEvent: { eventType: 0, eventSource: 1 } }); // start pacer
  clock += 1200;
  assert.equal(await engine.tick(), true);
});

test('sdk transport calls real bridge methods through the adapter', async () => {
  const sent = [];
  const fakeSdk = {
    waitForEvenAppBridge: async () => ({
      getDeviceInfo: async () => ({ model: 'g2' }),
      onEvenHubEvent: () => () => {},
      createStartUpPageContainer: async (c) => { sent.push(['create', c.constructor.name]); return 0; },
      rebuildPageContainer: async (c) => { sent.push(['rebuild', c.constructor.name]); return true; },
      textContainerUpgrade: async (u) => { sent.push(['upgrade', u.content]); return true; },
      shutDownPageContainer: async (m) => { sent.push(['shutdown', m]); return true; },
    }),
    CreateStartUpPageContainer: class { constructor(d) { this.d = d; } },
    RebuildPageContainer: class { constructor(d) { this.d = d; } },
    TextContainerUpgrade: class { constructor(d) { Object.assign(this, d); } },
  };
  // simulate the WebView presence so the adapter takes the evenhub path
  globalThis.window = { flutter_inappwebview: { callHandler: () => {} } };
  try {
    const t = createG2Transport({ sdk: fakeSdk });
    const kind = await t.init();
    assert.equal(kind, 'evenhub');
    await t.createPage({ containerTotalNum: 1 });
    await t.rebuildPage({ containerTotalNum: 1 });
    await t.upgradeText({ containerID: 2, containerName: 'hudbody', content: 'hi' });
    await t.shutdown(1);
    assert.deepEqual(sent.map((s) => s[0]), ['create', 'rebuild', 'upgrade', 'shutdown']);
    assert.deepEqual(sent[2], ['upgrade', 'hi']);
    assert.equal(sent[3][1], 1);
    const stats = t.stats();
    assert.equal(stats.errors, 0);
  } finally {
    delete globalThis.window;
  }
});

test('failed probe falls back to sim-mock', async () => {
  const fakeSdk = {
    waitForEvenAppBridge: async () => ({
      getDeviceInfo: async () => { throw new Error('no host'); },
      onEvenHubEvent: () => () => {},
    }),
  };
  globalThis.window = { flutter_inappwebview: { callHandler: () => {} } };
  try {
    const t = createG2Transport({ sdk: fakeSdk });
    assert.equal(await t.init(), 'sim-mock');
    assert.equal(t.kind, 'sim-mock');
    await t.createPage({ containerTotalNum: 1 });
    assert.equal(t.stats().errors, 0);
  } finally {
    delete globalThis.window;
  }
});

test('importState restores mode, indexes and briefing done flags in one render', async () => {
  clock = NOW;
  const { engine, renders, persists } = rig(hydrateState(null, NOW));
  await engine.start(hydrateState(null, NOW));
  const next = hydrateState(null, NOW);
  next.mode = 'brief';
  next.brief.index = 1;
  next.brief.done = next.brief.cards.map((_, i) => i === 1);
  next.cue.index = 2;
  await engine.importState(next);
  assert.equal(engine.getState().mode, 'brief');
  assert.equal(engine.getState().brief.index, 1);
  assert.equal(engine.getState().brief.done[1], true);
  assert.equal(renders[renders.length - 1].mode, 'brief');
  assert.equal(persists.length >= 1, true);
});

test('setAiSettings replaces ai config immutably and persists immediately', async () => {
  clock = NOW;
  const { engine, persists } = rig(hydrateState(null, NOW));
  const initial = hydrateState(null, NOW);
  await engine.start(initial);
  const before = engine.getState().ai;
  await engine.setAiSettings({ enabled: true, baseUrl: 'https://example.invalid/v1', model: 'test-model' });
  const after = engine.getState().ai;
  assert.equal(after.enabled, true);
  assert.equal(after.model, 'test-model');
  assert.notEqual(after, before);
  assert.equal(before.enabled, false);
  assert.equal(persists.length >= 1, true);
});
