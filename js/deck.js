// deck.js - content models, JSON import/export validation, companion
// state persistence and built-in sample content. All validation is
// deterministic and side-effect free.

import { wrapTextG2, HUD_COLS, clampToChars } from './budget.js';
import { newCard } from './sm2.js';
import { createAgenda } from './agenda.js';
import { summarize } from './digest.js';
import { scheduleCards } from './pacer.js';

export const STATE_KEY = 'glancelens-state-v1';
export const KEY_KEY = 'glancelens-key-v1';

// --- cue deck -------------------------------------------------------------
// Cue cards are auto-split: every card holds at most 3 display lines of
// at most 45 columns, so a card always fits the HUD body.

export function normalizeCueDeck(input) {
  const rawCards = Array.isArray(input && input.cards) ? input.cards : [];
  const cards = [];
  let id = 0;
  for (const raw of rawCards) {
    const text = typeof raw === 'string' ? raw : String((raw && (raw.text || raw.lines && raw.lines.join('\n'))) || '');
    if (text.trim().length === 0) continue;
    const wrapped = wrapTextG2(text);
    if (wrapped.length === 0) continue;
    for (let i = 0; i < wrapped.length; i += 3) {
      cards.push({ id: id++, lines: wrapped.slice(i, i + 3) });
    }
  }
  return {
    title: clampToChars((input && input.title) || 'Untitled deck', 40),
    cards,
  };
}

export function validateCueDeck(value) {
  const errors = [];
  if (!value || typeof value !== 'object') errors.push('deck must be an object');
  else if (!Array.isArray(value.cards)) errors.push('deck.cards must be an array');
  else if (value.cards.length === 0) errors.push('deck.cards must not be empty');
  if (errors.length > 0) return { ok: false, errors };
  const deck = normalizeCueDeck(value);
  if (deck.cards.length === 0) errors.push('deck produces no display cards');
  return errors.length === 0 ? { ok: true, deck } : { ok: false, errors };
}

// --- flash deck -----------------------------------------------------------

export function normalizeFlashDeck(input, now = 0) {
  const rawCards = Array.isArray(input && input.cards) ? input.cards : [];
  const cards = [];
  let id = 0;
  for (const raw of rawCards) {
    if (!raw || typeof raw !== 'object') continue;
    const front = String(raw.front || '').trim();
    const back = String(raw.back || '').trim();
    if (front.length === 0 || back.length === 0) continue;
    if (raw.sm2 && typeof raw.sm2 === 'object') {
      const num = (value, fallback = 0) => {
        const n = Number(value);
        return Number.isFinite(n) ? n : fallback;
      };
      const ease = num(raw.sm2.ease, 2.5);
      cards.push({
        ...newCard({ id: id++, front, back, now }),
        reps: Math.max(0, Math.floor(num(raw.sm2.reps))),
        lapses: Math.max(0, Math.floor(num(raw.sm2.lapses))),
        ease: ease > 0 ? ease : 2.5,
        intervalDays: Math.max(0, num(raw.sm2.intervalDays)),
        dueAt: Math.max(0, num(raw.sm2.dueAt)),
        state: 'review',
      });
    } else {
      cards.push(newCard({ id: id++, front, back, now }));
    }
  }
  return { title: clampToChars((input && input.title) || 'Flashcards', 40), cards };
}

export function validateFlashDeck(value, now = 0) {
  const errors = [];
  if (!value || typeof value !== 'object') errors.push('deck must be an object');
  else if (!Array.isArray(value.cards)) errors.push('deck.cards must be an array');
  else if (value.cards.length === 0) errors.push('deck.cards must not be empty');
  if (errors.length > 0) return { ok: false, errors };
  const deck = normalizeFlashDeck(value, now);
  if (deck.cards.length === 0) errors.push('deck produces no usable cards (need front+back)');
  return errors.length === 0 ? { ok: true, deck } : { ok: false, errors };
}

// --- agenda ---------------------------------------------------------------

export function validateAgenda(value) {
  const errors = [];
  if (!value || typeof value !== 'object') errors.push('agenda must be an object');
  else {
    if (value.sprintMinutes !== undefined && (!Number.isFinite(value.sprintMinutes) || value.sprintMinutes <= 0 || value.sprintMinutes > 600)) {
      errors.push('sprintMinutes must be a number between 1 and 600');
    }
    if (!Array.isArray(value.tasks)) errors.push('agenda.tasks must be an array');
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, agenda: createAgenda(value) };
}

// --- briefing -------------------------------------------------------------

export function briefCardsFromText(text, summarizeFn, opts = {}) {
  const bullets = summarizeFn(text, opts);
  return paginateBullets(bullets, 4);
}

export function paginateBullets(bullets, perCard = 4) {
  const cards = [];
  for (let i = 0; i < bullets.length; i += perCard) {
    cards.push(bullets.slice(i, i + perCard));
  }
  return cards.length === 0 ? [[]] : cards;
}

// --- JSON io --------------------------------------------------------------

export function parseJson(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    return { ok: false, errors: ['invalid JSON: ' + e.message] };
  }
}

export function exportJson(value) {
  return JSON.stringify(value, null, 2) + '\n';
}

// --- companion state persistence ------------------------------------------
// API keys are deliberately excluded from serialized state and exports.

export function serializeState(state) {
  const out = {
    version: 1,
    mode: state.mode,
    cue: {
      wpm: state.cue.wpm,
      index: state.cue.index,
      elapsedMs: state.cue.elapsedMs,
      deck: state.cue.deck,
    },
    focus: {
      sprintMinutes: Math.round(state.focus.sprint.durationMs / 60000),
      elapsedMs: state.focus.sprint.elapsedMs,
      tasks: state.focus.tasks.map((t) => ({ title: t.title, done: t.done })),
      cursor: state.focus.cursor,
    },
    flash: {
      index: state.flash.index,
      cards: state.flash.cards.map((c) => ({
        front: c.front,
        back: c.back,
        sm2: {
          reps: c.reps,
          lapses: c.lapses,
          ease: c.ease,
          intervalDays: c.intervalDays,
          dueAt: c.dueAt,
        },
      })),
    },
    brief: { cards: state.brief.cards, index: state.brief.index, done: state.brief.done },
    ai: {
      enabled: state.ai.enabled,
      baseUrl: state.ai.baseUrl,
      model: state.ai.model,
    },
  };
  return JSON.stringify(out);
}

export function deserializeState(text, now = 0) {
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object') throw new Error('state is not an object');
  return hydrateState(parsed, now);
}

export function defaultAi() {
  return { enabled: false, baseUrl: '', model: 'gpt-4o-mini' };
}

export function hydrateState(saved, now = 0) {
  const s = saved && typeof saved === 'object' ? saved : {};
  const cueDeck = validateCueDeck(s.cue && s.cue.deck ? s.cue.deck : sampleCueDeckRaw());
  const flashDeck = validateFlashDeck(s.flash && s.flash.cards ? { cards: s.flash.cards } : { cards: sampleFlashCardsRaw() }, now);
  const agendaOk = s.focus && Array.isArray(s.focus.tasks)
    ? validateAgenda({
        sprintMinutes: s.focus.sprintMinutes,
        tasks: s.focus.tasks,
      })
    : validateAgenda(sampleAgendaRaw());
  const agenda = agendaOk.ok ? agendaOk.agenda : createAgenda({ tasks: [] });
  if (s.focus && typeof s.focus.elapsedMs === 'number' && s.focus.elapsedMs > 0 && s.focus.elapsedMs < agenda.sprint.durationMs) {
    agenda.sprint.elapsedMs = s.focus.elapsedMs;
  }
  if (s.focus && typeof s.focus.cursor === 'number') {
    agenda.cursor = Math.min(Math.max(0, s.focus.cursor), Math.max(0, agenda.tasks.length - 1));
  }
  const briefCards = s.brief && Array.isArray(s.brief.cards) && s.brief.cards.length > 0
    ? s.brief.cards.map((c) => (Array.isArray(c) ? c.map((b) => clampToChars(b, HUD_COLS)) : []))
    : briefCardsFromText(sampleBriefText(), summarize, { maxBullets: 6 });
  const briefDone = s.brief && Array.isArray(s.brief.done) ? s.brief.done.map(Boolean) : briefCards.map(() => false);
  const cueDeckFinal = cueDeck.ok ? cueDeck.deck : normalizeCueDeck(sampleCueDeckRaw());
  const cueWpm = Math.min(400, Math.max(40, Number(s.cue && s.cue.wpm) || 150));
  const cueTotalMs = cueDeckFinal.cards.length > 0
    ? scheduleCards(cueDeckFinal.cards, cueWpm).slice(-1)[0].endMs
    : 0;
  return {
    mode: MODES_OR_HOME.has(s.mode) ? s.mode : 'home',
    cue: {
      deck: cueDeckFinal,
      index: finiteIndex(s.cue && s.cue.index),
      running: false,
      elapsedMs: finiteElapsed(s.cue && s.cue.elapsedMs, cueTotalMs),
      wpm: cueWpm,
    },
    focus: agenda,
    flash: {
      cards: flashDeck.ok ? flashDeck.deck.cards : normalizeFlashDeck({ cards: sampleFlashCardsRaw() }, now).cards,
      index: finiteIndex(s.flash && s.flash.index),
      flipped: false,
    },
    brief: {
      cards: briefCards.length > 0 ? briefCards : [[]],
      index: finiteIndex(s.brief && s.brief.index),
      done: briefDone,
    },
    ai: {
      ...defaultAi(),
      ...(s.ai && typeof s.ai === 'object' ? { enabled: Boolean(s.ai.enabled), baseUrl: String(s.ai.baseUrl || ''), model: String(s.ai.model || 'gpt-4o-mini') } : {}),
    },
  };
}

const MODES_OR_HOME = new Set(['home', 'cuecard', 'focus', 'flash', 'brief']);

// Imported or persisted state is untrusted: JSON turns 1e400 into Infinity,
// and a hand-edited file can carry any number at all. Keep every restored
// index and clock finite so the HUD never renders NaN or Infinity.
function finiteIndex(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function finiteElapsed(value, totalMs) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return totalMs > 0 ? Math.min(n, totalMs) : 0;
}

// --- sample content ---------------------------------------------------------
// Demo content ships so the app is fully usable offline on first run.

export function sampleCueDeckRaw() {
  return {
    title: 'GlanceLens demo pitch',
    cards: [
      { text: 'GlanceLens puts four tiny assistants on the Even G2. One glance, one tap, done.' },
      { text: 'Cue Cards is a teleprompter that knows your pace. It watches your words per minute and tells you, quietly, when you drift.' },
      { text: 'Focus Sprint keeps a countdown and the next three tasks in your field of view. Checking one off takes a single long press.' },
      { text: 'Flashcards run real SM-2 spaced repetition on device. Tap to flip, tap again for easy, hold for hard.' },
      { text: 'Briefing distills pasted meeting notes into glance-sized bullets, fully offline, no API key required.' },
      { text: 'Everything you just saw ran in the free Even Hub simulator. No glasses required. Thank you.' },
    ],
  };
}

export function sampleCueDeck() {
  return normalizeCueDeck(sampleCueDeckRaw());
}

export function sampleFlashCardsRaw() {
  return [
    { front: 'G2 per-eye display resolution?', back: '576 x 288 px, 4-bit monochrome green' },
    { front: 'Max non-image containers per page?', back: '8 (plus up to 4 image containers)' },
    { front: 'Which container flag routes input events?', back: 'isEventCapture: 1, exactly one per page' },
    { front: 'Cheapest way to update HUD text?', back: 'textContainerUpgrade, flicker-free, 2000 char cap' },
    { front: 'How does the app exit correctly?', back: 'shutDownPageContainer(1): system confirm dialog' },
    { front: 'Long press event pair?', back: 'LONG_PRESS_EVENT 9 + LONG_PRESS_RELEASE_EVENT 10 on sysEvent' },
  ];
}

export function sampleFlashDeck(now = 0) {
  return normalizeFlashDeck({ cards: sampleFlashCardsRaw() }, now);
}

export function sampleAgendaRaw() {
  return {
    sprintMinutes: 25,
    tasks: [
      { title: 'Draft BUIDL description' },
      { title: 'Record 3 minute demo video' },
      { title: 'Check repo README setup steps' },
      { title: 'Submit on DoraHacks page' },
    ],
  };
}

export function sampleAgenda() {
  return createAgenda(sampleAgendaRaw());
}

export function sampleBriefText() {
  return [
    'Sprint review for the GlanceLens launch. The HUD engine and bridge adapter are done and audited.',
    'The companion app still needs the JSON import flow tested on the actual phone WebView.',
    'Demo video must stay under three minutes and should open with the glasses preview, not slides.',
    'DoraHacks submission needs a public repo, the demo link, and the short project description.',
    'Judging weighs usefulness at a glance first, then read and write speed, so lead with the teleprompter.',
    'The optional AI endpoint stays disabled by default; the offline summarizer is the demo path.',
    'Package the .ehpk only after the video is cut, since the portal build must match the demo.',
  ].join('\n');
}
