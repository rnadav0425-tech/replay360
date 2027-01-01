# Replay 360

**Local-first tennis serve video review tool — built to measure what is actually in your footage.**

Replay 360 runs pose tracking directly inside your browser using self-hosted MediaPipe WebAssembly assets and self-hosted fonts. Your video stays on your device and is never uploaded to a server.

---

## Current Milestone: Milestone 1.7 — Device-Independent Repeatability & Featured Pro Serve Demo

- **What it measures:** The observed order between two tennis serve moments:
  1. **Tossing hand at its highest** — highest visible position of the player’s tossing wrist (not ball release, ball apex, or racket contact).
  2. **Knees begin to straighten** — sustained knee opening tracked independently on each leg so switching which leg is visible can never invent movement.
- **Device-Independent Frame Decoding:** Uses paused deterministic stepping with exact `metadata.mediaTime` presentation timestamps (`paused_seek_pts`) plus interior-gap rejection and decoupled `rVFC` fallback so slow devices do not skip frames or misblame camera angle when decoding gaps occur.
- **Featured Tour Player Demo:** Includes a prominent playable preview and **Watch Zarina Diyas serve** action backed by CC BY-SA 4.0 court-level Wimbledon 2017 footage (`public/samples/pro-serve-zarina-diyas-wimbledon.mp4` — see [`public/samples/ATTRIBUTION.md`](./public/samples/ATTRIBUTION.md); not an endorsement) that runs through the exact same on-device MediaPipe pipeline as user-selected videos. The M1.6 `2.52s`, `25 fps` clip (`sample-serve-side-view.mp4`) is retained permanently as a repeatability regression test asset.
- **Video-First Review Experience:** Starts with an uninterrupted normal-speed (`1x`) replay (with a **Play serve** fallback if autoplay is blocked), followed by two clickable findings (**Tossing hand at its highest** and **Knees begin to straighten**) that replay the surrounding movement in slow motion (`0.25x`) with synchronized toggleable body highlights and **Pause on frame**.
- **Built-In Blind Validation Mode:** Mark both moments visually before revealing Replay 360’s estimates, inspect signed millisecond differences, and copy a filename-redacted text report (zero video uploads).
- **Zero Third-Party Runtime Calls:** Self-hosted `@fontsource` Latin `.woff2` fonts, self-hosted MediaPipe WASM runtime, and SHA-256 verified pinned `pose_landmarker_full.task` (v1, Float16).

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
npm run test:run         # Run all 56 Vitest unit, regression, and UI workflow tests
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
