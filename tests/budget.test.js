import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HUD_COLS,
  wrapText,
  clampToChars,
  fitLines,
  paginate,
  utf8Len,
  validatePageSpec,
  estimateG2TextWidth,
  wrapTextG2,
  clampToWidth,
  G2_TEXT_WIDTH_PX,
} from '../js/budget.js';
import { buildPage, homeSpec } from '../js/hud.js';

test('wrapText wraps at column boundary', () => {
  const lines = wrapText('aaaa bbbb cccc dddd', 9);
  assert.deepEqual(lines, ['aaaa bbbb', 'cccc dddd']);
});

test('wrapText keeps a word that exactly fills a line', () => {
  assert.deepEqual(wrapText('aa bb', 5), ['aa bb']);
  assert.deepEqual(wrapText('aa bb', 4), ['aa', 'bb']);
});

test('wrapText hard-breaks a word longer than the width', () => {
  assert.deepEqual(wrapText('abcdefghij', 4), ['abcd', 'efgh', 'ij']);
  assert.deepEqual(wrapText('xx abcdefghij yy', 4), ['xx', 'abcd', 'efgh', 'ij', 'yy']);
});

test('wrapText preserves explicit newlines and empty paragraphs', () => {
  assert.deepEqual(wrapText('one\n\nthree', 45), ['one', '', 'three']);
});

test('wrapText handles empty input', () => {
  assert.deepEqual(wrapText('', 45), ['']);
});

test('wrapText terminates for a zero, negative or non-finite width', () => {
  // Before the clamp these widths sliced zero characters and looped forever.
  assert.deepEqual(wrapText('abcdef', 0), wrapText('abcdef', 1));
  assert.deepEqual(wrapText('abcdef', -12), wrapText('abcdef', 1));
  assert.deepEqual(wrapText('abcdef', NaN), wrapText('abcdef', HUD_COLS));
  assert.deepEqual(wrapText('abcdef', Infinity), wrapText('abcdef', HUD_COLS));
  assert.deepEqual(wrapText('abcdef', 1), ['a', 'b', 'c', 'd', 'e', 'f']);
});

test('clampToChars keeps short strings intact', () => {
  assert.equal(clampToChars('short', 45), 'short');
  assert.equal(clampToChars('x'.repeat(45), 45).length, 45);
});

test('clampToChars truncates at a word boundary with ellipsis', () => {
  const s = 'word '.repeat(20).trim();
  const out = clampToChars(s, 45);
  assert.equal(out.length <= 45, true);
  assert.equal(out.endsWith('...'), true);
  assert.equal(out.includes(' '), true);
});

test('clampToChars hard-cuts when no space exists', () => {
  const out = clampToChars('x'.repeat(60), 45);
  assert.equal(out.length, 45);
  assert.equal(out, 'x'.repeat(42) + '...');
});

test('clampToChars with tiny maxChars slices without ellipsis', () => {
  assert.equal(clampToChars('abcdef', 3), 'abc');
});

test('fitLines returns input when within rows', () => {
  const r = fitLines(['a', 'b', 'c'], 6);
  assert.equal(r.overflow, 0);
  assert.deepEqual(r.lines, ['a', 'b', 'c']);
});

test('fitLines marks overflow with a +N more row', () => {
  const r = fitLines(['1', '2', '3', '4', '5', '6', '7', '8'], 6);
  assert.equal(r.lines.length, 6);
  assert.equal(r.overflow, 3);
  assert.equal(r.lines[5], '+3 more');
});

test('paginate splits into even pages', () => {
  assert.deepEqual(paginate([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(paginate([], 3), []);
});

test('utf8Len counts bytes not chars', () => {
  assert.equal(utf8Len('abc'), 3);
  assert.equal('中文'.length, 2);
  assert.equal(utf8Len('中文'), 6);
});

function validSpec() {
  return {
    containerTotalNum: 3,
    textObjects: [
      { xPosition: 0, yPosition: 0, width: 576, height: 30, containerID: 1, containerName: 'top', isEventCapture: 0, zOrderIndex: 2, content: 'h', textColor: 1 },
      { xPosition: 0, yPosition: 32, width: 576, height: 256, containerID: 2, containerName: 'body', isEventCapture: 1, zOrderIndex: 1, content: 'b', textColor: 4 },
      { xPosition: 0, yPosition: 260, width: 576, height: 28, containerID: 3, containerName: 'foot', isEventCapture: 0, zOrderIndex: 3, content: 'f', textColor: 2 },
    ],
    listObjects: [],
    imageObjects: [],
    menuObject: { menuItems: [{ itemID: 1, itemName: 'One' }] },
  };
}

test('validatePageSpec accepts a clean spec', () => {
  assert.deepEqual(validatePageSpec(validSpec()), []);
});

test('validatePageSpec requires exactly one event capture', () => {
  const s = validSpec();
  s.textObjects[1].isEventCapture = 0;
  const errs = validatePageSpec(s);
  assert.equal(errs.some((e) => e.includes('exactly one')), true);
});

test('validatePageSpec rejects non-binary capture flag', () => {
  const s = validSpec();
  s.textObjects[1].isEventCapture = 2;
  const errs = validatePageSpec(s);
  assert.equal(errs.some((e) => e.includes('0 or 1')), true);
});

test('validatePageSpec catches containerTotalNum mismatch and range', () => {
  const s = validSpec();
  s.containerTotalNum = 5;
  assert.equal(validatePageSpec(s).some((e) => e.includes('!=')), true);
  s.containerTotalNum = 0;
  assert.equal(validatePageSpec(s).some((e) => e.includes('1-12')), true);
  s.containerTotalNum = 13;
  assert.equal(validatePageSpec(s).some((e) => e.includes('1-12')), true);
});

test('validatePageSpec bounds geometry to the 576x288 canvas', () => {
  const s = validSpec();
  s.textObjects[0].width = 577;
  assert.equal(validatePageSpec(s).some((e) => e.includes('width')), true);
  const s2 = validSpec();
  s2.textObjects[0].xPosition = 10;
  s2.textObjects[0].width = 570;
  assert.equal(validatePageSpec(s2).some((e) => e.includes('width')), true);
  const s3 = validSpec();
  s3.textObjects[0].yPosition = -1;
  assert.equal(validatePageSpec(s3).some((e) => e.includes('yPosition')), true);
  const s4 = validSpec();
  s4.textObjects[0].height = 0;
  assert.equal(validatePageSpec(s4).some((e) => e.includes('height')), true);
});

test('validatePageSpec enforces content length cap', () => {
  const s = validSpec();
  s.textObjects[1].content = 'x'.repeat(1001);
  assert.equal(validatePageSpec(s).some((e) => e.includes('1000')), true);
  s.textObjects[1].content = 'x'.repeat(1000);
  assert.deepEqual(validatePageSpec(s), []);
});

test('validatePageSpec enforces name and id rules', () => {
  const s = validSpec();
  s.textObjects[0].containerName = 'x'.repeat(17);
  assert.equal(validatePageSpec(s).some((e) => e.includes('16')), true);
  const s2 = validSpec();
  s2.textObjects[0].containerID = 2;
  assert.equal(validatePageSpec(s2).some((e) => e.includes('duplicate containerID')), true);
});

test('validatePageSpec enforces zOrder all-or-nothing and uniqueness', () => {
  const s = validSpec();
  delete s.textObjects[0].zOrderIndex;
  assert.equal(validatePageSpec(s).some((e) => e.includes('all-or-nothing')), true);
  const s2 = validSpec();
  s2.textObjects[0].zOrderIndex = 1;
  assert.equal(validatePageSpec(s2).some((e) => e.includes('duplicate zOrderIndex')), true);
});

test('validatePageSpec bounds text brightness and borders', () => {
  const s = validSpec();
  s.textObjects[0].textColor = 5;
  assert.equal(validatePageSpec(s).some((e) => e.includes('textColor')), true);
  const s2 = validSpec();
  s2.textObjects[0].borderWidth = 6;
  assert.equal(validatePageSpec(s2).some((e) => e.includes('borderWidth')), true);
  const s3 = validSpec();
  s3.textObjects[0].borderColor = 16;
  assert.equal(validatePageSpec(s3).some((e) => e.includes('borderColor')), true);
  const s4 = validSpec();
  s4.textObjects[0].borderRadius = 11;
  assert.equal(validatePageSpec(s4).some((e) => e.includes('borderRadius')), true);
  const s5 = validSpec();
  s5.textObjects[0].paddingLength = 33;
  assert.equal(validatePageSpec(s5).some((e) => e.includes('paddingLength')), true);
});

test('validatePageSpec enforces list limits', () => {
  const s = validSpec();
  s.listObjects = [
    {
      xPosition: 0, yPosition: 32, width: 576, height: 256,
      containerID: 4, containerName: 'lst', isEventCapture: 0, zOrderIndex: 4,
      itemContainer: { itemCount: 21, itemName: Array.from({ length: 21 }, (_, i) => 'i' + i) },
    },
  ];
  s.containerTotalNum = 4;
  assert.equal(validatePageSpec(s).some((e) => e.includes('20')), true);
  const s2 = validSpec();
  s2.listObjects = [
    {
      xPosition: 0, yPosition: 32, width: 576, height: 256,
      containerID: 4, containerName: 'lst', isEventCapture: 0, zOrderIndex: 4,
      itemContainer: { itemCount: 1, itemName: ['x'.repeat(65)] },
    },
  ];
  s2.containerTotalNum = 4;
  const errs = validatePageSpec(s2);
  assert.equal(errs.some((e) => e.includes('64')), true);
});

test('validatePageSpec accepts a list whose itemCount matches itemName', () => {
  const s = validSpec();
  s.textObjects.pop();
  s.containerTotalNum = 3;
  s.listObjects = [
    {
      xPosition: 0, yPosition: 32, width: 576, height: 256,
      containerID: 4, containerName: 'lst', isEventCapture: 0, zOrderIndex: 4,
      itemContainer: { itemCount: 2, itemName: ['alpha', 'beta'] },
    },
  ];
  assert.deepEqual(validatePageSpec(s), []);
});

test('validatePageSpec flags itemCount that disagrees with itemName', () => {
  const s = validSpec();
  s.containerTotalNum = 4;
  s.listObjects = [
    {
      xPosition: 0, yPosition: 32, width: 576, height: 256,
      containerID: 4, containerName: 'lst', isEventCapture: 0, zOrderIndex: 4,
      itemContainer: { itemCount: 3, itemName: ['alpha', 'beta'] },
    },
  ];
  const errs = validatePageSpec(s);
  assert.equal(errs.some((e) => e.includes('itemCount 3 != itemName length 2')), true);
});

test('validatePageSpec enforces menu limits', () => {
  const s = validSpec();
  s.menuObject = { menuItems: Array.from({ length: 11 }, (_, i) => ({ itemID: i + 1, itemName: 'm' + i })) };
  assert.equal(validatePageSpec(s).some((e) => e.includes('10')), true);
  const s2 = validSpec();
  s2.menuObject = { menuItems: [{ itemID: 0, itemName: 'zero' }] };
  assert.equal(validatePageSpec(s2).some((e) => e.includes('itemID')), true);
  const s3 = validSpec();
  s3.menuObject = { menuItems: [{ itemID: 1, itemName: 'a' }, { itemID: 1, itemName: 'b' }] };
  assert.equal(validatePageSpec(s3).some((e) => e.includes('duplicate itemID')), true);
  const s4 = validSpec();
  s4.menuObject = { menuItems: [{ itemID: 1, itemName: 'x'.repeat(33) }] };
  assert.equal(validatePageSpec(s4).some((e) => e.includes('32')), true);
});

test('validatePageSpec enforces image container bounds', () => {
  const s = validSpec();
  s.textObjects.pop();
  s.containerTotalNum = 3;
  s.imageObjects = [
    { xPosition: 0, yPosition: 0, width: 10, height: 144, containerID: 9, containerName: 'im', isEventCapture: 0, zOrderIndex: 9 },
  ];
  assert.equal(validatePageSpec(s).some((e) => e.includes('20-288')), true);
  const s2 = validSpec();
  s2.imageObjects = Array.from({ length: 5 }, (_, i) => ({
    xPosition: 0, yPosition: 0, width: 100, height: 100, containerID: 10 + i,
    containerName: 'im' + i, isEventCapture: 0, zOrderIndex: 10 + i,
  }));
  s2.containerTotalNum = 8;
  assert.equal(validatePageSpec(s2).some((e) => e.includes('4 image')), true);
});

test('every GlanceLens page spec passes its own validator', () => {
  assert.deepEqual(validatePageSpec(homeSpec()), []);
});

test('estimateG2TextWidth charges capitals wider than lowercase', () => {
  assert.ok(estimateG2TextWidth('AAAAA') > estimateG2TextWidth('lllll'));
  assert.ok(estimateG2TextWidth('WWWW') > estimateG2TextWidth('iiii'));
});

test('wrapTextG2 keeps ordinary prose inside the proportional pixel budget', () => {
  const lines = wrapTextG2('A speaker script line with ordinary mixed case words and enough length to wrap naturally');
  assert.ok(lines.length >= 2);
  for (const line of lines) assert.ok(estimateG2TextWidth(line) <= G2_TEXT_WIDTH_PX);
});

test('wrapTextG2 hard-breaks an over-wide uppercase token', () => {
  const lines = wrapTextG2('ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWXYZ', 180);
  assert.ok(lines.length >= 3);
  for (const line of lines) assert.ok(estimateG2TextWidth(line) <= 180);
});

test('clampToWidth ellipsizes dense uppercase text but keeps fitting text verbatim', () => {
  assert.equal(clampToWidth('ordinary lowercase cue text'), 'ordinary lowercase cue text');
  const dense = clampToWidth('ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWXYZ', 180);
  assert.ok(dense.endsWith('...'));
  assert.ok(estimateG2TextWidth(dense) <= 190);
});
