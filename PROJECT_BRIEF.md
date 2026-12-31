# Replay 360 — Project Brief & Product Decisions

## 1. Product Vision
Replay 360 is a serious, privacy-first athletic video analysis and personalized coaching platform built to help athletes across sports, ages, and skill levels understand their real movement mechanics from their own video footage.

Unlike generic AI wrappers that invent scores or produce boilerplate coaching text, Replay 360 separates **verified computer vision measurement** from **coaching interpretation**, ensuring every observation shown to an athlete is visually traceable to exact frames and timestamps in their uploaded recording.

---

## 2. Core Non-Negotiable Principles
1. **Authenticity Over Theater:** Never fabricate scores, measurements, faults, drills, loading simulations, or progress charts. If a signal cannot be reliably observed, say so plainly and explain why.
2. **Strict Separation of Concerns:**
   - Computer Vision & Measurement layer (`src/video/`, `src/pose/`, `src/measurements/`, `src/analysis/`) computes verifiable body landmarks, timestamps, angles, and confidence/quality flags.
   - Coaching & Explanation layer (`src/coaching/`) may only interpret verified measurements and never invent unobserved facts.
3. **Local-First & Youth-Safe Privacy:** Process videos in browser memory using self-hosted WASM and model weights. No external video transmission, no ad trackers, no analytics, and immediate object-URL/memory cleanup when replacing or removing footage.
4. **Incremental Validation:** Start exclusively with the **tennis serve** before adding other tennis strokes or other sports (basketball, soccer, golf, baseball, swimming, running, volleyball).
5. **Studio-Grade Restraint:** Dark sports-lab aesthetic (`#0B0D10` charcoal base, `#D4FF2A` electric lime primary accent, `#4CC9F0` secondary technical channel), zero generic AI clutter, video always dominant during review (~70% desktop width, top-primary on mobile).

---

## 3. Architectural & Technical Decisions (Milestone 1)

| Area | Decision | Rationale |
| --- | --- | --- |
| Frontend Stack | React 19 + TypeScript + Vite 8 + Custom CSS (`theme.css`) | Fast local build, strict typing, zero CSS bloat, total visual precision |
| Pose Estimation | Self-hosted `@mediapipe/tasks-vision` (`PoseLandmarker`, `pose_landmarker_full.task` Float16) | Runs locally via WASM + WebGL GPU (with automatic CPU fallback); zero runtime external network calls |
| Frame Timing | Real browser `video.currentTime` capture + VFR deduplication + time-domain Gaussian smoothing | Mobile phones (iPhone/Android) frequently record variable frame rates; constant-FPS assumptions introduce timing error |
| Overlay Rendering | High-DPI HTML5 `<canvas>` mapped via `computeContainedVideoRect` + `ResizeObserver` | Guarantees crisp pixel-accurate alignment across portrait, landscape, resized, rotated, and zoomed viewports |
| Asset Hygiene | Large `.wasm` and `.task` files excluded from Git and synced via `scripts/sync-assets.mjs` | Keeps repository fast, clean, and reproducible without Git bloat |
| Testing | Vitest + jsdom unit/edge-case tests + live browser QA | Proves timing changes with footage, invalid inputs fail honestly, and UI works on desktop & mobile |

---

## 4. Milestone Roadmap

- **Milestone 1 (Current — Awaiting Founder Approval):** Prove authentic in-browser pose tracking and timing detection on the tennis serve (tossing wrist peak vs. leg extension onset), with trim/setup, aligned visual overlays, manual correction, honest diagnostics, and zero-upload privacy.
- **Milestone 2 (Next — Pending Approval):** Validate and calibrate Milestone 1 algorithms against a real multi-athlete tennis serve validation dataset (varied timing, camera angles, skill levels, portrait/landscape, 30/60/120fps) and refine thresholds based on ground-truth frame labels.
- **Milestone 3:** Evidence-grounded coaching observations and targeted drill prescriptions (only triggered by validated measurements).
- **Milestone 4:** Synchronized side-by-side comparison (comparing attempts and sessions without fake 3D reconstructions).
- **Milestone 5:** Dedicated computer vision research for ball tracking & racket tracking (separate from human pose skeletons), followed by progress tracking, additional tennis strokes, and additional sports.

---

## 5. Collaboration & Branching Policy
- `main`: Founder-approved milestones only. Never merged without explicit founder approval.
- `review/m1-serve-timing`: Active review branch for Milestone 1 changes and independent ChatGPT review via `REVIEW.md`.
- No external hosting, public deployments, paid APIs, or external AI processing may be enabled without explicit founder sign-off.
