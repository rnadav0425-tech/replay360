# Replay 360 — Independent Review Guide (`REVIEW.md`)

> **For Independent Reviewer (ChatGPT):** Start here. This document records the Milestone 1.5 updates on branch `review/m1-serve-timing` (Pull Request #1), including before-and-after regression evidence, frame-ID decoding verification, UI refinements, remaining untested gaps, and the local blind-validation workflow.

---

## 1. Milestone, Branch & Repository Status

- **Current Milestone:** `Milestone 1.5 — Detector Reliability, Timestamp Integrity, Athlete UX & Local Blind Validation`
- **Target Base Branch:** `main` (do not merge without explicit founder approval)
- **Active Review Branch:** `review/m1-serve-timing`
- **Pull Request:** https://github.com/rnadav0425-tech/replay360/pull/1
- **Repository Visibility:** **PUBLIC** (`https://github.com/rnadav0425-tech/replay360`). *(Corrected from Milestone 1 docs, which assumed private visibility.)* Personal athlete footage must never be committed to this repository; exports use an explicit allowlist in `scripts/export-sanitized-bundle.mjs`.
- **Online Preview Status:** Not deployed (no external hosting enabled without founder approval).

---

## 2. Before-and-After Regression Results (5 Independent Review Failures)

All five synthetic cases identified during independent review were added as permanent Vitest regressions in `tests/serveTimingDetector.test.ts` **before** modifying the detector, executed to confirm reproduction, and then fixed at the algorithmic level:

| # | Regression Scenario | Original M1 Failure (Recorded Before Fix) | Milestone 1.5 Behavior (Verified Passing) |
| --- | --- | --- | --- |
| 1 | Tossing wrist occluded (`visibility = 0`) for `±0.31s` around true `1.0s` peak | **FAIL:** Reported `tossWristPeak.detected === true` (high-confidence peak at edge of gap) | **PASS:** Gap-breaking smoothing + occlusion-edge guard returns `detected: false`, `confidence: 'unavailable'`, `unavailableCode: 'peak_occluded_in_gap'`, `timing.available: false` |
| 2 | Tossing wrist moves continuously downward across clip | **FAIL:** Reported `tossWristPeak.detected === true` at frame 0 | **PASS:** Requires prior upward rise inside contiguous segment -> returns `detected: false`, `timestampSec: null`, `unavailableCode: 'wrist_continuously_descending'` |
| 3 | Tossing wrist moves continuously upward through final frame | **FAIL:** Reported `tossWristPeak.detected === true` at final frame | **PASS:** Requires post-peak descent or supported deceleration plateau -> returns `detected: false`, `timestampSec: null`, `unavailableCode: 'wrist_still_rising_at_end'` |
| 4 | Left leg fixed at `118°`, right leg fixed at `174°`, only visibility swaps at `1.30s` | **FAIL:** Composite knee angle jumped `118° -> 174°`, reporting a false high-confidence leg extension | **PASS:** Left & right knees tracked completely independently -> neither leg moves -> returns `detected: false`, `timestampSec: null` |
| 5 | No-person clip + manual markers placed at `0.90s` & `1.10s` | **FAIL:** Upgraded `status` from `'insufficient_data'` to `'complete'` and stamped `confidence: 'high'` on both markers | **PASS:** Automatic `status` stays `'insufficient_data'`, `no_person_detected` warning preserved, markers use `confidence: 'manual'`, timing provenance is `'manually_marked'` (`200 ms`), and resetting both markers restores exact original state |

---

## 3. Automated Test Suite Results (`npm run test:run`)

- **Total:** `7 test files passed, 41 / 41 tests passed` (Vitest 5.1.2 + jsdom + React Testing Library)
- **Lint (`npm run lint`):** `0 errors, 0 warnings` (`oxlint src tests scripts`)
- **Production Build (`npm run build`):**
  - `prebuild` verified `public/models/pose_landmarker_full.task` against pinned SHA-256 `4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad`.
  - Verified `dist/models/pose_landmarker_full.task` (`9.0 MB`), `dist/wasm/*` (`27 MB`), and `10` self-hosted `@fontsource` Latin `.woff2` font files (0 external Google Fonts requests).

### Breakdown of New Tests Added in Milestone 1.5
- `tests/serveTimingDetector.test.ts` (+12 new tests, 22 total):
  - 5 permanent independent-review regressions above
  - 7 unseen biomechanical stress tests: multiple plausible tossing peaks (aborted toss + real toss -> `ambiguous_multiple_peaks`), single-leg visibility (`legEvidenceSource: 'right'`), uneven knee bend angles (`132°` front / `106°` back -> `both`), isolated 1-frame knee tracking spike (ignored), long `0.43s` trophy-position pause (detects opening after pause, not at initial bend), second knee bend during landing (prefers serve drive over landing rebound), and too-close-to-tell timing (`"These moments are too close to tell which came first."`).
- `tests/filtering.test.ts` (+1 new test, 4 total): Confirms Gaussian smoothing never bleeds across a `0.30s` occlusion gap.
- `tests/frameExtractor.test.ts` (2 tests): Verifies 16×16 luma frame deduplication signatures.
- `tests/uiWorkflows.test.tsx` (4 React integration tests):
  - Clean single recovery card on no-person clip (`We couldn't see a player clearly enough`, zero repetitive unavailable cards)
  - Partial analysis UI (shows supported moment + explains missing moment)
  - Blind Validation Mode (hides estimates behind blind gate -> marks both -> reveals comparison table & `Copy report`)
  - Manual override on no-person clip (preserves warning, shows `Manually marked` & `Replay both in slow motion`)

---

## 4. Video Timestamp Investigation & Live Browser QA Evidence

### Root Cause of M1's 48-Frame Inflation
In Milestone 1, seeking at 40 Hz (`25 ms` steps) on a 1.2s 24 fps clip (~29 source frames) reported `48` analyzed samples (`39.9 Hz`, `25/25/25 ms`) because Chromium reported requested `video.currentTime` positions even when consecutive seeks decoded the same underlying 24 fps frame.

### Live Browser QA Results (Milestone 1.5, Chromium, Production Bundle `dist/`)
All screenshots in `docs/screenshots/m15-*.png` are authentic live captures (zero fabricated successful serve screenshots):

| Check | Result | Exact Verified Evidence |
| --- | --- | --- |
| Desktop Start (`1440×900`) & Collapsible `"How to film"` | **PASS** | `"Review your serve"`, `"Choose video"`, `"Record"`, zero `"Milestone 1"` / `"Planned"` cards, upgraded proportional anatomical court SVG illustration, 0 console errors (`docs/screenshots/m15-desktop-start.png`, `m15-desktop-start-guide.png`) |
| Narrow Phone Start (`375×812`) | **PASS** | `"Choose video"` prominently near top (`y=267px`), `body` width `375px` (`0px` overflow), 0 console errors (`docs/screenshots/m15-mobile-start.png`) |
| Redesigned Setup Screen (`1440×900`) | **PASS** | Unified draggable trim timeline (`#unified-trim-timeline`, `#trim-handle-start`, `#trim-handle-end`, `Replay selected serve`), Right/Left hand toggle, Blind test checkbox, no movement selector or unused note (`docs/screenshots/m15-desktop-setup.png`) |
| Controlled **24 fps** Frame-ID Video (`f24s.webm`, `ffprobe` source frames = **24**) | **PASS** | **Before (M1):** 48 samples @ 39.9 Hz. **After (M1.5):** **`Unique frames: 24`**, **`Frame spacing: 42 ms med (41–42)`**, **`Timestamp mode: Media PTS`**, `Player tracked: 0%`, `Device engine: CPU`, 0 console errors on run (`docs/screenshots/m15-desktop-noperson.png`) |
| Clean No-Person Recovery, Manual Marking, Real Thumbnails, `Show me`, `Replay both` + Live Loop Toggle & Reset | **PASS** | Single recovery card rendered; marking `0.38s` (`Sample 9/24`) and `0.71s` (`Sample 17/24`) extracted real local JPEG thumbnails (`2811` & `2707` chars), displayed `Manually marked` + preserved automatic no-person warning, `Show me` jumped back to `0.38s · Sample 9/24`, `Replay both` + live `Loop` toggle worked while playing, and `Reset` restored `#no-person-card` cleanly (`docs/screenshots/m15-desktop-review-manual.png`) |
| Model Failure Mode (`/?simulateModelError=1`) | **PASS** | Explicit `#analysis-error-alert`, zero fake fallback (`docs/screenshots/m15-desktop-model-error.png`) |
| Controlled **30 fps, 60 fps, VFR** & Live Same-Video Re-run in Remote Sandbox Browser | **BLOCKED BY SANDBOX PROXY** | Controlled `f30s.webm` (`30` frames), `f60tiny.webm` (`36` frames), and `fvfrtiny.webm` (`20` frames, `33–67 ms` VFR) were built and verified with `ffprobe`, but the remote browser sandbox returned intermittent HTTP `403 (Forbidden)` on `/models/pose_landmarker_full.task` during the Wave 2 session before analysis could execute. *(Blind Validation UI & reset workflows are verified via React Testing Library in `tests/uiWorkflows.test.tsx`; live multi-rate browser verification on 30/60/VFR + real phone recordings remains to be verified directly on the founder's device.)* |
| Real Tennis Serve Validation | **BLOCKED (AWAITING FOOTAGE)** | No real filmed serve videos were available in the workspace; no fabricated serve test was substituted. |

---

## 5. Local Blind Validation Workflow (For Founder's Own Serves)

To validate Replay 360 honestly on real serves without uploading personal footage to GitHub:
1. Run Replay 360 locally (`npm install && npm run setup:assets && npm run dev`) or open it on your computer/phone on your local network (`npm run dev -- --host`).
2. Keep your practice clips **outside** this Git repo (or inside `.gitignore`-excluded `local-test-videos/`).
3. Record or select **3 short clips**:
   - **Clip 1:** Clearly visible open side-view serve (full body from shoes to headroom above tossing hand, ideally 60 fps).
   - **Clip 2:** A second clearly visible side-view serve with noticeably different timing (e.g., earlier knee drive or higher/slower toss).
   - **Clip 3:** One intentionally difficult clip where the tossing wrist or legs are partly blocked, cropped, or leave the frame.
4. On the **Trim** screen, check **"Mark moments first (blind test)"**, trim to one serve, and tap **Analyze serve**.
5. Before seeing Replay 360’s estimates, scrub/step to where you visually see **"Tossing hand at its highest"** and **"Knees begin to straighten"** and tap **Mark**.
6. Tap **Reveal estimate & compare**, classify whether any mismatch was a **detector error on clear footage** or **ambiguous footage / occlusion**, and tap **Copy report** to paste the sanitized text-only Markdown summary (zero video bytes!) into chat or review notes.

---

## 6. Key Source Files Updated in Milestone 1.5
- `src/types/analysis.ts`
- `src/measurements/filtering.ts`
- `src/analysis/serveTimingDetector.ts`
- `src/analysis/pipeline.ts`
- `src/video/frameExtractor.ts`
- `src/pose/poseEngine.ts`
- `src/coaching/evidenceInterpreter.ts`
- `src/visualization/overlayRenderer.ts`
- `src/components/StartScreen.tsx`, `SetupScreen.tsx`, `ReviewScreen.tsx`, `VideoStage.tsx`, `TelemetryPlot.tsx`, `FilmingGuide.tsx`, `TopNav.tsx`, `MethodPrivacyScreen.tsx`
- `src/App.tsx`, `src/main.tsx`, `src/styles/theme.css`, `index.html`
- `scripts/sync-assets.mjs`, `scripts/export-sanitized-bundle.mjs`
- `tests/serveTimingDetector.test.ts`, `tests/filtering.test.ts`, `tests/frameExtractor.test.ts`, `tests/uiWorkflows.test.tsx`, `tests/setup.ts`

---

## 7. Specific Questions for Independent Reviewer (ChatGPT)
1. **Wrist Peak Morphology & Ambiguity (`src/analysis/serveTimingDetector.ts`):** Do the rise/descent/plateau criteria (`MIN_WRIST_RISE_BEFORE_PEAK = 0.06`, `MIN_WRIST_DESCENT_AFTER_PEAK = 0.022`, `MIN_PLATEAU_DURATION_SEC = 0.08`) and occlusion-gap edge checks have any remaining blind spots on real serves (for instance, a very fast straight-arm trophy hold followed immediately by arm drop)?
2. **Independent Per-Leg Knee Tracking (`detectSingleLegExtension`):** Are there realistic serve stances (pinpoint slide-up vs. platform stance) where the front and back knees begin opening more than `0.18s` apart, and how should single-leg vs. dual-leg selection behave there?
3. **Frame Extraction (`src/video/frameExtractor.ts`):** Does pausing and resuming inside `requestVideoFrameCallback` introduce any timing or playback quirks on iOS Safari (particularly 60fps/120fps `.MOV` recordings), and is the fallback trigger (`uniqueDecodedFrameCount < 4 || decodingIncomplete`) well-calibrated?
4. **Public Repo & Allowlist Hygiene:** Are there any remaining privacy leaks, overly broad claims, or build/asset reproducibility risks on a public repository?
