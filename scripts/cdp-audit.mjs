// cdp-audit.mjs - headless Chromium audit of the GlanceLens companion
// WebView over the Chrome DevTools Protocol. Uses a throwaway profile
// and routes every browser download into $GLANCE_TMP/downloads (never
// ~/Downloads). Exits non-zero on any failed check.
//
//   GLANCE_TMP=/tmp/even-g2-l28-$$ node scripts/cdp-audit.mjs

import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CDP_PORT = 19877;
const TMPBASE = process.env.GLANCE_TMP || `/tmp/even-g2-l28-${process.pid}`;
const DOWNLOADS = join(TMPBASE, 'downloads');
const PROFILE = join(TMPBASE, 'chrome-profile');
const SHOTS = join(ROOT, 'docs/screenshots');

const results = [];
const failures = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failures.push(name + (detail ? ' - ' + detail : ''));
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  (' + detail + ')' : ''));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(DOWNLOADS, { recursive: true });
mkdirSync(PROFILE, { recursive: true });
mkdirSync(SHOTS, { recursive: true });

// ---------- static server ------------------------------------------------
const server = spawn('node', [join(ROOT, 'scripts/serve.mjs'), '--port', '0'], {
  cwd: ROOT,
  stdio: ['ignore', 'pipe', 'ignore'],
});
let appUrl = '';
server.stdout.on('data', (d) => {
  const m = String(d).match(/PORT=(\d+)/);
  if (m) appUrl = 'http://127.0.0.1:' + m[1] + '/';
});
for (let i = 0; i < 60 && !appUrl; i++) await sleep(100);
if (!appUrl) {
  console.log('FAIL  server did not report a port');
  server.kill();
  process.exit(1);
}

// ---------- headless chrome ----------------------------------------------
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--mute-audio',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--hide-crash-restore-bubble',
    '--disable-blink-features=AutomationControlled',
    '--remote-debugging-port=' + CDP_PORT,
    '--remote-allow-origins=*',
    '--user-data-dir=' + PROFILE,
    '--window-size=1600,1000',
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'ignore'] }
);

async function jsonVersion() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      if (r.ok) return await r.json();
    } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error('chrome CDP did not come up');
}

function cdpClient(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id !== undefined && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) rej(new Error(m.error.message));
      else res(m.result);
    } else if (m.method) {
      for (const f of listeners.get(m.method) || []) f(m.params);
    }
  });
  const ready = new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', () => rej(new Error('ws error')));
  });
  return {
    ready,
    send(method, params = {}) {
      const i = ++id;
      return new Promise((res, rej) => {
        pending.set(i, { res, rej });
        ws.send(JSON.stringify({ id: i, method, params }));
      });
    },
    on: (method, f) => listeners.set(method, [...(listeners.get(method) || []), f]),
    close: () => ws.close(),
  };
}

const ver = await jsonVersion();
const browser = cdpClient(ver.webSocketDebuggerUrl);
await browser.ready;
await browser.send('Browser.setDownloadBehavior', {
  behavior: 'allow',
  downloadPath: DOWNLOADS,
  eventsEnabled: true,
});

const target = await (
  await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?` + encodeURIComponent('about:blank'), { method: 'PUT' })
).json();
const page = cdpClient(target.webSocketDebuggerUrl);
await page.ready;
await page.send('Page.enable');
await page.send('Runtime.enable');
await page.send('Log.enable');

const consoleErrors = [];
const exceptions = [];
page.on('Runtime.consoleAPICalled', (p) => {
  if (p.type === 'error') consoleErrors.push(p.args.map((a) => a.value || a.description || '').join(' '));
});
page.on('Runtime.exceptionThrown', (p) => {
  exceptions.push(p.exceptionDetails.text + ' ' + (p.exceptionDetails.exception?.description || ''));
});
page.on('Log.entryAdded', (p) => {
  if (p.entry.level === 'error') consoleErrors.push(p.entry.text);
});

async function evalJs(expression) {
  const r = await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails.text));
  return r.result.value;
}

async function nav(url) {
  const loaded = new Promise((res) => {
    const h = () => res();
    page.on('Page.loadEventFired', h);
    setTimeout(res, 8000);
  });
  await page.send('Page.navigate', { url });
  await loaded;
}

async function rectOf(sel) {
  return evalJs(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return {x: r.x + r.width/2, y: r.y + r.height/2}; })()`);
}

async function clickAt(x, y) {
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

async function clickEl(sel) {
  const r = await rectOf(sel);
  if (!r) throw new Error('no element ' + sel);
  const hit = await evalJs(`(document.elementFromPoint(${r.x}, ${r.y}) || {}).tagName + '.' + ((document.elementFromPoint(${r.x}, ${r.y}) || {}).dataset.menu || (document.elementFromPoint(${r.x}, ${r.y}) || {}).id || (document.elementFromPoint(${r.x}, ${r.y}) || {}).className || '')`);
  await clickAt(r.x, r.y);
  return hit;
}

const KEYCODES = { Enter: 13, ArrowDown: 40, ArrowUp: 38 };
async function pressKey(key) {
  const code = KEYCODES[key] || key.toUpperCase().charCodeAt(0);
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
}

async function shot(name) {
  const r = await page.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(SHOTS, name), Buffer.from(r.data, 'base64'));
  return name;
}

async function waitApp(timeoutMs = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      if (await evalJs('Boolean(window.__glance && window.__glance.engine)')) return true;
    } catch { /* keep polling */ }
    await sleep(150);
  }
  return false;
}

const MODE_CHECK = {
  cuecard: 'CARD 1/',
  focus: 'SPRINT',
  flash: 'CARD 1/6',
  brief: 'BRIEF 1/',
};

const MODE_MENU = { cuecard: 1, focus: 2, flash: 3, brief: 4 };

let exitCode = 0;
try {
  const viewports = [
    { name: 'desktop', w: 1600, h: 1000, mobile: false },
    { name: 'desktop-1440', w: 1440, h: 900, mobile: false },
    { name: 'mobile', w: 390, h: 844, mobile: true },
  ];
  const shots = [];

  for (const vp of viewports) {
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: vp.w,
      height: vp.h,
      deviceScaleFactor: 1,
      mobile: vp.mobile,
      screenWidth: vp.w,
      screenHeight: vp.h,
    });
    await nav(appUrl);
    check(`${vp.name}: app booted (${vp.w}x${vp.h})`, await waitApp(), appUrl);

    check(
      `${vp.name}: no horizontal overflow`,
      await evalJs('document.documentElement.scrollWidth <= window.innerWidth && document.body.scrollWidth <= window.innerWidth')
    );

    check(
      `${vp.name}: HUD preview painted`,
      await evalJs("document.querySelectorAll('#g2-screen pre, #g2-screen .g2li').length >= 1")
    );

    // the lens keeps the true 576x288 canvas and shows all of it on screen
    const lens = await evalJs(`(() => {
      const scr = document.querySelector('#g2-screen');
      const g = document.querySelector('.glass').getBoundingClientRect();
      const r = scr.getBoundingClientRect();
      return { w: scr.offsetWidth, h: scr.offsetHeight, ok: g.left >= 0 && g.right <= window.innerWidth
        && r.left >= g.left - 0.5 && r.right <= g.right + 0.5 && r.bottom <= g.bottom + 0.5, scale: +(r.width / 576).toFixed(3) };
    })()`);
    check(`${vp.name}: lens shows full 576x288 canvas`, lens.w === 576 && lens.h === 288 && lens.ok, 'scale=' + lens.scale);

    if (vp.name === 'desktop') {
      // all four HUD modes through the real gesture path (menu clicks)
      for (const [mode, itemID] of Object.entries(MODE_MENU)) {
        await clickEl(`[data-menu="${itemID}"]`);
        await sleep(450);
        const cur = await evalJs('window.__glance.state().mode');
        check(`desktop: menu -> ${mode}`, cur === mode, 'mode=' + cur);
        const marker = MODE_CHECK[mode];
        const bodyTxt = await evalJs(
          `[...document.querySelectorAll('#g2-screen pre')].map(p => p.textContent).join('\\n')`
        );
        check(`desktop: ${mode} renders "${marker}"`, bodyTxt.includes(marker), bodyTxt.slice(0, 60).replace(/\n/g, ' | '));
      }

      // keyboard gestures: Enter taps (starts pacer), ArrowDown swipes to card 2
      await clickEl('[data-menu="1"]');
      await sleep(350);
      await pressKey('Enter');
      await sleep(300);
      check('desktop: Enter starts cue pacer', await evalJs('window.__glance.state().cue.running === true'));
      await pressKey('ArrowDown');
      await sleep(300);
      check('desktop: ArrowDown advances cue card', await evalJs('window.__glance.state().cue.index === 1'));

      // long-press-release via H key resets the pacer
      await pressKey('h');
      await sleep(300);
      check('desktop: H (hold) resets cue deck', await evalJs('window.__glance.state().cue.index === 0'));

      // hold check-off in focus mode via real click on the pad button
      await clickEl('[data-menu="2"]');
      await sleep(350);
      await clickEl('[data-g="hold"]');
      await sleep(700);
      check('desktop: hold checks off first task', await evalJs('window.__glance.state().focus.tasks[0].done === true'));

      // briefing distill through the real button
      await clickEl('[data-menu="4"]');
      await sleep(350);
      await clickEl('#brief-run');
      await sleep(500);
      check('desktop: distill produces bullets', await evalJs('window.__glance.state().brief.cards[0].length >= 1'));

      // export download lands in the CDP downloads dir, never ~/Downloads
      await clickEl('[data-tab="data"]');
      await sleep(250);
      await clickEl('#data-export');
      await sleep(1200);
      const got = existsSync(DOWNLOADS) ? readdirSync(DOWNLOADS) : [];
      check('desktop: export download routed to ' + DOWNLOADS, got.includes('glancelens-state.json'), got.join(','));

      await clickEl('[data-tab="cue"]');
      await clickEl('[data-menu="1"]');
      await sleep(400);
      shots.push(await shot('companion-desktop-cuecard-1600x1000.png'));
      await clickEl('[data-tab="flash"]');
      await clickEl('[data-menu="3"]');
      await sleep(400);
      shots.push(await shot('companion-desktop-flashcards-1600x1000.png'));
    } else if (vp.name === 'desktop-1440') {
      await clickEl('[data-tab="focus"]');
      await clickEl('[data-menu="2"]');
      await sleep(400);
      shots.push(await shot('companion-desktop-focus-1440x900.png'));
    } else {
      // mobile WebView: verify mode switching renders via tap path
      await clickEl('[data-menu="3"]');
      await sleep(450);
      check('mobile: menu -> flash', (await evalJs('window.__glance.state().mode')) === 'flash');
      const bodyTxt = await evalJs(
        `[...document.querySelectorAll('#g2-screen pre')].map(p => p.textContent).join('\\n')`
      );
      check('mobile: flash renders card', bodyTxt.includes('CARD 1/'));
      shots.push(await shot('companion-mobile-390x844.png'));
    }
  }

  check('zero console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' ; '));
  check('zero uncaught exceptions', exceptions.length === 0, exceptions.slice(0, 3).join(' ; '));
  check('4 screenshots written', shots.length === 4, shots.join(', '));
} catch (e) {
  failures.push('audit crash: ' + e.message);
  console.log('CRASH  ' + e.message);
  exitCode = 1;
} finally {
  try { page.close(); } catch {}
  try { browser.close(); } catch {}
  try { chrome.kill('SIGTERM'); } catch {}
  try { server.kill('SIGTERM'); } catch {}
}

console.log('---');
console.log(JSON.stringify({ pass: results.filter((r) => r.ok).length, fail: failures.length, failures }, null, 2));
process.exit(failures.length > 0 ? 1 : exitCode);
