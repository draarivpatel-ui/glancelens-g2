import test from 'node:test';
import assert from 'node:assert/strict';

async function loadModule(rel) {
  const ns = await import(new URL(rel, import.meta.url));
  return ns.default ?? ns;
}

const M = await loadModule('../js/budget.js');

function cellValue(s) {
  return s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1).replace(/""/g, '"') : s;
}

function loneSurrogate(s) {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const n = s.charCodeAt(i + 1);
      if (!(n >= 0xdc00 && n <= 0xdfff)) return true;
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) return true;
  }
  return false;
}

test('batch6 wrapping and clamping never split emoji surrogate pairs', () => {
  const wrapped = M.wrapText('😀'.repeat(10), 4);
  assert.equal(wrapped.every((line) => Array.from(line).length <= 4 && !loneSurrogate(line)), true);
  const wide = M.wrapTextG2('😀'.repeat(80), 80);
  assert.equal(wide.every((line) => !loneSurrogate(line)), true);
  const clamped = M.clampToChars('x'.repeat(41) + '😀abcdef', 45);
  assert.equal(loneSurrogate(clamped), false);
});
