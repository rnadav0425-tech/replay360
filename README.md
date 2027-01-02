# Replay 360

**Local-first tennis serve video review tool — built to measure what is actually in your footage.**

Replay 360 runs pose tracking directly inside your browser using self-hosted MediaPipe WebAssembly assets and self-hosted fonts. Your video stays on your device and is never uploaded to a server.

---

## Live Temporary HTTPS Preview

- **Preview URL:** [`https://rnadav0425-tech.github.io/replay360/`](https://rnadav0425-tech.github.io/replay360/) (published from sanitized `dist/` artifacts on the orphan `gh-pages` branch; zero source files, test fixtures, personal videos, or dev tools).
- **Development Branch:** `review/m1-serve-timing` (open Pull Request #1 — `main` remains untouched at initial setup).
- **Check Which Build You Are Viewing:** Tap **Privacy** in the top bar and read the build identifier (`branch · short-sha · UTC timestamp`) — omitted from the public homepage.

## Current Milestone: Court-Side 3-Serve Practice Loop

- **Immediate Visible-Order Answers (`Not sure` Speed Friendly):** Leaving original recording speed on `Not sure` still delivers an immediate collective visible-order answer across 3 serves (`Order visible in 3 of 3`), while withholding real-world millisecond gaps until the athlete confirms `Normal speed` with one tap (zero re-analysis needed).
- **Freeze at the Same Moment & Inline Replay:** Switch every serve in your set simultaneously between **Hand highest** and **Knees start to straighten**, toggle restrained verified-landmark rings (`Hide marks`), and loop any single serve's moment inline at `0.35×` without leaving the set.
- **Closed Set 1 → Set 2 Practice Loop:** Tap **Test this on my next 3 serves** to keep Set 1 as an in-session baseline, see a plain-English `"First set: ... Next set: ..."` check with cross-set duplicate rejection, and open **Compare First Set vs Next Set** side by side.
- **One Recording, Up to 3 Serves (`MultiServeSelector`) & Pooled Pose Reuse:** Mark up to 3 serves from a single continuous video (`>= 4.5s`) with overlap guard and instant Undo; sequential batch analysis reuses the pooled `PoseLandmarker` across serves (`-17.5%` cold 3-serve batch, `-24.8%` warm single serve).
- **Aspect-Preserving, Privacy-First Practice Recap:** Generates local PNG and text recaps with athlete frame images **off by default** (opt-in) and aspect-preserving portrait/landscape rendering.
- **Zverev First-Serve Demo Status:** **BLOCKED** pending an authorized, single-delivery first-serve clip; remains paused on the public homepage until cleared footage is supplied.
- **Session Privacy & Cleanup:** Self-hosted MediaPipe WASM pose tracking, self-hosted Latin `.woff2` fonts, SHA-256 verified `pose_landmarker_full.task`, temporary-by-default sessions, and a **Clear session** button releasing all local object URLs and timers.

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
npm run test:run         # Run all 139 Vitest unit, integration, player, consistency, multi-serve, recap, race, and UI tests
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
