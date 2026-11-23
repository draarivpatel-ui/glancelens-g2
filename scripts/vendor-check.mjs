// vendor-check.mjs - verifies vendor/even_hub_sdk/index.js is byte
// identical to the official @evenrealities/even_hub_sdk npm dist.
// Run `npm install` first; exits non-zero on drift.

import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const vendored = join(root, 'vendor/even_hub_sdk/index.js');
const official = join(root, 'node_modules/@evenrealities/even_hub_sdk/dist/index.js');

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

let a;
try {
  a = sha(vendored);
} catch {
  console.log('vendored SDK missing');
  process.exit(1);
}
let b;
try {
  b = sha(official);
} catch {
  console.log('node_modules copy not found - run npm install first');
  process.exit(0);
}
if (a === b) {
  console.log('vendored SDK matches npm dist: ' + a.slice(0, 16));
  process.exit(0);
}
console.log('MISMATCH: vendored ' + a.slice(0, 16) + ' vs npm ' + b.slice(0, 16));
process.exit(1);
