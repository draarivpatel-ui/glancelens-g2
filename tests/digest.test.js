import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitSentences, tokenize, summarize } from '../js/digest.js';
import { HUD_COLS } from '../js/budget.js';

test('tokenize lowercases and strips punctuation', () => {
  assert.deepEqual(tokenize('Hello, WORLD! x-y'), ['hello', 'world', 'x', 'y']);
});

test('splitSentences handles bullets, headers, numbering', () => {
  const s = splitSentences('# Title\n- first point\n* second point\n1. third point\n[ ] fourth task');
  assert.deepEqual(s, ['Title', 'first point', 'second point', 'third point', 'fourth task']);
});

test('splitSentences splits on sentence punctuation', () => {
  const s = splitSentences('One ends here. Two begins! Is three next?');
  assert.deepEqual(s, ['One ends here.', 'Two begins!', 'Is three next?']);
});

test('splitSentences skips empties', () => {
  assert.deepEqual(splitSentences('\n\n  \n'), []);
});

test('summarize returns at most maxBullets', () => {
  const text = Array.from({ length: 12 }, (_, i) => 'Topic alpha point ' + i + ' matters.').join(' ');
  const out = summarize(text, { maxBullets: 4 });
  assert.equal(out.length <= 4, true);
  assert.equal(out.length > 0, true);
});

test('every bullet fits the HUD char budget', () => {
  const text = 'The quickly moving fox jumped over a very lazy dog while the sun was shining brightly overhead. ' +
    'Budgets tightened across every single department during the unusually difficult third quarter review. ' +
    'The shipping deadline moved forward by exactly two weeks after the supplier delay.';
  for (const b of summarize(text, { maxBullets: 6 })) {
    assert.equal(b.length <= HUD_COLS, true, 'bullet too long: ' + b);
  }
});

test('summarize keeps original order of picked sentences', () => {
  const text = 'Alpha beta gamma delta epsilon zeta eta theta. ' +
    'Common word appears first here. Common word appears twice now. Common word appears thrice last. ' +
    'Another totally unrelated trailing sentence sits last.';
  const out = summarize(text, { maxBullets: 2 });
  const idx = out.map((b) => text.indexOf(b));
  assert.equal(idx.every((i) => i >= 0), true);
  assert.equal(idx[0] < idx[1], true);
});

test('summarize prefers high-frequency content words over stopwords', () => {
  const text = 'Revenue revenue revenue growth targets were revised upward. ' +
    'The and of to in on for with at by is are was were. ' +
    'Revenue forecasts now include the revised growth model.';
  const out = summarize(text, { maxBullets: 1 });
  assert.equal(out[0].toLowerCase().includes('revenue'), true);
});

test('summarize dedupes identical bullets', () => {
  const text = 'Same line here. Same line here. Different line appears.';
  const out = summarize(text, { maxBullets: 6 });
  const uniq = new Set(out.map((b) => b.toLowerCase()));
  assert.equal(uniq.size, out.length);
});

test('summarize strips trailing punctuation from bullets', () => {
  const out = summarize('Trail ends with period. Another clean bullet!', { maxBullets: 2 });
  for (const b of out) {
    assert.equal(/[.!?]$/.test(b), false);
  }
});

test('summarize of empty text returns empty array', () => {
  assert.deepEqual(summarize(''), []);
  assert.deepEqual(summarize('   \n  '), []);
});
