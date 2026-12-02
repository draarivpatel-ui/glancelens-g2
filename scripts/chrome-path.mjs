// chrome-path.mjs - locate a Chrome or Chromium executable for local
// verification tooling without tying the repo to one machine's layout.

import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';

const PATH_NAMES = ['google-chrome', 'chromium', 'chromium-browser', 'chrome'];
const ABSOLUTE_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

function isExecutable(file) {
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function pushUnique(list, value) {
  if (value && !list.includes(value)) list.push(value);
}

export function findChromeExecutable(options = {}) {
  const env = options.env || process.env;
  const explicit = [];
  pushUnique(explicit, env.GLANCELENS_CHROME);
  pushUnique(explicit, env.CHROME_PATH);
  pushUnique(explicit, env.CHROME);
  for (const candidate of explicit) {
    if (!isExecutable(candidate)) {
      throw new Error('configured Chrome executable is not executable: ' + candidate);
    }
    return candidate;
  }

  const pathValue = options.pathValue ?? env.PATH ?? '';
  for (const dir of pathValue.split(delimiter)) {
    if (!dir) continue;
    for (const name of PATH_NAMES) {
      const candidate = join(dir, name);
      if (isExecutable(candidate)) return candidate;
    }
  }
  for (const candidate of ABSOLUTE_CANDIDATES) {
    if (isExecutable(candidate)) return candidate;
  }
  throw new Error('Chrome or Chromium executable was not found; set GLANCELENS_CHROME or CHROME_PATH');
}
