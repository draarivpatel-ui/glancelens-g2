import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newCard,
  rate,
  rateEasy,
  rateHard,
  isDue,
  dueSort,
  nextDueIndex,
  nextReviewLabel,
  MIN_EASE,
  DAY_MS,
} from '../js/sm2.js';

const NOW = 1_000_000;

test('newCard starts unreviewed and due immediately', () => {
  const c = newCard({ id: 1, front: 'f', back: 'b', now: NOW });
  assert.equal(c.reps, 0);
  assert.equal(c.ease, 2.5);
  assert.equal(c.intervalDays, 0);
  assert.equal(c.state, 'new');
  assert.equal(c.dueAt, NOW);
  assert.equal(isDue(c, NOW), true);
});

test('first easy review: reps 1, interval 1d, ease rises by 0.1', () => {
  const c = rateEasy(newCard({ id: 1, front: 'f', back: 'b' }), NOW);
  assert.equal(c.reps, 1);
  assert.equal(c.intervalDays, 1);
  assert.equal(c.ease, 2.6);
  assert.equal(c.state, 'review');
  assert.equal(c.dueAt, NOW + DAY_MS);
  assert.equal(c.lastQuality, 5);
});

test('second easy review jumps to 6 days', () => {
  let c = newCard({ id: 1, front: 'f', back: 'b' });
  c = rateEasy(c, NOW);
  c = rateEasy(c, NOW + DAY_MS);
  assert.equal(c.reps, 2);
  assert.equal(c.intervalDays, 6);
  assert.equal(c.ease, 2.7);
});

test('third easy review multiplies interval by the updated ease', () => {
  let c = newCard({ id: 1, front: 'f', back: 'b' });
  c = rateEasy(c, NOW);
  c = rateEasy(c, NOW + DAY_MS);
  c = rateEasy(c, NOW + 6 * DAY_MS);
  assert.equal(c.reps, 3);
  assert.equal(c.ease, 2.8);
  assert.equal(c.intervalDays, Math.round(6 * 2.8));
});

test('hard rating keeps the pass but shrinks ease', () => {
  const c = rateHard(newCard({ id: 1, front: 'f', back: 'b' }), NOW);
  assert.equal(c.reps, 1);
  assert.equal(c.intervalDays, 1);
  assert.equal(c.ease, 2.36);
  assert.equal(c.state, 'review');
  assert.equal(c.lastQuality, 3);
});

test('quality below 3 resets reps and counts a lapse', () => {
  let c = rateEasy(newCard({ id: 1, front: 'f', back: 'b' }), NOW);
  c = rateEasy(c, NOW + DAY_MS);
  const lapsed = rate(c, 2, NOW);
  assert.equal(lapsed.reps, 0);
  assert.equal(lapsed.lapses, 1);
  assert.equal(lapsed.intervalDays, 1);
  assert.equal(lapsed.state, 'relearn');
});

test('ease never drops below the 1.3 floor', () => {
  let c = newCard({ id: 1, front: 'f', back: 'b' });
  for (let i = 0; i < 8; i++) c = rate(c, 1, NOW + i);
  assert.equal(c.ease, MIN_EASE);
});

test('quality is clamped into 0..5', () => {
  const hi = rate(newCard({ id: 1, front: 'f', back: 'b' }), 9, NOW);
  assert.equal(hi.lastQuality, 5);
  const lo = rate(newCard({ id: 1, front: 'f', back: 'b' }), -4, NOW);
  assert.equal(lo.lastQuality, 0);
  assert.equal(lo.state, 'relearn');
});

test('rate does not mutate the input card', () => {
  const c = newCard({ id: 1, front: 'f', back: 'b' });
  const out = rateEasy(c, NOW);
  assert.equal(c.reps, 0);
  assert.notEqual(out, c);
});

test('isDue boundary is inclusive', () => {
  const c = { dueAt: 500 };
  assert.equal(isDue(c, 500), true);
  assert.equal(isDue(c, 501), true);
  assert.equal(isDue(c, 499), false);
});

test('dueSort orders due-first then by dueAt', () => {
  const cards = [
    { id: 'a', dueAt: NOW + 900 },
    { id: 'b', dueAt: NOW - 900 },
    { id: 'c', dueAt: NOW - 100 },
    { id: 'd', dueAt: NOW + 100 },
  ];
  const s = dueSort(cards, NOW);
  assert.deepEqual(s.map((c) => c.id), ['b', 'c', 'd', 'a']);
  assert.equal(cards[0].id, 'a');
});

test('nextDueIndex picks oldest due, else soonest upcoming', () => {
  const cards = [
    { dueAt: NOW + 50 },
    { dueAt: NOW - 10 },
    { dueAt: NOW - 30 },
  ];
  assert.equal(nextDueIndex(cards, NOW), 2);
  const future = [{ dueAt: NOW + 50 }, { dueAt: NOW + 20 }];
  assert.equal(nextDueIndex(future, NOW), 1);
  assert.equal(nextDueIndex([], NOW), -1);
});

test('nextReviewLabel renders due, minutes, hours, days', () => {
  assert.equal(nextReviewLabel({ dueAt: NOW - 1 }, NOW), 'due now');
  assert.equal(nextReviewLabel({ dueAt: NOW }, NOW), 'due now');
  assert.equal(nextReviewLabel({ dueAt: NOW + 10 * 60000 }, NOW), 'in 10m');
  assert.equal(nextReviewLabel({ dueAt: NOW + 3 * 3600000 }, NOW), 'in 3h');
  assert.equal(nextReviewLabel({ dueAt: NOW + 2 * DAY_MS }, NOW), 'in 2d');
});
