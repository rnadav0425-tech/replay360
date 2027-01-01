# Replay 360 — Technical Analysis Specification (Milestone 1.7)

This document details how Replay 360 decodes video frames independently of device speed, tracks landmarks, filters noise without bridging gaps, detects tennis serve moments, separates manual overrides from automatic detections, and accounts for sampling resolution.

---

## 1. Local Processing Pipeline (Zero External Calls)

All steps run locally inside the browser tab using self-hosted fonts, self-hosted MediaPipe WASM, and a pinned SHA-256 verified pose model:

```text
Local Video File
  └─> src/video/videoLoader.ts          (Format/size/codec validation, Object URL lifecycle)
        └─> src/video/frameExtractor.ts (Paused deterministic seek + Media PTS primary; decoupled rVFC fallback; coverage audit)
              └─> src/pose/poseEngine.ts (MediaPipe PoseLandmarker Full v1, pooled warm WASM + forceFreshInstance reset)
                    └─> src/analysis/serveTimingDetector.ts (Gap-breaking filter, device-skipped attribution, wrist morphology, independent per-leg knees)
                          ├─> src/visualization/overlayRenderer.ts (Stale-frame guard, face-safe, video-clamped, gap-breaking canvas overlays)
                          └─> src/coaching/evidenceInterpreter.ts  (Neutral athlete cards, device-skipped recovery & provenance labels)
```

---

## 2. Video Frame Decoding & Timestamp Integrity (`src/video/frameExtractor.ts`)

### Why Real-Time `rVFC` Dropped Frames on Slow Devices (M1.6 Root Cause)
In Milestone 1.6, running synchronous MediaPipe WASM inference inside `requestVideoFrameCallback` during `1×` playback caused slow CPU-bound browsers to advance media time across 360–480 ms stretches while inference blocked the main thread. Because the old coverage check only verified whether the final timestamp reached `>= 72%` of clip duration, large interior holes were treated as complete decoding.

### Milestone 1.7 Architecture
1. **Primary Strategy — Paused Deterministic Stepping with Exact Media PTS (`paused_seek_pts`, `timestampPrecision: 'exact_media_time'`):**
   - Keeps a hidden DOM-attached `<video>` **100% paused** during pose inference so CPU throttling or slower devices never skip frames.
   - Steps deterministically at `<= 1/62s` (`~16.1 ms`) across `[trimStart, trimEnd]`, reading exact presentation timestamps (`metadata.mediaTime`) via `requestVideoFrameCallback` on each paused seek (`seekPausedWithExactPTS`).
   - Deduplicates strictly by exact `mediaTime` when available (preventing duplicate inflation while preserving 100% of frames on 24, 25, 30, 60 fps, and VFR clips), falling back to 16×16 Rec.601 luma-signature dedup (`approximate_seek`) on browsers without paused-seek `rVFC`.
   - Seek timeouts (`3500 ms`) explicitly **reject** instead of silently resolving as valid frames.
2. **Interior-Gap Coverage Audit (`evaluateExtractionCoverage`):**
   - Rejects a decoding attempt as incomplete (`hasLargeDecodingGaps` / `decodingIncomplete`) whenever consecutive decoded frames have interior gaps `> 160 ms`, effective density drops below `10 fps`, or decoded span covers `< 72%` of trim duration — even if the last frame reached the end of the clip.
3. **Automatic Fallback — Decoupled Two-Phase `rVFC` (`decoupled_rvfc`) + Atomic Attempt Isolation:**
   - When the primary pass fails coverage checks, `orchestrateFrameExtraction` automatically invokes `onReset()` (clearing observations and creating a fresh `PoseLandmarker` instance) and retries with a decoupled `0.5×` capture-only pass (zero pose inference during playback) followed by a paused pose pass.
   - `pipeline.ts` snapshots the best prior attempt via `onRestorePreviousAttempt`, ensuring a failed or lower-coverage fallback can never mismatch frame counts from one attempt with tracking data from another.
4. **Device-Skipped Attribution & Stale Highlight Guard:**
   - When large decoding gaps (`> 160 ms`) or sparse decoding prevent event verification, `serveTimingDetector.ts` emits `unavailableCode: 'device_skipped_frames'` so the UI tells the athlete *"This device skipped part of the video"* (offering **Analyze again**) instead of blaming camera angle or wrist visibility.
   - During playback, `selectSynchronizedFrame` (`src/visualization/overlayRenderer.ts`) hides any body highlight whenever the nearest analyzed frame is `> min(90 ms, max(55 ms, 1.5 × medianIntervalMs))` from the currently displayed video frame.
5. **Local Frame Thumbnails:**
   - Captures lightweight JPEG thumbnails (`captureLocalFrameThumbnail`, max 280px width) in browser memory at each detected or manually marked moment so the athlete can visually verify the exact frame.

---

## 3. Pose Estimation Model & Integrity (`src/pose/poseEngine.ts`, `scripts/sync-assets.mjs`)

- **Model:** MediaPipe `pose_landmarker_full.task` (version `1`, Float16)
- **Pinned URL:** `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task`
- **Verified SHA-256:** `4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad`
- **Asset Guarantee:** `npm run setup:assets` (also wired to `prebuild`) copies MediaPipe WASM files from `node_modules/@mediapipe/tasks-vision/wasm` and verifies the model's exact SHA-256 hash so production `dist/` bundles always contain verified assets.
- **Delegate & Pooling:** Uses hardware WebGL2 `GPU` when available (with `CPU` fallback) and routes software WebGL rasterizers (`SwiftShader`, `llvmpipe`, etc.) directly to `CPU` WASM. Pools the initialized WASM instance across sequential clips in the same tab (advancing a monotonic +10s video-clock offset between clips) while supporting `forceFreshInstance` reset on fallback.

---

## 4. Gap-Breaking Filtering (`src/measurements/filtering.ts`)

1. **Contiguous Segment Partitioning (`findContiguousSegments`):** Splits every landmark series wherever consecutive valid samples are separated by `> 0.14s` (`DEFAULT_MAX_CONTINUOUS_GAP_SEC`).
2. **Isolated Spike Suppression (`medianPreFilterSeries`):** Applies a 3-point local median strictly inside contiguous valid segments to suppress 1-frame landmark glitches without blurring multi-frame kinematics or bridging gaps.
3. **Gap-Breaking Gaussian Smoothing (`smoothTimeSeriesGaussian`):** Visibility-weighted Gaussian kernel parameterized in seconds ($\sigma = 0.036\text{ s}$ wrist, $\sigma = 0.040\text{ s}$ knees; window radius $\pm 0.11\text{–}0.12\text{ s}$) that strictly terminates at segment boundaries so samples on opposite sides of an occlusion never blend.
4. **Irregular-Timestamp Differentiation (`computeTimeDerivative`):** Computes $dv/dt$ strictly within contiguous segments using true $\Delta t_i$.

---

## 5. Event Detection & Prototype Thresholds (`src/analysis/serveTimingDetector.ts`)

> **Calibration Notice:** Numerical thresholds below have been demonstrated on two cleared side-view serves (`Dardo 86 7` and `Zarina Diyas` Wimbledon 2017) plus controlled synthetic edge cases, but are **not yet calibrated across diverse players, angles, clothing, lighting, or high-speed phone footage**.

### A. Tossing Wrist Peak (`detectTossingWristPeak`)
- Tracks the non-dominant wrist (`LEFT_WRIST` for right-handed, `RIGHT_WRIST` for left-handed) at `visibility >= 0.45`.
- **Complete Peak Morphology:** Requires an interior local maximum inside a contiguous valid segment with:
  - Prior upward rise `>= 6%` frame height across at least `0.06s` before the candidate (`MIN_WRIST_RISE_BEFORE_PEAK`, `MIN_PRE_PEAK_SPAN_SEC`), AND
  - Either subsequent descent `>= 2.2%` frame height (`MIN_WRIST_DESCENT_AFTER_PEAK`) OR a clearly supported deceleration plateau (`>= 0.08s`, `>= 3` samples within `1.5%` height, velocity `<= 0.08 / s`).
- **Explicit Rejections:**
  - **Device-skipped decoding guard (`device_skipped_frames`):** When a missing stretch around the peak is caused by consecutive-frame decoding gaps (`> 160 ms`) rather than visible frames with low wrist visibility, reports device frame-skipping instead of wrist invisibility.
  - **Occlusion gap guard (`peak_occluded_in_gap`):** Rejects claiming an edge point as the peak when the highest visible region borders a `>= 0.14s` visibility gap with rising-in / falling-out motion.
  - **Monotonic edge guards:** Rejects continuously downward clips (`wrist_continuously_descending`, frame 0) and continuously upward clips (`wrist_still_rising_at_end`, final frame).
  - **Ambiguity guard (`ambiguous_multiple_peaks`):** When two or more distinct plausible peaks (`>= 0.35s` apart, secondary prominence `>= 55%` of primary) appear in the clip, refuses to silently pick one and prompts the user to narrow the clip.
  - **Top-edge clipping (`frame_edge_clipping`):** Warns when wrist `y < 0.035`.
- **Explicit Non-Claims:** Measures the visible tossing wrist only—never ball release, ball apex, or racket contact.

### B. Independent Per-Leg Knee Extension (`detectLegExtensionIndependent`)
- Tracks **left** (`LEFT_HIP–LEFT_KNEE–LEFT_ANKLE`) and **right** (`RIGHT_HIP–RIGHT_KNEE–RIGHT_ANKLE`) aspect-corrected 2D knee angles as completely separate time series.
- Switching which leg is visible can **never** create a jump or false knee opening.
- For each leg independently inside each contiguous valid segment:
  - Finds local knee-flexion troughs and advances past flat **trophy-position pauses** (staying within `+3.0°` of minimum angle).
  - Requires **sustained opening** (`>= 10°` net range, angular velocity `>= 22°/s`, persisting across `>= 3` consecutive samples and `>= 75 ms` on that same leg) to reject single-frame noise.
  - Prioritizes candidates inside the physiological serve window (`[-0.65s, +1.15s]` relative to toss peak) and caps `extensionRange` score contribution at `65°` so an extreme post-serve landing knee tuck cannot outscore a moderate serve drive.
- Combines left & right leg estimates **only** when both legs independently detect sustained opening within `0.18s`; otherwise uses the single leg with continuous consistent evidence (`legEvidenceSource: 'left' | 'right' | 'both' | 'none'`).

### C. Local Temporal Resolution & Manual Provenance
- **No Validated `±ms` Accuracy Guarantee:** Computes local frame spacing (`localSamplingGapMs`) immediately around each event and distinguishes sampling resolution from detection accuracy.
- **Too-Close-to-Tell Threshold:** When `|deltaMs| <= max(40 ms, 1.15 × localResolutionMs)` for automatic estimates, reports plainly: *"These moments are too close to tell which came first."*
- **Immutable Automatic Result (`applyUserEventOverride`):** Manual markers carry `origin: 'user_adjusted'` and `confidence: 'manual'` (never `'high'`), preserve automatic `status` and `qualityIssues` (e.g. `no_person_detected`), label timing provenance clearly (`estimated`, `manually_marked`, `mixed`, `unavailable`), and reset restores the exact original automatic analysis.

