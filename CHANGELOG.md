# Changelog

All notable changes to Replay 360 will be documented in this file.

## [0.3.0-m1.6] — Milestone 1.6: "Show Me a Real Serve" (Pending Founder Approval)

### Added
- **"Try a real serve" with Playable Preview (`src/components/StartScreen.tsx`, `src/App.tsx`, `public/samples/`):** Kept **Choose video** primary and **Record** secondary, and added a clearly visible **Try a real serve** CTA beside a playable `<video>` preview of a cleared consenting-adult side-view serve (`public/samples/sample-serve-side-view.mp4`, CC BY-SA 3.0 `Dardo 86 7` via Wikimedia Commons, documented in `public/samples/ATTRIBUTION.md`). Clicking **Try a real serve** runs the clip through the exact same on-device `loadLocalVideoMetadata` + MediaPipe `runServeAnalysisPipeline` path (zero hardcoded timestamps).
- **Video-First Review Playback & Clickable Findings (`src/components/VideoStage.tsx`, `src/components/ReviewScreen.tsx`, `src/coaching/evidenceInterpreter.ts`):** Starts with one uninterrupted normal-speed (`1x`) replay with a prominent **Play serve** button if browser autoplay is blocked; tapping **Tossing hand at its highest** or **Knees begin to straighten** replays the surrounding movement (`±0.35s`) in slow motion (`0.25x`) with a toggleable body-part highlight and **Pause on frame** control; partial/unclear results explain plainly which moment was verified and why the other wasn't without inventing a timing difference.
- **Initial Real-Serve & Multi-FPS Browser Evidence:** Tested 2 clear real serves (`+0 ms` / `-40 ms` vs. blind visual marks), 2 difficult real clips (net-obscured legs revealing an honest MediaPipe visibility false-confidence limitation; cropped legs producing a clean honest partial result), plus 30 fps (`29/30`), VFR (`21/21`), and 60 fps (`24/48`, documenting current RVFC frame skipping). Added continuous cleared journey recording (`docs/recordings/m16-real-serve-journey.mp4`).
- **7 New Regression & Workflow Tests (`48 / 48` passing):** Covered blind no-player Reveal, blind keyboard lockout, filename-redacted copied reports, atomic decoding retry isolation, StartScreen sample CTA, autoplay-blocked Play overlay, and slow-motion finding replay.

### Fixed
- **Blind No-Player Reveal (`src/components/ReviewScreen.tsx`):** Rendered `#blind-comparison-card` and **Copy report** even when automatic analysis finds no player.
- **Blind Keyboard Lockout (`src/components/VideoStage.tsx`):** Disabled `L` and `H` shortcuts and pinned `loopBounds` to `analysis.trimWindow` while blind mode is locked so keyboard shortcuts cannot reveal automatic timing before marking.
- **Filename Redaction (`src/coaching/evidenceInterpreter.ts`):** Omitted original video filenames from copied validation reports by default (`Local serve clip` / `Cleared sample clip`).
- **Atomic Retry Attempt Isolation (`src/video/frameExtractor.ts`, `src/analysis/pipeline.ts`):** Added `orchestrateFrameExtraction` and `onRestorePreviousAttempt` snapshotting so a failed or lower-count seek retry can never pair Attempt 1 frame counts with Attempt 2 tracking data.
- **Sidebar Scroll Containment (`src/styles/theme.css`):** Added `.inspector-scroll > * { flex-shrink: 0; }` and a dedicated `.review-footer-actions` container so lower drawers remain clickable on shorter desktop screens.

---

## [0.2.0-m1.5] — Milestone 1.5: Reliability, Timestamp Integrity & Athlete UX (Pending Founder Approval)

### Fixed (Independent Review Regressions & Timestamp Bug)
- **Occluded / Monotonic Wrist False Positives:** Rebuilt `src/measurements/filtering.ts` with 3-point median spike suppression and gap-breaking Gaussian smoothing (`maxGapSec = 0.14s`) and rebuilt `detectTossingWristPeak` to require prior upward rise plus post-peak descent or supported plateau within the same contiguous segment—rejecting occluded-gap edges, continuously downward clips, continuously upward clips, and flagging ambiguous multi-peak clips (`ambiguous_multiple_peaks`).
- **Leg Visibility-Switch False Extension:** Rebuilt knee tracking to analyze Left and Right knee interior angles completely independently (`detectSingleLegExtension`), requiring sustained opening (`>= 3` samples, `>= 75 ms`, `>= 10°`) on the same leg, handling trophy-position pauses and landing knee bends, and combining legs only when both agree within `0.18s`.
- **Manual Override Provenance:** Fixed `applyUserEventOverride` so manual markers never upgrade automatic `status` (e.g. `insufficient_data` on no-person clips), preserve all automatic warnings, mark manual points as `confidence: 'manual'` (`Manually marked` / `Mixed`), and restore exact original automatic state on reset.
- **Duplicate-Seek Timestamp Inflation:** Rewrote `src/video/frameExtractor.ts` to prefer `requestVideoFrameCallback` (`metadata.mediaTime` PTS) with pixel-deduplicated seek fallback (`approximate_seek`), strict seek timeout rejection, full `PoseLandmarker` reset on fallback, and incomplete-decoding reporting. Verified on a 24-source-frame 24fps clip (`Unique frames: 24`, `42 ms med (41–42)`, `Media PTS` vs. M1's inflated 48 samples @ 39.9 Hz).
- **Uncertainty Honesty:** Removed unvalidated `±ms` accuracy guarantees; uses local frame spacing and reports *"These moments are too close to tell which came first."* when separation falls within local temporal resolution.
- **Session Isolation & Race Safety:** Added monotonic run guards in `src/App.tsx`, immediate stale-result invalidation when changing racket hand or trim window, clean cancellation when switching screens during processing, and pooled warm `PoseLandmarker` reuse across clips.

### Changed (Athlete-First UI, Privacy & Build Hygiene)
- **Start Screen:** Replaced engineering copy with *"Review your serve"* / *"See when your tossing hand peaks and your legs begin to straighten."*, prominent `Choose video` + `Record` actions, collapsible `How to film` with a clearer proportional anatomical court illustration, and removed all internal dev labels (`Milestone 1`, `Planned` cards).
- **Setup Screen:** Removed unused movement selector and optional note textarea; replaced disconnected trim sliders with a single unified draggable trim timeline with keyboard/touch handle controls, `Replay selected serve`, and a `Mark moments first (blind test)` toggle.
- **Review Screen:** Prioritizes one natural main finding, `Replay both in slow motion`, two moment cards (`Tossing hand at its highest`, `Knees begin to straighten`) with real locally extracted frame thumbnails and `Show me` jump controls, clean single-card no-person recovery UI, collapsible `Adjust markers` and `Details & graphs` drawers, face-avoiding video-clamped overlays, and gap-broken SVG telemetry curves.
- **Blind Validation Workflow:** Built local blind marking before revealing automatic estimates with signed millisecond diff table, footage classification, and copyable text-only Markdown report.
- **Self-Hosted Fonts, Pinned Model Checksum & Public Repo Hygiene:** Replaced Google Fonts with self-hosted `@fontsource` Latin `.woff2` files, pinned `pose_landmarker_full.task` (v1) with SHA-256 checksum verification wired into `prebuild`, updated docs to reflect **PUBLIC** repository visibility, and replaced blacklist export exclusions with an explicit allowlist in `scripts/export-sanitized-bundle.mjs`.

### Added
- 19 new automated tests (`41 / 41` total passing across 7 test suites): 5 permanent independent-review regressions, 7 unseen biomechanical stress tests, gap-breaking filter test, frame signature dedup tests, and 4 React UI integration tests.

---

## [0.1.0-m1] — Milestone 1: Initial Serve Timing Analysis Lab
- Initial local-first MediaPipe Pose Landmarker prototype, dark sports-lab UI, 22 baseline Vitest tests, and GitHub PR #1 setup.
