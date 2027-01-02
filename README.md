# Replay 360

**Local-first tennis serve video review tool — built to measure what is actually in your footage.**

Replay 360 runs pose tracking directly inside your browser using self-hosted MediaPipe WebAssembly assets and self-hosted fonts. Your video stays on your device and is never uploaded to a server.

---

## Live Temporary HTTPS Preview

- **Preview URL:** [`https://rnadav0425-tech.github.io/replay360/`](https://rnadav0425-tech.github.io/replay360/) (published from sanitized `dist/` artifacts on the orphan `gh-pages` branch; zero source files, test fixtures, personal videos, or dev tools).
- **Development Branch:** `review/m1-serve-timing` (open Pull Request #1 — `main` remains untouched at initial setup).
- **Check Which Build You Are Viewing:** Tap **Privacy** in the top bar and read the build identifier (`branch · short-sha · UTC timestamp`) — omitted from the public homepage.

## Current Milestone: Court-Ready Forehand Practice Session & Serve Practice Sets (M3.0)

- **Two Real Shot Modes (`Serve` & `Forehand`):** Switch in place on the entry screen (`See your shots, frame by frame.`) with balanced desktop columns, shot-specific side-view filming guides, dynamic tab titles, and independent session preservation across modes.
- **Court-Ready Forehand Practice Session (1 Reference + Up to 3 Follow-Ups):** Open one long recording (or separate clips), step frame by frame in presentation order across 24/30/60/120 fps & VFR, mark your near-contact reference frame (with frame-ID bound ball dots, edge-safe offset magnifier, and aspect-consistent upright camera math), scrub the full recording timeline to mark up to 3 more swings, flip instantly with **Hold to see Reference** (`0 px` shift) or **Side by side**, inspect one concise practice takeaway, and export a privacy-safe local **Coach Recap** (frame images off by default).
- **Defensible Serve Set Comparison & Non-Destructive Set Switching:** Automatically pairs serves that illustrate the actual Set 1 vs Set 2 finding (`See what changed · Set 1 Serve X vs Set 2 Serve Y`), reports signed timing directions (`Hand first by about ...` vs `Knees first by about ...`), excludes cross-set duplicates cleanly, and lets you switch **First set** ↔ **Next set** without losing either set.
- **Compact Mobile Video-First Review:** Consolidated single set of extracted checkpoint frames and compact top header so the main finding, primary slow-motion replay, and playable serve video sit right inside the first phone viewport (`videoTop <= 300 px`).
- **Zverev First-Serve Demo Status:** **BLOCKED** pending an authorized single-delivery clip; remains quietly paused in Serve mode only.
- **Session Privacy & Cleanup:** Self-hosted MediaPipe WASM pose tracking, self-hosted Latin `.woff2` fonts, SHA-256 verified `pose_landmarker_full.task`, temporary-by-default sessions, and **Clear session** releasing all Serve and Forehand object URLs.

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
# Or launch local preview with the private Mark this serve dev tool enabled:
npm run preview:mark-serve
```

### Testing, Linting & Export
```bash
npm run test:run         # Run all 158 Vitest unit, integration, serve, forehand, practice-set, recap, race, and UI tests
npm run lint             # Run oxlint across src/, tests/, scripts/
npm run build            # Verify assets (prebuild), TypeScript check, and Vite production bundle
npm run export:sanitized # Build an archive from an explicit allowlist of source & doc paths
```

### Local QA & Dev-Only Routes (Loopback `localhost` Only)
```bash
http://localhost:4173/?markServe=1           # Private dev-only "Mark this serve" tool (requires npm run dev or preview:mark-serve)
http://localhost:5173/?simulateModelError=1  # Verify explicit pose-model failure handling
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
