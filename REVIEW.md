# Replay 360 — Independent Reviewer Guide (`REVIEW.md`)

> **Latest Work (Rally Review Draft — Local / Branch Only, NOT Published to `gh-pages` Yet):**
> - **Branch:** `review/m1-serve-timing` · [Pull Request #1](https://github.com/rnadav0425-tech/replay360/pull/1) (`main` untouched; public `gh-pages` preview intentionally kept at M3.0 `b33b0dd` because this draft did not publish a new public deployment).
> - **How to Open This Draft Locally:** Pull `review/m1-serve-timing`, run `npm install && npm run build && npm run preview`, and open `http://localhost:4173/`.
> - **Alexander Zverev First-Serve Lesson Status:** **Still BLOCKED** — `src/analysis/verifiedDemoSegment.json` remains `null`, untouched in this run, and kept quietly paused in Serve mode only (never shown in Forehand or Rally).

---

## 0. Rally Review & All Shots Library Handoff (Draft Ready to Try)

### What Works End-to-End
1. **Homepage Entry (`StartScreen.tsx`, `TopNav.tsx`):**
   - Added **Rally** alongside **Serve** and **Forehand** (`Serve · Forehand · Rally`, comfortable full-width 3-column grid on mobile without shrinking text) and a small **All shots** link directly below it.
   - Selecting **Rally** switches the main action to **Open a rally video** (plus phone camera record) with `"Play your video and mark each shot you hit."`
2. **Organized Shot Library (`src/data/shotLibrary.ts`, `src/components/AllShotsPanel.tsx`):**
   - Single canonical list shared by the homepage **All shots** panel and Rally’s **More** button (zero conflicting names).
   - Grouped into **Serves** (Serve + Flat, Slice, Kick, Underarm), **Groundstrokes** (Forehand, Backhand + One-handed, Two-handed, Backhand slice), **Returns** (Forehand return, Backhand return), **Net play** (Volley, Overhead smash + Forehand volley, Backhand volley, Half-volley, Swinging volley), **Specialty shots** (Approach shot, Drop shot, Lob + Passing shot, Tweener), and **Other / Not sure**.
   - Common choices are immediately visible; extra variations stay collapsed per group until opened.
   - Includes `"Serve and forehand have guided review. You can mark and replay the other shots."` Selecting Serve or Forehand from the homepage switches to guided review; selecting any other shot switches to Rally with that label ready to mark. Selecting any shot inside Rally saves it as **one** shot (e.g., `Backhand slice`) and keeps you in the rally.
3. **Mixed-Shot Rally Timeline & Filtered Replay (`src/analysis/rallyTimeline.ts`, `src/components/RallyReviewScreen.tsx`):**
   - **Fast marking:** Tapping **Mark shot** pauses immediately and locks the exact timestamp tapped. Quick one-tap choices (**Serve, Forehand, Backhand, Volley, Overhead, More**, plus **Cancel**) appear cleanly **below** the video (verified never covering the video on desktop or `375px` phone). If the video was playing when tapped, saving a label resumes playback right away.
   - **Chronological ordering & edits:** Supports unlimited shots (no 4-swing cap), always sorts in chronological video order even when scrubbing backward to add an earlier shot, guards against accidental double taps (`<= 0.35s`) by offering to update the existing mark instead of trapping the player, and supports changing labels, moving a mark to the current time, and deleting mistakes.
   - **Short bounded replay & dynamic filters:** Tapping any row replays `[max(0, t - 1s), min(duration, t + 1s)]` inside the existing `<video>` element (clamped cleanly near `0s` and end of clip), highlights the active row, and provides **Normal playback**. Once more than one shot type is marked, compact filters appear based **only** on marked shots (e.g., `All 5`, `Forehand 2`, `Serve 1`, `Backhand slice 1`, `Volley 1`) with **Watch N in order** plus reliable **Prev / Next** shot stepping (so mobile autoplay limits never strand playback).
   - **Clean replacement:** Replacing the rally video clears all previous marks and releases the prior object URL so old marks never carry over. Existing Serve and Forehand sessions stay completely separate and intact.

### What Still Requires Manual Input & What Was Skipped
- **Manual marking:** Marking when you swing and picking the shot label is 100% manual (`"Moments you chose"` — never claimed as automatic ball contact or shot recognition).
- **Automatic swing suggestions (`Find possible swings`): SKIPPED intentionally.** The repository has **0** genuine rally recordings in `tests/fixtures/` to validate automatic pose-based swing proposals on real points. Per product discipline, no unvalidated automatic suggestion button, fake loading screen, or guessed labels were added to the UI.
- **Not built in this draft:** No multi-player tracking, scorekeeping, video export/rendering, accounts, cloud uploads, or new public `gh-pages` deployment.

### Verification (Local Production Build + Automated Suite)
- **`npm run lint`:** `0` warnings, `0` errors
- **`npm run test:run`:** **25 test files, `163 / 163` passed** (including `tests/rallyTimeline.test.ts` and `tests/rallyFlow.test.tsx`)
- **`npm run build`:** Passed (`pose_landmarker_full.task` SHA-256 verified, `tsc -b && vite build`)
- **Local Playwright Browser QA (`http://localhost:4173/` at `1280×860` & `375×812`):** Tested the full Rally flow using a local `25s` synthetic test clip (software/controls QA only — **not** tennis recognition proof): verified `menuBelowVideo: true`, `0 px` horizontal overflow, 6 shots marked out of order → chronological sort → edit label via `More…` → delete mistake → filter to `Forehand 2` → bounded replay (`4.21s`, `10.20s`) → restore `All 5` → replace video (`0` carried marks) → Serve & Forehand entry regressions passed with `0` console/page errors.

### One Simple Test With Your Own Phone Recording
1. Run `npm run build && npm run preview` on your computer (or open the local preview URL on your phone on the same Wi-Fi with `npm run preview -- --host`), switch to **Rally**, and tap **Open a rally video** with one 15–30 second point clip.
2. Press **Play**, tap **Mark shot** as you hit at least 4–5 shots (including 2 forehands and 1 other shot), tap **Forehand 2** in the filter bar, and tap **Watch 2 Forehand in order** (or **Prev / Next**) to jump straight between just your forehands.

---

## 1. Previous Milestone: Milestone 3.0 (Live Public Preview `b33b0dd`)

1. **Commit 1 (`b50462c`) — Real Decoded Frame Stepping, Frame-ID Ball Binding, Upright Camera Math & Post-Replay Guide Truth:**
   - **Presentation-Order Decoded Frame Stepping (`src/analysis/forehandPoseHelper.ts`, `src/components/ForehandReviewScreen.tsx`):** Eliminated hardcoded `1/30s` stepping across `Prev`/`Next`, the nearby strip, and `Between these frames`. Uses a bounded `requestVideoFrameCallback` pass in presentation order (with adaptive seek fallback and honest approximate labels when exact cadence cannot be verified) to step through actual neighboring decoded frames across `24`, `30`, `60`, `120` fps & VFR.
   - **Stable Frame-ID Binding (`src/types/forehand.ts`, `src/analysis/forehandAnalyzer.ts`):** Every confirmed mark, thumbnail, ball dot, and pose snapshot carries a stable `frameId` (`buildDecodedFrameId`). Stepping forward by `1/240s` (`4.17ms`) to a different decoded frame immediately clears any stale ball point, while two seeks landing on the exact same decoded frame preserve it. `Between these frames` captures and displays BOTH actual bounding frames (`intervalEndSec`, `intervalEndFrameId`, `intervalEndThumbnailDataUrl`).
   - **Aspect-Consistent Upright Image Math & Camera View Guards (`src/analysis/forehandAnalyzer.ts`):** Converted horizontal ball-to-hip offset and vertical torso height into consistent upright image units `(signedOffsetNormX * getUprightVideoAspect(video)) / torsoHeightNorm` so `1280×720` landscape and `720×1280` portrait encodings with equal pixel ratios produce identical spacing. Never assumes a default torso height when `torsoHeightNorm` is null, flags rear/front camera angles via hip/shoulder horizontal spans, applies a perturbation-aware uncertainty margin, and requires explicit `"Same side view as reference?"` confirmation (`Yes` / `Different view` / `Not sure`) when comparing separate video files.
   - **Edge-Safe Loupe, Hand-Switch Wrist Clearing & Post-Replay Compare Truth (`ForehandReviewScreen.tsx`, `ForehandCompareScreen.tsx`):** Fixed magnifier loupe crosshair clamping near all 4 video edges (`computeEdgeSafeLoupeGeometry`), cleared stale right/left wrist trajectories on hand switch (`updateForehandDominantHand`), measured real panel aspect ratios with `ResizeObserver`, and bound Compare guides to the actual displayed video time so guides stay hidden after `Preview both` stops until the player taps **`Return to my marks`**.

2. **Commit 2 (`ad743a9`) — One-Recording Multi-Swing Picker (`6s → 19s`), Signature Hold-to-Compare, Practice Takeaway & Local Coach Recap:**
   - **Full-Timeline vs. Swing-Window Separation (`src/components/ForehandTimelinePicker.tsx`, `src/App.tsx`):** On long recordings (tested on a `25s` clip with Reference at `6.0s`), tapping **Mark another swing in this video** / **Mark next swing** opens the full `0..durationSec` timeline with discreet markers for already-marked swings and one big **`Mark this swing`** CTA — letting the player scrub directly to `19.0s` without being trapped in an earlier sub-window, with instant duplicate-overlap protection (`<= 0.45s`).
   - **Signature "Hold to Compare" (`src/components/ForehandCompareScreen.tsx`):** Single large player with preloaded Reference & active follow-up layers so pressing & holding **`Hold to see Reference`** (or pressing `R` on desktop, or tapping the accessible **`Switch to Swing X`** toggle) flips instantly with **`0 px` layout shift** and zero blank flash. Handles `pointerup`, `pointercancel`, window release, blur, and tab hide cleanly. Desktop also toggles freely between **Hold / Flip** and **Side by side**.
   - **1 Reference + Up to 3 Follow-Ups & Local Coach Recap (`src/analysis/forehandPracticeSet.ts`, `src/visualization/practiceRecap.ts`):** Enforces a single active `"My reference"` dynamically without reordering footage or editing marks, summarizes 2–3 follow-ups honestly right above the player (e.g., `"Two of your next three marks look close to your reference. Swing 4 looks different."` + direct `"Show Swing 4"` jump), treats 1 follow-up as a single comparison (never a trend), supports **Try another set (keep reference)**, and exports a privacy-safe local **Coach Recap** (text + PNG preview with frame images **OFF** by default and zero filenames/uploads).

3. **Commit 3 (`4f64c1f` + final polish) — Balanced Desktop StartScreen, Single-Row Strip, Dynamic Title & Privacy Copy:**
   - Removed artificial desktop card stretching (`align-items: start`, removed `marginTop: 'auto'` on the privacy note) eliminating the empty dark void on the StartScreen left card.
   - Switched nearby decoded frames to a single horizontal scrollable row (no 2-row wrapping on mobile), added portrait-friendly stage sizing + paused zoom (`1×`/`1.75×`/`2.5×` + `Reset view`), added inline `"Which way are you hitting?"` near the video, tucked low-frequency controls into collapsible `Swing settings`, updated `TopNav` compare tab to `Compare`, added dynamic `document.title`, and updated Privacy & How It Works to cover both Serve and Forehand honestly.

---

## 2. Live Hosted HTTPS Preview QA (`https://rnadav0425-tech.github.io/replay360/`)

Tested directly on the deployed GitHub Pages preview in fresh unauthenticated headless Linux Chromium:

### A. Multi-FPS Engineering Video Frame-Stepping Check (Synthetic Frame-Numbered MP4s — Software/Decoder Test Only)

| Engineering Test Clip | Expected Frame Step | Discovered Cadence UI | Observed `Next` Step Deltas (ms) | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **`24 fps`** (`eng-24fps.mp4`) | `41.67 ms` | `1 frame (~24 fps)` | **`41.67, 41.67, 41.67`** | Exact single-frame stepping |
| **`30 fps`** (`eng-30fps.mp4`) | `33.33 ms` | `1 frame (~30 fps)` | **`33.33, 33.33, 33.33`** | Exact single-frame stepping |
| **`60 fps`** (`eng-60fps.mp4`) | `16.67 ms` | `1 frame (~60 fps)` | **`16.67, 16.67, 16.67`** | Exact single-frame stepping; 1-frame move cleared old ball dot (`true`) |
| **`120 fps`** (`eng-120fps.mp4`) | `8.33 ms` | `1 frame (~120 fps)` | **`8.33, 8.33, 8.33`** | Exact single-frame stepping (never forced to 30 fps) |
| **`240 fps`** (`eng-240fps.mp4`) | `4.17 ms` | `1 frame (~60 fps)` | **`12.50, 16.67, 16.67`** | Headless Chromium 60 Hz display compositor caps `rVFC` presentation at ~60 Hz; reported honestly as `~60 fps` rather than faking 240 fps |
| **`VFR`** (`eng-vfr.mp4`) | Variable | `1 frame (~60 fps)` | **`17.00, 16.67, 16.67`** | Reads actual presentation timestamps without fixed-duration assumption |
| **`Portrait 60 fps`** (`eng-portrait-60fps.mp4`) | `16.67 ms` | `1 frame (~60 fps)` | **`50.00, 16.67, 16.67`** | Portrait `9:14` stage renders cleanly without stretching |

> **Honest Distinction:** The 7 clips above are locally generated frame-numbered engineering MP4s (stored outside the repo, never committed to `public/`). They verify browser decoding, frame-step accuracy, and frame-ID ball-dot binding — **NOT** real-world forehand accuracy.

### B. Live End-to-End Workflow & Multi-Viewport Checks

| Check | Status | Measured Live Result |
| :--- | :--- | :--- |
| **Build ID under Privacy matches deployed HEAD commit** | **PASS** | Verified `#method-build-info` live on GitHub Pages |
| **`25s` clip `6s → 19s → 12.5s` full-timeline multi-swing flow** | **PASS** | Full timeline scrubber `max = 25`, picked Swing 2 at `19.0s` & Swing 3 at `12.5s` without trapping in earlier sub-window |
| **Signature Hold-to-Compare & zero layout shift** | **PASS** | Preloaded Reference & follow-up layers switched with `0 px` width/height shift (`holdZeroShift: true`); verified pointer hold/release + accessible tap switch |
| **Coach Recap modal privacy default** | **PASS** | Frame-stills checkbox defaults to **OFF** (`recapImagesOffByDefault: true`), zero filenames in text summary |
| **Compact mobile Serve Review regression (`375×812`)** | **PASS** | Real serve clip (`sample-serve-side-view.mp4`) analyzed on-device; `videoTop = 282 px` (`<= 300 px`) |
| **5-viewport horizontal overflow (`320×667`, `375×812`, `430×932`, `1280×860`, `812×375`)** | **PASS** | `0 px` horizontal overflow across all 5 viewports |
| **Privacy network & error audit** | **PASS** | `0` page errors, `0` leaked local video/filename requests |
| **Physical phone test (iOS Safari / Android Chrome)** | **NOT TESTED** | Automated browser checks used headless Linux Chromium at simulated phone dimensions — **not** a physical iPhone/Android device. |

---

## 3. Honest Validation Footage Inventory & Zverev Status

- **Real serve recordings in excluded `tests/fixtures/`:** `2` genuine independent serve clips (`sample-serve-side-view.mp4`, `pro-serve-zarina-diyas-wimbledon.mp4`).
- **Real forehand recordings in repo:** **`0` genuine forehand clips** exist yet. Real-court validation requires filming your own forehands locally on your phone (steady side view, full body + ball visible, 60 fps ideal) and testing directly on the live preview (videos stay strictly on-device).
- **Alexander Zverev First-Serve Lesson:** **Still BLOCKED** — `src/analysis/verifiedDemoSegment.json` remains `null` awaiting an authorized single-delivery Zverev first-serve MP4 (or creator licensing via [`https://www.tennisunleashed.net/contact/`](https://www.tennisunleashed.net/contact/)).

---

## 4. Automated Verification & Public-Safe Screenshots

- **`npm run lint`:** `0` warnings, `0` errors (`oxlint`)
- **`npm run test:run`:** **23 test files, `158 / 158` passed** (Vitest)
- **`npm run build`:** Passed (`pose_landmarker_full.task` SHA-256 verified, `tsc -b && vite build`)
- **Screenshots (`docs/screenshots/m30-*.png`):** `m30-start-1280.png`, `m30-forehand-contact-1280.png`, `m30-forehand-contact-375.png`, `m30-forehand-hold-compare-375.png`, `m30-forehand-practice-set-1280.png`, `m30-mobile-serve-review-375.png` (UI + synthetic frame-numbered engineering test clips + existing permitted serve fixture only).
