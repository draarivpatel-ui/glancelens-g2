// companion.js - GlanceLens phone-side WebView. Wires the editors,
// gesture pad, telemetry and persistence to the HUD engine and the
// Even Hub transport. Runs identically inside the Even Realities
// WebView, the evenhub-simulator host, and a plain browser.

import {
  hydrateState,
  serializeState,
  STATE_KEY,
  KEY_KEY,
  validateCueDeck,
  validateFlashDeck,
  validateAgenda,
  normalizeCueDeck,
  sampleCueDeckRaw,
  sampleFlashCardsRaw,
  sampleAgendaRaw,
  sampleBriefText,
  exportJson,
  parseJson,
  paginateBullets,
} from '../js/deck.js';
import { summarize } from '../js/digest.js';
import { HUD_COLS, clampToChars } from '../js/budget.js';
import { createHudEngine } from './hud-engine.js';
import { createG2Transport } from './g2-bridge.js';
import { paintPreview } from './preview.js';
import { gestureFromKey } from '../js/gestures.js';
import { isDue } from '../js/sm2.js';
import { MODE_NAMES } from '../js/hud.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function setStatus(msg, isErr) {
  const el = $('#status-line');
  el.textContent = msg;
  el.className = isErr ? 'err' : '';
}

function updateBadges(engine, transport) {
  $('#badge-transport').textContent = 'transport: ' + transport.kind;
  $('#badge-transport').className = 'badge' + (transport.kind === 'evenhub' ? ' live' : '');
  const mode = engine.getState().mode;
  $('#badge-mode').textContent = 'mode: ' + mode;
  $('#lens-mode').textContent = MODE_NAMES[mode] || mode;
  const MENU_MODE = { 1: 'cuecard', 2: 'focus', 3: 'flash', 4: 'brief', 5: 'home' };
  $$('.menurow button').forEach((b) => {
    if (MENU_MODE[b.dataset.menu] === mode) b.setAttribute('aria-current', 'true');
    else b.removeAttribute('aria-current');
  });
}

// Scale the true 576x288 canvas to fit the lens stage without resampling
// its geometry: the screen stays 576x288 and is transformed as one piece.
function fitLens() {
  const vp = $('#g2-viewport');
  const stage = document.querySelector('.stage');
  const bezel = document.querySelector('.bezel');
  if (!vp || !stage || !bezel) return;
  const chrome = bezel.offsetWidth - vp.offsetWidth;
  const s = Math.max(0.3, Math.min(1, (stage.clientWidth - chrome) / 576));
  vp.style.setProperty('--s', s.toFixed(4));
}

function updateTelemetry(engine, transport, spec) {
  const s = transport.stats();
  const state = engine.getState();
  const body = spec && spec.textObjects && spec.textObjects[1] ? spec.textObjects[1].content : '';
  $('#telemetry').innerHTML = [
    '<span>calls <b>' + s.calls + '</b></span>',
    '<span>errors <b>' + s.errors + '</b></span>',
    '<span>last <b>' + s.lastMs + 'ms</b></span>',
    '<span>avg <b>' + s.avgMs + 'ms</b></span>',
    '<span>cards <b>' + state.cue.deck.cards.length + '</b></span>',
    '<span>due <b>' + state.flash.cards.filter((c) => isDue(c, Date.now())).length + '</b></span>',
  ].join('');
  const used = body ? body.length : 0;
  const meter = $('#hud-budget');
  meter.setAttribute('aria-valuenow', String(used));
  meter.classList.toggle('high', used > 900);
  meter.firstElementChild.style.width = Math.min(100, used / 10) + '%';
  $('#hud-budget-val').textContent = used + ' / 1000';
  const due = state.flash.cards.filter((c) => isDue(c, Date.now())).length;
  $('#flash-due').textContent = due + ' of ' + state.flash.cards.length + ' cards due';
}

async function main() {
  let sdk = null;
  try {
    sdk = await import('@evenrealities/even_hub_sdk');
  } catch (e1) {
    try {
      sdk = await import('../vendor/even_hub_sdk/index.js');
    } catch (e2) {
      sdk = null;
    }
  }

  const savedRaw = localStorage.getItem(STATE_KEY);
  const state = hydrateState(savedRaw ? parseJson(savedRaw).value : null, Date.now());

  fitLens();
  window.addEventListener('resize', fitLens);

  const transport = createG2Transport({ sdk, log: () => {} });
  let saveTimer = 0;
  const engine = createHudEngine({
    transport,
    onRender: (spec) => {
      paintPreview($('#g2-screen'), spec);
      updateBadges(engine, transport);
      updateTelemetry(engine, transport, spec);
    },
    onStatus: (msg) => {
      if (msg && msg.level === 'error') setStatus('page spec rejected: ' + msg.errors.join('; '), true);
    },
    onPersist: (s, meta = {}) => {
      clearTimeout(saveTimer);
      if (meta.immediate) return transport.storageSet(STATE_KEY, serializeState(s)).catch(() => {});
      saveTimer = setTimeout(() => {
        transport.storageSet(STATE_KEY, serializeState(s)).catch(() => {});
      }, 300);
    },
  });

  await engine.start(state);
  updateBadges(engine, transport);

  // --- gesture pad -----------------------------------------------------
  function injectRaw(evt) {
    engine.inject(evt);
  }
  const RAW = {
    tap: { sysEvent: { eventType: 0, eventSource: 1 } },
    'scroll-up': { textEvent: { eventType: 1 } },
    'scroll-down': { textEvent: { eventType: 2 } },
    double: { sysEvent: { eventType: 3, eventSource: 1 } },
    'long-press': { sysEvent: { eventType: 9, eventSource: 1 } },
    'long-release': { sysEvent: { eventType: 10, eventSource: 1 } },
  };
  $$('.pad button').forEach((b) =>
    b.addEventListener('click', () => {
      const g = b.dataset.g;
      b.classList.add('fired');
      setTimeout(() => b.classList.toggle('fired', false), g === 'hold' ? 420 : 200);
      if (g === 'hold') {
        injectRaw(RAW['long-press']);
        setTimeout(() => injectRaw(RAW['long-release']), 320);
      } else if (RAW[g]) {
        injectRaw(RAW[g]);
      }
    })
  );
  $$('.menurow button').forEach((b) =>
    b.addEventListener('click', () => {
      injectRaw({ menuItemClickEvent: { itemID: Number(b.dataset.menu) } });
    })
  );
  document.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT')) return;
    const g = gestureFromKey(e.key);
    if (!g) return;
    e.preventDefault();
    if (g.gesture === 'menu') injectRaw({ menuItemClickEvent: { itemID: g.itemID } });
    else if (RAW[g.gesture]) injectRaw(RAW[g.gesture]);
  });

  // --- tabs -------------------------------------------------------------
  $$('nav.tabs button').forEach((b) =>
    b.addEventListener('click', () => {
      $$('nav.tabs button').forEach((x) => {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-selected', x === b ? 'true' : 'false');
      });
      $$('section.pane').forEach((p) => p.classList.toggle('on', p.id === 'pane-' + b.dataset.tab));
    })
  );

  // --- editors ----------------------------------------------------------
  function cueTextFromDeck(deck) {
    return deck.cards.map((c) => c.lines.join(' ')).join('\n');
  }
  $('#cue-src').value = cueTextFromDeck(engine.getState().cue.deck);
  $('#cue-wpm').value = engine.getState().cue.wpm;
  $('#focus-min').value = Math.round(engine.getState().focus.sprint.durationMs / 60000);
  $('#focus-src').value = engine.getState().focus.tasks.map((t) => t.title).join('\n');
  $('#flash-src').value = exportJson({ cards: engine.getState().flash.cards.map((c) => ({ front: c.front, back: c.back })) });
  $('#brief-src').value = sampleBriefText();
  $('#ai-enabled').checked = engine.getState().ai.enabled;
  $('#ai-base').value = engine.getState().ai.baseUrl;
  $('#ai-model').value = engine.getState().ai.model;
  $('#ai-key').value = localStorage.getItem(KEY_KEY) || '';
  $('#ai-state').textContent = engine.getState().ai.enabled ? 'enabled' : 'offline mode';

  $('#cue-sample').addEventListener('click', () => {
    $('#cue-src').value = sampleCueDeckRaw().cards.map((c) => c.text).join('\n');
  });
  $('#cue-apply').addEventListener('click', async () => {
    const cards = $('#cue-src').value.split('\n').map((t) => ({ text: t }));
    const v = validateCueDeck({ title: 'custom', cards });
    if (!v.ok) return setStatus('cue deck: ' + v.errors.join('; '), true);
    const wpm = Math.min(400, Math.max(40, Number($('#cue-wpm').value) || 150));
    await engine.loadCueDeck(v.deck);
    await engine.setCueWpm(wpm);
    setStatus('cue deck loaded: ' + v.deck.cards.length + ' display cards at ' + wpm + ' wpm');
  });

  $('#focus-sample').addEventListener('click', () => {
    $('#focus-min').value = sampleAgendaRaw().sprintMinutes;
    $('#focus-src').value = sampleAgendaRaw().tasks.map((t) => t.title).join('\n');
  });
  $('#focus-apply').addEventListener('click', async () => {
    const tasks = $('#focus-src').value.split('\n').map((t) => t.trim()).filter((t) => t.length > 0).map((title) => ({ title }));
    const v = validateAgenda({ sprintMinutes: Number($('#focus-min').value) || 25, tasks });
    if (!v.ok) return setStatus('agenda: ' + v.errors.join('; '), true);
    await engine.loadAgenda(v.agenda);
    setStatus('agenda loaded: ' + v.agenda.tasks.length + ' tasks, ' + Math.round(v.agenda.sprint.durationMs / 60000) + ' min sprint');
  });

  $('#flash-sample').addEventListener('click', () => {
    $('#flash-src').value = exportJson({ cards: sampleFlashCardsRaw() });
  });
  $('#flash-apply').addEventListener('click', async () => {
    const p = parseJson($('#flash-src').value);
    if (!p.ok) return setStatus('flash deck: ' + p.errors.join('; '), true);
    const v = validateFlashDeck(p.value, Date.now());
    if (!v.ok) return setStatus('flash deck: ' + v.errors.join('; '), true);
    await engine.loadFlashCards(v.deck.cards);
    setStatus('flash deck loaded: ' + v.deck.cards.length + ' cards');
  });

  $('#brief-sample').addEventListener('click', () => {
    $('#brief-src').value = sampleBriefText();
  });
  $('#brief-run').addEventListener('click', async () => {
    const text = $('#brief-src').value;
    if (text.trim().length === 0) return setStatus('briefing: paste some notes first', true);
    const bullets = await distill(text);
    const cards = paginateBullets(bullets, 4);
    await engine.loadBrief(cards);
    setStatus('briefing distilled: ' + bullets.length + ' bullets on ' + cards.length + ' cards');
  });

  async function distill(text) {
    const ai = engine.getState().ai;
    const key = localStorage.getItem(KEY_KEY) || '';
    if (!ai.enabled || !ai.baseUrl || !key) {
      return summarize(text, { maxBullets: 6, maxChars: HUD_COLS });
    }
    try {
      const r = await fetch(ai.baseUrl.replace(/\/+$/, '') + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({
          model: ai.model,
          messages: [
            { role: 'system', content: 'Distill the notes into at most 6 bullets. Each bullet must be 45 characters or fewer. Plain text, one per line, no numbering.' },
            { role: 'user', content: text },
          ],
        }),
      });
      if (!r.ok) throw new Error('http ' + r.status);
      const j = await r.json();
      const raw = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
      const lines = raw.split('\n').map((l) => l.replace(/^[-*\d.\s]+/, '').trim()).filter((l) => l.length > 0);
      if (lines.length === 0) throw new Error('empty response');
      setStatus('ai endpoint returned ' + lines.length + ' bullets');
      return lines.slice(0, 6).map((l) => clampToChars(l, HUD_COLS));
    } catch (e) {
      setStatus('ai endpoint failed (' + e.message + '); used offline summarizer');
      return summarize(text, { maxBullets: 6, maxChars: HUD_COLS });
    }
  }

  // --- data tab -----------------------------------------------------------
  $('#data-fill').addEventListener('click', () => {
    $('#data-src').value = exportJson(JSON.parse(serializeState(engine.getState())));
  });
  $('#data-export').addEventListener('click', () => {
    const blob = new Blob([exportJson(JSON.parse(serializeState(engine.getState())))], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'glancelens-state.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    setStatus('state exported as glancelens-state.json');
  });
  $('#data-import').addEventListener('click', async () => {
    try {
      const s = hydrateState($('#data-src').value ? JSON.parse($('#data-src').value) : null, Date.now());
      await engine.importState(s);
      setStatus('state imported');
    } catch (e) {
      setStatus('import failed: ' + e.message, true);
    }
  });
  $('#data-reset').addEventListener('click', async () => {
    localStorage.removeItem(STATE_KEY);
    const fresh = hydrateState(null, Date.now());
    await engine.importState(fresh);
    setStatus('state reset to samples');
  });

  // --- ai tab ---------------------------------------------------------------
  $('#ai-save').addEventListener('click', async () => {
    const ai = {
      enabled: $('#ai-enabled').checked,
      baseUrl: $('#ai-base').value.trim(),
      model: $('#ai-model').value.trim() || 'gpt-4o-mini',
    };
    if ($('#ai-key').value) localStorage.setItem(KEY_KEY, $('#ai-key').value);
    else localStorage.removeItem(KEY_KEY);
    await engine.setAiSettings(ai);
    $('#ai-state').textContent = ai.enabled ? 'enabled' : 'offline mode';
    setStatus('ai settings saved' + (ai.enabled ? ' (endpoint enabled)' : ' (offline mode)'));
  });

  // clock cadence for pacer + sprint countdown
  let ticking = false;
  setInterval(async () => {
    if (ticking) return;
    ticking = true;
    try {
      await engine.tick();
    } finally {
      ticking = false;
    }
  }, 500);

  const flushState = () => transport.storageSet(STATE_KEY, serializeState(engine.getState())).catch(() => {});
  window.addEventListener('pagehide', flushState);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushState(); });

  window.__glance = { engine, transport, state: () => engine.getState() };
  setStatus('ready - ' + transport.kind + ' transport');
}

main().catch((e) => {
  const el = document.querySelector('#status-line');
  if (el) {
    el.textContent = 'boot failed: ' + e.message;
    el.className = 'err';
  }
});
