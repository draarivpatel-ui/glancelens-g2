// g2-bridge.js - transport adapter between GlanceLens and Even Hub.
// When the app runs inside the Even Realities WebView (or the official
// evenhub-simulator host) the real @evenrealities/even_hub_sdk drives the
// glasses. When it runs in a plain browser the same interface falls back
// to a deterministic mock so judges can run everything without hardware.

export function createG2Transport(options = {}) {
  const sdk = options.sdk || null;
  const log = options.log || (() => {});

  let bridge = null;
  let kind = 'idle';
  let initPromise = null;
  let unsubSdk = null;
  const listeners = new Set();
  const calls = [];
  const memStore = new Map();

  function perfNow() {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  function record(method, startedAt, ok, extra) {
    calls.push({ method, ms: Math.max(0, perfNow() - startedAt), ok: Boolean(ok), ...(extra || {}) });
    if (calls.length > 400) calls.shift();
  }

  function withTimeout(promise, ms) {
    return Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('probe timeout')), ms)),
    ]);
  }

  function localSet(key, value) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
        return;
      }
    } catch (e) { /* fall through to memory store */ }
    memStore.set(key, value);
  }

  function localGet(key) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const v = window.localStorage.getItem(key);
        if (v !== null) return v;
      }
    } catch (e) { /* fall through to memory store */ }
    return memStore.has(key) ? memStore.get(key) : null;
  }

  function emit(evt) {
    for (const cb of listeners) {
      try {
        cb(evt);
      } catch (e) { /* a listener bug must not break the fan-out */ }
    }
  }

  async function probe() {
    if (sdk && typeof window !== 'undefined' && typeof sdk.waitForEvenAppBridge === 'function') {
      try {
        bridge = await sdk.waitForEvenAppBridge();
      } catch (e) {
        bridge = null;
      }
      if (bridge) {
        try {
          // Probe the host: the real Even Hub WebView (app or simulator)
          // injects window.flutter_inappwebview. In a plain browser the
          // SDK still resolves a bridge object but every call is a no-op
          // that resolves null, so presence of the handler is the signal.
          await withTimeout(bridge.getDeviceInfo(), 1500);
          if (typeof window.flutter_inappwebview !== 'undefined') {
            kind = 'evenhub';
            unsubSdk = bridge.onEvenHubEvent((evt) => emit(evt));
          } else {
            bridge = null;
            kind = 'sim-mock';
          }
        } catch (e) {
          bridge = null;
          kind = 'sim-mock';
        }
      } else {
        kind = 'sim-mock';
      }
    } else {
      kind = 'sim-mock';
    }
    log({ type: 'transport', kind });
    return kind;
  }

  function init() {
    // Startup storage restoration and the engine both need the transport.
    // Share one probe so initializing in those two places cannot subscribe
    // twice or race the evenhub/sim-mock decision.
    if (!initPromise) initPromise = probe();
    return initPromise;
  }

  async function send(method, realCall, mockResult) {
    const t0 = perfNow();
    if (kind === 'evenhub' && bridge) {
      try {
        const r = await realCall(bridge);
        record(method, t0, true);
        return r;
      } catch (e) {
        record(method, t0, false, { error: String((e && e.message) || e) });
        throw e;
      }
    }
    record(method, t0, true, { mock: true });
    return mockResult;
  }

  return {
    init,
    get kind() {
      return kind;
    },

    createPage(spec) {
      return send(
        'createStartUpPageContainer',
        (b) => b.createStartUpPageContainer(new sdk.CreateStartUpPageContainer(spec)),
        0
      );
    },

    rebuildPage(spec) {
      return send(
        'rebuildPageContainer',
        (b) => b.rebuildPageContainer(new sdk.RebuildPageContainer(spec)),
        true
      );
    },

    upgradeText(update) {
      return send(
        'textContainerUpgrade',
        (b) => b.textContainerUpgrade(new sdk.TextContainerUpgrade(update)),
        true
      );
    },

    shutdown(exitMode = 1) {
      return send('shutDownPageContainer', (b) => b.shutDownPageContainer(exitMode), true);
    },

    getDeviceInfo() {
      return send('getGlassesInfo', (b) => b.getDeviceInfo(), null);
    },

    async storageSet(key, value) {
      const t0 = perfNow();
      if (kind === 'evenhub' && bridge) {
        try {
          const r = await bridge.setLocalStorage(key, value);
          record('setLocalStorage', t0, true);
          return r;
        } catch (e) {
          record('setLocalStorage', t0, false);
        }
      }
      localSet(key, value);
      record('setLocalStorage', t0, true, { mock: true });
      return true;
    },

    async storageGet(key) {
      const t0 = perfNow();
      if (kind === 'evenhub' && bridge) {
        try {
          const r = await bridge.getLocalStorage(key);
          record('getLocalStorage', t0, true);
          return r;
        } catch (e) {
          record('getLocalStorage', t0, false);
        }
      }
      record('getLocalStorage', t0, true, { mock: true });
      return localGet(key);
    },

    onEvent(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },

    // Test/simulator hook: inject a raw EvenHubEvent through the same
    // fan-out the real bridge uses.
    emit,

    stats() {
      const total = calls.length;
      const errors = calls.filter((c) => !c.ok).length;
      const last = total === 0 ? 0 : calls[total - 1].ms;
      const avg = total === 0 ? 0 : calls.reduce((a, c) => a + c.ms, 0) / total;
      return {
        kind,
        calls: total,
        errors,
        lastMs: Math.round(last * 100) / 100,
        avgMs: Math.round(avg * 100) / 100,
        recent: calls.slice(-8).map((c) => c.method),
      };
    },

    dispose() {
      if (unsubSdk) unsubSdk();
      unsubSdk = null;
      listeners.clear();
    },
  };
}
