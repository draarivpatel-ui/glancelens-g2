# GlanceLens

A four-mode heads-up micro-assistant for the Even Realities G2 smart glasses,
built for the DoraHacks "Heads Up: Even Realities" hackathon (Nov 23-29, 2026),
track **AI Assistants & Work**.

Every mode is designed around the G2's hard constraints: a 576x288 per-eye
canvas, 4-bit monochrome green, fixed-position SDK containers (no DOM on the
glasses), and a tap / scroll / double-tap / hold input model. One glance, one
tap, done.

**Live demo:** [https://aariv.xyz/glancelens-g2/](https://aariv.xyz/glancelens-g2/)

**Devpost submission draft:** [DEVPOST_SUBMISSION.md](DEVPOST_SUBMISSION.md)

## The four HUD modes

| Mode | What it does |
| --- | --- |
| Cue Cards | 3-line rolling teleprompter with a live WPM pacer bar, card counter, and pace status. Tap runs/pauses, swipe changes cards, hold resets. |
| Focus Sprint | Pomodoro / deep-work countdown plus a next-3 micro-task checklist. Tap starts/pauses the sprint, hold checks off a task, swipe moves the cursor. |
| Flashcards | Tap-to-flip study cards with Easy/Hard rating on a deterministic local SM-2 schedule. |
| Briefing | Paste notes or an agenda in the companion; a deterministic extractive summarizer distills them into <=45-char HUD bullets. No API key needed, works fully offline. |

Gestures on the glasses: tap = click event, swipe = scroll top/bottom event,
double-tap = exit from the root page, hold = long-press start/release pair.
The companion mirrors them with on-screen buttons and keys
(Enter/arrows/D/H/1-5/9).

## Architecture

```
index.html          companion WebView (obsidian UI, lens preview, gesture bar)
src/companion.js    editor panes, import/export, gesture wiring
src/g2-bridge.js    transport adapter: real SDK calls when the Even Hub host
                    injects flutter_inappwebview, deterministic mock otherwise
src/hud-engine.js   state store, gesture dispatch, page lifecycle driver
src/preview.js      canvas-independent DOM painter for the HUD preview
js/                 pure deterministic modules (mutation-tested):
  hud.js            page spec builder per mode (SDK container budgets enforced)
  budget.js         576x288 geometry + container-limit validator
  gestures.js       event envelope classifier (tap/scroll/double/hold)
  pacer.js          WPM schedule, position, Unicode-block pace status
  agenda.js         sprint timer + task list state
  sm2.js            SM-2 spaced repetition scheduler
  digest.js         extractive summarizer -> <=45-char bullets
  deck.js           cue deck parsing/validation/wrapping
vendor/even_hub_sdk byte-identical copy of @evenrealities/even_hub_sdk@0.0.16
                    dist (verified by scripts/vendor-check.mjs)
scripts/            serve.mjs (static dev server), cdp-audit.mjs (headless
                    Chrome verification), stage.mjs, vendor-check.mjs
tests/              node --test suite, 178 tests
```

Data stays on device: companion state persists through the Even Hub bridge
when available and a guarded browser-or-memory fallback otherwise
(`glancelens-state-v1`, `glancelens-key-v1`). The BYOK OpenAI-compatible hook in
the AI pane is off by default, is never required, and ships no keys. Endpoints
must use HTTPS, except loopback HTTP for local development, and credentials,
queries and fragments are rejected before a key is ever sent.

## SDK integration notes (verified against npm and the live docs)

- `@evenrealities/even_hub_sdk@0.0.16` (published 2026-09-24),
  `@evenrealities/evenhub-simulator@0.9.5`, `@evenrealities/evenhub-cli@0.2.0`.
- Canonical pattern: `waitForEvenAppBridge()` then
  `createStartUpPageContainer`, `rebuildPageContainer`,
  `textContainerUpgrade`, `updateImageRawData`, `shutDownPageContainer(1)`,
  `onEvenHubEvent`.
- Event routing: tap/double-tap/hold arrive via `sysEvent`; scroll via
  `textEvent`/`listEvent`. An event envelope with `eventType` undefined is a
  `CLICK_EVENT` (0). Double-tap is checked before tap on the root page.
- Container budgets enforced in `js/budget.js`: text <= 1000 chars on
  create/rebuild (2000 via upgrade), lists <= 20 items x 64 chars, <= 4 image
  containers (max 288x144 each), <= 8 non-image containers, exactly one
  `isEventCapture: 1` per page, `textColor` 0-4, border colors 0-15,
  `zOrderIndex` all-or-nothing and unique.
- In a plain browser the SDK resolves a no-op bridge (`getDeviceInfo()`
  returns null); GlanceLens labels that path `sim-mock` honestly and only
  reports `evenhub` when `window.flutter_inappwebview` is actually injected by
  the Even Hub app or the official simulator.


### Glanceability engineering

The HUD model treats the firmware font as proportional, because the official
docs say it is not monospaced. User-authored cue and flashcard text is wrapped
by a conservative pixel-width estimator as well as the app's 45-column glance
budget. Dense uppercase lines therefore break before firmware wrapping can
spill a row. Progress bars use the documented `━` and `─` block glyphs rather
than ASCII art. The browser preview uses proportional type for the same reason:
it is an approximation of the container contract, not a false monospace ideal.

State transitions are split by cost. Mode changes rebuild the page; clock,
flip, cursor, rating and pacer movement use two independent in-place text
upgrades issued concurrently. Shutdown, system-exit, page-hide and visibility
loss flush state immediately instead of waiting for the normal 300 ms debounce.
JSON import now restores the whole exported snapshot, including mode, briefing
progress, card position and done flags.

## Quick start and verification

```bash
npm install                 # public deps: SDK, simulator, CLI
npm run dev                 # static server on http://localhost:5173
npm test                    # node --test tests/
npm run audit               # headless Chrome CDP audit
                            # set GLANCELENS_CHROME when Chrome is not on PATH
npx evenhub-simulator http://localhost:5173   # official simulator
npm run vendor:check        # prove vendored SDK == npm dist bytes
npm run stage && npm run pack   # stage dist/ then evenhub pack app.json dist
```

## What existed before Nov 23, 2026

- The Even Hub SDK (v0.0.16, Sep 24), simulator (v0.9.5, Sep 1), CLI (v0.2.0),
  official docs, and the evenhub-templates startup pattern, all public.
- Every application file in this repo (`js/`, `src/`, `index.html`, `tests/`,
  `scripts/`) was written during the Nov 23-29 build week. The vendored SDK is
  an unmodified copy of the published npm dist, shipped license included.

## Verification status

Verified in the browser HUD preview and through the SDK's documented call
path used by the Even Hub simulator; no physical G2 hardware is required by
the hackathon rules. The CDP audit (`npm run audit`) drives real pointer and
keyboard events at 1600x1000, 1440x900, 1200x800 and 390x844: 0 console
errors, 0 uncaught exceptions, 0 horizontal overflow, no clipped control
label, every button at least 40 px tall, the full 576x288 lens canvas on
screen at every size, all four modes render and switch. Every HUD text
container in every mode (plus the flipped flashcard and the home list) is
measured in the DOM: rendered rows must equal authored lines, with nothing
clipped.
Screenshots: `docs/screenshots/`.

## Companion design

- Lens preview: the HUD paints into a true 576x288 canvas inside a smoked
  glass bezel, inset from the optic's rounded corners so no glyph is ever
  cropped. On narrow screens the whole canvas is scaled as one piece, so
  container geometry never changes. The SDK's `textColor` 0 to 4 maps to five
  fixed emerald steps (`#0b3d24` up to `#00ff88`) instead of an opacity ramp.
  A vignette and one soft reflection form a single overlay that never takes
  pointer input. There are no scanlines, because the G2 is a microLED
  waveguide, not a raster tube.
- Preview type is 20 px on a 32 px row pitch (`src/preview.js`). That matches
  the 11 to 14 px per glyph that `js/budget.js` wraps against, so a line that
  fills the 560 px wrap budget also fills the preview. Single-row strips such
  as the header centre their line in the height they actually have.
- A mode chip, a HUD text meter (body characters against the 1000 character
  create/rebuild limit, amber above 900) and a six-cell bridge telemetry
  readout (calls, errors, last call, average, cue cards, due) sit with the
  lens. The readout cells are built once and only their values change.
- Gesture bar: swipe up, tap, double tap, hold and swipe down as one physical
  feeling strip with drawn SVG icons and a press light that only shows while a
  gesture fires. The mode menu marks the active mode.
- Layout: two columns from 1260 px up, one column below, so the editor tabs
  never overflow at laptop widths.
- The transport badge only lights green when the real Even Hub bridge is
  present; `sim-mock` stays a hollow neutral marker.
- System font stacks only, no web fonts or CDN assets. Every UI text color
  pair clears WCAG AA (lowest 5.14:1). The dimmest HUD level the app uses
  (level 1, the header) is 6.89:1 on the glass black, before the vignette
  overlay.
  Motion is short and off under `prefers-reduced-motion`.

## Safety

Read-only, offline-first, zero custody, zero financial advice, no external
API calls by default (`permissions: []` in `app.json`).
