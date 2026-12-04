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
import { HUD_COLS, clampToChars, validatePageSpec } from '../js/budget.js';
import { createHudEngine } from './hud-engine.js';
import { createG2Transport } from './g2-bridge.js';
import { normalizeAiBaseUrl } from '../js/ai-endpoint.js';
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
  const badge = $('#badge-transport');
  badge.querySelector('.badge-v').textContent = transport.kind;
  badge.className = 'badge' + (transport.kind === 'evenhub' ? ' live' : '');
  const mode = engine.getState().mode;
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

// Bridge telemetry readout. Cells are built once with textContent and
// then only their values change, so no markup is ever parsed per render.
const TELEMETRY = [
  { key: 'calls', label: 'Calls' },
  { key: 'errors', label: 'Errors' },
  { key: 'lastMs', label: 'Last call', unit: 'ms' },
  { key: 'avgMs', label: 'Average', unit: 'ms' },
  { key: 'cards', label: 'Cue cards' },
  { key: 'due', label: 'Due' },
];
const telemetryCells = new Map();

function ensureTelemetry() {
  if (telemetryCells.size) return;
  const dl = $('#telemetry');
  for (const t of TELEMETRY) {
    const cell = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = t.label;
    const dd = document.createElement('dd');
    const value = document.createElement('span');
    dd.appendChild(value);
    if (t.unit) {
      const unit = document.createElement('small');
      unit.textContent = t.unit;
      dd.appendChild(unit);
    }
    cell.append(dt, dd);
    dl.appendChild(cell);
    telemetryCells.set(t.key, value);
  }
}

function updateTelemetry(engine, transport, spec) {
  const s = transport.stats();
  const state = engine.getState();
  const body = spec && spec.textObjects && spec.textObjects[1] ? spec.textObjects[1].content : '';
  const due = state.flash.cards.filter((c) => isDue(c, Date.now())).length;
  const values = { calls: s.calls, errors: s.errors, lastMs: s.lastMs, avgMs: s.avgMs, cards: state.cue.deck.cards.length, due };
  ensureTelemetry();
  for (const [key, el] of telemetryCells) el.textContent = String(values[key]);
  const used = body ? body.length : 0;
  const meter = $('#hud-budget');
  meter.setAttribute('aria-valuenow', String(used));
  meter.classList.toggle('high', used > 900);
  meter.firstElementChild.style.width = Math.min(100, used / 10) + '%';
  $('#hud-budget-val').firstChild.nodeValue = used + ' ';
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

  const transport = createG2Transport({ sdk, log: () => {} });
  await transport.init();
  const savedRaw = await transport.storageGet(STATE_KEY);
  const state = hydrateState(savedRaw ? parseJson(savedRaw).value : null, Date.now());

  fitLens();
  window.addEventListener('resize', fitLens);
  let saveTimer = 0;
  let lastSpec = null;
  let renderCount = 0;
  const engine = createHudEngine({
    transport,
    onRender: (spec) => {
      renderCount += 1;
      lastSpec = spec;
      paintPreview($('#g2-screen'), spec);
      updateBadges(engine, transport);
      updateTelemetry(engine, transport, spec);
    },
    onStatus: (msg) => {
      if (msg && msg.level === 'error') setStatus('Page spec rejected. ' + msg.errors.join('; '), true);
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
  $('#ai-key').value = await transport.storageGet(KEY_KEY) || '';
  $('#ai-state').textContent = engine.getState().ai.enabled ? 'Endpoint enabled' : 'Offline mode';

  $('#cue-sample').addEventListener('click', () => {
    $('#cue-src').value = sampleCueDeckRaw().cards.map((c) => c.text).join('\n');
  });
  $('#cue-apply').addEventListener('click', async () => {
    const cards = $('#cue-src').value.split('\n').map((t) => ({ text: t }));
    const v = validateCueDeck({ title: 'custom', cards });
    if (!v.ok) return setStatus('Cue deck not applied. ' + v.errors.join('; '), true);
    const wpm = Math.min(400, Math.max(40, Number($('#cue-wpm').value) || 150));
    await engine.loadCueDeck(v.deck);
    await engine.setCueWpm(wpm);
    setStatus('Cue deck loaded with ' + v.deck.cards.length + ' display cards at ' + wpm + ' wpm');
  });

  $('#focus-sample').addEventListener('click', () => {
    $('#focus-min').value = sampleAgendaRaw().sprintMinutes;
    $('#focus-src').value = sampleAgendaRaw().tasks.map((t) => t.title).join('\n');
  });
  $('#focus-apply').addEventListener('click', async () => {
    const tasks = $('#focus-src').value.split('\n').map((t) => t.trim()).filter((t) => t.length > 0).map((title) => ({ title }));
    const v = validateAgenda({ sprintMinutes: Number($('#focus-min').value) || 25, tasks });
    if (!v.ok) return setStatus('Agenda not applied. ' + v.errors.join('; '), true);
    await engine.loadAgenda(v.agenda);
    setStatus('Agenda loaded with ' + v.agenda.tasks.length + ' tasks in a ' + Math.round(v.agenda.sprint.durationMs / 60000) + ' min sprint');
  });

  $('#flash-sample').addEventListener('click', () => {
    $('#flash-src').value = exportJson({ cards: sampleFlashCardsRaw() });
  });
  $('#flash-apply').addEventListener('click', async () => {
    const p = parseJson($('#flash-src').value);
    if (!p.ok) return setStatus('Flash deck not applied. ' + p.errors.join('; '), true);
    const v = validateFlashDeck(p.value, Date.now());
    if (!v.ok) return setStatus('Flash deck not applied. ' + v.errors.join('; '), true);
    await engine.loadFlashCards(v.deck.cards);
    setStatus('Flash deck loaded with ' + v.deck.cards.length + ' cards');
  });

  $('#brief-sample').addEventListener('click', () => {
    $('#brief-src').value = sampleBriefText();
  });
  $('#brief-run').addEventListener('click', async () => {
    const text = $('#brief-src').value;
    if (text.trim().length === 0) return setStatus('Paste some notes to distill first', true);
    const bullets = await distill(text);
    const cards = paginateBullets(bullets, 4);
    await engine.loadBrief(cards);
    setStatus('Briefing distilled into ' + bullets.length + ' bullets on ' + cards.length + ' cards');
  });

  async function distill(text) {
    const ai = engine.getState().ai;
    const key = await transport.storageGet(KEY_KEY) || '';
    if (!ai.enabled || !ai.baseUrl || !key) {
      return summarize(text, { maxBullets: 6, maxChars: HUD_COLS });
    }
    let endpoint;
    try {
      endpoint = normalizeAiBaseUrl(ai.baseUrl);
    } catch (e) {
      setStatus('AI endpoint is unsafe or malformed, so the offline summarizer ran');
      return summarize(text, { maxBullets: 6, maxChars: HUD_COLS });
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const r = await fetch(endpoint + '/chat/completions', {
        method: 'POST',
        signal: controller.signal,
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
      setStatus('AI endpoint returned ' + lines.length + ' bullets');
      return lines.slice(0, 6).map((l) => clampToChars(l, HUD_COLS));
    } catch (e) {
      const reason = e && e.name === 'AbortError' ? 'timed out' : 'failed (' + e.message + ')';
      setStatus('AI endpoint ' + reason + ', so the offline summarizer ran');
      return summarize(text, { maxBullets: 6, maxChars: HUD_COLS });
    } finally {
      clearTimeout(timeout);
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
    setStatus('State exported as glancelens-state.json');
  });
  $('#data-import').addEventListener('click', async () => {
    try {
      const s = hydrateState($('#data-src').value ? JSON.parse($('#data-src').value) : null, Date.now());
      await engine.importState(s);
      setStatus('State imported');
    } catch (e) {
      setStatus('Import failed. ' + e.message, true);
    }
  });
  $('#data-reset').addEventListener('click', async () => {
    const fresh = hydrateState(null, Date.now());
    await engine.importState(fresh);
    setStatus('State reset to the samples');
  });

  // --- ai tab ---------------------------------------------------------------
  $('#ai-save').addEventListener('click', async () => {
    const ai = {
      enabled: $('#ai-enabled').checked,
      baseUrl: $('#ai-base').value.trim(),
      model: $('#ai-model').value.trim() || 'gpt-4o-mini',
    };
    if (ai.baseUrl) {
      try {
        ai.baseUrl = normalizeAiBaseUrl(ai.baseUrl);
      } catch (e) {
        return setStatus('AI settings not saved. ' + e.message, true);
      }
    }
    await transport.storageSet(KEY_KEY, $('#ai-key').value || '');
    await engine.setAiSettings(ai);
    $('#ai-state').textContent = ai.enabled ? 'Endpoint enabled' : 'Offline mode';
    setStatus('AI settings saved' + (ai.enabled ? ' with the endpoint enabled' : ' in offline mode'));
  });

  const judgeButton = $('#judge-demo');
  const judgeProof = $('#judge-proof');

  function judgeMessage(title, detail) {
    const strong = document.createElement('strong');
    const span = document.createElement('span');
    strong.textContent = title;
    span.textContent = detail;
    judgeProof.replaceChildren(strong, span);
  }

  function judgeRow(list, label, value) {
    const item = document.createElement('li');
    const key = document.createElement('span');
    const result = document.createElement('span');
    key.textContent = label;
    result.textContent = value;
    item.append(key, result);
    list.appendChild(item);
  }

  function renderJudgeProof(result) {
    const title = document.createElement('strong');
    const summary = document.createElement('span');
    const list = document.createElement('ul');
    title.textContent = result.passed ? 'Live proof passed.' : 'Live proof needs review.';
    summary.textContent = 'The scenario ran through the visible HUD engine and transport, then the original workspace was restored.';
    judgeRow(list, 'verdict', result.passed ? 'pass' : 'check');
    judgeRow(list, 'transport', result.transportKind + ', ' + result.errors + ' errors');
    judgeRow(list, 'bridge work', result.calls + ' calls, ' + result.renders + ' renders');
    judgeRow(list, 'cue proof', 'card ' + result.cueCard + '/' + result.cueCards + ', ' + (result.cueRunning ? 'running' : 'paused'));
    judgeRow(list, 'focus proof', result.focusDone + '/' + result.focusTotal + ' done, ' + (result.sprintRunning ? 'running' : 'paused'));
    judgeRow(list, 'sm-2 proof', '+' + result.repsDelta + ' rep, ease ' + result.ease + ', ' + result.intervalDays + 'd');
    judgeRow(list, 'brief proof', result.bullets + ' bullets, ' + result.briefDone + ' done');
    judgeRow(list, 'page verdict', result.specErrors + ' spec errors, final mode ' + result.finalMode);
    judgeRow(list, 'workspace', 'original state restored');
    judgeProof.replaceChildren(title, summary, list);
  }

  function pause(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function demoInject(evt) {
    await engine.inject(evt);
    await pause(140);
  }

  async function runJudgeDemo() {
    const originalState = engine.getState();
    const beforeStats = transport.stats();
    const beforeRenders = renderCount;
    const flashIndex = Math.min(originalState.flash.index, Math.max(0, originalState.flash.cards.length - 1));
    const beforeReps = originalState.flash.cards[flashIndex] ? originalState.flash.cards[flashIndex].reps : 0;
    const beforeFocusDone = originalState.focus.tasks.filter((task) => task.done).length;
    let result = null;
    try {
      judgeMessage('Running live engine demo.', 'Cue Cards: starting the real pacer and moving one card.');
      await demoInject({ menuItemClickEvent: { itemID: 1 } });
      await demoInject(RAW.tap);
      await demoInject(RAW['scroll-down']);

      judgeMessage('Running live engine demo.', 'Focus Sprint: starting the sprint, moving the cursor, and checking a task.');
      await demoInject({ menuItemClickEvent: { itemID: 2 } });
      await demoInject(RAW.tap);
      await demoInject(RAW['scroll-down']);
      await demoInject(RAW['long-press']);
      await demoInject(RAW['long-release']);

      judgeMessage('Running live engine demo.', 'Flashcards: flipping a card and pricing the next SM-2 review.');
      await demoInject({ menuItemClickEvent: { itemID: 3 } });
      await demoInject(RAW.tap);
      await demoInject(RAW.tap);

      judgeMessage('Running live engine demo.', 'Briefing: distilling real sample notes with the offline summarizer.');
      const bullets = summarize(sampleBriefText(), { maxBullets: 6, maxChars: HUD_COLS });
      const briefCards = paginateBullets(bullets, 4);
      await engine.loadBrief(briefCards);
      await demoInject({ menuItemClickEvent: { itemID: 4 } });
      await demoInject(RAW['scroll-down']);
      await demoInject(RAW['long-press']);
      await demoInject(RAW['long-release']);
      await demoInject({ menuItemClickEvent: { itemID: 5 } });

      const demoState = engine.getState();
      const demoStats = transport.stats();
      const demoSpec = lastSpec;
      const specErrors = demoSpec ? validatePageSpec(demoSpec) : ['no rendered page spec captured'];
      const flashCard = demoState.flash.cards[flashIndex] || demoState.flash.cards.find((card) => card.reps > 0) || null;
      const repsDelta = flashCard ? flashCard.reps - beforeReps : 0;
      const focusDone = demoState.focus.tasks.filter((task) => task.done).length;
      const focusDelta = focusDone - beforeFocusDone;
      const briefDone = demoState.brief.done.filter(Boolean).length;
      const errors = demoStats.errors - beforeStats.errors;
      const calls = demoStats.calls - beforeStats.calls;
      const passed = errors === 0
        && specErrors.length === 0
        && bullets.length > 0
        && demoState.mode === 'home'
        && repsDelta > 0
        && focusDelta !== 0
        && briefDone > 0;
      result = {
        passed,
        transportKind: demoStats.kind,
        errors,
        calls,
        renders: renderCount - beforeRenders,
        cueCard: demoState.cue.index + 1,
        cueCards: demoState.cue.deck.cards.length,
        cueRunning: demoState.cue.running,
        focusDone,
        focusTotal: demoState.focus.tasks.length,
        sprintRunning: demoState.focus.sprint.running,
        repsDelta,
        ease: flashCard ? flashCard.ease : 0,
        intervalDays: flashCard ? flashCard.intervalDays : 0,
        bullets: bullets.length,
        briefDone,
        specErrors: specErrors.length,
        finalMode: demoState.mode,
      };
    } finally {
      if (engine.getState() !== originalState) await engine.importState(originalState);
    }
    return result;
  }

  judgeButton.addEventListener('click', async () => {
    judgeButton.disabled = true;
    judgeButton.textContent = 'Running real engine...';
    try {
      const result = await runJudgeDemo();
      renderJudgeProof(result);
      setStatus(result.passed ? 'Judge demo passed on the ' + transport.kind + ' transport' : 'Judge demo completed with a verification warning', !result.passed);
    } catch (e) {
      judgeMessage('Judge demo failed.', e.message);
      setStatus('Judge demo failed. ' + e.message, true);
    } finally {
      judgeButton.disabled = false;
      judgeButton.textContent = 'Run 30s Judge Demo';
    }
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
  setStatus('Ready on the ' + transport.kind + ' transport');
}

main().catch((e) => {
  const el = document.querySelector('#status-line');
  if (el) {
    el.textContent = 'Boot failed. ' + e.message;
    el.className = 'err';
  }
});
