# GlanceLens G2 - Devpost Submission

## Elevator pitch

GlanceLens puts a teleprompter, focus sprint coach, flashcard trainer, and offline briefing digest on Even Realities G2 smart glasses. Every interaction is built for the 576 x 288 HUD: one glance, one tap, done.

## Links

- Live Demo: https://aariv.xyz/glancelens-g2/
- Repository: https://github.com/draarivpatel-ui/glancelens-g2

## 30-second judge walkthrough

1. **0-5 seconds:** Open the live demo and read the problem statement above the fold: presenters, deep-work learners, and meeting owners lose their place when checking a phone breaks eye contact.
2. **5-12 seconds:** Click **Run 30s Judge Demo** once. The button drives the same gesture state machine, page validator, pacer, sprint model, SM-2 scheduler, offline summarizer, transport adapter, and lens preview as the manual controls.
3. **12-23 seconds:** Watch the lens move through Cue Cards, Focus Sprint, Flashcards, Briefing, and Home. The live proof card then reports computed transport calls and errors, render count, cue position, sprint and task state, SM-2 interval data, briefing bullet count, page-spec validation, and the final pass or check verdict.
4. **23-30 seconds:** Emphasize that the numbers are engine output rather than hardcoded results, the offline summarizer needs no key, and the original companion workspace is restored after the showcase.

## 60-second judge demo script

| Time | Action | What judges should see |
| --- | --- | --- |
| 0:00-0:08 | Open the live demo. | The browser companion shows the smoked-glass **Lens preview**, the Home list with **Cue Cards**, **Focus Sprint**, **Flashcards**, **Briefing**, and **Exit GlanceLens**, plus the Transport badge, HUD text meter, and bridge telemetry. |
| 0:08-0:20 | In **Mode menu**, click **Cue Cards**, then click **Tap** in **Gestures**. | The lens switches to `CUE CARDS | GLANCELENS`; the body shows `CARD 1/6`, a running clock, three lines of the sample pitch, a 150 wpm pace bar, and `tap:run/pause  swipe:card  hold:reset`. |
| 0:20-0:32 | Click **Focus Sprint**, click **Tap**, click **Swipe down**, then click **Hold**. | The 25:00 sprint starts, the cursor moves through real sample tasks such as `Draft BUIDL description`, and the selected task is checked `[x]` in place. |
| 0:32-0:43 | Click **Flashcards**, click **Tap** once to flip, then click **Tap** again after the answer appears. | The first sample card flips from `G2 per-eye display resolution?` to `576 x 288 px, 4-bit monochrome green`; the footer prices easy and hard review intervals before SM-2 reschedules the card. |
| 0:43-0:55 | Open the **Briefing** editor tab, click **Load sample**, click **Distill to bullets**, then choose **Briefing** in **Mode menu**. | The offline extractive summarizer turns the sample launch notes into glance-sized bullets on the lens, paged under a `BRIEF` header with tap, swipe, and hold hints. |
| 0:55-1:00 | Return to **Home**. | The same four modes are available from the Home list; the demo never leaves the local companion and never requires an API key. |

## Inspiration

Smart glasses are not small phones. A useful glasses app has to survive a narrow monochrome canvas, limited containers, and simple gestures while still helping with real work. GlanceLens was inspired by the moments when pulling out a laptop or phone breaks flow: checking the next line of a talk, remembering the next task in a sprint, reviewing a fact, or extracting the action items from meeting notes.

## What it does

- **Cue Cards:** a rolling three-line teleprompter with a live words-per-minute pacer, card counter, drift status, tap-to-run control, swipe navigation, and hold-to-reset.
- **Focus Sprint:** a countdown timer plus the next three micro-tasks. Tap starts or pauses, swipe moves the cursor, and hold checks off the selected task.
- **Flashcards:** deterministic local SM-2 spaced repetition. Tap flips a card, tap again marks it easy, hold marks it hard, and swipe browses the deck.
- **Briefing:** pasted notes are distilled into short HUD bullets by an offline extractive summarizer. An optional OpenAI-compatible endpoint exists, but it is disabled by default and is not required for the demo.
- **Companion and preview:** the browser UI mirrors the G2 gesture model, paints a 576 x 288 lens preview, shows bridge telemetry, tracks the 1000 character HUD text budget, and imports or exports state JSON without exporting API keys.

## How we built it

GlanceLens is a dependency-light web app. `index.html` and `src/companion.js` provide the companion workspace; `src/hud-engine.js` owns state, gestures, timers, persistence, and page lifecycle effects; `src/g2-bridge.js` adapts the real Even Hub SDK when the host WebView injects it and otherwise uses an explicit deterministic mock. Pure modules in `js/` build page specifications, enforce container geometry and text budgets, classify gesture envelopes, schedule SM-2 reviews, pace cue cards, manage sprint state, and summarize briefings. The vendored Even Hub SDK copy is checked against the published npm artifact by `scripts/vendor-check.mjs`.

## Challenges

The hardest problem was honesty at the boundary between browser and glasses. A plain browser cannot talk to the G2, so the app labels that path `sim-mock` instead of pretending hardware is present. The HUD also has hard practical limits: a 576 x 288 active area, a proportional firmware font, 1000 character create and rebuild text limits, list and container caps, and tap, scroll, double-tap, and hold events that mean different things in different modes. Text wrapping, page rebuilds, in-place upgrades, Unicode-safe clamping, and immediate persistence on shutdown all had to be designed around those constraints.

## Accomplishments

- Four complete HUD modes share one deterministic gesture state machine.
- The same state machine drives the browser preview, the official simulator path, and the SDK transport adapter.
- Briefing is useful offline with no key, no network call, and no hidden service.
- API keys are never serialized into companion state exports.
- The repository includes a repeatable local demo-recording pipeline, browser audit tooling, static integrity checks, and security regression coverage.

## What we learned

Glanceability is a budget, not a visual theme. Every glyph, container, gesture, and update has a cost. The best design came from treating the SDK contract as the source of truth: keep pure state transitions testable, rebuild only when the mode changes, use cheaper text upgrades for clock and cursor movement, and make the browser preview admit what it can and cannot prove.

## What's next

- Run a physical G2 hardware pass and tune line lengths against real optical visibility.
- Add more deck import formats and localization-aware text measurement.
- Use image containers deliberately for tiny icons where they reduce reading time.
- Expand simulator-driven end-to-end coverage for shutdown, restore, and menu edge cases.

## AI-assistance disclosure

AI assistance was used to draft, review, and edit parts of the implementation and documentation. The project behavior described here is implemented in this repository; the demo path is local and offline by default, and no undisclosed backend service is required.

## Local verification

Exact test command:

```bash
npm test
```

Useful local workflow:

```bash
npm install
npm run dev
npm test
npm run audit
npm run vendor:check
```

`npm run dev` serves the companion locally, `npm test` runs `node --test tests/`, `npm run audit` drives the headless-browser checks, and `npm run vendor:check` verifies the vendored SDK bytes.
