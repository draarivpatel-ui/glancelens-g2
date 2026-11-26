// agenda.js - Focus Sprint state: a countdown timer plus a task list
// with a single moving cursor. Pure functions; every transition takes
// an explicit `now` so the whole flow is deterministic and testable.

export function createAgenda(opts = {}) {
  const requested = Number(opts.sprintMinutes === undefined ? 25 : opts.sprintMinutes);
  const sprintMinutes = Number.isFinite(requested) ? requested : 25;
  const raw = Array.isArray(opts.tasks) ? opts.tasks : [];
  return {
    sprint: {
      durationMs: Math.max(1, sprintMinutes) * 60000,
      elapsedMs: 0,
      running: false,
      lastStart: 0,
      finished: false,
    },
    tasks: raw.map((t, i) => ({
      id: i,
      title: String(t && t.title !== undefined ? t.title : t),
      done: Boolean(t && t.done),
    })),
    cursor: 0,
  };
}

export function remainingMs(ag, now) {
  const s = ag.sprint;
  const live = s.running ? Math.max(0, now - s.lastStart) : 0;
  return Math.max(0, s.durationMs - s.elapsedMs - live);
}

export function sprintToggle(ag, now) {
  const s = ag.sprint;
  if (s.finished) {
    return { ...ag, sprint: { ...s, elapsedMs: 0, running: true, lastStart: now, finished: false } };
  }
  if (s.running) {
    return { ...ag, sprint: { ...s, elapsedMs: s.elapsedMs + Math.max(0, now - s.lastStart), running: false } };
  }
  return { ...ag, sprint: { ...s, running: true, lastStart: now } };
}

// Advances the clock. When the countdown reaches zero the sprint is
// marked finished and stops running; the call is a no-op while paused.
export function sprintTick(ag, now) {
  const s = ag.sprint;
  if (!s.running) return ag;
  const elapsed = s.elapsedMs + Math.max(0, now - s.lastStart);
  if (elapsed >= s.durationMs) {
    return { ...ag, sprint: { ...s, elapsedMs: s.durationMs, running: false, finished: true } };
  }
  return ag;
}

export function sprintReset(ag) {
  return {
    ...ag,
    sprint: { ...ag.sprint, elapsedMs: 0, running: false, lastStart: 0, finished: false },
  };
}

export function sprintDone(ag) {
  return ag.sprint.finished;
}

// Moves the task cursor, clamped inside the task list. Returns the
// same object when the cursor cannot move so callers can detect noop.
export function moveCursor(ag, delta) {
  const next = ag.tasks.length === 0 ? 0 : Math.min(ag.tasks.length - 1, Math.max(0, ag.cursor + delta));
  if (next === ag.cursor) return ag;
  return { ...ag, cursor: next };
}

// Flips the done flag on the cursor task. Completing a task moves the
// cursor to the next open task, falling back to the last position.
export function toggleTaskAtCursor(ag) {
  if (ag.tasks.length === 0) return ag;
  const tasks = ag.tasks.slice();
  const t = tasks[ag.cursor];
  tasks[ag.cursor] = { ...t, done: !t.done };
  let cursor = ag.cursor;
  if (tasks[ag.cursor].done) {
    let moved = false;
    for (let i = ag.cursor + 1; i < tasks.length; i++) {
      if (!tasks[i].done) {
        cursor = i;
        moved = true;
        break;
      }
    }
    if (!moved) {
      for (let i = 0; i < ag.cursor; i++) {
        if (!tasks[i].done) {
          cursor = i;
          break;
        }
      }
    }
  }
  return { ...ag, tasks, cursor };
}

// Window of `size` tasks centered on the cursor for the HUD.
export function taskWindow(ag, size = 3) {
  const len = ag.tasks.length;
  if (len === 0) return { start: 0, items: [] };
  const span = Math.min(size, len);
  let start = Math.min(Math.max(0, ag.cursor - 1), Math.max(0, len - span));
  const items = [];
  for (let i = start; i < start + span; i++) {
    items.push({ ...ag.tasks[i], index: i, selected: i === ag.cursor });
  }
  return { start, items };
}

export function formatCountdown(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  return String(mm).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
}
