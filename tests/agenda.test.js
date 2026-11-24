import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createAgenda,
  remainingMs,
  sprintToggle,
  sprintTick,
  sprintReset,
  sprintDone,
  moveCursor,
  toggleTaskAtCursor,
  taskWindow,
  formatCountdown,
} from '../js/agenda.js';

function ag() {
  return createAgenda({
    sprintMinutes: 25,
    tasks: [{ title: 'a' }, { title: 'b' }, { title: 'c' }, { title: 'd' }],
  });
}

test('createAgenda defaults and maps tasks', () => {
  const a = ag();
  assert.equal(a.sprint.durationMs, 25 * 60000);
  assert.equal(a.sprint.running, false);
  assert.equal(a.tasks.length, 4);
  assert.equal(a.tasks[0].done, false);
  assert.equal(a.cursor, 0);
  assert.equal(remainingMs(a, 0), 25 * 60000);
});

test('sprintToggle starts then pauses with elapsed accrual', () => {
  let a = ag();
  a = sprintToggle(a, 1000);
  assert.equal(a.sprint.running, true);
  assert.equal(a.sprint.lastStart, 1000);
  assert.equal(remainingMs(a, 4000), 25 * 60000 - 3000);
  a = sprintToggle(a, 4000);
  assert.equal(a.sprint.running, false);
  assert.equal(a.sprint.elapsedMs, 3000);
  assert.equal(remainingMs(a, 99999), 25 * 60000 - 3000);
});

test('paused tick is a noop, running tick can finish', () => {
  let a = ag();
  assert.equal(sprintTick(a, 5000), a);
  a = sprintToggle(a, 1000);
  const a2 = sprintTick(a, 1000 + 25 * 60000 + 1);
  assert.equal(a2.sprint.finished, true);
  assert.equal(a2.sprint.running, false);
  assert.equal(sprintDone(a2), true);
  assert.equal(remainingMs(a2, 99999999), 0);
});

test('toggling a finished sprint restarts it', () => {
  let a = ag();
  a = sprintToggle(a, 0);
  a = sprintTick(a, 26 * 60000);
  assert.equal(a.sprint.finished, true);
  a = sprintToggle(a, 30000);
  assert.equal(a.sprint.finished, false);
  assert.equal(a.sprint.running, true);
  assert.equal(a.sprint.elapsedMs, 0);
});

test('sprintReset clears elapsed and running', () => {
  let a = sprintToggle(ag(), 0);
  a = sprintReset(a);
  assert.equal(a.sprint.elapsedMs, 0);
  assert.equal(a.sprint.running, false);
  assert.equal(a.sprint.finished, false);
});

test('moveCursor clamps at both ends and returns same object on noop', () => {
  let a = ag();
  assert.equal(moveCursor(a, -1), a);
  a = moveCursor(a, 1);
  assert.equal(a.cursor, 1);
  a = moveCursor(a, 99);
  assert.equal(a.cursor, 3);
  assert.equal(moveCursor(a, 1), a);
});

test('moveCursor on empty tasks stays at 0', () => {
  const a = createAgenda({ tasks: [] });
  assert.equal(moveCursor(a, 5).cursor, 0);
});

test('toggleTaskAtCursor flips and advances to next open task', () => {
  let a = ag();
  a = toggleTaskAtCursor(a);
  assert.equal(a.tasks[0].done, true);
  assert.equal(a.cursor, 1);
  a = { ...a, cursor: 3 };
  a = toggleTaskAtCursor(a);
  assert.equal(a.tasks[3].done, true);
  assert.equal(a.cursor, 1); // wraps back to first open task
});

test('toggleTaskAtCursor unchecks an already-done task', () => {
  let a = ag();
  a = toggleTaskAtCursor(a);
  assert.equal(a.tasks[0].done, true);
  a = { ...a, cursor: 0 };
  a = toggleTaskAtCursor(a);
  assert.equal(a.tasks[0].done, false);
});

test('toggleTaskAtCursor on empty list is a noop', () => {
  const a = createAgenda({ tasks: [] });
  assert.equal(toggleTaskAtCursor(a), a);
});

test('taskWindow centers on cursor within size', () => {
  let a = ag();
  let w = taskWindow(a, 3);
  assert.equal(w.start, 0);
  assert.equal(w.items.length, 3);
  assert.equal(w.items[0].selected, true);
  a = { ...a, cursor: 2 };
  w = taskWindow(a, 3);
  assert.equal(w.start, 1);
  assert.equal(w.items[1].index, 2);
  assert.equal(w.items[1].selected, true);
  a = { ...a, cursor: 3 };
  w = taskWindow(a, 3);
  assert.equal(w.start, 1);
  assert.equal(w.items[2].selected, true);
});

test('taskWindow on empty agenda returns empty items', () => {
  const w = taskWindow(createAgenda({ tasks: [] }), 3);
  assert.equal(w.start, 0);
  assert.deepEqual(w.items, []);
});

test('formatCountdown renders MM:SS and clamps negatives', () => {
  assert.equal(formatCountdown(0), '00:00');
  assert.equal(formatCountdown(25 * 60000), '25:00');
  assert.equal(formatCountdown(-100), '00:00');
  assert.equal(formatCountdown(61000), '01:01');
});

test('negative clock movement never adds time back to a sprint', () => {
  const a0 = ag();
  const running = sprintToggle(a0, 10000);
  assert.equal(remainingMs(running, 5000), running.sprint.durationMs);
  const paused = sprintToggle(running, 5000);
  assert.equal(paused.sprint.elapsedMs, 0);
  const again = sprintToggle(paused, 4000);
  assert.equal(sprintTick(again, 1000), again);
});
