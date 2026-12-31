# Replay 360 — Independent Review Guide (`REVIEW.md`)

> **For Independent Reviewer (ChatGPT):** Start here. This file summarizes the exact scope, branch, source files, verified test evidence, honest gaps, and critical technical questions for the current milestone.

---

## 1. Milestone & Branch Metadata

- **Current Milestone:** `Milestone 1 — Tennis Serve Timing Lab (Tossing Wrist Peak vs. Leg Extension Onset)`
- **Target Base Branch:** `main` (approved milestones only; do not merge without founder approval)
- **Active Review Branch:** `review/m1-serve-timing`
- **Repository Visibility Policy:** Private repository (`replay360` or `replay360-app`). Never commit athlete videos, private extracted frames, API keys, or tokens.
- **Online Preview Status:** Not deployed yet (awaiting founder approval on hosting provider and access controls).

---

## 2. Architecture & Relevant Source Files

| Module | File(s) | Responsibility |
| --- | --- | --- |
| Domain Types | `src/types/analysis.ts` | Strongly-typed models for video metadata, pose samples, VFR cadence, events, quality issues, overlays |
| Video Loader | `src/video/videoLoader.ts` | File format/size validation, local `<video>` metadata & aspect extraction, object URL lifecycle |
| Frame Extractor | `src/video/frameExtractor.ts` | Real decoded frame stepping with actual browser timestamps, VFR deduplication, cooperative yielding, `AbortSignal`, plus automatic sequential `requestVideoFrameCallback` fallback for non-seekable MP4s |
| Pose Engine | `src/pose/poseEngine.ts`, `src/pose/landmarks.ts` | Self-hosted `@mediapipe/tasks-vision` `PoseLandmarker` (`pose_landmarker_full.task`), single `GET` fetch into `modelAssetBuffer` with in-memory cache, software-WebGL detection (avoids headless GPU decoder crashes), explicit `PoseModelLoadError` with zero fake fallback |
| Measurements | `src/measurements/filtering.ts`, `src/measurements/geometry.ts` | Time-domain visibility-weighted Gaussian smoother (VFR-safe), irregular-timestamp finite differences, aspect-corrected 2D joint angles, exact `object-fit: contain` viewport coordinate mapping |
| Serve Timing Detector | `src/analysis/serveTimingDetector.ts`, `src/analysis/pipeline.ts` | Tossing wrist peak detection, knee-flexion trough + leg-extension onset detection, temporal uncertainty quantification, honest gating (`no_person_detected`, `lower_body_unreliable`, `tossing_wrist_unreliable`, `minimal_knee_flexion`, `frame_edge_clipping`), manual override recalculation |
| Evidence Interpreter | `src/coaching/evidenceInterpreter.ts` | Separates CV measurements from neutral human-readable cards; strictly prevents fabricating faults or coaching prescriptions |
| Overlay Renderer | `src/visualization/overlayRenderer.ts` | High-DPI `<canvas>` renderer aligned to `computeContainedVideoRect`, context-aware minimal annotations (tossing arm, wrist path, knee angle arcs, reference lines, optional full-pose debug), instant `Hide All` |
| UI Screens | `src/App.tsx`, `src/components/StartScreen.tsx`, `SetupScreen.tsx`, `ReviewScreen.tsx`, `VideoStage.tsx`, `TelemetryPlot.tsx`, `FilmingGuide.tsx`, `MethodPrivacyScreen.tsx`, `TopNav.tsx`, `BrandLogo.tsx` | Multi-screen dark sports-lab experience (desktop 70/30 split + mobile responsive stack) |
| Privacy & Hygiene | `src/privacy/privacyGuard.ts`, `scripts/sync-assets.mjs`, `scripts/export-sanitized-bundle.mjs` | Zero-upload guarantees, object-URL revocation, local WASM/model asset sync, sanitized archive fallback |

---

## 3. Honest Capability Status

### Implemented & Verified
- Local video validation & explicit rejection of unsupported, empty, oversized, or undecodable files
- Portrait/landscape aspect-preserving preview & single-serve start/end trimming
- Dominant racket hand selection (`Right-Handed` -> tracks left wrist; `Left-Handed` -> tracks right wrist)
- Self-hosted MediaPipe Pose Landmarker WASM + `pose_landmarker_full.task` loading locally with zero external video uploads
- Live progress bar, cooperative yielding, `AbortController` cancellation, and session memory/URL cleanup on video replacement
- Review Lab centerpiece UI: slow motion (`0.1x`, `0.25x`, `0.5x`, `1x`), analyzed-frame stepping, timeline event markers, loop window, zoom/pan, fullscreen, keyboard shortcuts, individual overlay toggles + `Hide All` (`H`), clickable SVG telemetry plots, and manual timestamp override + reset
- Honest failure/gating paths: no-person video, missing lower body, missing wrist, minimal knee flexion, top-edge clipping, unsupported file, and pose model load failure (`?simulateModelError=1`)

### Implemented — Experimental (Awaiting Real Serve Footage Validation)
- **Tossing wrist peak & leg extension onset thresholds** (`src/analysis/serveTimingDetector.ts`):
  - Verified mathematically on controlled synthetic biomechanical trajectories (both `leg_after_toss_peak` and `leg_before_toss_peak`, left/right hand, VFR timestamps, occlusions).
  - **NOT YET validated on real filmed tennis serves** because no real serve videos were available in the workspace during Milestone 1. Real-world threshold calibration (e.g., `MIN_KNEE_FLEXION_EXTENSION_DEG = 10`, `KNEE_EXTENSION_VELOCITY_THRESHOLD = 22 deg/s`, `MIN_WRIST_RISE_EXCURSION = 0.08`) is required in Milestone 2 using real footage.

### Unfinished / Intentionally Not Built Yet
- Personalized coaching feedback, fault diagnosis, and drill prescriptions
- Technique scoring (explicitly withheld until a validated methodology exists)
- Tennis ball tracking and racket-head tracking (requires dedicated CV models beyond human pose landmarks)
- Synchronized side-by-side serve comparison
- Long-term athlete memory / progress history
- Other tennis strokes (forehand, backhand, volley) and other sports

---

## 4. Actual Test Results (Milestone 1)

### A. Automated Unit & Edge-Case Tests (`npm run test:run`)
- **Result:** `5 test files passed, 22 / 22 tests passed` (Vitest 5.1.2 + jsdom)
- `tests/filtering.test.ts` (3/3): VFR null-gap preservation, exact derivative on irregular timestamps, median calculation
- `tests/geometry.test.ts` (3/3): Aspect-corrected 90° and 180° joint angles on 16:9 frames; portrait-in-landscape pillarbox & landscape-in-portrait letterbox projection
- `tests/serveTimingDetector.test.ts` (10/10):
  - Leg extension AFTER toss wrist peak -> `leg_after_toss_peak`, positive `deltaMs > 200`
  - Leg extension BEFORE toss wrist peak -> `leg_before_toss_peak`, negative `deltaMs < -200` (proves changing movement timing changes output)
  - Left-handed player -> tracks right tossing wrist
  - Variable frame rate (`18ms / 52ms / 28ms` intervals) -> flags `isVariableCadence: true`, detects both events cleanly
  - No person (`landmarks: []`) -> `insufficient_data`, `no_person_detected`, `deltaMs: null`
  - Missing lower body -> `partial`, `lower_body_unreliable`, refuses to fabricate leg extension
  - Missing tossing wrist -> `partial`, `tossing_wrist_unreliable`, refuses to fabricate toss peak
  - Minimal knee flexion (`4°` bend) -> flags `minimal_knee_flexion`, refuses to hallucinate onset
  - Top-edge wrist clipping (`y = 0.015`) -> flags `frame_edge_clipping`
  - Manual user override + reset -> updates `origin: 'user_adjusted'`, flips `deltaMs`, resets cleanly to auto
- `tests/videoLoader.test.ts` (4/4): Rejects `.txt` / `.jpg`, rejects 0-byte file, rejects >500 MB file, accepts valid MP4 & empty-MIME mobile `.MOV`
- `tests/poseEngine.test.ts` (2/2): Throws `PoseModelLoadError` on simulated failure and on HTTP 404 model fetch without fake fallback

### B. Build & Lint
- `npm run lint` (`oxlint src tests scripts`): **0 errors, 0 warnings**
- `npm run build` (`tsc -b && vite build`): **Clean build** (`dist/assets/index-*.js`, `490.10 kB` / `149.08 kB` gzip)

### C. Live Browser QA Verification (`http://localhost:5173`, Chromium)
All screenshots below are sanitized non-identifying synthetic/UI captures saved in `docs/screenshots/`:

1. **Desktop Start Screen (`1440×900`) — PASS:** Clean dark sports-lab layout, Replay 360 SVG logo, drag-and-drop upload, illustrated SVG filming guide, honest scope strip, 0 console errors. (`docs/screenshots/m1-desktop-start.png`)
2. **Unsupported File (`unsupported_sample.txt`) — PASS:** Rejected immediately with `#upload-error-alert` (`Unsupported file format`), stayed on Start screen, zero fake output.
3. **Multi-Frame Synthetic No-Person Video (`empty_court_small.webm`, 1.2s, 24fps VP8) — PASS:**
   - Real MediaPipe Pose Landmarker (`Full, Float16`, `CPU` WASM delegate) ran locally across **48 decoded frames** (`39.9 Hz` effective rate, `±25 ms` uncertainty, `Frame dt 25/25/25 ms`).
   - Reported **0% (0 of 48)** pose tracked, displayed `#insufficient-data-banner` ("No athlete reliably detected in this footage"), produced zero fake numbers or coaching advice, and `Next` frame-stepping advanced cleanly (`Frame 1/48 -> 2/48 -> 3/48`).
   - Manual override (`#btn-override-toss`) updated `Tossing Wrist Peak` immediately to `User-adjusted` and rendered the `T` timeline marker.
   - 0 console errors. (`docs/screenshots/m1-desktop-setup.png`, `docs/screenshots/m1-desktop-review-noperson.png`, `docs/screenshots/m1-desktop-measurements.png`)
4. **Pose Model Load Failure (`/?simulateModelError=1`) — PASS:** Displayed explicit `#analysis-error-alert` explaining model failure with zero fake fallback. (`docs/screenshots/m1-desktop-model-error.png`)
5. **Method & Privacy Screen — PASS:** Rendered local CV pipeline, privacy guarantees, and honest status matrix cleanly. (`docs/screenshots/m1-desktop-method.png`)
6. **Mobile Layout (`390×844`) — PASS (after bug fix):** Initial QA caught header nav horizontal overflow (`Method & Privacy` clipped at `x=422px`). Fixed in `src/styles/theme.css` using a clean 2-row responsive studio header; re-verified `375px` body width with zero horizontal overflow. (`docs/screenshots/m1-mobile-start.png`)

### D. Real Runtime Bugs Caught & Fixed During Live QA
1. **Mobile header overflow (`390×844`):** Fixed via 2-row responsive flex-wrap header below `760px`.
2. **Model preflight `HEAD` HTTP 403:** Replaced `HEAD` preflight with a single standard `GET` fetch into `modelAssetBuffer` + HTML-fallback size guard + in-memory cache across runs.
3. **Software-WebGL GPU crash & single-keyframe MP4 demuxer seek error:** Added `hasHardwareWebGL2()` software-renderer guard (routing SwiftShader/llvmpipe cleanly to CPU WASM) and added a sequential `requestVideoFrameCallback` playback fallback in `src/video/frameExtractor.ts` whenever random demuxer seeking fails.

---

## 5. Known Limitations & Gaps to Validate Next
1. **No real tennis serve footage tested yet** — automated thresholds and MediaPipe tracking stability under real serve motion blur, outdoor sun/shadows, and clothing occlusion have not yet been validated on real human serves.
2. **External font stylesheet in `index.html`:** Currently loads Google Fonts (`Space Grotesk`, `Inter`, `JetBrains Mono`) on initial page load (zero video data is ever sent, and system fallbacks exist, though self-hosting font files is an easy future hardening step for strict zero-third-party-origin environments).
3. **Single-keyframe MP4 seeking in headless Linux Chromium:** Verified that multi-keyframe WebM/MP4 clips decode cleanly across all frames; real iPhone/Android MP4s/MOVs should be tested across Safari iOS, Chrome Android, and desktop Chrome/Safari in Milestone 2.

---

## 6. How to Reproduce Locally
```bash
npm install
npm run setup:assets
npm run test:run
npm run lint
npm run build
npm run dev
```
1. Open `http://localhost:5173`.
2. Upload an unsupported `.txt` file -> confirm clear rejection on Start screen.
3. Open `http://localhost:5173/?simulateModelError=1`, upload any MP4/WebM, click **Analyze Serve Locally** -> confirm explicit error with no fake fallback.
4. Open `http://localhost:5173`, upload a real side-view tennis serve video (or empty-court video), trim around one serve, pick dominant hand, click **Analyze Serve Locally**, and inspect **Observations**, **Measurements**, and **Adjust & Verify**.

---

## 7. Specific Questions for Independent Reviewer (ChatGPT)
1. **Signal Processing & Biomechanics (`src/analysis/serveTimingDetector.ts`, `src/measurements/filtering.ts`):**
   - Are there edge cases in `detectTossingWristPeak` (e.g., player raising the tossing arm twice during a routine, or trophy pause vs. active lift) that could pick the wrong peak on real serve videos?
   - In `detectLegExtensionOnset`, is the combination of knee-angle opening velocity (`>= 22 deg/s`) and rise-from-trough (`>= 2.5 deg`) sufficiently robust against pinpoint-stance foot slides or slight camera sway, or should we fuse hip-midpoint upward velocity into the onset confirmation?
2. **Coordinate Alignment (`src/measurements/geometry.ts`, `src/visualization/overlayRenderer.ts`):**
   - Are there any edge cases with rotated portrait mobile videos (EXIF/track rotation metadata in iOS `.MOV` files) where `video.videoWidth/videoHeight` vs canvas `drawImage` orientation could diverge across Safari and Chrome?
3. **Frame Extraction (`src/video/frameExtractor.ts`):**
   - Does the seek-first + `requestVideoFrameCallback` fallback design have any subtle race conditions on Safari iOS or high-frame-rate (120fps / 240fps) slow-motion clips?
4. **Privacy & Honesty Audit:**
   - Do any UI strings, observation cards, or error paths overstate certainty, imply causality, or leak user video/note data externally?
