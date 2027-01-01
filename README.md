# Replay 360

**Local-first tennis serve video review tool — built to measure what is actually in your footage.**

Replay 360 runs pose tracking directly inside your browser using self-hosted MediaPipe WebAssembly assets and self-hosted fonts. Your video stays on your device and is never uploaded to a server.

---

## Current Milestone: Milestone 1.8 — Synchronized Serve Comparison With Zarina Diyas

- **What it measures:** The observed order between two tennis serve moments:
  1. **Tossing hand at its highest** — highest visible position of the player’s tossing wrist (not ball release, ball apex, or racket contact).
  2. **Knees begin to straighten** — sustained knee opening tracked independently on each leg so switching which leg is visible can never invent movement.
- **Synchronized Motion Comparison:** From any user serve review, click **Compare with Zarina Diyas** to watch **`Your serve`** and **`Zarina Diyas`** move continuously side by side on desktop (stacked on mobile with both players and shared controls in view). Pure time-shift synchronization at **Sync at tossing hand** or **Sync at knees** preserves each serve's real rhythm (never stretches speed), plays strictly the shared time overlap, explains the clearest measurable difference in one clickable sentence, supports manual corrections labeled **`Manually marked`**, and offers one grounded next step without treating a difference from one pro as a mistake.
- **Device-Independent Frame Decoding:** Uses paused deterministic stepping with exact `metadata.mediaTime` presentation timestamps (`paused_seek_pts`) plus interior-gap rejection, decoupled `rVFC` fallback, and fresh per-clip tracker initialization so slow devices and sequential clips stay repeatable.
- **Featured Tour Player Demo:** Includes a prominent playable preview and **Watch Zarina Diyas serve** action backed by CC BY-SA 4.0 court-level Wimbledon 2017 footage (`public/samples/pro-serve-zarina-diyas-wimbledon.mp4` — see [`public/samples/ATTRIBUTION.md`](./public/samples/ATTRIBUTION.md); not an endorsement) that runs through the exact same on-device MediaPipe pipeline as user-selected videos. The M1.6 `2.52s`, `25 fps` clip (`sample-serve-side-view.mp4`) is retained permanently as a repeatability regression test asset.
- **Built-In Blind Validation Mode:** Mark both moments visually before revealing Replay 360’s estimates, inspect signed millisecond differences, and copy a filename-redacted text report (zero video uploads).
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
npm run test:run         # Run all 63 Vitest unit, synchronization, regression, and UI workflow tests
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
