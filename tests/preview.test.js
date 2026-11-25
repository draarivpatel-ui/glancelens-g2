import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HUD_LEVELS,
  HUD_FONT_PX,
  HUD_LINE_PX,
  HUD_LIST_ROW_PX,
  borderRgb,
  innerHeight,
  lineHeightFor,
} from '../src/preview.js';
import { buildPage } from '../js/hud.js';
import { hydrateState } from '../js/deck.js';
import { DISPLAY_HEIGHT, HUD_ROWS, MAX_BORDER_COLOR } from '../js/budget.js';

test('five discrete emerald levels, dimmest to brightest', () => {
  assert.equal(HUD_LEVELS.length, 5);
  const green = (hex) => parseInt(hex.slice(3, 5), 16);
  for (let i = 1; i < HUD_LEVELS.length; i++) {
    assert.ok(green(HUD_LEVELS[i]) > green(HUD_LEVELS[i - 1]), 'level ' + i);
  }
  assert.equal(HUD_LEVELS[4], '#00ff88');
});

test('borderRgb spans dim to full emerald and clamps', () => {
  assert.equal(borderRgb(0), 'rgb(11, 61, 36)');
  assert.equal(borderRgb(MAX_BORDER_COLOR), 'rgb(0, 255, 136)');
  assert.equal(borderRgb(-4), borderRgb(0));
  assert.equal(borderRgb(99), borderRgb(MAX_BORDER_COLOR));
  assert.equal(borderRgb(undefined), borderRgb(0));
});

test('innerHeight removes padding and border on both edges', () => {
  assert.equal(innerHeight({ height: 256, paddingLength: 2, borderWidth: 0 }), 252);
  assert.equal(innerHeight({ height: 100, paddingLength: 4, borderWidth: 3 }), 86);
  assert.equal(innerHeight({ height: 4, paddingLength: 4 }), 0);
  assert.equal(innerHeight({}), 0);
});

test('single-row strips centre their line, tall containers keep the row pitch', () => {
  assert.equal(lineHeightFor({ height: 30, paddingLength: 2 }), 26);
  assert.equal(lineHeightFor({ height: 256, paddingLength: 2 }), HUD_LINE_PX);
  assert.equal(lineHeightFor({ height: 40, paddingLength: 0 }), HUD_LINE_PX);
  assert.equal(lineHeightFor({}), HUD_LINE_PX);
});

test('preview metrics fit every mode body and the home list inside 576x288', () => {
  assert.ok(HUD_LINE_PX >= HUD_FONT_PX * 1.4, 'line pitch leaves room for descenders');
  const state = hydrateState(null, 0);
  for (const mode of ['cuecard', 'focus', 'flash', 'brief']) {
    const { spec } = buildPage({ ...state, mode }, 0);
    const [header, body] = spec.textObjects;
    assert.ok(lineHeightFor(header) >= HUD_FONT_PX, mode + ' header holds one line');
    const rows = body.content.split('\n').length;
    assert.ok(rows <= HUD_ROWS, mode + ' body rows ' + rows);
    assert.ok(rows * lineHeightFor(body) <= innerHeight(body), mode + ' body fits');
    assert.ok(body.yPosition + body.height <= DISPLAY_HEIGHT);
  }
  const home = buildPage({ ...state, mode: 'home' }, 0).spec.listObjects[0];
  assert.ok(4 + home.itemContainer.itemCount * HUD_LIST_ROW_PX <= innerHeight(home), 'home list fits');
});
