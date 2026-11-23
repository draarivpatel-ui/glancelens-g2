// digest.js - deterministic extractive summarizer for the Briefing HUD.
// No network, no model, no randomness: word-frequency scoring over
// sentences, ranked and re-emitted in original order. Every bullet is
// guaranteed to fit the G2 glance budget.

import { clampToChars, HUD_COLS } from './budget.js';

const STOPWORDS = new Set(
  ('the a an and or but of to in on for with at by is are was were be been ' +
    'it its this that these those you your we our they their as from not no ' +
    'do does did will would can could should i he she them his her if then ' +
    'than so such just about into over after before between during each ' +
    'all any both more most other some very own same also').split(' ')
);

export function tokenize(text) {
  return String(text)
    .toLowerCase()
    .match(/[a-z0-9']+/g) || [];
}

// Splits input into candidate sentences. Handles bullet markers,
// markdown headers and punctuation boundaries. Order is preserved.
export function splitSentences(text) {
  const out = [];
  const chunks = String(text).split(/\n+/);
  for (const chunk of chunks) {
    const cleaned = chunk
      .replace(/^\s*#{1,6}\s*/, '')
      .replace(/^\s*[-*+]\s+/, '')
      .replace(/^\s*[-*+]?\s*\[[ xX]\]\s*/, '')
      .replace(/^\s*\d+[.)]\s+/, '')
      .trim();
    if (cleaned.length === 0) continue;
    const parts = cleaned.split(/(?<=[.!?])\s+/);
    for (const p of parts) {
      const s = p.trim();
      if (s.length > 0) out.push(s);
    }
  }
  return out;
}

function scoreSentence(sentence, freq) {
  const words = tokenize(sentence).filter((w) => !STOPWORDS.has(w));
  if (words.length === 0) return 0;
  let score = 0;
  for (const w of words) score += freq.get(w) || 0;
  return score / Math.sqrt(words.length);
}

// Extractive summary: scores every sentence, picks the strongest
// maxBullets, restores original reading order, clamps each to
// maxChars characters so every bullet is glance-safe on 576x288.
export function summarize(text, opts = {}) {
  const maxBullets = opts.maxBullets === undefined ? 6 : opts.maxBullets;
  const maxChars = opts.maxChars === undefined ? HUD_COLS : opts.maxChars;
  const sentences = splitSentences(text);
  if (sentences.length === 0) return [];

  const freq = new Map();
  for (const s of sentences) {
    for (const w of new Set(tokenize(s))) {
      if (!STOPWORDS.has(w)) freq.set(w, (freq.get(w) || 0) + 1);
    }
  }

  const scored = sentences.map((s, i) => ({ s, i, score: scoreSentence(s, freq) }));
  scored.sort((a, b) => (b.score - a.score) || (a.i - b.i));
  const picked = scored.slice(0, Math.max(0, maxBullets));
  picked.sort((a, b) => a.i - b.i);

  const seen = new Set();
  const bullets = [];
  for (const p of picked) {
    const bullet = clampToChars(p.s.replace(/[.!?]+$/, ''), maxChars);
    const key = bullet.toLowerCase();
    if (bullet.length > 0 && !seen.has(key)) {
      seen.add(key);
      bullets.push(bullet);
    }
  }
  return bullets;
}
