# Replay 360 — Independent Reviewer Guide (`REVIEW.md`)

> **Live Temporary HTTPS Preview (Sanitized `dist/` Only):** [`https://rnadav0425-tech.github.io/replay360/`](https://rnadav0425-tech.github.io/replay360/)
> - **Development Branch / PR:** `review/m1-serve-timing` · [Pull Request #1](https://github.com/rnadav0425-tech/replay360/pull/1) (unmerged — `main` remains at initial setup `92feb8f`)
> - **Deployed Preview Branch:** Orphan `gh-pages` branch built by `scripts/deploy-gh-pages-preview.mjs` containing **only** the 32 sanitized `dist/` artifacts + `.nojekyll`.
> - **How to Verify the Deployed Build:** Tap **Privacy** in the top navigation bar and read `#method-build-info` (`branch · short-sha · UTC timestamp`) — intentionally omitted from the public homepage.
> - **Alexander Zverev First-Serve Lesson Status:** **BLOCKED (did NOT play)** — `src/analysis/verifiedDemoSegment.json` still has `verifiedSegment: null` and zero authorized single-delivery Zverev first-serve footage has been supplied. Kept honestly paused in Serve mode only (never shown in Forehand mode, never substituted).

---

## 1. What Changed in Milestone 2.9 (Reviewable Commits)

1. **Commit 1 (`483495d`) — Serve Comparison Accuracy, Signed Medians & Non-Destructive Set Switching:**
   - **Defensible Set 1 vs Set 2 Pair Selection (`src/analysis/practiceSetComparison.ts`):** Reproduced and fixed the exact case where Set 1 is 3/3 hand-first (`1.00s` hand, `1.35/1.32/1.30s` knees) and Set 2 is 2/3 knees-first (`1.00s` hand, `1.35/0.65/0.70s` knees). Instead of picking Serve 1 from both sets, Replay 360 now picks a clean hand-first serve from Set 1 and a clean knees-first serve from Set 2 (`"See what changed · Set 1 Serve X vs Set 2 Serve Y"`) with an explicit reason. Mixed sets let the player pick their own pair; unclear follow-up sets never promise a verified comparison (`"Inspect unclear serve"` / `"Add another serve"` + honestly labeled unverified side-by-side option).
   - **Accurate Wording & Signed Timing Medians:** Replaced hardcoded `"Six serves"` copy with `"This describes today’s distinct attempts—not a permanent change or a technique grade."` Replaced unsigned `Math.abs()` medians with signed directions (`"Hand first by about 0.40s"` vs `"Knees first by about 0.23s"`), withheld a misleading single median when confirmed normal-speed serves mix opposite orders, showed partial confirmed-speed sample counts (`2 of 3 confirmed normal-speed`), excluded cross-set duplicates cleanly from Set 2 UI counts and two-set recaps, and enriched `In` vs `Net/Long/Wide` outcome banners with each serve’s visible movement order without blaming timing for misses.
   - **Non-Destructive First Set / Next Set Switch (`src/App.tsx`, `src/components/ConsistencyScreen.tsx`):** Replaced destructive baseline restore with `firstSetSlots` + `nextSetSlots` + `activePracticeSetKey` (`#practice-set-switcher`), plus an inline **Choose different serves** pair picker and explicit **Remove Next set** confirmation. Canceling, failed clip loads, editing markers, and returning from Compare preserve both sets.
   - **Permanent Regression Tests (`tests/practiceSetComparison.test.ts`):** 8 tests covering every edge case above.

2. **Commit 2 (`73a2612`) & Commit 3 (`1b78d7c`) — Forehand Review, A/B Contact Compare, Serve/Forehand Entry & Compact Mobile Review:**
   - **Explicit Shot Type & Serve/Forehand Entry (`src/types/forehand.ts`, `src/components/StartScreen.tsx`, `src/components/TopNav.tsx`, `src/App.tsx`):** Added `ShotType = 'serve' | 'forehand'` (Serve default), `"See your shots, frame by frame."`, compact two-option `Serve | Forehand` switcher updating the workspace in place with balanced equal-height desktop columns (`0 px` height diff), shot-specific filming guides and interactive SVG illustrations, zero serve wording in Forehand mode, and non-destructive session switching.
   - **Forehand Review (`src/components/ForehandReviewScreen.tsx`, `src/analysis/forehandAnalyzer.ts`, `src/analysis/forehandPoseHelper.ts`):**
     - **Player-marked:** Contact frame (`Mark near contact`), approximate range (`Between these frames`), hidden contact (`Can’t see contact`), optional ball point tapped on the marked frame with a **magnified loupe offset away from the fingertip/cursor** (`Undo`/`Clear`, automatically invalidated whenever the contact frame moves!), confirmed hitting direction (`Left → Right` / `Right → Left`), handedness, mirroring (instant flip without re-decoding), optional `My reference` tag, and optional `In/Net/Long/Wide/Not sure` tag.
     - **Automatic (on-device pose model, optional & gracefully degradable):** Compact strip of 5 nearby decoded frames (`seeked`-synchronized, flagging duplicate browser frames honestly) and a subtle **vertical hip-midpoint guide** (plus optional hitting-wrist direction note only when visibility `>= 0.55`). Never invents centimeters, never claims automatic ball/racket/spin detection, and stays fully usable if pose fails or hips are obscured.
   - **Forehand A vs B Compare (`src/components/ForehandCompareScreen.tsx`):** Side-by-side equal-size desktop players and instant mobile `Swing A | Swing B` switcher, `Before` / `At my mark` / `After` synchronized checkpoints (shared `±0.16s` real-time offset ONLY when both clips are confirmed normal speed; honest visual alignment when speed is unknown/slow-mo), `Hide guides`, camera-scale/direction mismatch guard, same-delivery guard, and `Why this result?` provenance disclosure.
   - **Compact Mobile Serve Review (`src/components/ReviewScreen.tsx`, `src/styles/theme.css`):** Consolidated duplicated checkpoint thumbnails into one clean set (`.moment-cards`), moved secondary actions & result tags below the video on mobile, and tightened the mobile TopNav so the finding, primary `Replay both in slow motion` button, and full playable video + playback controls all sit in the first `375×812` viewport.
   - **Permanent Regression Tests (`tests/forehandAnalyzer.test.ts`, `tests/forehandFlow.test.tsx`):** 6 new tests (bringing suite to **22 files, `150 / 150` passed**).

---

## 2. Live Hosted HTTPS Preview QA (`https://rnadav0425-tech.github.io/replay360/`)

Tested directly on the deployed GitHub Pages preview in fresh unauthenticated headless Linux Chromium across `1440×900`, `1280×860`, `430×932`, and `375×812`:

| Check | Status | Measured Live Result |
| :--- | :--- | :--- |
| **Build ID under Privacy matches deployed commit** | **PASS** | `#method-build-info` verified on live URL after final deploy |
| **4-viewport responsive layout (`1440`, `1280`, `430`, `375`)** | **PASS** | `0 px` horizontal overflow at all 4 viewports; StartScreen desktop column height diff = **`0 px`** |
| **Forehand Review UI/decoder flow (permitted test clip)** | **PASS (UI/software check)** | Opened directly on `ForehandReviewScreen` without a blocking form; `Mark near contact` extracted `5` distinct adjacent decoded frames (`1.19s`–`1.33s`) and placed verified `#forehand-hip-guide`; ball tap placed `#forehand-ball-dot` and produced plain-English spacing finding |
| **Forehand A vs B Compare (desktop & `375px` mobile)** | **PASS (UI/software check)** | Side-by-side `A` (`MY REFERENCE`) & `B` aligned at marks, `Before` / `At my mark` / `After` stepped cleanly, `Hide guides` worked, mobile `Swing A | Swing B` switcher had `0 px` overflow |
| **Compact mobile Serve Review (`375×812` first viewport)** | **PASS** | Finding headline, lime `Replay both in slow motion` CTA, entire playable video, timeline, and playback controls fit in the first `812 px` phone screen (`duplicateStripGone: true`, `overflow: false`) |
| **Non-destructive First set / Next set switcher** | **PASS** | Switched `First set` ↔ `Next set` cleanly preserving both sets (`non_destructive_switch_ok: true`) |
| **Privacy network audit** | **PASS** | `1` self-hosted model fetch, **`0`** external non-GitHub requests during test session, `leaked_filename: false`, `page_errors: []` |
| **Physical phone test (iOS Safari / Android Chrome)** | **NOT TESTED** | Automated browser checks used headless Linux Chromium at simulated phone widths (`375×812`, `430×932`) — **not** a physical iPhone/Android device. |

---

## 3. Honest Validation Footage Inventory & Private Forehand Filming Checklist

- **Serve recordings in excluded `tests/fixtures/`:** Still `2` genuine independent serve videos (`sample-serve-side-view.mp4`, `pro-serve-zarina-diyas-wimbledon.mp4`).
- **Real forehand recordings in repo:** **`0` genuine forehand clips** exist in `tests/fixtures/` yet. The live browser Forehand QA above exercised decoding, frame stepping, hip-guide pose alignment, ball tapping, and A/B comparison using a permitted side-view clip strictly for **software/UI verification** — **NOT** real-world forehand accuracy validation.
- **Short private filming checklist for validating Forehand Review on court:**
  1. Prop your phone steadily to the **side** of the baseline (no panning) showing your full body, racket swing, bounce if possible, and clear space in front of your body.
  2. Film **two genuinely different forehands** from that exact same camera position (e.g., one that felt clean/in front and one that felt late/jammed) at 60 fps if available.
  3. Open the live preview on your phone (never upload personal footage to GitHub), select **Forehand**, pick your clip, confirm hitting direction, mark near contact + tap the ball on both swings, and check A vs B.

---

## 4. Alexander Zverev First-Serve Lesson (Still Blocked)

- **Did the Zverev first-serve lesson play?** **No — BLOCKED.** No authorized single-delivery Alexander Zverev first-serve clip has been supplied, and the TennisUnleashed YouTube embed remains blocked by error `150/101`.
- **Single action needed from founder to unblock:** Supply (or approve licensing via [`https://www.tennisunleashed.net/contact/`](https://www.tennisunleashed.net/contact/)) one continuous Alexander Zverev first-serve MP4 cleared for interactive web playback, replay, and two freeze-frame checkpoints.

---

## 5. Automated Verification & Public-Safe Screenshots

- **`npm run lint`:** `0` warnings, `0` errors (`oxlint`)
- **`npm run test:run`:** **22 test files, `150 / 150` passed** (Vitest)
- **`npm run build`:** Passed (`pose_landmarker_full.task` SHA-256 verified, `tsc -b && vite build`)

Public-safe screenshots committed to `docs/screenshots/` (permitted test material only):
- [`docs/screenshots/m29-start-serve-1280.png`](./docs/screenshots/m29-start-serve-1280.png) & [`docs/screenshots/m29-start-forehand-1280.png`](./docs/screenshots/m29-start-forehand-1280.png) & [`docs/screenshots/m29-start-forehand-375.png`](./docs/screenshots/m29-start-forehand-375.png) — Balanced Serve / Forehand entry screen
- [`docs/screenshots/m29-forehand-contact-1280.png`](./docs/screenshots/m29-forehand-contact-1280.png) & [`docs/screenshots/m29-forehand-contact-375.png`](./docs/screenshots/m29-forehand-contact-375.png) — Contact-frame marking, 5 adjacent decoded frames, vertical hip line, and player-marked ball point
- [`docs/screenshots/m29-forehand-compare-1280.png`](./docs/screenshots/m29-forehand-compare-1280.png) & [`docs/screenshots/m29-forehand-compare-375.png`](./docs/screenshots/m29-forehand-compare-375.png) — Forehand A vs B synchronized comparison (side-by-side desktop & instant A/B mobile switch)
- [`docs/screenshots/m29-mobile-review-375-viewport.png`](./docs/screenshots/m29-mobile-review-375-viewport.png) — Compact `375×812` first viewport on Serve Review (finding + replay + full playable video visible immediately)
- [`docs/screenshots/m29-serve-sets-1280.png`](./docs/screenshots/m29-serve-sets-1280.png) — Non-destructive First set / Next set switcher and defensible comparison CTA
