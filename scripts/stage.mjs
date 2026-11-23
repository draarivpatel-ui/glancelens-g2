// stage.mjs - assembles dist/ for `evenhub pack`. Only the files the
// WebView needs are staged: entrypoint, app sources, vendored SDK,
// manifest. Deterministic and regenerable - dist/ is gitignored.

import { cpSync, mkdirSync, rmSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

copyFileSync(join(root, 'index.html'), join(dist, 'index.html'));
copyFileSync(join(root, 'app.json'), join(dist, 'app.json'));
cpSync(join(root, 'js'), join(dist, 'js'), { recursive: true });
cpSync(join(root, 'src'), join(dist, 'src'), { recursive: true });
cpSync(join(root, 'vendor'), join(dist, 'vendor'), { recursive: true });

console.log('staged dist/ for evenhub pack');
