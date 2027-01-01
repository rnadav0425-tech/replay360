# Replay 360

**Local-first tennis serve video review tool — built to measure what is actually in your footage.**

Replay 360 runs pose tracking directly inside your browser using self-hosted MediaPipe WebAssembly assets and self-hosted fonts. Your video stays on your device and is never uploaded to a server.

---

## Current Milestone: Watch Alexander Zverev’s First Serve (Viewing Demo + Independent Serve B Compare)

- **Replay-Tool Start Screen & On-Demand Zverev Viewing Demo:** Open the home screen and tap **Analyze my serve** (local, private on-device analysis) or **Watch Zverev’s first serve** beside it on desktop / directly beneath on mobile. Tapping Watch opens a single-player viewing-only official YouTube embed (`TennisUnleashed`, Cincinnati 2014 slow motion, `FxLdbzwcbDQ` — loaded only on demand, never downloaded or rehosted, with source credit, slow-motion notice, replay, unavailable-video fallback, and direct **Analyze my serve** handoff). Exact first-serve jump timestamps remain unverified (`null`) until visually confirmed outside YouTube’s remote bot gate.
- **Independent Serve A vs Serve B Comparison:** From Review, tap **Compare with another serve** (or **Replace video** on Compare) to open **Prepare Serve B for comparison** with its own trim window, its own **Right-handed / Left-handed** selector, and safe **Cancel** preserving Serve A. Compares **Your serve** vs **Serve B** with pure time-shift alignment at **Highest point of the tossing hand** or **Knees begin to straighten**, dynamically updated **What to look for**, staggered timeline ticks (`Sync 0s`, `You`, `B`), and inline manual corrections.
- **Credible Measured Observations:** Presents the measured single-serve observation first, a **Show me** (`0.25x`) slow-motion replay, a clearly labeled **Suggested practice experiment (not a diagnosed mistake)** without arbitrary millisecond cutoffs, and multi-recording comparison guidance to check repeatability.
- **Device-Independent Frame Decoding & On-Device Privacy:** Paused deterministic stepping (`paused_seek_pts`), self-hosted `@fontsource` Latin `.woff2` fonts, self-hosted MediaPipe WASM runtime, and SHA-256 verified `pose_landmarker_full.task`. Verified synchronized pro comparison (`ACTIVE_VERIFIED_REFERENCE`) remains wired and hidden until an authorized normal-speed Zverev first-serve `.mp4` is supplied.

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
npm run test:run         # Run all 77 Vitest unit, integration, synchronization, hygiene, and UI tests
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
