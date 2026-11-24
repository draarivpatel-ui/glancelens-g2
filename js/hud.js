// hud.js - GlanceLens HUD model. Pure functions that map app state to
// Even Hub page specs (containers, menu, content) and a gesture state
// machine shared by the glasses, the simulator and the browser preview.

import { HUD_COLS, wrapTextG2, clampToWidth, clampToChars, fitLines, paginate } from './budget.js';
import { scheduleCards, pacerPosition, driftStatus, pacerBar, formatClock } from './pacer.js';
import { isDue, nextDueIndex, nextReviewLabel, rateEasy, rateHard } from './sm2.js';
import {
  taskWindow,
  remainingMs,
  formatCountdown,
  sprintToggle,
  sprintTick,
  moveCursor,
  toggleTaskAtCursor,
} from './agenda.js';

export const MODES = ['cuecard', 'focus', 'flash', 'brief'];

export const MODE_NAMES = {
  home: 'Home',
  cuecard: 'Cue Cards',
  focus: 'Focus Sprint',
  flash: 'Flashcards',
  brief: 'Briefing',
};

// Contextual menu: tap-then-hold on the glasses raises it.
export const MENU_ITEMS = [
  { id: 1, mode: 'cuecard', label: 'Cue Cards' },
  { id: 2, mode: 'focus', label: 'Focus Sprint' },
  { id: 3, mode: 'flash', label: 'Flashcards' },
  { id: 4, mode: 'brief', label: 'Briefing' },
  { id: 5, mode: 'home', label: 'Home' },
  { id: 9, mode: 'exit', label: 'Exit GlanceLens' },
];

export function buildMenuObject() {
  return {
    menuItems: MENU_ITEMS.map((m) => ({ itemID: m.id, itemName: m.label })),
  };
}

export const HOME_ITEMS = ['Cue Cards', 'Focus Sprint', 'Flashcards', 'Briefing', 'Exit GlanceLens'];

const HEADER_ID = 1;
const BODY_ID = 2;
const HOMELIST_ID = 2;

function headerContainer(text) {
  return {
    xPosition: 0,
    yPosition: 0,
    width: 576,
    height: 30,
    borderWidth: 0,
    paddingLength: 2,
    containerID: HEADER_ID,
    containerName: 'hudtop',
    isEventCapture: 0,
    zOrderIndex: 2,
    content: text,
    textColor: 1,
  };
}

function bodyContainer(content) {
  return {
    xPosition: 0,
    yPosition: 32,
    width: 576,
    height: 256,
    borderWidth: 0,
    paddingLength: 2,
    containerID: BODY_ID,
    containerName: 'hudbody',
    isEventCapture: 1,
    zOrderIndex: 1,
    content,
    textColor: 4,
  };
}

export function homeSpec() {
  return {
    containerTotalNum: 2,
    textObjects: [headerContainer('GLANCELENS | swipe + tap')],
    listObjects: [
      {
        xPosition: 0,
        yPosition: 32,
        width: 576,
        height: 256,
        borderWidth: 0,
        paddingLength: 2,
        containerID: HOMELIST_ID,
        containerName: 'homelist',
        isEventCapture: 1,
        zOrderIndex: 1,
        itemContainer: {
          itemCount: HOME_ITEMS.length,
          itemWidth: 576,
          isItemSelectBorderEn: 1,
          itemName: HOME_ITEMS.slice(),
        },
      },
    ],
    imageObjects: [],
    menuObject: buildMenuObject(),
  };
}

function cueBody(cue) {
  const cards = cue.deck.cards;
  const n = cards.length;
  const i = Math.min(Math.max(0, cue.index), Math.max(0, n - 1));
  const schedule = scheduleCards(cards, cue.wpm);
  const pos = pacerPosition(schedule, cue.elapsedMs);
  const drift = driftStatus(schedule, i, cue.elapsedMs);
  const driftLabel =
    drift.status === 'on-pace' ? 'on pace' : drift.status + ' ' + Math.round(drift.offBySec) + 's';
  const lines = [];
  lines.push(
    'CARD ' + (i + 1) + '/' + n + ' | ' + formatClock(cue.elapsedMs) + ' | ' + (cue.running ? 'RUNNING' : 'PAUSED')
  );
  const card = cards[i];
  const cardLines = card && Array.isArray(card.lines) ? card.lines : [];
  for (const l of cardLines.slice(0, 3)) lines.push(clampToChars(l, HUD_COLS));
  while (lines.length < 4) lines.push('');
  lines.push('[' + pacerBar(pos.cardProgress, 12) + '] ' + cue.wpm + 'wpm ' + driftLabel);
  lines.push('tap:run/pause  swipe:card  hold:reset');
  return lines.join('\n');
}

function focusBody(ag, now) {
  const rem = remainingMs(ag, now);
  const s = ag.sprint;
  const status = s.finished ? 'DONE' : s.running ? 'RUNNING' : 'PAUSED';
  const progress = s.durationMs > 0 ? 1 - rem / s.durationMs : 1;
  const lines = [];
  lines.push('SPRINT ' + formatCountdown(rem) + ' | ' + status);
  lines.push('[' + pacerBar(progress, 24) + ']');
  const win = taskWindow(ag, 3);
  if (win.items.length === 0) {
    lines.push('  no tasks loaded');
  }
  for (const t of win.items) {
    const mark = t.selected ? '>' : ' ';
    const box = t.done ? '[x]' : '[ ]';
    lines.push(mark + ' ' + box + ' ' + clampToWidth(clampToChars(t.title, 38), 430));
  }
  while (lines.length < 5) lines.push('');
  lines.push('tap:start/pause  swipe:task  hold:check');
  return lines.join('\n');
}

function flashBody(flash, now) {
  const cards = flash.cards;
  const n = cards.length;
  const i = Math.min(Math.max(0, flash.index), Math.max(0, n - 1));
  const due = cards.filter((c) => isDue(c, now)).length;
  const card = cards[i];
  const lines = [];
  if (!card) {
    lines.push('0/0 | no cards');
    lines.push('load a deck in the companion app');
    while (lines.length < 5) lines.push('');
    lines.push('tap:flip  swipe:browse');
    return lines.join('\n');
  }
  const label = isDue(card, now) ? 'DUE' : nextReviewLabel(card, now);
  lines.push('CARD ' + (i + 1) + '/' + n + ' | ' + due + ' due | ' + label);
  const face = flash.flipped ? card.back : card.front;
  const wrapped = wrapTextG2(face);
  const fit = fitLines(wrapped, 4);
  for (const l of fit.lines) lines.push(l);
  while (lines.length < 5) lines.push('');
  if (flash.flipped) {
    const easy = rateEasy(card, now);
    const hard = rateHard(card, now);
    lines.push('tap:easy +' + easy.intervalDays + 'd  hold:hard +' + hard.intervalDays + 'd');
  } else {
    lines.push('tap:flip  swipe:browse');
  }
  return lines.join('\n');
}

function briefBody(brief) {
  const cards = brief.cards;
  const n = cards.length;
  const i = Math.min(Math.max(0, brief.index), Math.max(0, n - 1));
  const done = brief.done && brief.done[i] ? ' [DONE]' : '';
  const lines = [];
  lines.push('BRIEF ' + (i + 1) + '/' + Math.max(1, n) + done);
  const card = cards[i] || [];
  if (card.length === 0) lines.push('- no briefing loaded');
  for (const b of card.slice(0, 4)) lines.push('- ' + clampToWidth(clampToChars(b, HUD_COLS - 2), 520));
  while (lines.length < 5) lines.push('');
  lines.push('tap:next  swipe:prev/next  hold:done');
  return lines.join('\n');
}

// The string that lives in the hudbody text container (<=1000 chars on
// create/rebuild, <=2000 on upgrade; every line <=45 chars).
export function bodyText(state, now = 0) {
  if (state.mode === 'cuecard') return cueBody(state.cue);
  if (state.mode === 'focus') return focusBody(state.focus, now);
  if (state.mode === 'flash') return flashBody(state.flash, now);
  if (state.mode === 'brief') return briefBody(state.brief);
  return '';
}

export function headerText(state) {
  const name = MODE_NAMES[state.mode] || state.mode;
  return name.toUpperCase() + ' | GLANCELENS';
}

// Full page spec for createStartUpPageContainer / rebuildPageContainer.
export function buildPage(state, now = 0) {
  if (state.mode === 'home') {
    return { spec: homeSpec(), body: '', header: 'GLANCELENS | swipe + tap' };
  }
  const body = bodyText(state, now);
  const header = headerText(state);
  const spec = {
    containerTotalNum: 2,
    textObjects: [headerContainer(header), bodyContainer(body)],
    listObjects: [],
    imageObjects: [],
    menuObject: buildMenuObject(),
  };
  return { spec, body, header };
}

function fx(state, type) {
  const effects = [{ type }];
  effects.push({ type: 'persist' });
  return { state, effects };
}

function withMode(state, mode) {
  return fx({ ...state, mode }, 'rebuild');
}

function clampIndex(i, n) {
  return Math.min(Math.max(0, i), Math.max(0, n - 1));
}

// Gesture state machine. Returns {state, effects[]}; every effect is one
// of upgrade | rebuild | shutdown | noop | persist. Pure: callers get a
// new state object whenever anything changed.
export function applyGesture(state, g) {
  const gesture = g && g.gesture;
  const now = g && typeof g.now === 'number' ? g.now : 0;

  if (!gesture || gesture === 'unknown' || gesture === 'imu' || gesture === 'long-press') {
    return { state, effects: [{ type: 'noop' }] };
  }
  if (gesture === 'exit') {
    return { state, effects: [{ type: 'persist', immediate: true }, { type: 'noop' }] };
  }
  if (gesture === 'double') {
    return { state, effects: [{ type: 'persist', immediate: true }, { type: 'shutdown', exitMode: 1 }] };
  }
  if (gesture === 'menu') {
    const item = MENU_ITEMS.find((m) => m.id === g.itemID);
    if (!item) return { state, effects: [{ type: 'noop' }] };
    if (item.mode === 'exit') return { state, effects: [{ type: 'persist', immediate: true }, { type: 'shutdown', exitMode: 1 }] };
    if (item.mode === state.mode) return { state, effects: [{ type: 'noop' }] };
    return withMode(state, item.mode);
  }

  if (state.mode === 'home') {
    if (gesture === 'tap') {
      const idx = typeof g.index === 'number' ? g.index : -1;
      if (idx >= 0 && idx < MODES.length) return withMode(state, MODES[idx]);
      if (idx === MODES.length) return { state, effects: [{ type: 'persist', immediate: true }, { type: 'shutdown', exitMode: 1 }] };
    }
    return { state, effects: [{ type: 'noop' }] };
  }

  if (state.mode === 'cuecard') {
    const cue = state.cue;
    const n = cue.deck.cards.length;
    if (gesture === 'tap') {
      if (n === 0) return { state, effects: [{ type: 'noop' }] };
      const total = scheduleCards(cue.deck.cards, cue.wpm).slice(-1)[0].endMs;
      if (!cue.running && cue.elapsedMs >= total) {
        return fx({ ...state, cue: { ...cue, running: true, elapsedMs: 0, index: 0 } }, 'upgrade');
      }
      return fx({ ...state, cue: { ...cue, running: !cue.running } }, 'upgrade');
    }
    if (gesture === 'scroll-up' || gesture === 'scroll-down') {
      const delta = gesture === 'scroll-down' ? 1 : -1;
      const next = clampIndex(cue.index + delta, n);
      if (next === cue.index) return { state, effects: [{ type: 'noop' }] };
      return fx({ ...state, cue: { ...cue, index: next } }, 'upgrade');
    }
    if (gesture === 'long-release') {
      return fx({ ...state, cue: { ...cue, index: 0, elapsedMs: 0, running: false } }, 'upgrade');
    }
    return { state, effects: [{ type: 'noop' }] };
  }

  if (state.mode === 'focus') {
    if (gesture === 'tap') {
      return fx({ ...state, focus: sprintToggle(state.focus, now) }, 'upgrade');
    }
    if (gesture === 'scroll-up' || gesture === 'scroll-down') {
      const delta = gesture === 'scroll-down' ? 1 : -1;
      const next = moveCursor(state.focus, delta);
      if (next === state.focus) return { state, effects: [{ type: 'noop' }] };
      return fx({ ...state, focus: next }, 'upgrade');
    }
    if (gesture === 'long-release') {
      const next = toggleTaskAtCursor(state.focus);
      if (next === state.focus) return { state, effects: [{ type: 'noop' }] };
      return fx({ ...state, focus: next }, 'upgrade');
    }
    return { state, effects: [{ type: 'noop' }] };
  }

  if (state.mode === 'flash') {
    const flash = state.flash;
    const n = flash.cards.length;
    if (n === 0) return { state, effects: [{ type: 'noop' }] };
    const i = clampIndex(flash.index, n);
    if (gesture === 'tap' || gesture === 'long-release') {
      if (!flash.flipped) {
        return fx({ ...state, flash: { ...flash, index: i, flipped: true } }, 'upgrade');
      }
      const rated =
        gesture === 'tap' ? rateEasy(flash.cards[i], now) : rateHard(flash.cards[i], now);
      const cards = flash.cards.slice();
      cards[i] = rated;
      const next = nextDueIndex(cards, now);
      return fx(
        { ...state, flash: { ...flash, cards, index: next === -1 ? i : next, flipped: false } },
        'upgrade'
      );
    }
    if (gesture === 'scroll-up' || gesture === 'scroll-down') {
      const delta = gesture === 'scroll-down' ? 1 : -1;
      const next = clampIndex(i + delta, n);
      if (next === i && flash.flipped === false) return { state, effects: [{ type: 'noop' }] };
      if (next === i && flash.flipped === true) {
        return fx({ ...state, flash: { ...flash, flipped: false } }, 'upgrade');
      }
      return fx({ ...state, flash: { ...flash, index: next, flipped: false } }, 'upgrade');
    }
    return { state, effects: [{ type: 'noop' }] };
  }

  if (state.mode === 'brief') {
    const brief = state.brief;
    const n = brief.cards.length;
    if (gesture === 'tap' || gesture === 'scroll-up' || gesture === 'scroll-down') {
      const delta = gesture === 'scroll-up' ? -1 : 1;
      const next = clampIndex(brief.index + delta, n);
      if (next === brief.index) return { state, effects: [{ type: 'noop' }] };
      return fx({ ...state, brief: { ...brief, index: next } }, 'upgrade');
    }
    if (gesture === 'long-release') {
      const done = brief.done.slice();
      const i = clampIndex(brief.index, Math.max(1, n));
      done[i] = !done[i];
      return fx({ ...state, brief: { ...brief, done } }, 'upgrade');
    }
    return { state, effects: [{ type: 'noop' }] };
  }

  return { state, effects: [{ type: 'noop' }] };
}

// Timer-driven state advance for the running pacer and sprint clock.
// changed=true means the body text needs a textContainerUpgrade push.
export function tickState(state, dtMs, now) {
  let s = state;
  let changed = false;

  if (s.mode === 'cuecard' && s.cue.running && dtMs > 0) {
    const elapsedMs = s.cue.elapsedMs + dtMs;
    const schedule = scheduleCards(s.cue.deck.cards, s.cue.wpm);
    if (schedule.length === 0) {
      return { state: { ...s, cue: { ...s.cue, running: false, elapsedMs: 0, index: 0 } }, changed: true };
    }
    const pos = pacerPosition(schedule, elapsedMs);
    // Auto-advance moves forward only: a card the speaker swiped to
    // by hand is never yanked back by the clock.
    const index = Math.max(s.cue.index, Math.min(pos.index, Math.max(0, s.cue.deck.cards.length - 1)));
    const finished = pos.done;
    s = {
      ...s,
      cue: {
        ...s.cue,
        elapsedMs: finished ? schedule.slice(-1)[0].endMs : elapsedMs,
        index,
        running: !finished,
      },
    };
    changed = true;
  }

  if (s.mode === 'focus' && s.focus.sprint.running) {
    s = { ...s, focus: sprintTick(s.focus, now) };
    changed = true;
  }

  return { state: s, changed };
}
