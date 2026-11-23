import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyEvent, gestureFromKey, OS_EVENT } from '../js/gestures.js';

test('sysEvent click: explicit 0 and omitted zero-value both mean tap', () => {
  assert.equal(classifyEvent({ sysEvent: { eventType: 0, eventSource: 1 } }).gesture, 'tap');
  assert.equal(classifyEvent({ sysEvent: { eventSource: 1 } }).gesture, 'tap');
});

test('missing eventType inside a real envelope resolves to click, not outside it', () => {
  // The protobuf zero-omission quirk: undefined inside an envelope is a tap,
  // but a scroll event on textEvent must never leak a sysEvent click.
  const g = classifyEvent({ textEvent: { eventType: OS_EVENT.SCROLL_TOP } });
  assert.equal(g.gesture, 'scroll-up');
});

test('sysEvent double click routes to double with source', () => {
  const g = classifyEvent({ sysEvent: { eventType: 3, eventSource: 2 } });
  assert.equal(g.gesture, 'double');
  assert.equal(g.source, 'ring');
});

test('long press pair arrives on sysEvent', () => {
  assert.equal(classifyEvent({ sysEvent: { eventType: 9 } }).gesture, 'long-press');
  assert.equal(classifyEvent({ sysEvent: { eventType: 10 } }).gesture, 'long-release');
});

test('exit-family sysEvents classify as exit', () => {
  for (const t of [5, 6, 7]) {
    assert.equal(classifyEvent({ sysEvent: { eventType: t } }).gesture, 'exit');
  }
});

test('imu data reports classify as imu', () => {
  const g = classifyEvent({ sysEvent: { eventType: 8, imuData: { x: 1, y: 2, z: 3 } } });
  assert.equal(g.gesture, 'imu');
});

test('textEvent scroll gestures', () => {
  assert.equal(classifyEvent({ textEvent: { eventType: 1 } }).gesture, 'scroll-up');
  assert.equal(classifyEvent({ textEvent: { eventType: 2 } }).gesture, 'scroll-down');
  assert.equal(classifyEvent({ textEvent: { eventType: 3 } }).gesture, 'double');
  assert.equal(classifyEvent({ textEvent: {} }).gesture, 'tap');
});

test('listEvent carries the selected index', () => {
  const g = classifyEvent({ listEvent: { eventType: 0, currentSelectItemIndex: 3 } });
  assert.equal(g.gesture, 'tap');
  assert.equal(g.index, 3);
  const s = classifyEvent({ listEvent: { eventType: 2, currentSelectItemIndex: 1 } });
  assert.equal(s.gesture, 'scroll-down');
  assert.equal(s.index, 1);
});

test('menuItemClickEvent bypasses capture routing', () => {
  const g = classifyEvent({ menuItemClickEvent: { itemID: 4 } });
  assert.equal(g.gesture, 'menu');
  assert.equal(g.itemID, 4);
});

test('unknown and empty events classify safely', () => {
  assert.equal(classifyEvent(null).gesture, 'unknown');
  assert.equal(classifyEvent({}).gesture, 'unknown');
  assert.equal(classifyEvent({ audioEvent: { audioPcm: [1, 2] } }).gesture, 'unknown');
  assert.equal(classifyEvent({ sysEvent: { eventType: 4 } }).gesture, 'unknown');
});

test('eventSource names map correctly', () => {
  assert.equal(classifyEvent({ sysEvent: { eventType: 0, eventSource: 1 } }).source, 'glasses-r');
  assert.equal(classifyEvent({ sysEvent: { eventType: 0, eventSource: 3 } }).source, 'glasses-l');
  assert.equal(classifyEvent({ sysEvent: { eventType: 0, eventSource: 99 } }).source, 'unknown');
  assert.equal(classifyEvent({ sysEvent: { eventType: 9 } }).source, 'none');
});

test('gestureFromKey maps simulator keys', () => {
  assert.equal(gestureFromKey('ArrowUp').gesture, 'scroll-up');
  assert.equal(gestureFromKey('ArrowDown').gesture, 'scroll-down');
  assert.equal(gestureFromKey('Enter').gesture, 'tap');
  assert.equal(gestureFromKey(' ').gesture, 'tap');
  assert.equal(gestureFromKey('d').gesture, 'double');
  assert.equal(gestureFromKey('h').gesture, 'long-release');
  assert.equal(gestureFromKey('p').gesture, 'long-press');
  assert.equal(gestureFromKey('3').gesture, 'menu');
  assert.equal(gestureFromKey('3').itemID, 3);
  assert.equal(gestureFromKey('x'), null);
  assert.equal(gestureFromKey('0'), null);
});
