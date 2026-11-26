import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MODES,
  MENU_ITEMS,
  buildMenuObject,
  buildPage,
  homeSpec,
  bodyText,
  applyGesture,
  tickState,
} from '../js/hud.js';
import { validatePageSpec, HUD_COLS } from '../js/budget.js';
import { hydrateState, deserializeState } from '../js/deck.js';
import { normalizeCueDeck } from '../js/deck.js';
import { createAgenda } from '../js/agenda.js';
import { newCard } from '../js/sm2.js';

const NOW = 1_000_000;

function freshState() {
  return hydrateState(null, NOW);
}

test('every mode page passes the firmware budget validator', () => {
  for (const mode of [...MODES, 'home']) {
    const s = { ...freshState(), mode };
    const { spec } = buildPage(s, NOW);
    assert.deepEqual(validatePageSpec(spec), [], 'mode ' + mode + ' produced invalid spec');
  }
});

test('every HUD body fits rows and columns', () => {
  for (const mode of MODES) {
    const s = { ...freshState(), mode };
    const { body } = buildPage(s, NOW);
    const lines = body.split('\n');
    assert.equal(lines.length <= 6, true, mode + ' has ' + lines.length + ' lines');
    for (const l of lines) {
      assert.equal(l.length <= HUD_COLS, true, mode + ' line too long: ' + l);
    }
    assert.equal(body.length <= 1000, true);
  }
});

test('exactly one container captures events on every page', () => {
  for (const mode of [...MODES, 'home']) {
    const { spec } = buildPage({ ...freshState(), mode }, NOW);
    const all = [...(spec.textObjects || []), ...(spec.listObjects || []), ...(spec.imageObjects || [])];
    assert.equal(all.filter((c) => c.isEventCapture === 1).length, 1, mode);
  }
});

test('menu object is protocol-valid and maps all modes', () => {
  const menu = buildMenuObject();
  const spec = homeSpec();
  spec.menuObject = menu;
  assert.deepEqual(validatePageSpec(spec), []);
  const ids = MENU_ITEMS.map((m) => m.id);
  assert.deepEqual(ids, [1, 2, 3, 4, 5, 9]);
  assert.equal(new Set(ids).size, ids.length);
});

test('home list carries all modes plus exit', () => {
  const spec = homeSpec();
  const items = spec.listObjects[0].itemContainer.itemName;
  assert.equal(items.length, 5);
  assert.equal(items[4], 'Exit GlanceLens');
  assert.equal(spec.listObjects[0].itemContainer.itemCount, 5);
});

test('menu gesture switches mode with a rebuild', () => {
  const s = freshState();
  const r = applyGesture(s, { gesture: 'menu', itemID: 2 });
  assert.equal(r.state.mode, 'focus');
  assert.equal(r.effects[0].type, 'rebuild');
});

test('menu exit emits shutdown with system confirm', () => {
  const r = applyGesture(freshState(), { gesture: 'menu', itemID: 9 });
  assert.deepEqual(r.effects, [{ type: 'persist', immediate: true }, { type: 'shutdown', exitMode: 1 }]);
});

test('double tap always emits shutdown(1) from any mode', () => {
  for (const mode of [...MODES, 'home']) {
    const r = applyGesture({ ...freshState(), mode }, { gesture: 'double' });
    assert.deepEqual(r.effects, [{ type: 'persist', immediate: true }, { type: 'shutdown', exitMode: 1 }], mode);
  }
});

test('unknown menu id and unknown gesture are noop', () => {
  const s = freshState();
  assert.equal(applyGesture(s, { gesture: 'menu', itemID: 77 }).effects[0].type, 'noop');
  assert.equal(applyGesture(s, { gesture: 'banana' }).effects[0].type, 'noop');
  assert.equal(applyGesture(s, null).effects[0].type, 'noop');
  assert.equal(applyGesture(s, { gesture: 'long-press' }).effects[0].type, 'noop');
});

test('home tap on a mode index switches into it', () => {
  const s = { ...freshState(), mode: 'home' };
  const r = applyGesture(s, { gesture: 'tap', index: 0 });
  assert.equal(r.state.mode, 'cuecard');
  const r2 = applyGesture(s, { gesture: 'tap', index: 4 });
  assert.deepEqual(r2.effects, [{ type: 'persist', immediate: true }, { type: 'shutdown', exitMode: 1 }]);
  const r3 = applyGesture(s, { gesture: 'tap' });
  assert.equal(r3.effects[0].type, 'noop');
});

test('cuecard tap toggles the pacer and scroll navigates', () => {
  let s = { ...freshState(), mode: 'cuecard' };
  const r = applyGesture(s, { gesture: 'tap' });
  assert.equal(r.state.cue.running, true);
  const r2 = applyGesture(r.state, { gesture: 'scroll-down' });
  assert.equal(r2.state.cue.index, 1);
  const r3 = applyGesture(r2.state, { gesture: 'scroll-up' });
  assert.equal(r3.state.cue.index, 0);
  const r4 = applyGesture(r3.state, { gesture: 'scroll-up' });
  assert.equal(r4.effects[0].type, 'noop');
});

test('cuecard long-release resets position', () => {
  let s = { ...freshState(), mode: 'cuecard' };
  s = { ...s, cue: { ...s.cue, index: 3, elapsedMs: 5000, running: true } };
  const r = applyGesture(s, { gesture: 'long-release' });
  assert.equal(r.state.cue.index, 0);
  assert.equal(r.state.cue.elapsedMs, 0);
  assert.equal(r.state.cue.running, false);
});

test('cuecard tap on finished pacer restarts from the top', () => {
  let s = { ...freshState(), mode: 'cuecard' };
  s = { ...s, cue: { ...s.cue, elapsedMs: 9e9, running: false } };
  const r = applyGesture(s, { gesture: 'tap' });
  assert.equal(r.state.cue.running, true);
  assert.equal(r.state.cue.elapsedMs, 0);
  assert.equal(r.state.cue.index, 0);
});

test('focus tap toggles sprint, scroll moves cursor, hold checks', () => {
  let s = { ...freshState(), mode: 'focus' };
  const r = applyGesture(s, { gesture: 'tap', now: NOW });
  assert.equal(r.state.focus.sprint.running, true);
  const r2 = applyGesture(r.state, { gesture: 'scroll-down' });
  assert.equal(r2.state.focus.cursor, 1);
  const r3 = applyGesture(r2.state, { gesture: 'long-release' });
  assert.equal(r3.state.focus.tasks[1].done, true);
});

test('focus scroll at clamp is noop', () => {
  const s = { ...freshState(), mode: 'focus' };
  const r = applyGesture(s, { gesture: 'scroll-up' });
  assert.equal(r.effects[0].type, 'noop');
});

test('flash tap flips then rates easy and advances', () => {
  let s = { ...freshState(), mode: 'flash' };
  const r = applyGesture(s, { gesture: 'tap' });
  assert.equal(r.state.flash.flipped, true);
  const r2 = applyGesture(r.state, { gesture: 'tap', now: NOW });
  assert.equal(r2.state.flash.flipped, false);
  assert.equal(r2.state.flash.cards[0].reps, 1);
  assert.equal(r2.state.flash.cards[0].lastQuality, 5);
});

test('flash hold rates hard without flipping first', () => {
  let s = { ...freshState(), mode: 'flash' };
  const flip = applyGesture(s, { gesture: 'tap' });
  const r = applyGesture(flip.state, { gesture: 'long-release', now: NOW });
  assert.equal(r.state.flash.cards[0].lastQuality, 3);
  assert.equal(r.state.flash.cards[0].ease, 2.36);
});

test('flash scroll browses without rating', () => {
  let s = { ...freshState(), mode: 'flash' };
  const r = applyGesture(s, { gesture: 'scroll-down' });
  assert.equal(r.state.flash.index, 1);
  assert.equal(r.state.flash.cards[0].reps, 0);
  const r2 = applyGesture(r.state, { gesture: 'scroll-up' });
  assert.equal(r2.state.flash.index, 0);
  const r3 = applyGesture(r2.state, { gesture: 'scroll-up' });
  assert.equal(r3.effects[0].type, 'noop');
});

test('brief tap and swipe navigate cards, hold toggles done', () => {
  let s = { ...freshState(), mode: 'brief' };
  const r = applyGesture(s, { gesture: 'tap' });
  assert.equal(r.state.brief.index, 1);
  const r2 = applyGesture(r.state, { gesture: 'scroll-up' });
  assert.equal(r2.state.brief.index, 0);
  const r3 = applyGesture(r2.state, { gesture: 'long-release' });
  assert.equal(r3.state.brief.done[0], true);
});

test('cue body shows card, clock and pace hints', () => {
  const s = { ...freshState(), mode: 'cuecard' };
  const body = bodyText(s, NOW);
  assert.equal(body.includes('CARD 1/'), true);
  assert.equal(body.includes('PAUSED'), true);
  assert.equal(body.includes('wpm'), true);
  assert.equal(body.includes('tap:run/pause'), true);
});

test('focus body shows sprint and tasks', () => {
  const s = { ...freshState(), mode: 'focus' };
  const body = bodyText(s, NOW);
  assert.equal(body.includes('SPRINT 25:00'), true);
  assert.equal(body.includes('PAUSED'), true);
  assert.equal(body.includes('> [ ]'), true);
});

test('flash body shows due counts and flip hints', () => {
  const s = { ...freshState(), mode: 'flash' };
  const body = bodyText(s, NOW);
  assert.equal(body.includes('CARD 1/6'), true);
  assert.equal(body.includes('due'), true);
  assert.equal(body.includes('tap:flip'), true);
  const flipped = { ...s, flash: { ...s.flash, flipped: true } };
  assert.equal(bodyText(flipped, NOW).includes('tap:easy'), true);
});

test('brief body shows bullets with dash marks', () => {
  const s = { ...freshState(), mode: 'brief' };
  const body = bodyText(s, NOW);
  assert.equal(body.includes('BRIEF 1/'), true);
  assert.equal(body.includes('- '), true);
});

test('tickState advances a running pacer and auto-advances cards', () => {
  const deck = normalizeCueDeck({
    title: 't',
    cards: [{ text: 'one two' }, { text: 'three four' }],
  });
  let s = { ...freshState(), mode: 'cuecard' };
  s = { ...s, cue: { ...s.cue, deck, wpm: 120, running: true, elapsedMs: 0 } };
  // 2 words at 120wpm = 1s per card
  const r = tickState(s, 1500, NOW + 1500);
  assert.equal(r.changed, true);
  assert.equal(r.state.cue.index, 1);
  const r2 = tickState(r.state, 2000, NOW + 3500);
  assert.equal(r2.state.cue.running, false);
});

test('tickState while paused is a quiet noop', () => {
  const s = { ...freshState(), mode: 'cuecard' };
  const r = tickState(s, 500, NOW);
  assert.equal(r.changed, false);
  assert.equal(r.state, s);
});

test('tickState advances a running sprint to finished', () => {
  let s = { ...freshState(), mode: 'focus' };
  s = { ...s, focus: { ...s.focus, sprint: { ...s.focus.sprint, running: true, lastStart: 0 } } };
  const r = tickState(s, 26 * 60000, 26 * 60000);
  assert.equal(r.changed, true);
  assert.equal(r.state.focus.sprint.finished, true);
});

test('applyGesture marks every state change with persist', () => {
  const s = { ...freshState(), mode: 'cuecard' };
  const r = applyGesture(s, { gesture: 'tap' });
  assert.equal(r.effects.some((e) => e.type === 'persist'), true);
  const r2 = applyGesture(s, { gesture: 'scroll-up' });
  assert.equal(r2.effects.some((e) => e.type === 'persist'), false);
});

test('empty flash deck is a safe noop', () => {
  let s = { ...freshState(), mode: 'flash' };
  s = { ...s, flash: { cards: [], index: 0, flipped: false } };
  const r = applyGesture(s, { gesture: 'tap', now: NOW });
  assert.equal(r.effects[0].type, 'noop');
  const body = bodyText(s, NOW);
  assert.equal(body.includes('no cards'), true);
});

test('flash body renders a future review label without ReferenceError', () => {
  const s = hydrateState(null, 1000);
  s.mode = 'flash';
  s.flash.cards = [{ id: 0, front: 'f', back: 'b', reps: 1, lapses: 0, ease: 2.5, intervalDays: 1, dueAt: 86400000 + 1000, state: 'review', lastQuality: 5 }];
  s.flash.index = 0;
  const txt = bodyText(s, 1000);
  assert.match(txt, /in 1d/);
});

test('tickState on an empty running cue deck stops cleanly', () => {
  const s = hydrateState(null, 0);
  s.mode = 'cuecard';
  s.cue.deck = { title: 'empty', cards: [] };
  s.cue.running = true;
  const r = tickState(s, 500, 500);
  assert.equal(r.changed, true);
  assert.equal(r.state.cue.running, false);
  assert.equal(r.state.cue.elapsedMs, 0);
});

test('exit gestures request immediate persistence before shutdown or noop', () => {
  const s = hydrateState(null, 0);
  const osExit = applyGesture(s, { gesture: 'exit' });
  assert.deepEqual(osExit.effects.map((e) => e.type), ['persist', 'noop']);
  assert.equal(osExit.effects[0].immediate, true);
  const dbl = applyGesture(s, { gesture: 'double' });
  assert.deepEqual(dbl.effects.map((e) => e.type), ['persist', 'shutdown']);
  assert.equal(dbl.effects[0].immediate, true);
});

test('a hostile imported cue clock never renders NaN or Infinity on the HUD', () => {
  const s = deserializeState('{"mode":"cuecard","cue":{"index":0,"elapsedMs":1e400,"wpm":150}}', NOW);
  const body = bodyText(s, NOW);
  assert.equal(/NaN|Infinity/.test(body), false, 'body leaked a non-finite number: ' + body);
  assert.match(body, /CARD 1\/\d+/);
  assert.match(body, /00:00/);
});

test('dense uppercase cue input is width-wrapped before reaching the HUD', () => {
  const deck = normalizeCueDeck({ cards: [{ text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWXYZ ordinary lowercase tail' }] });
  assert.ok(deck.cards.length >= 1);
  assert.ok(deck.cards[0].lines.length <= 3);
  assert.notEqual(deck.cards[0].lines[0].length, 45);
});
