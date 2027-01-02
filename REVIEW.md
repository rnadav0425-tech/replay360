# Replay 360 — Independent Reviewer Guide (`REVIEW.md`)

> **Live Temporary HTTPS Preview (Sanitized `dist/` Only):** [`https://rnadav0425-tech.github.io/replay360/`](https://rnadav0425-tech.github.io/replay360/)
> - **Development Branch / PR:** `review/m1-serve-timing` · [Pull Request #1](https://github.com/rnadav0425-tech/replay360/pull/1) (unmerged — `main` remains at initial setup `92feb8f`)
> - **Deployed Preview Branch:** Orphan `gh-pages` branch built by `scripts/deploy-gh-pages-preview.mjs` containing **only** the 29 sanitized `dist/` artifacts + `.nojekyll`.
> - **How to Verify the Deployed Build:** Tap **Privacy** in the top navigation bar and read `#method-build-info` (`branch · short-sha · UTC timestamp`) — intentionally omitted from the public homepage.
> - **Zverev First-Serve Lesson Status:** **BLOCKED** — no authorized, single-delivery Alexander Zverev first-serve clip has been supplied or cleared for public web playback yet. The public homepage keeps the Zverev lesson paused with a quiet status note while the full on-device personal coaching practice loop works live right now.

---

## 1. What Changed in Milestone 2.8 (5 Clean, Separately Reviewable Commits)

1. **Commit 1 (`889f1a3`) — Priority 1: Visible Order vs. Real-World Timing + Per-Source Speed Confirmation:**
   - Updated `src/analysis/consistencyAnalyzer.ts` and `src/visualization/practiceRecap.ts` to compute two independent answers across a practice set:
     - **Answer A (`visibleOrderServes`):** Which movement visibly happened first in each distinct continuous forward serve (works immediately even when original recording speed is left on `Not sure` / `unknown` or `slow_motion`).
     - **Answer B (`usableIntervals`):** Which serves support real-world elapsed-time comparisons (strictly restricted to confirmed `normal` speed serves).
   - Replaced ambiguous `"0 of 3 usable"` with honest split labels (`Order visible in 3 of 3` + optional `Timing available for X of Y` when helpful).
   - Added collective headlines for every edge case: all 3 unknown-speed (`"Your tossing hand peaked first in all 3 serves."` + `"We can see the order, but we don’t know the original speed, so we can’t compare the time gaps."`), 1 normal + 2 unknown, 2 hand-first + 1 hidden knees, conflicting + too-close-to-call, single serve, all no-person, duplicates, and non-forward clips.
   - Added explicit per-source `Confirm Normal speed` button (`#consistency-confirm-speed-bar` and `#btn-review-confirm-normal-speed`) that updates only matching recording windows without re-running pose detection or altering unrelated videos.
   - Audited `src/coaching/evidenceInterpreter.ts` to remove unrelated balance/power/contact filler and gate `"while your knees were still bending"` strictly on `detectKneesStillBendingAtTossPeak(analysis)`.
   - Permanent regression tests: `tests/visibleOrderVsTiming.test.ts` (6 cases).

2. **Commit 2 (`4416909`) — Priority 2 & 3: Freeze at the Same Moment, Video-First Mobile Review, Tight Homepage & Compare Return State:**
   - Added `src/visualization/freezeCheckpointMarker.ts` (`tests/freezeCheckpointMarker.test.ts`, 3 tests): computes restrained lime/cyan landmark rings **only** when the pose frame near the checkpoint has reliable visibility (`>= 0.5`), never inventing a ring on unverified manual timestamps, and maps normalized points accurately into `object-fit: contain` boxes for both portrait and landscape clips.
   - Added **"Freeze at the same moment"** (`#freeze-same-moment-bar`) on `ConsistencyScreen.tsx`: `Hand highest` / `Knees start to straighten`, contextual visual cue, `Show marks` / `Hide marks` toggle, and single-decoder inline `Replay moment` / `Freeze frame` slow-motion looping (`0.35×`, `±0.35s`, auto-pauses on `visibilitychange`).
   - Tightened `StartScreen.tsx` desktop layout (`align-items: start`, 3-step practice flow strip, `"What will I see after I record?"` heading).
   - Preserved exact frame, checkpoint, active serve, and return screen (`compareReturnScreen`) when opening and leaving `CompareScreen`.

3. **Commit 3 (`393fb58`) — Priority 4: Closed Practice Loop (`Test this on my next 3 serves`):**
   - Added `src/analysis/practiceSetComparison.ts` (`tests/practiceSetComparison.test.ts`, 3 tests): compares Set 1 (baseline) against Set 2 with cross-set duplicate rejection, honest non-graded `"First set: ... Next set: ..."` headlines (never counting unclear serves as opposite order; restricting timing comparison to when both sets have `>= 2` normal-speed serves), and a representative Set 1 vs Set 2 compare pair.
   - Wired `#btn-start-next-set` (`Test this on my next 3 serves` with ephemeral-session warning), cancel-safe return to Set 1 (`handleCancelNextSetSetup`), `#btn-compare-set1-vs-set2`, and `#btn-restore-first-set`.

4. **Commit 4 (`ebc6d95`) — Real Performance Optimization, Privacy Reconciliation & `overrideRace` Root-Cause Fix:**
   - Removed redundant `forceFreshInstance: true` on every serve in `src/analysis/pipeline.ts` so Serve 2 and Serve 3 reuse the pooled `PoseLandmarker` (keeping `forceFreshInstance: true` strictly on `onReset` fallback retries); added single-decoder `captureLocalFrameThumbnailsBatch` in `src/video/frameExtractor.ts` and real per-stage timing instrumentation (`stageTimingsMs`).
   - Reconciled privacy wording in `src/privacy/privacyGuard.ts` to transparently document MediaPipe's internal `odml.pa.googleapis.com/v1/log` SDK ping (zero video/filename/pose payload; no public SDK disable flag; app works identically if blocked).
   - Fixed intermittent `tests/overrideRace.test.tsx` parallel-load timeout by pre-warming lazy `ConsistencyScreen` in `beforeAll` and added mid-analysis `Clear session` abort + unified manual-marker propagation tests.

5. **Commit 5 (`5f4002b`) — Mobile Review Order & Practice Set Polish (Caught During Live Screenshot Inspection):**
   - Fixed `@media (max-width: 900px)` flex-order selectors in `src/styles/theme.css` (`.inspector-panel` / `.inspector-scroll` with negative orders) so mobile `ReviewScreen` renders `#main-finding-card` right at the top (`cardTop: 142px`), immediately followed by the playable video (`videoTop: 570px`) and 2-frame evidence strip.
   - Lifted `#practice-followup-card` (`Set 1 vs Set 2 Check`) right below the header on `ConsistencyScreen.tsx` and filtered `#consistency-excluded-notes` to only serves where `!e.hasVisibleOrder` so valid unknown-speed serves do not trigger a redundant `"Why couldn’t you measure?"` bar.

---

## 2. Live Hosted HTTPS Preview QA (`https://rnadav0425-tech.github.io/replay360/`)

Tested directly against the deployed GitHub Pages preview (`5f4002b`, `gh-pages` `bf60dc7`) in fresh unauthenticated headless Linux Chromium (`1280×860` desktop and `375×812` simulated narrow width):

| Check | Status | Measured Live Result |
| :--- | :--- | :--- |
| **Build ID under Privacy matches deployed commit** | **PASS** | `#method-build-info` showed `review/m1-serve-timing · 5f4002b` (re-verified after final docs commit) |
| **Homepage & Privacy audit** | **PASS** | `0 px` overflow at `1280 px` and `375 px`; `"What will I see after I record?"` visible; keyboard `Tab` focus reached visible `BUTTON`; Privacy page documents `odml.pa.googleapis.com` transparently |
| **3 unknown-speed serves from 1 continuous clip (`11.56s`)** | **PASS** | Headline: `"Your tossing hand peaked first in all 3 serves."` · Subtitle: `"We can see the order, but we don’t know the original speed, so we can’t compare the time gaps."` · Badge: `"Order visible in 3 of 3"` (no `"0 of 3 usable"`, no spurious `"Why couldn’t you measure?"` bar) |
| **Freeze at the same moment + inline replay** | **PASS** | `3` verified landmark rings on `Hand highest` and `3` on `Knees start to straighten`; `Hide marks` → `0` rings; inline `Replay moment` mounted single `<video>` and `Freeze frame` unmounted it cleanly |
| **Per-source `Confirm Normal speed` without re-running pose** | **PASS** | Tapping `Confirm Normal speed (Serve 1–Serve 3)` revealed the movement-aligned timing chart immediately with `0` extra pose runs (`stage_timings_ms` length unchanged) |
| **Mobile `ReviewScreen` hierarchy (`375 px`)** | **PASS** | `#main-finding-card` top `142 px` directly above playable `#review-video` (`570 px`, `480×360` intrinsic), `0 px` overflow |
| **Set 1 → Set 2 follow-up loop + Cancel safety + Compare return** | **PASS** | Canceling Set 2 setup preserved Set 1 intact; completing Set 2 Serve 1 surfaced `"First set: hand first in 3 of 3. Next set: hand first in 1 of 1."` at top of screen; `Compare First Set vs Next Set` opened side-by-side and returned cleanly with Set 1 vs Set 2 intact |
| **Privacy network audit & `odml` offline-block test** | **PASS** | `1` self-hosted model fetch, **`0`** external non-GitHub requests during the 4-serve session (`odml_requests: 0`, `leaked_user_filename: false`, `page_errors: []`); blocking `https://odml.pa.googleapis.com/**` via Playwright route-abort completed analysis identically (`"Your knees began to straighten 0.32s after your tossing hand peaked."`) |
| **Physical phone test (iOS Safari / Android Chrome)** | **NOT TESTED** | Headless Chromium at `375 px` is **not** a physical phone test. See Section 6 for the 60-second phone checklist. |

---

## 3. Real Before-vs-After Performance & Per-Stage Breakdown

Measured on the exact same hosted GitHub Pages preview in CPU-only headless Linux Chromium (no GPU delegate):

| Workload | Before (`c13c280`) | After (`5f4002b`) | Improvement |
| :--- | :---: | :---: | :---: |
| **Cold 3-serve continuous batch (`11.56s`, 3 serves)** | `25.87 s` | **`21.35 s`** | **`-4.52 s` (`-17.5%`)** |
| **Warm single short serve (`2.52s`, 25 fps, 63 frames)** | `9.33 s` | **`7.02 s`** | **`-2.31 s` (`-24.8%`)** |

**Per-stage breakdown (`window.__replay360StageTimings`, `5f4002b`):**

| Serve | `modelInitMs` | `decodingAndSeekMs` | `poseInferenceMs` | `analysisMs` | `thumbnailMs` | `totalMs` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Set 1 · Serve 1 (cold)** | `1,390 ms` | `4,113 ms` | `2,508 ms` | `4 ms` | `81 ms` | `8,096 ms` |
| **Set 1 · Serve 2 (pooled)** | `2 ms` | `3,936 ms` | `2,177 ms` | `1 ms` | `67 ms` | `6,183 ms` |
| **Set 1 · Serve 3 (pooled)** | `3 ms` | `4,063 ms` | `2,260 ms` | `1 ms` | `73 ms` | `6,400 ms` |
| **Set 2 · Serve 1 (warm)** | `11 ms` | `4,449 ms` | `2,417 ms` | `1 ms` | `84 ms` | `6,962 ms` |

**Why privacy also improved:** MediaPipe `TaskRunner` flushes `odml.pa.googleapis.com/v1/log` only on `landmarker.close()` or every 60 seconds (`setInterval`). Reusing the pooled `PoseLandmarker` across serves eliminated the `close()` calls between serves, dropping external pings during a <60s session from `5` (`c13c280`) to **`0`** (`5f4002b`) while still transparently documenting MediaPipe's 60s/close-time SDK telemetry on the Privacy screen.

---

## 4. Honest Validation Footage Inventory & Filming Checklist

- **Genuine independent serve recordings tested (`2` total, kept as excluded `tests/fixtures/`):**
  1. `sample-serve-side-view.mp4` (25 fps, 63 frames) — blind human marks `1.520s` / `1.840s` vs. live detector `1.52s` / `1.84s` (**0 frames** discrepancy).
  2. `pro-serve-zarina-diyas-wimbledon.mp4` (23.976 fps, 61 frames) — blind human marks `0.918s` / `1.460s` vs. live detector `0.92s` / `1.46s` (**0 frames** discrepancy).
- **Transformed / synthetic QA variants (`8` clips, NOT independent players):** `continuous_3_serves.mp4` (3× concatenation of Fixture 1 — useful for multi-serve selection, decoding, and repeatability only, **not** independent accuracy proof across distinct deliveries), `lefthanded_serve.mp4`, `portrait_serve.mp4`, `slowmo_export.mp4`, `cropped_no_knees.mp4`, `cropped_no_wrist.mp4`, `no_person_court.mp4`, `corrupt_file.mp4`.
- **Short filming checklist for independent court-side phone validation:**
  1. Stand or prop phone to the **side** of the baseline (steady tripod/fence mount, no panning).
  2. Frame **shoes to above the raised tossing hand** with room above the hand (portrait or landscape both work).
  3. Record **3 serves in one continuous normal-speed clip** (30 fps or 60 fps preferred), then record a **second 3-serve clip** after making one cue adjustment.
  4. Never upload private player footage to this public repository — analyze it directly on your phone via the live HTTPS preview.

---

## 5. Zverev First-Serve Source Status (Still Blocked)

- **Status:** **BLOCKED** — no openly licensed, single-delivery Alexander Zverev first-serve clip exists yet, and TennisUnleashed's Cincinnati 2014 YouTube embed (`FxLdbzwcbDQ`) remains blocked by embed error `150/101`.
- **Single founder action if you want to unblock it:** Send the prepared permission request via [`https://www.tennisunleashed.net/contact/`](https://www.tennisunleashed.net/contact/) asking for one continuous Alexander Zverev first-serve MP4 cleared for interactive inline web playback, replay, and two freeze-frame checkpoints (with full attribution). We did not contact anyone on your behalf.

---

## 6. Automated Verification, Screenshots & 60-Second Physical-Phone Checklist

- **`npm run lint`:** `0` warnings, `0` errors (`oxlint`)
- **`npm run test:run`:** **20 test files, `139 / 139` passed** (2 consecutive full parallel runs, including `tests/overrideRace.test.tsx`)
- **`npm run build`:** Passed (`pose_landmarker_full.task` SHA-256 verified, `tsc -b && vite build`, `0` chunk warnings)

Public-safe screenshots committed to `docs/screenshots/` (using only cleared/permitted test fixture footage):
- [`docs/screenshots/m28-start-1280.png`](./docs/screenshots/m28-start-1280.png) & [`docs/screenshots/m28-start-375.png`](./docs/screenshots/m28-start-375.png) — Tight 3-step homepage + `"What will I see after I record?"`
- [`docs/screenshots/m28-freeze-checkpoint-1280.png`](./docs/screenshots/m28-freeze-checkpoint-1280.png) & [`docs/screenshots/m28-freeze-checkpoint-375.png`](./docs/screenshots/m28-freeze-checkpoint-375.png) — 3 unknown-speed serves showing `"Order visible in 3 of 3"`, `"Confirm Normal speed"`, and **"Freeze at the same moment"** with restrained landmark rings
- [`docs/screenshots/m28-mobile-review-375.png`](./docs/screenshots/m28-mobile-review-375.png) — Mobile-first Review: single takeaway card directly above big playable video & 2-frame evidence strip
- [`docs/screenshots/m28-followup-set1-set2-1280.png`](./docs/screenshots/m28-followup-set1-set2-1280.png) & [`docs/screenshots/m28-followup-set1-set2-375.png`](./docs/screenshots/m28-followup-set1-set2-375.png) — Closed practice loop: `Set 1 vs Set 2 Check` banner at top + `Compare First Set vs Next Set`

**60-Second Physical-Phone Walkthrough (iOS Safari / Android Chrome):**
1. Open [`https://rnadav0425-tech.github.io/replay360/`](https://rnadav0425-tech.github.io/replay360/) → tap **Privacy** → confirm `#method-build-info` matches the latest `review/m1-serve-timing` commit.
2. Return home → tap **Analyze my serve** → pick a continuous 3-serve video (leave speed on **Not sure**) → mark 3 serves → run analysis.
3. Confirm you immediately see **“Your tossing hand peaked first in all 3 serves.”** (or your actual visible order) and **“Order visible in 3 of 3”**, toggle **Freeze at the same moment** (`Hand highest` ↔ `Knees start to straighten`), tap **Replay moment**, and tap **Confirm Normal speed** (verifying instant update with no re-analysis).
4. Tap **Inspect / mark** on Serve 1 → confirm the single takeaway card sits directly above the playable video → return via **Back to my set** → tap **Test this on my next 3 serves** to check Set 2 against Set 1.
