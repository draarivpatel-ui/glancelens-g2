import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCueDeck,
  validateFlashDeck,
  validateAgenda,
  normalizeCueDeck,
  parseJson,
  exportJson,
  serializeState,
  deserializeState,
  hydrateState,
  paginateBullets,
  briefCardsFromText,
  sampleCueDeckRaw,
  sampleFlashCardsRaw,
  sampleBriefText,
} from '../js/deck.js';
import { summarize } from '../js/digest.js';
import { HUD_COLS } from '../js/budget.js';

const NOW = 1_000_000;

test('cue deck validation rejects bad shapes', () => {
  assert.equal(validateCueDeck(null).ok, false);
  assert.equal(validateCueDeck({}).ok, false);
  assert.equal(validateCueDeck({ cards: [] }).ok, false);
  assert.equal(validateCueDeck({ cards: [{ text: '' }] }).ok, false);
});

test('cue deck splits long cards into 3-line display cards', () => {
  const long = 'word '.repeat(40).trim(); // wraps to several 45-col lines
  const v = validateCueDeck({ title: 't', cards: [{ text: long }] });
  assert.equal(v.ok, true);
  for (const c of v.deck.cards) {
    assert.equal(c.lines.length <= 3, true);
    for (const l of c.lines) assert.equal(l.length <= HUD_COLS, true);
  }
  assert.equal(v.deck.cards.length > 1, true);
});

test('cue deck accepts strings and text objects', () => {
  const v = validateCueDeck({ title: 'x', cards: ['line one', { text: 'line two' }] });
  assert.equal(v.ok, true);
  assert.equal(v.deck.cards.length, 2);
});

test('flash deck requires front and back', () => {
  const v = validateFlashDeck({ cards: [{ front: 'q', back: 'a' }, { front: 'only' }] }, NOW);
  assert.equal(v.ok, true);
  assert.equal(v.deck.cards.length, 1);
  assert.equal(v.deck.cards[0].front, 'q');
  assert.equal(v.deck.cards[0].state, 'new');
});

test('flash deck rejects empty and non-object input', () => {
  assert.equal(validateFlashDeck('x').ok, false);
  assert.equal(validateFlashDeck({ cards: 'nope' }).ok, false);
});

test('flash deck restores sm2 sub-state when present', () => {
  const v = validateFlashDeck({
    cards: [{ front: 'q', back: 'a', sm2: { reps: 3, lapses: 1, ease: 2.36, intervalDays: 6, dueAt: 42 } }],
  }, NOW);
  const c = v.deck.cards[0];
  assert.equal(c.reps, 3);
  assert.equal(c.lapses, 1);
  assert.equal(c.ease, 2.36);
  assert.equal(c.dueAt, 42);
  assert.equal(c.state, 'review');
});

test('agenda validation bounds sprint minutes', () => {
  assert.equal(validateAgenda({ sprintMinutes: 0, tasks: [] }).ok, false);
  assert.equal(validateAgenda({ sprintMinutes: 601, tasks: [] }).ok, false);
  assert.equal(validateAgenda({ tasks: 'no' }).ok, false);
  const v = validateAgenda({ sprintMinutes: 50, tasks: [{ title: 'x' }] });
  assert.equal(v.ok, true);
  assert.equal(v.agenda.sprint.durationMs, 50 * 60000);
});

test('paginateBullets chunks bullets into cards', () => {
  assert.deepEqual(paginateBullets(['a', 'b', 'c', 'd', 'e'], 4), [['a', 'b', 'c', 'd'], ['e']]);
  assert.deepEqual(paginateBullets([], 4), [[]]);
});

test('briefCardsFromText distills real notes into cards', () => {
  const cards = briefCardsFromText(sampleBriefText(), summarize, { maxBullets: 6 });
  assert.equal(cards.length >= 1, true);
  for (const card of cards) {
    assert.equal(card.length <= 4, true);
    for (const b of card) assert.equal(b.length <= HUD_COLS, true);
  }
});

test('parseJson reports errors without throwing', () => {
  assert.equal(parseJson('{bad').ok, false);
  assert.equal(parseJson('{"a":1}').ok, true);
});

test('exportJson round-trips through parseJson', () => {
  const v = { a: 1, b: ['x', 'y'] };
  const p = parseJson(exportJson(v));
  assert.equal(p.ok, true);
  assert.deepEqual(p.value, v);
});

test('serializeState excludes api keys and keeps sm2 fields', () => {
  const s = hydrateState(null, NOW);
  s.ai.enabled = true;
  s.ai.baseUrl = 'https://example.test/v1';
  const out = serializeState(s);
  assert.equal(out.includes('apiKey'), false);
  assert.equal(out.includes('AIza'), false);
  const parsed = JSON.parse(out);
  assert.equal(parsed.flash.cards[0].sm2.ease, 2.5);
});

test('hydrate and serialize round-trip preserves every field', () => {
  const s = hydrateState(null, NOW);
  s.mode = 'flash';
  s.cue.wpm = 185;
  s.cue.index = 2;
  s.flash.index = 1;
  s.focus.cursor = 2;
  s.focus.tasks[0].done = true;
  s.brief.index = 1;
  const restored = deserializeState(serializeState(s), NOW);
  assert.equal(restored.mode, 'flash');
  assert.equal(restored.cue.wpm, 185);
  assert.equal(restored.cue.deck.cards.length, s.cue.deck.cards.length);
  assert.equal(restored.focus.tasks.length, s.focus.tasks.length);
  assert.equal(restored.focus.tasks[0].done, true);
  assert.equal(restored.focus.cursor, 2);
  assert.equal(restored.flash.cards.length, s.flash.cards.length);
  assert.equal(restored.flash.index, 1);
  assert.equal(restored.brief.index, 1);
});

test('hydrateState(null) yields working defaults with samples', () => {
  const s = hydrateState(null, NOW);
  assert.equal(s.mode, 'home');
  assert.equal(s.cue.deck.cards.length > 0, true);
  assert.equal(s.flash.cards.length, 6);
  assert.equal(s.focus.tasks.length, 4);
  assert.equal(s.ai.enabled, false);
});

test('deserializeState throws on garbage', () => {
  assert.throws(() => deserializeState('not json', NOW));
  assert.throws(() => deserializeState('42', NOW));
});

test('hydrate clamps an out-of-range wpm and cursor', () => {
  const s = hydrateState({ cue: { wpm: 9999 }, focus: { tasks: [{ title: 'x' }], cursor: 99 } }, NOW);
  assert.equal(s.cue.wpm, 400);
  assert.equal(s.focus.cursor, 0);
  const s2 = hydrateState({ cue: { wpm: 5 }, focus: { tasks: [{ title: 'x' }], cursor: -9 } }, NOW);
  assert.equal(s2.cue.wpm, 40);
  assert.equal(s2.focus.cursor, 0);
});

test('imported state cannot smuggle a non-finite index or clock into the HUD', () => {
  // JSON turns 1e400 into Infinity, and a hand-edited state.json can carry
  // any magnitude. Every restored number must come back finite.
  const s = deserializeState(
    '{"mode":"cuecard","cue":{"index":1e400,"elapsedMs":1e400,"wpm":150},'
      + '"flash":{"index":1e400},"brief":{"index":-1e400}}',
    NOW
  );
  assert.equal(Number.isFinite(s.cue.index), true);
  assert.equal(Number.isFinite(s.cue.elapsedMs), true);
  assert.equal(Number.isFinite(s.flash.index), true);
  assert.equal(Number.isFinite(s.brief.index), true);
  assert.equal(s.cue.elapsedMs, 0);
  assert.equal(s.cue.index, 0);

  // A huge but finite value is capped at the deck's real running time.
  const big = hydrateState({ cue: { index: 99, elapsedMs: 1e308, wpm: 150 } }, NOW);
  assert.equal(Number.isFinite(big.cue.elapsedMs), true);
  assert.ok(big.cue.elapsedMs > 0 && big.cue.elapsedMs < 1e6);
  assert.equal(big.cue.index, 99);
});

test('samples are valid and sized for the HUD', () => {
  const cd = validateCueDeck(sampleCueDeckRaw());
  assert.equal(cd.ok, true);
  const fd = validateFlashDeck({ cards: sampleFlashCardsRaw() }, NOW);
  assert.equal(fd.ok, true);
  assert.equal(fd.deck.cards.length, 6);
  for (const c of fd.deck.cards) {
    assert.equal(c.front.length <= 64, true);
  }
});
