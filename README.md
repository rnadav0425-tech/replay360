# Replay 360

**Local-first tennis serve video review tool — built to measure what is actually in your footage.**

Replay 360 runs pose tracking directly inside your browser using self-hosted MediaPipe WebAssembly assets and self-hosted fonts. Your video stays on your device and is never uploaded to a server.

---

## Current Milestone: Alexander Zverev First Serve (Core Ready; Verified Reference Footage Pending)

- **Clean Local-First Serve Review & Comparison:** Open the home screen and tap **Analyze my serve** (or **Record on this device**) to analyze any serve locally on your device, inspect the evidence in slow motion with a clip-specific **Practice focus** card (**Show me** + practical exercise + next-recording check), and tap **Compare with another serve** to align and compare any two local serve videos side by side.
- **Verified Reference Slot (Awaiting Cleared Footage):** Both earlier placeholder players (`Sample player` and `Zarina Diyas`) have been completely removed from the public app and production bundle (retained only under `tests/fixtures/` for automated/local regression tests). No dead reference button or fake preview is displayed until verified, rights-cleared normal-speed first-serve footage of Alexander Zverev is placed in `public/reference/zverev-first-serve.mp4`.
- **What it measures:** The observed timing relationship between two tennis serve moments:
  1. **Highest point of the tossing hand** — highest visible position of the player’s tossing wrist (not ball release, ball apex, or racket contact).
  2. **Knees begin to straighten** — sustained knee opening tracked independently on each leg so switching which leg is visible can never invent movement.
- **Synchronized Motion Comparison:** Plays both serves continuously at normal speed (`1x`) first, offers **Show me the difference** (`0.25x` slow motion), pure time-shift alignment at **Highest point of the tossing hand** or **Knees begin to straighten** (with dynamically updated **What to look for**, staggered timeline ticks, and pause-on-event chips), trimmed-out moment protection (**Adjust trim** / **Inspect clips separately**), and inline manual corrections without turning differences into technique faults or scores.
- **Device-Independent Frame Decoding:** Uses paused deterministic stepping with exact `metadata.mediaTime` presentation timestamps (`paused_seek_pts`), interior-gap rejection, decoupled `rVFC` fallback, and fresh per-clip tracker initialization.
- **On-Device Processing:** Self-hosted `@fontsource` Latin `.woff2` fonts, self-hosted MediaPipe WASM runtime, and SHA-256 verified pinned `pose_landmarker_full.task` (v1, Float16).

---

## Quick Start

### Prerequisites
- Node.js 20+ (tested on Node 22)
- npm 10+

### Setup & Run Locally
```bash
# 1. Install dependencies
npm install

# 2. Copy local MediaPipe WASM & download/verify pinned pose_landmarker_full.task (SHA-256 checked)
npm run setup:assets

# 3. Run local dev server (or production preview)
npm run dev
# Or test the production bundle directly:
npm run build && npm run preview
```

### Testing, Linting & Export
```bash
npm run test:run         # Run all 75 Vitest unit, synchronization, hygiene, invalidation, and UI tests
npm run lint             # Run oxlint across src/, tests/, scripts/
npm run build            # Verify assets (prebuild), TypeScript check, and Vite production bundle
npm run export:sanitized # Build an archive from an explicit allowlist of source & doc paths
```

### QA Failure-Mode Flag
To verify explicit pose-model failure handling without fake fallback data:
```
http://localhost:5173/?simulateModelError=1
```

---

## Repository Visibility & Privacy Warning

> **Important:** The GitHub repository `rnadav0425-tech/replay360` is currently **PUBLIC**.
> - **Never** commit personal tennis videos, private extracted frames, private notes, API keys, passwords, or tokens.
> - Keep all personal test recordings **outside** this repository (for example in a local folder outside Git or inside `.gitignore`-excluded `local-test-videos/`).
> - `scripts/export-sanitized-bundle.mjs` uses an **explicit allowlist** of approved source, test, config, and documentation paths rather than a filename blacklist.

---

## Project Documentation

| File | Purpose |
| --- | --- |
| [`REVIEW.md`](./REVIEW.md) | Independent review guide (start here for ChatGPT review), before/after regressions, test evidence, and open validation gaps |
| [`ANALYSIS.md`](./ANALYSIS.md) | Exact CV pipeline, gap-breaking VFR math, independent per-leg tracking, RVFC/seek timestamping, and uncalibrated prototype thresholds |
| [`PROJECT_BRIEF.md`](./PROJECT_BRIEF.md) | Product vision, architectural decisions, privacy rules, and roadmap |
| [`CHANGELOG.md`](./CHANGELOG.md) | Chronological record of milestones and verified changes |
