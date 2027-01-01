# Replay 360 — Independent Reviewer Guide (`REVIEW.md`)

> **Live Temporary HTTPS Preview (Sanitized `dist/` Only):** [`https://rnadav0425-tech.github.io/replay360/`](https://rnadav0425-tech.github.io/replay360/)
> - **Branch / PR:** `review/m1-serve-timing` · [Pull Request #1](https://github.com/rnadav0425-tech/replay360/pull/1) (unmerged — `main` remains at initial setup `92feb8f`)
> - **Build Identifier:** Visible inside **Privacy** (`#method-build-info`) — omitted from the public homepage.
> - **Zverev First-Serve Demo Status:** **BLOCKED** — no authorized, publicly distributable or unrestrictedly embeddable single-delivery Alexander Zverev first-serve clip exists in the repository or open media sources yet. The public homepage keeps the Zverev lesson disabled with a quiet status note while the full on-device athlete review, evidence strip, practice set, and interactive homepage illustration work right now on the live HTTPS preview.

---

## 1. Live Hosted HTTPS Preview Verification (Fresh Unauthenticated Chromium)

Verified directly against `https://rnadav0425-tech.github.io/replay360/` (orphan `gh-pages` branch containing **only** the 29 sanitized production build artifacts + `.nojekyll`; zero repo root, `src/`, `tests/`, dev calibration tool, test fixtures, personal videos, or unapproved pro media):

| Check | Status | Measured Result |
| :--- | :--- | :--- |
| **HTTP 200 on hosted subpath + direct reload** | **PASS** | Initial `GET /replay360/` → `200`; direct reload → `200` |
| **Subdirectory Vite `BASE_URL` assets** | **PASS** | `index-*.js`, CSS, WOFF2 fonts, `favicon.svg`, `models/pose_landmarker_full.task` (`200`, `application/octet-stream`, `8,356,727` bytes — NOT HTML fallback), `wasm/vision_wasm_internal.wasm` (`200`, `application/wasm`, `3,884,909` bytes) |
| **Code splitting & deferred MediaPipe load** | **PASS** | Homepage initial JS reduced from `687.34 kB` (`200.95 kB` gz) → **`430.20 kB` (`127.72 kB` gz)** with zero Vite chunk warnings; `poseEngine` (`169.88 kB`), `CompareScreen`, `ConsistencyScreen`, `WatchZverevScreen`, `MarkServeDevTool`, `LocalReferenceViewer`, and `MethodPrivacyScreen` stay unloaded until needed |
| **Owner calibration route blocked publicly** | **PASS** | `/?markServe=1` renders the standard homepage (`#mark-serve-tool` absent) |
| **Privacy network audit on personal uploads** | **PASS (with 1 transparent SDK note)** | **Zero** outgoing requests containing personal video bytes, filenames, extracted frames, pose landmarks, or analysis results. Note: `@mediapipe/tasks-vision` WASM internally sends a `136–139` byte protobuf initialization ping to `https://odml.pa.googleapis.com/v1/log` when initializing `PoseLandmarker` (no user media, filename, or pose data). |
| **Startup & analysis performance (headless Linux Chromium CPU)** | **MEASURED** | Homepage load: `836 ms` wall (`162 ms` `domContentLoaded`); first serve analysis (25 fps, 63 frames, including 8.35 MB model fetch + WASM init): `9.03 s` (`9.18 s` total to first useful review frame); subsequent serves: `5.88–8.83 s` |
| **Responsive layout (`320 / 375 / 390 / 430 / 1280 px`)** | **PASS (Simulated)** | `0 px` horizontal overflow across Start, Review, and Consistency screens (`scrollWidth === clientWidth`); fixed narrow-screen (`<= 520 px`) timestamp HUD overlap by moving `.stage-hud-readout` to bottom-left |
| **Physical phone test (iOS Safari / Android Chrome)** | **NOT TESTED** | Headless desktop Chromium simulated widths are **not** a physical phone test. See Section 7 for the 60-second physical-phone checklist. |

---

## 2. Four Invalid-Lesson Validator Regression Tests (Reproduced → Fixed)

In commit `1c579bd`, all four invalid-lesson cases flagged by independent review were reproduced first (all 4 previously returned `ready === true`), then permanently guarded with strict runtime validation (`getGuidedLessonValidationErrors` / `validateGuidedLesson` in `src/analysis/viewingDemoConfig.ts`) and permanent regression tests in `tests/watchZverevPlayer.test.tsx`:

| # | Test Case | Before Fix | After Fix (`1c579bd`+) |
| :--- | :--- | :--- | :--- |
| 1 | Segment explicitly tagged `serveType: 'second_serve'` | Returned `ready: true` (BUG) | Rejected (`serveType must be "first_serve"`) |
| 2 | Segment containing `forehand` and `backhand` prompts instead of required `tossing_hand` + `knees` checkpoints | Returned `ready: true` (BUG) | Rejected (requires canonical `tossing_hand` and `knees` IDs) |
| 3 | Segment missing `deliveryId` and `firstServeEvidence` | Returned `ready: true` (BUG) | Rejected (non-empty `deliveryId`, `firstServeEvidence`, `athleteName: 'Alexander Zverev'`, `recordingSpeed`, and `reviewedOrder` required) |
| 4 | Segment with matching `sourceKey` (`youtube:FxLdbzwcbDQ`) but mismatched `lessonId` or `assetId` | Returned `ready: true` (BUG) | Rejected (must match expected `lessonId` and active source `assetId`) |
| + | Positive control (valid 2-checkpoint Zverev first-serve lesson) | Returned `ready: true` | Passes (`isGuidedLessonReady === true`, unlocks `"Which happens first in this serve?"` quiz + interval replay) |

---

## 3. Blind Validation on Genuine Normal-Speed Serve Clips (Live Hosted Preview)

Contact sheets with source frame indices and presentation timestamps were visually marked by eye **before** running the live hosted detector at `https://rnadav0425-tech.github.io/replay360/`:

| Genuine Test Fixture (Excluded from Public Build) | Human Blind Mark (Frame / Time) | Live Hosted Detector Output (Frame / Time) | Discrepancy |
| :--- | :--- | :--- | :--- |
| **Clip 1** (`sample-serve-side-view.mp4`, genuine 25 fps, 63 frames, 40 ms/frame) | Toss peak: `f38` (`1.520s`) · Knees: `f46` (`1.840s`) | Toss peak: `f38` (`1.52s`) · Knees: `f46` (`1.84s`) | **0 frames (0 ms)** toss · **0 frames (0 ms)** knees |
| **Clip 2** (`pro-serve-zarina-diyas-wimbledon.mp4`, genuine 23.976 fps, 61 frames, 41.7 ms/frame) | Toss peak: `f22` (`0.918s`) · Knees: `f35` (`1.460s`) | Toss peak: `f22` (`0.92s`) · Knees: `f35` (`1.46s`) | **0 frames (0 ms)** toss · **0 frames (0 ms)** knees |

*(These 2 fixtures are test-only validation samples, not proof of universal accuracy across arbitrary angles, lighting, or phone recordings.)*

---

## 4. Live Hosted Multi-Clip Realism Matrix (`https://rnadav0425-tech.github.io/replay360/`)

Clips are explicitly labeled by provenance (**Genuine public-domain**, **Transformed**, or **Synthetic**):

| Clip & Provenance | Settings | Live Hosted Outcome |
| :--- | :--- | :--- |
| `landscape_right.mp4` (**Genuine** 25 fps) | Right · Normal speed | Detected toss `1.52s`, knees `1.84s` (`+0.32s`), evidence strip rendered, `Show me` (`0.25x`), manual edit → `What the camera saw + what you marked` → `Undo` restored `What the camera saw`, local recap modal opened cleanly |
| `landscape_serve2.mp4` (**Genuine** 23.976 fps) | Right · Normal speed | Detected toss `0.92s`, knees `1.46s` (`+0.54s`), deepest visible 2D knee angle `~116°` |
| `lefthanded_serve.mp4` (**Transformed** mirrored) | Left · Normal speed | Detected toss `1.52s`, knees `1.84s` (`+0.32s`), automatically tracked right leg |
| `portrait_serve.mp4` (**Transformed** 9:16 crop) | Right · Normal speed | Detected toss `1.56s` (`+1` frame), knees `1.84s` (`0` frames), `+0.28s` |
| `slowmo_export.mp4` (**Transformed** 2× slowed) | Right · Already slowed | Visual-first headline `"Tossing hand peaked before knees started to straighten"`, badge `Already slowed`, real-world ms withheld with `speedCaveat` |
| `landscape_right.mp4` (**Genuine**, default speed kept) | Right · **Not sure** (default) | Visual-first headline, badge `Speed not confirmed`, real-world ms withheld until athlete confirms `Normal speed` |
| `cropped_no_knees.mp4` (**Transformed** lower crop) | Right · Normal speed | Toss detected `1.52s`; knees honestly `Couldn't verify` (`Only 0 frames had continuous single-leg visibility`); no timing difference invented |
| `cropped_no_wrist.mp4` (**Transformed** upper crop) | Right · Normal speed | Toss honestly `Couldn't verify` (`Tossing wrist disappeared between 0.36s and 0.80s`); no timing difference invented |
| `no_person_court.mp4` (**Synthetic** empty court) | Right · Normal speed | Single recovery card `"We couldn't see a player clearly enough"` with `Adjust clip`, `How to film`, `Choose another video` |
| `corrupt_file.mp4` (**Synthetic** invalid bytes) | — | Clean inline error `"Your browser could not decode this video file"` in `41 ms`, zero crash |
| `long_multi_serve.mp4` (**Transformed** multi-serve, untrimmed) | Right · Normal speed | Honestly flagged `"ambiguous clip with 2 plausible peaks (1.52s, 3.44s)"` instead of guessing; mobile `Serve 1 / 2 / 3` selector verified at `375 px` (`0 px` overflow) |

---

## 5. Zverev First-Serve Source Status & Ready-to-Send Licensing Request

- **Audit status (unchanged):** Still zero Creative Commons / Wikimedia / openly licensed Alexander Zverev first-serve recordings available. The TennisUnleashed Cincinnati 2014 YouTube embed (`FxLdbzwcbDQ`) remains blocked by embed error `150/101` in this environment, and embedding alone does not grant rights to trim, freeze-frame, or annotate.
- **Recommended creator & verified contact page:** TennisUnleashed — [`https://www.tennisunleashed.net/contact/`](https://www.tennisunleashed.net/contact/)
- **Ready-to-send request (not sent — requires founder approval):**
  > Hello TennisUnleashed team, we are building a non-commercial tennis serve learning prototype (Replay 360) and would like permission to license or use one continuous Alexander Zverev first-serve clip (full body, tossing hand, and knees visible from preparation through landing) for interactive inline playback, replay, and pausing at two instructional moments on our web preview with full source attribution—plus, only if approved, a poster frame and simple coaching markers. Could you let us know if you offer a short clip or licensing terms for this use?

---

## 6. Automated Verification & Public-Safe Artifacts

- **`npm run lint`:** `0` warnings, `0` errors (`oxlint`, 53 files, 116 rules)
- **`npm run test:run`:** **13 test files, `112 / 112` passed** (Vitest)
- **`npm run build`:** Passed (`pose_landmarker_full.task` SHA-256 verified, `tsc -b && vite build`, `0` chunk warnings)

Public-safe screenshots committed to `docs/screenshots/`:
- [`docs/screenshots/m26-start-1280.png`](./docs/screenshots/m26-start-1280.png) — Desktop `1280 px` athlete-first homepage with interactive `How the review works` illustration (`Illustration · Not a video analysis`) and quiet Zverev status note
- [`docs/screenshots/m26-start-375.png`](./docs/screenshots/m26-start-375.png) — Mobile `375 px` homepage (`0 px` overflow)
- [`docs/screenshots/m26-review-1280.png`](./docs/screenshots/m26-review-1280.png) — Desktop `1280 px` evidence-first review with two-frame strip, `What the camera saw` / `What to try`, and `Check two more serves`
- [`docs/screenshots/m26-review-375.png`](./docs/screenshots/m26-review-375.png) — Mobile `375 px` review (`0 px` overflow)
- [`docs/screenshots/m26-consistency-375.png`](./docs/screenshots/m26-consistency-375.png) — Mobile `375 px` 3-serve practice set with `Serve 1 / 2 / 3` selector (`0 px` overflow)

---

## 7. 60-Second Physical-Phone Test Checklist (For Founder on iOS Safari / Android Chrome)

1. Open [`https://rnadav0425-tech.github.io/replay360/`](https://rnadav0425-tech.github.io/replay360/) on your phone and tap **Privacy** to confirm the build ID matches the latest commit.
2. Tap **Analyze my serve** (or **Record a serve**) and pick one normal-speed side-view serve from your camera roll.
3. Confirm **Not sure** is selected by default, tap **Normal speed**, trim to one serve, and tap **Analyze serve**.
4. Verify the video plays smoothly inline, tap both frames in the evidence strip under the video, tap **Show me**, and test **That frame looks wrong** + **Undo** and **Save practice recap**.
