# Replay 360

**Local-first athletic video analysis and coaching lab — starting with the tennis serve.**

Replay 360 is built to analyze real athletic footage directly inside the browser using real computer vision measurements rather than hardcoded templates, fabricated scores, or generic AI feedback.

---

## Current Milestone: Milestone 1 — Tennis Serve Timing Experiment

Milestone 1 focuses exclusively on proving authentic in-browser computer vision on a single tennis serve:

- **Supported movement:** Tennis serve (`Right-Handed` or `Left-Handed`).
- **Measured relationship:** Timing difference ($\Delta t$ in milliseconds) between:
  1. **Tossing Wrist Peak** — highest visible position of the player’s non-dominant tossing wrist (explicitly distinguished from the tennis ball apex).
  2. **Leg Extension Onset** — beginning of sustained visible upward knee opening out of the trophy knee bend.
- **Interactive Review Lab:** High-DPI Canvas annotations aligned strictly to the rendered video rectangle (portrait or landscape), slow-motion playback (`0.1x`–`1.0x`), analyzed-frame stepping, event timeline markers, loop window, zoom/pan, keyboard shortcuts, individual overlay toggles + instant `Hide All` (`H`), and manual timestamp adjustment.
- **Strict Honesty & Privacy:** Runs 100% locally in the browser using self-hosted MediaPipe Pose Landmarker WASM + Float16 Full weights. Zero video upload, zero analytics/trackers, explicit uncertainty bounds, and explicit failure diagnostics instead of fake output.

---

## Quick Start

### Prerequisites
- Node.js 20+ (tested on Node 22)
- npm 10+

### Setup & Run Locally
```bash
# 1. Install dependencies
npm install

# 2. Populate self-hosted MediaPipe WASM & pose_landmarker_full.task into public/
npm run setup:assets

# 3. Start local development server
npm run dev
```

Open the local URL printed by Vite (default `http://localhost:5173`).

### Testing, Linting & Production Build
```bash
npm run test:run   # Run Vitest unit & edge-case suite
npm run lint       # Run oxlint across src/, tests/, scripts/
npm run build      # TypeScript check + Vite production bundle
```

### QA Failure-Mode Flag
To verify how Replay 360 handles pose model initialization failure without faking data, open:
```
http://localhost:5173/?simulateModelError=1
```

---

## Project Documentation

| File | Purpose |
| --- | --- |
| [`PROJECT_BRIEF.md`](./PROJECT_BRIEF.md) | Product vision, architectural decisions, privacy principles, and milestone roadmap |
| [`ANALYSIS.md`](./ANALYSIS.md) | Exact CV pipeline, MediaPipe configuration, VFR smoothing math, thresholds, and known limitations |
| [`REVIEW.md`](./REVIEW.md) | Structured checkpoint report and verification checklist for independent ChatGPT review |
| [`CHANGELOG.md`](./CHANGELOG.md) | Chronological record of project milestones and notable changes |

---

## Project Structure

```text
src/
├── analysis/       # Serve timing detector & end-to-end local pipeline
├── coaching/       # Neutral evidence interpreter (separated from CV measurement layer)
├── components/     # Multi-screen studio UI (Start, Setup/Trim, Review Lab, Method & Privacy)
├── measurements/   # VFR time-domain Gaussian filtering & aspect-corrected 2D geometry
├── pose/           # Self-hosted MediaPipe Pose Landmarker wrapper & landmark constants
├── privacy/        # Local-only privacy guarantees & ephemeral video URL cleanup
├── styles/         # Dark sports-lab custom CSS design system
├── types/          # Core TypeScript domain models
├── video/          # Local video validator & cancellable real-timestamp frame extractor
└── visualization/  # High-DPI context-aware canvas overlay renderer
```

---

## Privacy Notice

- Personal tennis videos, private extracted frames, API keys, and athlete notes must **never** be committed to Git.
- `.gitignore` explicitly excludes common video formats (`*.mp4`, `*.mov`, `*.webm`, `local-test-videos/`), `.env*`, and local test recordings.
