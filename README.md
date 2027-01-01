# Replay 360

**Local-first tennis serve video review tool — built to measure what is actually in your footage.**

Replay 360 runs pose tracking directly inside your browser using self-hosted MediaPipe WebAssembly assets and self-hosted fonts. Your video stays on your device and is never uploaded to a server.

---

## Current Milestone: Dual-Delivery Zverev Demo Repair & “Check My Consistency” (3-Serve Practice Set)

- **3-Serve “Check My Consistency” Practice Review:** From Review, tap **Check my consistency** to combine Serve 1 with two more serves (from separate recordings or additional windows from the same longer practice video). Shows 3 clickable serve tiles, a shared timing timeline, optional athlete-reported result tags (`In`, `Net`, `Long`, `Wide`, `Not sure` — never inferred by pose tracking), missing-moment guidance (never counting missing data as `0 ms`), one-tap side-by-side comparison of any two serves, and expandable practice-set median, range, and frame-resolution details.
- **Original Recording-Speed Guard & Coach-Style Review:** Lets athletes mark each recording as **Normal speed**, **Already slowed**, or **Not sure** (separate from playback speed). Non-normal clips stay replayable visually while withholding real-world millisecond claims. Review centers on **“What should I look at on my next serve?”**, separating **Camera measured**, **Show me**, **You reported**, and an optional non-prescriptive practice experiment.
- **Dual-Delivery Zverev Viewing Demo & Private Local Marker:** Supports an approved external native media URL (`VITE_ZVEREV_NATIVE_VIDEO_URL`, with optional `VITE_ZVEREV_NATIVE_POSTER_URL` and `VITE_ZVEREV_VERIFIED_SEGMENT_JSON`) plus official YouTube IFrame Player API fallback (`TennisUnleashed`, Cincinnati 2014, `FxLdbzwcbDQ`), native startup timeouts, YouTube script retry cleanup, source-bound persistent segment validation (`src/analysis/verifiedDemoSegment.json`), and a strictly local-only **Mark this serve** tool supporting both local authorized MP4 files (with frame stepping) and YouTube.
- **Session Privacy & Cleanup:** 100% on-device MediaPipe WASM pose tracking, self-hosted Latin `.woff2` fonts, SHA-256 verified `pose_landmarker_full.task`, temporary-by-default sessions, and a **Clear session** button releasing all local object URLs and timers.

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
npm run test:run         # Run all 95 Vitest unit, integration, player, consistency, sync, hygiene, and UI tests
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
