# Replay 360 — Independent Reviewer Guide (`REVIEW.md`)

> **Latest Work (Rally Review → Compare Two Forehands → Back to Rally — Published to Public Website):**
> - **Live Public Website:** [`https://rnadav0425-tech.github.io/replay360/`](https://rnadav0425-tech.github.io/replay360/) (deployed from `review/m1-serve-timing` via rollback-preserving non-force push to `gh-pages`; verify exact build ID under **Privacy** → `#method-build-info`).
> - **Branch & PR:** `review/m1-serve-timing` · [Pull Request #1](https://github.com/rnadav0425-tech/replay360/pull/1) (`main` untouched; zero force pushes).
> - **Alexander Zverev First-Serve Lesson Status:** **Still BLOCKED** — `src/analysis/verifiedDemoSegment.json` remains `null`, untouched in this run, and kept quietly paused in Serve mode only (never shown in Forehand or Rally).

---

## 0. Rally Review → Compare Two Forehands → Back to Rally

### What Works End-to-End
1. **Shortest Route from Rally to Guided Forehand Comparison (`src/analysis/rallyForehandBridge.ts`, `src/components/RallyReviewScreen.tsx`, `src/App.tsx`):**
   - **Canonical eligibility:** Only standard **Forehand** groundstrokes (`shotId === 'forehand'`) qualify; `forehand_volley`, `forehand_return`, `lob`, and `approach_shot` are never silently pulled into groundstroke comparison.
   - **Progressive discovery without clutter:**
     - `0` forehands: clean Rally player & **Mark shot** focus.
     - `1` forehand: quiet inline hint (`"Mark one more forehand to compare."`), no disabled button or popup.
     - `2` forehands: one lime **`Compare forehands · 0:05 & 0:14`** button (with `<= 0.35s` same-swing protection explaining briefly instead of comparing a swing to itself).
     - `3+` forehands (no 4-swing cap — works across 3, 8, or more forehands): chronological picker inside **My shots** showing timestamps, optional real video stills captured from the player’s own recording (never fabricated placeholders), and 1-tap `1st` / `2nd` swaps that prune immediately if a shot is deleted or relabeled.
   - **Bookmark-first guided 2-step review (`ForehandReviewScreen.tsx`, `ForehandCompareScreen.tsx`):**
     - Rally taps are treated as **bookmarks, never confirmed contact frames** (`provisional: true`, `thumbnailDataUrl: null`, `frameId: null`). Forehand 1 opens paused near its mark inside a clamped `[t - 1.5s, t + 1.5s]` window with `"We opened near your mark (0:05). Choose the clearest frame."`, real decoded frame stepping, `Between these frames`, and `Can’t see contact`.
     - After confirming Forehand 1, one clear **`Review second forehand`** button carries over recording-level settings (`dominantHand`, `isMirrored`, `recordingSpeed`) onto Forehand 2 **without** silently assuming hitting direction.
     - After confirming Forehand 2, one clear **`Compare both forehands`** button opens `ForehandCompareScreen` (Hold/Flip, Side-by-side, `Before` / `At my mark` / `After`, `Hide guides`, `My reference`, behind-baseline non-error message `"You can compare these swings visually, but this angle doesn’t show how far in front you met the ball."`, and 1 grounded practice question).
   - **Effortless, isolated return to Rally:** Temporary comparison state lives strictly in `rallyCompareSession` (never overwriting standalone Forehand or Serve sessions, never revoking Rally’s `objectUrl`). Tapping **`Back to rally`** from Step 1, Step 2, or Compare restores the exact Rally video paused at its saved timestamp with all marks, labels, active filter, and selected pair intact. Replacing the Rally video clears stale marks and comparison state cleanly.
   - **Bonus quick ergonomics:** Rally’s inline `Mark shot` bar includes a 1-tap `Last: [Shot]` pill clearly labeled as the player’s last choice (never a prediction).
2. **Homepage Entry, Organized Shot Library & Filtered Rally Replay (`StartScreen.tsx`, `AllShotsPanel.tsx`, `rallyTimeline.ts`):**
   - **Serve · Forehand · Rally** selector plus **All shots** library directly beneath it, shared identically with Rally’s **More** button.
   - Unlimited chronological rally shot marking, inline edits, double-tap protection (`<= 0.35s`), dynamic filters based only on marked shots, bounded `[t - 1s, t + 1s]` replay, and Prev/Next shot stepping.
3. **Rollback-Safe Non-Force Deployment (`scripts/deploy-gh-pages-preview.mjs`):**
   - Clones existing `origin/gh-pages`, replaces tracked files with the freshly audited `dist/` + `.nojekyll`, creates a normal child commit preserving prior `gh-pages` deployments for rollback, and pushes without `--force`.

### What Still Requires Manual Input & Future Automatic Detection Note
- **Manual marking & contact confirmation:** Marking rally shots and choosing exact contact frames remain 100% manual (`"Moments you chose"` — never claimed as automatic ball contact or shot recognition).
- **Automatic swing suggestions:** Intentionally skipped until validated on real points. To test future automatic swing detection honestly, we need a few steady 15–30 second 60 fps real-court rally recordings (with a full-body side or diagonal view showing multiple distinct groundstrokes and pauses between points) that we have explicit permission to use for local validation.

### Verification (Automated Suite + Production Build + Live Public Website QA)
- **`npm run lint`:** `0` warnings, `0` errors
- **`npm run test:run`:** **26 test files, `170 / 170` passed** (including `tests/rallyForehandBridge.test.ts` and expanded `tests/rallyFlow.test.tsx`)
- **`npm run build`:** Passed (`pose_landmarker_full.task` SHA-256 verified, `tsc -b && vite build`)
- **Browser QA (Desktop `1280×860` & Phone `375×812`):** Verified the full flow (`Rally → mark 5 mixed shots → 1-FH hint → 2-FH Compare forehands → Step 1 bookmark → Step 2 without assumed direction → Compare → Back to rally preserving marks, Forehand filter & paused state → 3rd forehand earlier & nonconsecutive selection with real video stills → cancel halfway → replace video`) using synthetic `25s` and `60fps` engineering clips (software/controls QA only — **not** real tennis recognition proof) with `0` page errors, `0` app console errors, `0` failed requests, and `0 px` horizontal overflow.
- **Physical phone test (iOS Safari / Android Chrome):** **NOT TESTED** in the sandbox — verified in headless Chromium at simulated `375×812` mobile viewport; ready for you to test directly on your own phone via the live link above.

### One Simple Test With Your Own Phone Recording
1. Open [`https://rnadav0425-tech.github.io/replay360/`](https://rnadav0425-tech.github.io/replay360/) on your phone, tap **Rally** → **Open a rally video**, and choose one point recording.
2. **Open Rally → mark two forehands → Compare forehands → Back to rally.**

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
