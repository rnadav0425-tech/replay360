# Replay 360

**Local-first tennis serve video review tool — built to measure what is actually in your footage.**

Replay 360 runs pose tracking directly inside your browser using self-hosted MediaPipe WebAssembly assets and self-hosted fonts. Your video stays on your device and is never uploaded to a server.

---

## Current Milestone: Playable & Replayable Zverev First-Serve Demo (Official YouTube IFrame API + Private Dev Marker)

- **Official YouTube IFrame Player API Viewing Demo:** Open the home screen and tap **Analyze my serve** (local, private on-device analysis) or **Watch Zverev’s serve footage** (upgrades automatically to **Watch Zverev’s first serve** once the founder locks in verified first-serve timestamps). Loads `https://www.youtube.com/iframe_api` strictly on demand (`0` YouTube requests on Home), tracks explicit player readiness/playback/error states, confirms real clock advancement, enforces bounded replay + moment-jump end times via `loadVideoById` + independent clock checks, handles blocked autoplay and errors cleanly, and supports optional native `<video playsInline>` playback.
- **Private Dev-Only “Mark this serve” Tool (`localhost` / `DEV` only):** Open `http://localhost:4173/?markServe=1` (or `http://localhost:5173/?markServe=1`) to play the TennisUnleashed clip with normal controls, mark first-serve start/end and two visible moments, preview the bounded selection, test it in Replay 360, and copy the configuration JSON in one click.
- **Independent Serve A vs Serve B Comparison:** From Review, tap **Compare with another serve** (or **Replace video** on Compare) to open **Prepare Serve B for comparison** with its own trim window, its own **Right-handed / Left-handed** selector, and safe **Cancel** preserving Serve A. Compares **Your serve** vs **Serve B** with pure time-shift alignment at **Highest point of the tossing hand** or **Knees begin to straighten**, dynamically updated **What to look for**, staggered timeline ticks (`Sync 0s`, `You`, `B`), and inline manual corrections.
- **Credible Measured Observations & On-Device Privacy:** Presents the measured single-serve observation first, a **Show me** (`0.25x`) slow-motion replay, a clearly labeled **Suggested practice experiment (not a diagnosed mistake)**, self-hosted `@fontsource` Latin `.woff2` fonts, self-hosted MediaPipe WASM runtime, and SHA-256 verified `pose_landmarker_full.task`.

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
npm run test:run         # Run all 87 Vitest unit, integration, player, sync, hygiene, and UI tests
npm run lint             # Run oxlint across src/, tests/, scripts/
npm run build            # Verify assets (prebuild), TypeScript check, and Vite production bundle
npm run export:sanitized # Build an archive from an explicit allowlist of source & doc paths
```

### Local QA & Dev-Only Routes
```bash
http://localhost:4173/?markServe=1           # Private dev-only "Mark this serve" timestamp tool (localhost/DEV only)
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
