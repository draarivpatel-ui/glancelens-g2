// sm2.js - deterministic SM-2 spaced repetition scheduling.
// Canonical SuperMemo SM-2: quality 0-5, ease floor 1.3, interval
// progression 1d -> 6d -> previous * ease. GlanceLens exposes two
// rating buttons: Hard maps to quality 3, Easy to quality 5.

export const QUALITY_HARD = 3;
export const QUALITY_EASY = 5;
export const MIN_EASE = 1.3;
export const DEFAULT_EASE = 2.5;
export const DAY_MS = 86400000;

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

export function newCard(fields) {
  return {
    id: fields.id,
    front: String(fields.front || ''),
    back: String(fields.back || ''),
    reps: 0,
    lapses: 0,
    ease: DEFAULT_EASE,
    intervalDays: 0,
    dueAt: fields.now || 0,
    state: 'new',
    lastQuality: null,
  };
}

// Pure SM-2 review step. Returns a new card object; never mutates.
export function rate(card, quality, now) {
  const q = Math.max(0, Math.min(5, Math.round(quality)));
  const ease = Math.max(MIN_EASE, card.ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  let reps;
  let intervalDays;
  let lapses = card.lapses;
  let state;
  if (q < 3) {
    reps = 0;
    intervalDays = 1;
    lapses = card.lapses + 1;
    state = 'relearn';
  } else {
    reps = card.reps + 1;
    if (card.reps === 0) intervalDays = 1;
    else if (card.reps === 1) intervalDays = 6;
    else intervalDays = Math.round(card.intervalDays * ease);
    state = 'review';
  }
  return {
    ...card,
    reps,
    lapses,
    ease: round3(ease),
    intervalDays,
    dueAt: now + intervalDays * DAY_MS,
    state,
    lastQuality: q,
  };
}

export function rateEasy(card, now) {
  return rate(card, QUALITY_EASY, now);
}

export function rateHard(card, now) {
  return rate(card, QUALITY_HARD, now);
}

export function isDue(card, now) {
  return card.dueAt <= now;
}

// Due cards first (oldest due date first), then future cards by due date.
// Input array is not mutated.
export function dueSort(cards, now) {
  return cards.slice().sort((a, b) => {
    const ad = a.dueAt <= now ? 0 : 1;
    const bd = b.dueAt <= now ? 0 : 1;
    if (ad !== bd) return ad - bd;
    return a.dueAt - b.dueAt;
  });
}

export function nextDueIndex(cards, now) {
  if (cards.length === 0) return -1;
  let best = -1;
  for (let i = 0; i < cards.length; i++) {
    if (cards[i].dueAt <= now && (best === -1 || cards[i].dueAt < cards[best].dueAt)) best = i;
  }
  if (best !== -1) return best;
  let soonest = 0;
  for (let i = 1; i < cards.length; i++) {
    if (cards[i].dueAt < cards[soonest].dueAt) soonest = i;
  }
  return soonest;
}

export function nextReviewLabel(card, now) {
  const delta = card.dueAt - now;
  if (delta <= 0) return 'due now';
  const minutes = Math.ceil(delta / 60000);
  if (minutes < 60) return 'in ' + minutes + 'm';
  const hours = Math.ceil(minutes / 60);
  if (hours < 24) return 'in ' + hours + 'h';
  const days = Math.ceil(hours / 24);
  return 'in ' + days + 'd';
}
