import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const imageUrl = 'https://aariv.xyz/glancelens-g2/docs/screenshots/companion-desktop-focus-1440x900.png';
const imagePath = 'docs/screenshots/companion-desktop-focus-1440x900.png';

function pngSize(path) {
  const bytes = readFileSync(path);
  assert.equal(bytes.subarray(1, 4).toString('ascii'), 'PNG', 'social image is a PNG');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

test('social preview metadata uses an absolute committed PNG', () => {
  const html = readFileSync('index.html', 'utf8');
  assert.ok(html.includes('<meta name="twitter:card" content="summary_large_image" />'));
  assert.ok(html.includes(`<meta property="og:image" content="${imageUrl}" />`));
  assert.ok(html.includes(`<meta name="twitter:image" content="${imageUrl}" />`));
  assert.deepEqual(pngSize(imagePath), { width: 1440, height: 900 });
});
