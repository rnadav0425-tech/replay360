# Replay 360 — Project Brief & Product Decisions

## 1. Product Vision
Replay 360 is a privacy-first athletic video analysis and coaching platform designed to give athletes honest, visually verifiable technical insights directly from their own video recordings.

Every observation shown to an athlete must be traceable to real video frames and clearly distinguish **estimated**, **manually marked**, and **couldn't verify** outcomes—never hiding uncertainty behind generic advice, fabricated scores, or smooth lines drawn across missing tracking data.

---

## 2. Core Non-Negotiable Principles
1. **Authenticity & Restraint:** Never fabricate measurements, faults, drills, scores, or accuracy guarantees. When the footage is occluded, truncated, ambiguous, or lacks a visible player, admit it plainly and offer a clear recovery step.
2. **Strict Layer Separation:**
   - Measurement layer (`src/video/`, `src/pose/`, `src/measurements/`, `src/analysis/`) computes timestamps, landmarks, gap-broken curves, and honest quality flags.
   - Interpretation layer (`src/coaching/`) formats plain-language athlete summaries without inventing unobserved causes or coaching prescriptions.
3. **Zero-Upload On-Device Privacy:** Video decoding, pose inference, thumbnail capture, and blind validation run entirely in browser memory. Fonts, MediaPipe WASM, and the SHA-256 verified pose model are all self-hosted.
4. **Public Repository Hygiene:** The repository `rnadav0425-tech/replay360` is currently **PUBLIC**. Personal footage and private test data must remain outside the repository; exports use an explicit allowlist (`scripts/export-sanitized-bundle.mjs`).
5. **Athlete-First Visual Restraint:** Dark charcoal studio surfaces (`#0B0D10` base, `#D4FF2A` electric lime primary accent, `#4CC9F0` knee-angle channel), zero internal dev chrome on player-facing screens, and the athlete's video always dominant during review.

---

## 3. Architectural & Technical Decisions (Milestone 1.5)

| Area | Decision | Rationale |
| --- | --- | --- |
| Pose Model & Integrity | Pinned `pose_landmarker_full.task` (v1, Float16) verified against SHA-256 `4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad` via `prebuild` / `npm run setup:assets` | Reproducible clean checkouts and verified production `dist/` bundles |
| Fonts | Self-hosted `@fontsource` Latin `.woff2` subsets (`Inter`, `Space Grotesk`, `JetBrains Mono`) | Zero third-party Google Fonts requests at page load or analysis time |
| Frame Decoding & Timestamps | Primary `requestVideoFrameCallback` (`metadata.mediaTime` PTS) with pixel-deduplicated seek fallback (`approximate_seek`), strict seek timeout rejection, and full `PoseLandmarker` reset on fallback | Prevents duplicate seeks from inflating frame counts or faking higher temporal precision |
| Signal Processing | 3-point local median spike suppression + gap-breaking time-domain Gaussian filter (`maxGapSec = 0.14s`) | Prevents single-frame tracking glitches and never smooths across occlusion gaps |
| Knee Tracking | Independent left and right knee time series; combined only when both legs independently agree on sustained opening | Eliminates false leg-extension triggers caused by visibility switching between bent and straight legs |
| Provenance & Blind Validation | Immutable automatic status + explicit `Estimated` / `Manually marked` / `Mixed` provenance + built-in blind marking before reveal | Prevents manual markers from disguising failed auto-detection and enables unbiased founder validation on real serves |

---

## 4. Incremental Roadmap
- **Milestone 1.5 (Current — Pending Founder Approval):** Fix detector false positives from independent review, fix duplicate-seek timestamp inflation, refine athlete-first UI, self-host fonts + pin model SHA-256, and establish a local blind-validation workflow for real serves.
- **Milestone 2 (Next — Pending Real Serve Validation):** Run blind validation across real player serves (varied timing, camera angles, portrait/landscape, phone 30/60fps, and difficult/occluded clips) and calibrate detection thresholds on an independent calibration split.
- **Milestone 3+ (Deferred):** Evidence-grounded coaching cues & drills, synchronized side-by-side comparison, dedicated ball/racket computer vision models, progress history, additional tennis strokes, and additional sports.

---

## 5. Branching Policy
- `main`: Founder-approved milestones only. Never merged without explicit founder approval.
- `review/m1-serve-timing`: Active review branch feeding Pull Request #1.
