import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  countWords,
  cardText,
  scheduleCards,
  pacerPosition,
  driftStatus,
  pacerBar,
  formatClock,
} from '../js/pacer.js';

const DECK = [
  { id: 0, lines: ['one two three four five', 'six seven eight nine ten'] }, // 10 words
  { id: 1, lines: ['eleven twelve thirteen fourteen fifteen'] },               // 5 words
  { id: 2, lines: ['sixteen seventeen eighteen nineteen twenty'] },            // 5 words
];

test('countWords counts whitespace-separated tokens', () => {
  assert.equal(countWords('a b c'), 3);
  assert.equal(countWords('  spaced   out  '), 2);
  assert.equal(countWords(''), 0);
});

test('cardText joins lines', () => {
  assert.equal(cardText({ lines: ['a b', 'c'] }), 'a b c');
  assert.equal(cardText({ text: 'solo' }), 'solo');
  assert.equal(cardText(null), '');
});

test('scheduleCards accumulates windows at the target wpm', () => {
  const s = scheduleCards(DECK, 120); // 120 wpm = 500ms per word
  assert.equal(s.length, 3);
  assert.equal(s[0].startMs, 0);
  assert.equal(s[0].endMs, 5000);
  assert.equal(s[1].startMs, 5000);
  assert.equal(s[1].endMs, 7500);
  assert.equal(s[2].endMs, 10000);
});

test('scheduleCards guards a zero wpm', () => {
  const s = scheduleCards(DECK, 0);
  assert.equal(s[0].endMs > s[0].startMs, true);
});

test('pacerPosition lands in the right card', () => {
  const s = scheduleCards(DECK, 120);
  assert.equal(pacerPosition(s, 0).index, 0);
  assert.equal(pacerPosition(s, 2500).index, 0);
  assert.equal(pacerPosition(s, 2500).cardProgress, 0.5);
  assert.equal(pacerPosition(s, 5000).index, 1);
  assert.equal(pacerPosition(s, 9999).index, 2);
});

test('pacerPosition clamps past the end', () => {
  const s = scheduleCards(DECK, 120);
  const p = pacerPosition(s, 60000);
  assert.equal(p.done, true);
  assert.equal(p.index, 2);
  assert.equal(p.cardProgress, 1);
  assert.equal(p.overall, 1);
});

test('pacerPosition of empty schedule is done', () => {
  const p = pacerPosition([], 0);
  assert.equal(p.done, true);
  assert.equal(p.index, 0);
});

test('driftStatus reports on-pace when aligned', () => {
  const s = scheduleCards(DECK, 120);
  const d = driftStatus(s, 1, 6000);
  assert.equal(d.status, 'on-pace');
  assert.equal(d.expected, 1);
  assert.equal(d.offBySec, 0);
});

test('driftStatus measures being behind', () => {
  const s = scheduleCards(DECK, 120);
  const d = driftStatus(s, 0, 7000);
  assert.equal(d.status, 'behind');
  assert.equal(d.expected, 1);
  assert.equal(d.offBySec, 2);
});

test('driftStatus measures being ahead', () => {
  const s = scheduleCards(DECK, 120);
  const d = driftStatus(s, 2, 1000);
  assert.equal(d.status, 'ahead');
  assert.equal(d.expected, 0);
  assert.equal(d.offBySec, 6.5);
});

test('pacerBar fills proportionally and clamps', () => {
  assert.equal(pacerBar(0, 10), '──────────');
  assert.equal(pacerBar(1, 10), '━━━━━━━━━━');
  assert.equal(pacerBar(0.5, 10), '━━━━━─────');
  assert.equal(pacerBar(1.7, 4), '━━━━');
  assert.equal(pacerBar(-0.5, 4), '────');
});

test('formatClock renders MM:SS', () => {
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(61000), '01:01');
  assert.equal(formatClock(59999), '01:00');
  assert.equal(formatClock(-500), '00:00');
});

test('formatClock renders non-finite input as 00:00 instead of NaN', () => {
  assert.equal(formatClock(NaN), '00:00');
  assert.equal(formatClock(Infinity), '00:00');
  assert.equal(formatClock(-Infinity), '00:00');
  assert.equal(formatClock(undefined), '00:00');
});

test('pacerBar uses documented G2 block glyphs and stays at requested width', () => {
  const bar = pacerBar(0.5, 12);
  assert.equal([...bar].length, 12);
  assert.match(bar, /^━+─+$/);
  assert.equal(pacerBar(0, 4), '────');
  assert.equal(pacerBar(1, 4), '━━━━');
});
