# Replay 360 — Technical Analysis Specification (Milestone 1.5)

This document details how Replay 360 decodes video frames, tracks landmarks, filters noise without bridging gaps, detects Milestone 1.5 tennis serve moments, separates manual overrides from automatic detections, and accounts for sampling resolution.

---

## 1. Local Processing Pipeline (Zero External Calls)

All steps run locally inside the browser tab using self-hosted fonts, self-hosted MediaPipe WASM, and a pinned SHA-256 verified pose model:

```text
Local Video File
  └─> src/video/videoLoader.ts          (Format/size/codec validation, Object URL lifecycle)
        └─> src/video/frameExtractor.ts (RVFC Media PTS primary; seek pixel-dedup fallback; local thumbnails)
              └─> src/pose/poseEngine.ts (MediaPipe PoseLandmarker Full v1, pooled warm WASM + forceFreshInstance reset)
                    └─> src/analysis/serveTimingDetector.ts (Gap-breaking filter, wrist morphology, independent per-leg knees)
                          ├─> src/visualization/overlayRenderer.ts (Face-safe, video-clamped, gap-breaking canvas overlays)
                          └─> src/coaching/evidenceInterpreter.ts  (Neutral athlete cards & provenance labels)
```

---

## 2. Video Frame Decoding & Timestamp Integrity (`src/video/frameExtractor.ts`)

### Why Milestone 1 Over-Reported Frame Counts
In Milestone 1, seeking at 40 Hz (`25 ms` steps) on a 1.2s 24 fps clip reported `48` analyzed samples because Chromium sets `video.currentTime` to the requested seek position even when consecutive seeks render the same underlying 24 fps picture.

### Milestone 1.5 Fix
1. **Primary Strategy — `requestVideoFrameCallback` (`rvfc_sequential`, `timestampPrecision: 'exact_media_time'`):**
   - Pauses immediately inside each `requestVideoFrameCallback` before running MediaPipe inference, then resumes playback so slow CPU WASM does not drop frames.
   - Records `metadata.mediaTime` (genuine presentation timestamp) and `metadata.presentedFrames` to skip duplicate presentations without inventing synthetic intermediate timestamps.
   - Tracks `requestedSampleCount`, `uniqueDecodedFrameCount`, and `duplicateFramesSkipped` separately.
2. **Fallback Strategy — Pixel-Deduplicated Seeking (`seek_dedup`, `timestampPrecision: 'approximate_seek'`):**
   - Used when `requestVideoFrameCallback` is unsupported, stalls, or yields incomplete coverage.
   - Before starting fallback, `pipeline.ts` executes `onReset()`, which clears `observations` **and** tears down and re-creates a fresh `PoseLandmarker` (`forceFreshInstance: true`) so temporal tracker state is never carried across extraction passes.
   - Seek timeouts (`3500 ms`) explicitly **reject** instead of silently resolving as valid frames.
   - Computes a 16×16 Rec.601 luma signature (`computeFrameLumaSignature`) and skips repeated pictures (`compareFrameSignatures < 0.35`) when stepping faster than native FPS.
   - Explicitly labels timestamps `approximate_seek` (`~1.00s (approx.)`) in the UI whenever seek fallback is used.
3. **Incomplete Decoding Guard:**
   - Flags `decodingIncomplete: true` if playback stalls, seek errors terminate early, or unique decoded frames cover `< 72%` of a trim window `> 0.5s`. Incomplete decoding prevents claiming a `complete` automatic analysis.
4. **Local Frame Thumbnails:**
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

> **Calibration Notice:** All numerical thresholds below are **uncalibrated prototype values** verified on controlled synthetic kinematics and edge cases. They have **not yet been calibrated on real filmed tennis serves** and must be validated/adjusted using independent real footage in Milestone 2.

### A. Tossing Wrist Peak (`detectTossingWristPeak`)
- Tracks the non-dominant wrist (`LEFT_WRIST` for right-handed, `RIGHT_WRIST` for left-handed) at `visibility >= 0.45`.
- **Complete Peak Morphology:** Requires an interior local maximum inside a contiguous valid segment with:
  - Prior upward rise `>= 6%` frame height across at least `0.06s` before the candidate (`MIN_WRIST_RISE_BEFORE_PEAK`, `MIN_PRE_PEAK_SPAN_SEC`), AND
  - Either subsequent descent `>= 2.2%` frame height (`MIN_WRIST_DESCENT_AFTER_PEAK`) OR a clearly supported deceleration plateau (`>= 0.08s`, `>= 3` samples within `1.5%` height, velocity `<= 0.08 / s`).
- **Explicit Rejections:**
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
  - Scores physiological alignment with the serve window (`[-0.65s, +1.15s]` relative to toss peak) to avoid selecting a post-serve **landing knee bend**.
- Combines left & right leg estimates **only** when both legs independently detect sustained opening within `0.18s`; otherwise uses the single leg with continuous consistent evidence (`legEvidenceSource: 'left' | 'right' | 'both' | 'none'`).

### C. Local Temporal Resolution & Manual Provenance
- **No Validated `±ms` Accuracy Guarantee:** Computes local frame spacing (`localSamplingGapMs`) immediately around each event and distinguishes sampling resolution from detection accuracy.
- **Too-Close-to-Tell Threshold:** When `|deltaMs| <= max(40 ms, 1.15 × localResolutionMs)` for automatic estimates, reports plainly: *"These moments are too close to tell which came first."*
- **Immutable Automatic Result (`applyUserEventOverride`):** Manual markers carry `origin: 'user_adjusted'` and `confidence: 'manual'` (never `'high'`), preserve automatic `status` and `qualityIssues` (e.g. `no_person_detected`), label timing provenance clearly (`estimated`, `manually_marked`, `mixed`, `unavailable`), and reset restores the exact original automatic analysis.
