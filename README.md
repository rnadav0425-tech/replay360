# Replay 360

**Local-first tennis serve video review tool — built to measure what is actually in your footage.**

Replay 360 runs pose tracking directly inside your browser using self-hosted MediaPipe WebAssembly assets and self-hosted fonts. Your video stays on your device and is never uploaded to a server.

---

## Live Temporary HTTPS Preview

- **Preview URL:** [`https://rnadav0425-tech.github.io/replay360/`](https://rnadav0425-tech.github.io/replay360/) (published from sanitized `dist/` artifacts on the orphan `gh-pages` branch; zero source files, test fixtures, personal videos, or dev tools).
- **Development Branch:** `review/m1-serve-timing` (open Pull Request #1 — `main` remains untouched at initial setup).
- **Check Which Build You Are Viewing:** Tap **Privacy** in the top bar and read the build identifier (`branch · short-sha · UTC timestamp`) — omitted from the public homepage.

## Current Milestone: One Continuous Recording → 3-Serve Coaching Session

- **One Recording, Up to 3 Serves (`MultiServeSelector`):** Set a phone up once, record three serves in one continuous video, tap or scrub to each serve on a lightweight filmstrip, press **Mark this serve** (with overlap guard and instant Undo), and run sequential on-device analysis reusing the loaded pose model once for the whole session.
- **5-Second Practice Set Answer:** Centers the practice set on **“Does my serve start the same way each time?”** with an immediate plain-English answer, usable-serve count, **Compare the difference** shortcut when spread exceeds frame resolution, **Hand highest** / **Knees start to straighten** frame toggle, movement-aligned timeline, **Next check** card, and collapsible **See measurements**.
- **Consistent Evidence Hierarchy & Race-Safe Corrections:** Unreadable clips and missing body checkpoints always take priority over recording-speed caveats; manual corrections never claim the camera verified an unverified joint; rapid edits and **Undo** are protected against out-of-order async thumbnail updates.
- **Aspect-Preserving, Privacy-First Practice Recap:** Generates local PNG and text recaps for single serves and 3-serve sets with athlete frame images **off by default** (opt-in), dynamic canvas height, measured text wrapping (zero truncation), and aspect-preserving portrait/landscape rendering.
- **Zverev First-Serve Demo Status:** **BLOCKED** pending an authorized, single-delivery first-serve clip; remains disabled on the public homepage until cleared footage is supplied.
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
npm run test:run         # Run all 126 Vitest unit, integration, player, consistency, multi-serve, recap, race, and UI tests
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
