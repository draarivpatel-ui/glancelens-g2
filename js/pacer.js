// pacer.js - deterministic WPM speech pacer for the CueCard HUD.
// Given the cue deck and a target words-per-minute, it computes which
// card should be on screen at any elapsed time, how far through the
// current card the speaker should be, and whether the live card is
// ahead of or behind the schedule.

export function countWords(text) {
  const words = String(text).split(/\s+/).filter((w) => w.length > 0);
  return words.length;
}

export function cardText(card) {
  if (!card) return '';
  if (Array.isArray(card.lines)) return card.lines.join(' ');
  return String(card.text || '');
}

// Per-card [startMs, endMs) windows from cumulative word counts.
export function scheduleCards(cards, wpm) {
  const rate = Math.max(1, wpm);
  const msPerWord = 60000 / rate;
  const schedule = [];
  let cursor = 0;
  for (const card of cards) {
    const words = Math.max(1, countWords(cardText(card)));
    const dur = words * msPerWord;
    schedule.push({ startMs: cursor, endMs: cursor + dur, words });
    cursor += dur;
  }
  return schedule;
}

// Where the pacer should be at elapsedMs: which card and how far
// through it (0..1), plus overall progress and total duration.
export function pacerPosition(schedule, elapsedMs) {
  const total = schedule.length === 0 ? 0 : schedule[schedule.length - 1].endMs;
  if (schedule.length === 0) {
    return { index: 0, cardProgress: 0, overall: 0, totalMs: 0, done: true };
  }
  const e = Math.max(0, elapsedMs);
  if (e >= total) {
    return { index: schedule.length - 1, cardProgress: 1, overall: 1, totalMs: total, done: true };
  }
  let index = 0;
  for (let i = 0; i < schedule.length; i++) {
    if (e >= schedule[i].startMs && e < schedule[i].endMs) {
      index = i;
      break;
    }
  }
  const win = schedule[index];
  const cardProgress = (e - win.startMs) / (win.endMs - win.startMs);
  return { index, cardProgress, overall: e / total, totalMs: total, done: false };
}

// Compares the card actually on screen against the schedule.
// Returns {expected, status:'on-pace'|'ahead'|'behind', offBySec}.
export function driftStatus(schedule, actualIndex, elapsedMs) {
  const pos = pacerPosition(schedule, elapsedMs);
  if (schedule.length === 0) return { expected: 0, status: 'on-pace', offBySec: 0 };
  if (actualIndex === pos.index) return { expected: pos.index, status: 'on-pace', offBySec: 0 };
  if (actualIndex < pos.index) {
    const overdue = elapsedMs - schedule[actualIndex].endMs;
    return { expected: pos.index, status: 'behind', offBySec: Math.max(0, overdue) / 1000 };
  }
  const early = schedule[actualIndex].startMs - elapsedMs;
  return { expected: pos.index, status: 'ahead', offBySec: Math.max(0, early) / 1000 };
}

// ASCII pacer bar, safe for the firmware font set.
export function pacerBar(progress, width = 12) {
  const p = Math.max(0, Math.min(1, progress));
  const filled = Math.round(p * width);
  return '━'.repeat(filled) + '─'.repeat(Math.max(0, width - filled));
}

// ms -> 'MM:SS'. A non-finite input (NaN or Infinity from a hostile or
// imported state) renders as 00:00 instead of leaking "NaN:NaN".
export function formatClock(ms) {
  const n = Number(ms);
  const total = Math.max(0, Math.round((Number.isFinite(n) ? n : 0) / 1000));
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  return String(mm).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
}
