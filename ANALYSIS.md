# Replay 360 — Technical Analysis Specification (Milestone 1)

This document explains exactly how Replay 360 extracts frames, runs pose estimation, filters noisy landmarks, detects Milestone 1 tennis serve timing events, quantifies uncertainty, and handles failure cases.

---

## 1. End-to-End Local Processing Pipeline

All stages run strictly inside the user's browser tab. No video bytes or extracted frames are transmitted over the network.

```text
Local Video File
  └─> src/video/videoLoader.ts       (File & codec validation, duration/aspect extraction, Object URL)
        └─> src/video/frameExtractor.ts   (Adaptive seeking over [trimStart, trimEnd], real timestamps, VFR dedup)
              └─> src/pose/poseEngine.ts       (Self-hosted MediaPipe PoseLandmarker Full, GPU -> CPU fallback)
                    └─> src/analysis/serveTimingDetector.ts (VFR Gaussian smoothing, 2D angles, event detection, gating)
                          ├─> src/visualization/overlayRenderer.ts (Context-aware high-DPI canvas annotations)
                          └─> src/coaching/evidenceInterpreter.ts  (Neutral, non-judgmental observation cards)
```

---

## 2. Frame Extraction & Non-Constant Frame Rate Handling

Implemented in `src/video/frameExtractor.ts`:
- Targets ~40 samples/sec for short trimmed serves (capped at 220 samples per analysis run, minimum step $1/60\text{ s}$) to balance temporal precision with mobile/desktop responsiveness.
- After every seek, reads the browser's **actual decoded `video.currentTime`** rather than assuming the requested time or a fixed 30/60 fps cadence.
- Deduplicates repeated frames where `actualTime <= lastActualTime + 0.0015s`.
- Draws each decoded frame to a temporary aspect-preserving offscreen `<canvas>` (capped at 720px width for fast inference; MediaPipe outputs normalized `[0, 1]` coordinates independent of pixel resolution).
- Yields cooperatively between frames so progress updates smoothly and `AbortController` cancellation stops decoding immediately.
- Computes real cadence telemetry (`minIntervalMs`, `medianIntervalMs`, `maxIntervalMs`, `effectiveSampleRateHz`, `isVariableCadence`, and `temporalUncertaintyMs ≈ ±medianIntervalMs`).

---

## 3. Pose Estimation Model

Implemented in `src/pose/poseEngine.ts`:
- **Library:** `@mediapipe/tasks-vision` (`PoseLandmarker`)
- **Weights:** `pose_landmarker_full.task` (Float16), served locally from `/models/pose_landmarker_full.task`
- **WASM Runtime:** Self-hosted from `/wasm/` (`vision_wasm_internal.*`, `vision_wasm_module_internal.*`)
- **Mode:** `runningMode: 'VIDEO'`, `numPoses: 1`, `minPoseDetectionConfidence: 0.45`, `minPosePresenceConfidence: 0.45`, `minTrackingConfidence: 0.45`
- **Delegate Strategy:** Attempts WebGL `GPU` first; falls back automatically to `CPU` WASM if GPU initialization fails in the browser environment. The actual delegate used is displayed in the Measurements tab.
- **Failure Policy:** If the model file is missing/unreachable or both delegates fail, `PoseModelLoadError` is raised and displayed explicitly. Replay 360 **never** substitutes synthetic landmarks or mock analysis.

---

## 4. Biomechanical Feature Extraction & VFR Smoothing

### Tossing Arm Selection (`src/pose/landmarks.ts`)
- Right-handed player -> tracks **left** shoulder (11), elbow (13), wrist (15).
- Left-handed player -> tracks **right** shoulder (12), elbow (14), wrist (16).

### Per-Frame Features (`src/analysis/serveTimingDetector.ts`)
- **Visibility Threshold:** Landmarks require `visibility >= 0.45` (`MIN_LANDMARK_VISIBILITY`) to be included; frames below threshold remain `null` rather than interpolated or invented.
- **Tossing Wrist Elevation:** $E_{\text{wrist}}(t) = 1 - y_{\text{wrist}}(t)$ (normalized frame height from bottom edge). Also checks `y < 0.035` to flag top-edge frame clipping.
- **Aspect-Corrected 2D Knee Interior Angle (`src/measurements/geometry.ts`):**
  Computes the interior angle at vertex `knee` between vectors `knee -> hip` and `knee -> ankle`, multiplying $\Delta x$ by `videoWidth / videoHeight` so portrait (9:16) and landscape (16:9) frames yield distortion-free 2D angles in $[0^\circ, 180^\circ]$.
  When both legs are reliably visible, computes a visibility-weighted composite knee angle; when one leg is occluded, uses the clearly visible leg.

### Time-Domain Filtering (`src/measurements/filtering.ts`)
- Applies a **time-domain Gaussian kernel** parameterized in seconds ($\sigma = 0.038\text{ s}$ for wrist, $\sigma = 0.042\text{ s}$ for knee angle; window radius $\pm 0.11\text{–}0.12\text{ s}$), weighted by landmark visibility.
- Preserves `null` gaps rather than fabricating missing frames.
- Computes numerical first derivatives ($dv/dt$) directly from actual irregular timestamp differences $\Delta t_i$.

---

## 5. Event Detection Criteria

### Event A: Tossing Wrist Peak (`tossWristPeak`)
1. Requires at least 4 valid smoothed wrist elevation samples.
2. Requires a minimum upward excursion of `>= 8%` of frame height across the trimmed clip; otherwise flags `minimal_wrist_rise` and leaves the event undetected.
3. Finds the global maximum of the smoothed wrist elevation series, then refines within $\pm 1$ frame using raw elevation to avoid smoothing lag.
4. Assigns confidence (`high`, `medium`, `low`) based on wrist visibility, clip boundary proximity, sample count, and top-edge clipping.

### Event B: Leg Extension Onset (`legExtensionOnset`)
1. Requires at least 5 valid smoothed knee-angle frames.
2. Searches for the primary knee-flexion trough (within $[-0.9\text{ s}, +1.6\text{ s}]$ of the detected toss wrist peak when available) scored by flexion depth plus subsequent knee extension within the next $1.0\text{ s}$.
3. Requires at least `10°` of visible post-trough knee extension; otherwise flags `minimal_knee_flexion` instead of fabricating an onset.
4. Locates the first post-trough frame where the smoothed knee angle rises at least `2.5°` above the trough AND knee opening angular velocity reaches `>= 22°/s` (walking back 1 frame to the inflection edge if opening was already underway).

### Timing Relationship
- $\Delta t = \text{round}((t_{\text{legExtensionOnset}} - t_{\text{tossWristPeak}}) \times 1000)\text{ ms}$
- Uncertainty bound: $\pm \max(25, \text{medianIntervalMs})\text{ ms}$.
- Categorized neutrally as `leg_after_toss_peak`, `leg_before_toss_peak`, `approximately_simultaneous`, or `unavailable`.
- **Manual Correction:** Athletes can set either timestamp to any video frame in the `Adjust & Verify` tab, immediately recalculating $\Delta t$ and tagging the event `User-adjusted`.

---

## 6. Known Limitations & Explicit Non-Claims
1. **Wrist Peak ≠ Ball Apex:** The tennis ball leaves the tossing hand prior to or near wrist deceleration and rises substantially higher than the wrist. Milestone 1 measures the *tossing wrist* only.
2. **2D Projection Sensitivity:** Rear-court, overhead, or steep diagonal camera angles foreshorten knee flexion and distort 2D knee angles compared to an open side profile.
3. **Occlusion & Fast Blur:** Net posts, fence slats, dark clothing against dark backgrounds, or 30fps shutter blur can reduce landmark visibility.
4. **No Outcome Causality:** A positive or negative $\Delta t$ is reported purely as an observed sequence—never claimed to be inherently wrong or the cause of a missed serve.
5. **Unvalidated on Real Tennis Serves Yet:** Automated thresholds have been verified against controlled synthetic biomechanical test trajectories and real browser WASM execution on a no-person video, and await calibration on real filmed serves in Milestone 2.
