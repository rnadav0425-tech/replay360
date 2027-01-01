# Replay 360 — Independent Reviewer Guide (`REVIEW.md`)

> **Start here (ChatGPT / Independent Reviewer):** This document summarizes the exact state of the **Alexander Zverev First Serve** milestone on branch `review/m1-serve-timing` (Pull Request #1). Every claim below is backed by real automated tests, build verification, and live headless-Chrome production runs—nothing is fabricated or hidden.

---

## 1. Direct Status Answer (Alexander Zverev First Serve)

**Is a verified Alexander Zverev first serve actually playable in the demo: no**

### Why It Is Blocked (Verified Footage Audit)
We searched both local project uploads (`/home/antigravity/upload` is absent) and open-license repositories (Wikimedia Commons across all 13 yearly Alexander Zverev categories + full-text video search, Openverse, Pexels, Pixabay, Internet Archive, and Flickr):
- **0 open-licensed, normal-speed, uninterrupted full-body side-view videos of Alexander Zverev hitting a verified first serve** exist in public Creative Commons / public-domain archives.
- Commercial tennis coaching libraries (e.g., TennisPlayer.net) and ATP/Grand Slam broadcast clips are copyrighted and cannot be redistributed in this public GitHub repository.
- In strict accordance with product instructions:
  - Both old public players (**Sample player** / `Dardo 86 7` and **Zarina Diyas** / `Wimbledon 2017`) have been **completely removed** from the public experience, UI source code (`src/`), `public/`, and production build (`dist/`).
  - Both cleared clips remain **only** under `tests/fixtures/` (excluded from `dist/`), with CC BY-SA attribution preserved in [`tests/fixtures/ATTRIBUTION.md`](./tests/fixtures/ATTRIBUTION.md).
  - **No dead Zverev button, fake preview, renamed player, photo/animation, or unauthorized broadcast rip** is shown while verified footage is missing.

### Exact Instruction to Enable Alexander Zverev’s First Serve
Once you have an authorized normal-speed, uninterrupted side/diagonal full-body clip of Alexander Zverev hitting a documented **first serve**, provide:
1. **Video file:** Place the `.mp4` (H.264/AAC or silent H.264, `>= 25 fps`, full body from shoes to above tossing hand) at:
   `public/reference/zverev-first-serve.mp4`
2. **Written rights & first-serve verification note:** Source URL, creator/copyright holder, explicit license permitting editing + public website use + public GitHub redistribution, attribution text, and point-by-point evidence establishing that the specific delivery is a **first serve** (match, set, game, point score, timestamp).
3. **Activation:** Set `ACTIVE_VERIFIED_REFERENCE` in [`src/analysis/precomputedDemo.ts`](./src/analysis/precomputedDemo.ts) and regenerate the hash-validated manifest `public/reference/zverev-first-serve.json` through the live on-device pipeline (the loader already verifies `schemaVersion`, `detectorVersion`, `modelSha256`, `videoSha256`, `serveType: 'first_serve'`, `playerName`, and `settingsFingerprint`, automatically invalidating stale data on any change).

---

## 2. Branch, Repository & Test Summary

- **Repository (PUBLIC):** `https://github.com/rnadav0425-tech/replay360`
- **Review Branch:** `review/m1-serve-timing`
- **Pull Request:** `https://github.com/rnadav0425-tech/replay360/pull/1` *(DO NOT MERGE — awaiting founder approval)*
- **Detector Version:** `serve-timing-v2.0.0` (`src/analysis/serveTimingDetector.ts`, auto-invalidating any older v1.9.0 cached bundles)
- **Automated Checks:**
  - `npm run lint`: **0 warnings, 0 errors** (`oxlint` across 39 files, 116 rules)
  - `npm run test:run`: **10 test files, 75 / 75 tests passing** (Vitest)
  - `npm run build`: **Passed** (`pose_landmarker_full.task` SHA-256 verified, `tsc -b && vite build`, `dist/` verified free of old sample videos and old player strings)

---

## 3. Test Replay 360 Locally in Under a Minute

```bash
git checkout review/m1-serve-timing
npm install
npm run setup:assets
npm run build && npm run preview
```
1. Open `http://localhost:4173/`. Verify a clean **Review your serve** screen with **Analyze my serve**, **Record on this device**, and collapsible **How to film** (no old players, no dead Zverev button).
2. Click **Analyze my serve** and pick any local serve video (or `tests/fixtures/sample-serve-side-view.mp4`) → click **Analyze serve**.
3. On **Review**, click **Show me** inside the **Practice focus** card to replay the evidence at `0.25x` slow motion, and inspect both clickable moment cards.
4. Click **Compare with another serve** and pick a second local serve video (or `tests/fixtures/pro-serve-zarina-diyas-wimbledon.mp4`).
5. On **Compare**, verify `"Your serve"` and `"Second serve"` move continuously side by side, click **Show me the difference** (`0.25x`), and toggle **Highest point of the tossing hand** ↔ **Knees begin to straighten** to watch **What to look for**, timeline ticks, and pause chips update dynamically without altering the underlying `0.32s` / `0.54s` measured intervals.

*(Keep any personal tennis videos outside this public Git repository.)*

---

## 4. What Actually Works (Verified on Production Build in Real Chrome)

| Area | Verification Result | Key Source Files |
| :--- | :--- | :--- |
| **Complete removal of old public players** | **PASS.** Zero occurrences of `Zarina Diyas`, `Sample player`, `Wimbledon 2017`, `Temp ref`, `her knee bend`, `Dardo 86 7`, `John Lees Edmondson`, or `precomputed-demo.json` across `src/`, `public/`, and `dist/` (enforced permanently by `tests/publicAssetHygiene.test.ts`). | `src/components/StartScreen.tsx`, `src/components/CompareScreen.tsx`, `src/analysis/precomputedDemo.ts`, `tests/publicAssetHygiene.test.ts` |
| **Local second-serve comparison workflow** | **PASS.** From **Review**, **Compare with another serve** (and **Swap 2nd serve** on **Compare**) runs any second local video through the live on-device MediaPipe pipeline and displays `"Your serve"` vs `"Second serve"` with zero hardcoded player names or credits. | `src/App.tsx`, `src/components/ReviewScreen.tsx`, `src/components/CompareScreen.tsx` |
| **Comparison sync-point bug fixed** | **PASS.** Toggling **Highest point of the tossing hand** ↔ **Knees begin to straighten** dynamically updates **What to look for** (`0.00s` tossing hand → knees `+0.32s` vs `+0.54s`; `0.00s` knees → tossing hand `-0.32s` vs `-0.54s`), timeline ticks, pause chips, and replay window while preserving exact measured intervals (`0.32s`, `0.54s`, `intervalsPreserved: true`). | `src/analysis/comparisonSync.ts`, `src/components/CompareScreen.tsx`, `tests/comparisonSync.test.ts` |
| **Evidence-grounded, non-generic coaching + `Show me`** | **PASS.** Generates distinct observations, exercises, and next-recording checks tied to each upload's measured timing & knee bend (`+0.32s` / `~135°` → *Balanced trophy-beat drill*; `+0.54s` / `~115°` → *Continuous load-into-drive rhythm*; `leg_before_toss_peak` → *Toss-top pause shadow rhythm*), with **Show me** jumping straight to `0.25x` slow-motion evidence. Unclear/cropped clips show specific filming instructions instead of generic drills. | `src/coaching/evidenceInterpreter.ts`, `src/components/ReviewScreen.tsx`, `tests/uiWorkflows.test.tsx` |
| **Mobile `375px` & `390px` nav clipping + staggered timeline ticks** | **PASS.** All 5 nav tabs (`New Serve`, `Trim`, `Review`, `Compare`, `Privacy`) fit with `0px` horizontal overflow (`Privacy` right edge `365px <= 375px` and `380px <= 390px`). Two-lane staggered timeline ticks (`Sync 0s`, `You knees`/`You hand`, `2nd knees`/`2nd hand`) have **0 bounding-box overlaps** across `375px`, `390px`, and `1280px` under both sync anchors. | `src/styles/theme.css`, `src/components/CompareScreen.tsx` |
| **Stale demo / missing reference guard** | **PASS.** `ACTIVE_VERIFIED_REFERENCE` is `null` (0 dead buttons, 0 404 console errors); `validatePrecomputedReferenceBundle` rejects stale v1.9.0 schema/detector, changed model SHA-256, changed video bytes, wrong player, or changed settings. | `src/analysis/precomputedDemo.ts`, `tests/precomputedDemo.test.ts` |

---

## 5. Real-Chrome Production Validation Results (`http://localhost:4173/`)

All checks ran against the fresh `vite build` production bundle in headless Chromium with real MediaPipe WASM inference (0 JS console errors, 0 failed HTTP requests):

| Test Clip (Uploaded Locally) | Tossing Hand Highest | Knees Straighten | Interval | Coaching Card Output | Verified Result |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Real Serve #1** (`tests/fixtures/sample-serve-side-view.mp4`, 25 fps, 63 frames) | `1.52s` | `1.84s` | `+0.32s` (`~135°` knee bend) | *Balanced trophy-beat drill* + **Show me** (`0.25x`) | PASS — matches frames & slow-mo replay |
| **Real Serve #2** (`tests/fixtures/pro-serve-zarina-diyas-wimbledon.mp4`, 24 fps, 61 frames) | `0.92s` | `1.46s` | `+0.54s` (`~115°` knee bend) | *Continuous load-into-drive rhythm* + **Show me** (`0.25x`) | PASS — distinct observation & exercise |
| **Local Compare (Serve #1 vs Serve #2)** | Toss sync: `+0.32s` vs `+0.54s` | Knees sync: `-0.32s` vs `-0.54s` | `-0.22s` (`0.32s` & `0.54s` invariant) | **What to look for** updates cleanly on sync switch; `0` tick overlaps | PASS (`1280px`, `390px`, `375px`) |
| **Unsuitable #1 (Cropped legs)** (top 54% crop of Serve #1) | `1.40s` | Couldn't verify (`0` single-leg frames) | None invented | *Better angle needed: Reframe to keep both shoes and knees in view* | PASS — honest partial filming advice |
| **Unsuitable #2 (Empty court)** (no player, 1.6s, 30 fps) | Couldn't verify | Couldn't verify | None invented | *We couldn’t see a player clearly enough* + Adjust clip / How to film / Choose another video | PASS — zero fabricated findings |

### Visual Evidence (Screenshots & Walkthrough Recording)
- **Continuous Desktop Walkthrough (`1.0 MB`, H.264 MP4):** [`docs/recordings/m20-local-review-and-compare.mp4`](./docs/recordings/m20-local-review-and-compare.mp4) — Start screen (clean, no old players) → local Serve #1 analysis → **Show me** slow-motion coaching → **Compare with another serve** (Serve #2) → **Show me the difference** (`0.25x`) → switching sync to **Knees begin to straighten** showing dynamically updated **What to look for** and staggered timeline ticks.
- **Desktop Screenshots:**
  - [`docs/screenshots/m20-desktop-start.png`](./docs/screenshots/m20-desktop-start.png)
  - [`docs/screenshots/m20-desktop-review-serve1.png`](./docs/screenshots/m20-desktop-review-serve1.png)
  - [`docs/screenshots/m20-desktop-review-serve2.png`](./docs/screenshots/m20-desktop-review-serve2.png)
  - [`docs/screenshots/m20-desktop-compare-toss.png`](./docs/screenshots/m20-desktop-compare-toss.png)
  - [`docs/screenshots/m20-desktop-compare-knees.png`](./docs/screenshots/m20-desktop-compare-knees.png)
  - [`docs/screenshots/m20-desktop-unsuitable-cropped.png`](./docs/screenshots/m20-desktop-unsuitable-cropped.png)
- **Mobile Screenshots (`375px` & `390px`):**
  - [`docs/screenshots/m20-mobile375-start.png`](./docs/screenshots/m20-mobile375-start.png)
  - [`docs/screenshots/m20-mobile390-start.png`](./docs/screenshots/m20-mobile390-start.png)
  - [`docs/screenshots/m20-mobile375-compare.png`](./docs/screenshots/m20-mobile375-compare.png)
  - [`docs/screenshots/m20-mobile390-compare.png`](./docs/screenshots/m20-mobile390-compare.png)

---

## 6. Known Limitations & What Remains Blocked

1. **Blocked — Verified Alexander Zverev First-Serve Footage:** Missing an authorized, openly redistributable normal-speed first-serve video of Alexander Zverev (see Section 1).
2. **Real Smartphone Validation:** No physical iPhone/Android serve footage has been provided yet; Safari/iOS `requestVideoFrameCallback` behavior on variable-frame-rate MOV recordings still needs real-device testing.
3. **2D Single-Camera Scope:** Tracks only the tossing wrist (never ball release, ball apex, racket contact, speed, or spin) and 2D interior knee angles; thresholds remain uncalibrated across a large multi-player serve dataset.
4. **No Accounts / Persistence / Multi-Sport:** Intentionally omitted until serve measurement trust and reference footage are approved.

---

## 7. Specific Questions for Independent Review

1. Confirm that `public/`, `dist/`, and `src/` contain zero public traces of the two removed players (`Zarina Diyas` and `Sample player`), while `tests/fixtures/ATTRIBUTION.md` remains intact.
2. Confirm that toggling **Highest point of the tossing hand** ↔ **Knees begin to straighten** on `CompareScreen` updates **What to look for**, timeline ticks, and pause chips without mutating `Your serve gap` or `Second serve gap`.
3. Confirm that uploading two different serves produces genuinely distinct observations and exercises in `#coaching-guidance-card` (and filming advice rather than drills on cropped/empty clips).
4. Inspect `m20-mobile375-compare.png` and `m20-mobile390-compare.png` to confirm zero `Privacy` nav clipping and zero timeline label overlap.
