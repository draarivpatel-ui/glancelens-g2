// hud-engine.js - drives one GlanceLens session: keeps app state, turns
// raw Even Hub events into gestures, pushes page specs over the
// transport, and mirrors every render to an optional preview callback.

import { buildPage, applyGesture, tickState, MODES } from '../js/hud.js';
import { validatePageSpec } from '../js/budget.js';
import { classifyEvent } from '../js/gestures.js';

export function createHudEngine(options) {
  const transport = options.transport;
  const onRender = options.onRender || null;
  const onStatus = options.onStatus || null;
  const onPersist = options.onPersist || null;
  const now = options.now || (() => Date.now());

  let state = null;
  let created = false;
  let lastTick = 0;
  let unsubEvents = null;

  function status(msg) {
    if (onStatus) onStatus(msg);
  }

  async function render(first) {
    const built = buildPage(state, now());
    const errors = validatePageSpec(built.spec);
    if (errors.length > 0) {
      status({ level: 'error', errors });
      return false;
    }
    if (!created || first) {
      await transport.createPage(built.spec);
      created = true;
    } else {
      await transport.rebuildPage(built.spec);
    }
    if (onRender) onRender(built.spec, state);
    return true;
  }

  async function upgrade() {
    const built = buildPage(state, now());
    const errors = validatePageSpec(built.spec);
    if (errors.length > 0) {
      status({ level: 'error', errors });
      return false;
    }
    if (!created || state.mode === 'home') return render(!created);
    // Flicker-free in-place updates for both text containers.
    await Promise.all([
      transport.upgradeText({ containerID: 1, containerName: 'hudtop', content: built.header }),
      transport.upgradeText({ containerID: 2, containerName: 'hudbody', content: built.body }),
    ]);
    if (onRender) onRender(built.spec, state);
    return true;
  }

  async function dispatch(g) {
    const res = applyGesture(state, { ...g, now: now() });
    state = res.state;
    for (const e of res.effects) {
      if (e.type === 'shutdown') await transport.shutdown(e.exitMode);
      else if (e.type === 'rebuild') await render(false);
      else if (e.type === 'upgrade') await upgrade();
      else if (e.type === 'persist' && onPersist) await onPersist(state, { immediate: Boolean(e.immediate) });
    }
  }

  function handleEvent(evt) {
    const g = classifyEvent(evt);
    if (g.gesture === 'unknown' || g.gesture === 'imu') return;
    return dispatch(g);
  }

  async function start(initialState) {
    state = initialState;
    lastTick = now();
    await transport.init();
    unsubEvents = transport.onEvent((evt) => handleEvent(evt));
    await render(true);
    return state;
  }

  // Periodic clock advance (pacer + sprint). Returns true when the HUD
  // was pushed.
  async function tick() {
    const t = now();
    const dt = t - lastTick;
    lastTick = t;
    const res = tickState(state, dt, t);
    if (!res.changed) return false;
    state = res.state;
    await upgrade();
    return true;
  }

  return {
    start,
    dispatch,
    inject: handleEvent,
    tick,
    getState: () => state,
    async setMode(mode) {
      if (!MODES.includes(mode) && mode !== 'home') return;
      if (state.mode === mode) return;
      state = { ...state, mode };
      await render(false);
      if (onPersist) onPersist(state);
    },

    async importState(nextState) {
      state = nextState;
      await render(false);
      if (onPersist) await onPersist(state, { immediate: true });
    },
    async setAiSettings(ai) {
      state = { ...state, ai: { ...state.ai, ...ai } };
      if (onPersist) await onPersist(state, { immediate: true });
    },
    async loadCueDeck(deck) {
      state = { ...state, cue: { ...state.cue, deck, index: 0, elapsedMs: 0, running: false } };
      await upgrade();
      if (onPersist) onPersist(state);
    },
    async setCueWpm(wpm) {
      state = { ...state, cue: { ...state.cue, wpm } };
      await upgrade();
      if (onPersist) onPersist(state);
    },
    async loadAgenda(agenda) {
      state = { ...state, focus: agenda };
      await upgrade();
      if (onPersist) onPersist(state);
    },
    async loadFlashCards(cards) {
      state = { ...state, flash: { cards, index: 0, flipped: false } };
      await upgrade();
      if (onPersist) onPersist(state);
    },
    async loadBrief(cards) {
      state = { ...state, brief: { cards, index: 0, done: cards.map(() => false) } };
      await upgrade();
      if (onPersist) onPersist(state);
    },
    dispose() {
      if (unsubEvents) unsubEvents();
      transport.dispose();
    },
  };
}
