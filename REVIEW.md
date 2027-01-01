# Replay 360 — Independent Review Guide (Milestone 1.8: Synchronized Comparison With Zarina Diyas)

> **Repository visibility:** **PUBLIC** (`https://github.com/rnadav0425-tech/replay360`)  
> **Active review branch:** `review/m1-serve-timing`  
> **Open Pull Request:** https://github.com/rnadav0425-tech/replay360/pull/1 (not merged into `main`)  
> **Privacy rule:** Never commit personal athlete videos, identifying filenames, or private recordings to this public repository.

---

## 1. Milestone Summary

Milestone 1.8 lets an athlete upload a serve, click one prominent **Compare with Zarina Diyas** button on their review, and watch both serves move continuously in synchronized motion—without starting over, merging into `main`, deploying publicly, or adding accounts, dashboards, technique scores, more sports, or a coaching chatbot.

### What Was Built
1. **Pure Time-Shift Synchronization Engine (`src/analysis/comparisonSync.ts`):**
   - `computeComparisonSyncPlan`: aligns **`Your serve`** and **`Zarina Diyas`** using a constant time shift (`userAnchorSec - refAnchorSec`) at either **`Sync at tossing hand`** (default) or **`Sync at knees`**. **Never stretches or warps** either athlete's playback speed.
   - Restricts playback strictly to the **shared time overlap** `[sharedMinRelSec, sharedMaxRelSec]` inside both clips' trim windows so unequal clip lengths play cleanly without frozen frames.
   - `computeComparisonResolutionThresholdMs`: combines both clips' real frame spacing (handling differing frame rates such as 60 fps vs 24 fps) so small timing differences below the combined frame-rate floor are honestly labeled *"too close to distinguish at these frame rates."*
   - `buildComparisonInsight`: writes ONE clickable plain-English sentence grounded strictly in the observed numbers from both clips, plus ONE grounded next step (*"Record three more serves from this same angle and check whether the same timing repeats."*), explicitly noting that a difference from one tour player on one serve is not a mistake. Refuses to invent a comparison when an event is missing.
2. **Dedicated Synchronized Comparison Screen (`src/components/CompareScreen.tsx`, `src/App.tsx`, `src/components/ReviewScreen.tsx`, `src/components/TopNav.tsx`):**
   - Added one prominent **Compare with Zarina Diyas** button to user serve reviews (`!video.isBundledSample`). Clicking it runs `pro-serve-zarina-diyas-wimbledon.mp4` through the exact same on-device MediaPipe `runServeAnalysisPipeline` (zero hardcoded timestamps) with real progress and Cancel support, caching the reference result in memory for the current tab session.
   - **Layout:** Side-by-side on desktop (`1280×800`, `0px` overflow) and stacked on mobile (`375×812`, `0px` overflow) with **both videos and shared playback controls simultaneously visible in the mobile viewport**.
   - **Continuous motion & shared controls:** Both `<video>` elements play continuously at identical `playbackRate` (`1x`, `0.5x`, `0.25x`) with gentle rAF drift locking, one shared **Play / Pause** button (`Space`), shared scrubber with `Sync` / `You` / `Pro` markers, **Sync at tossing hand** / **Sync at knees** toggle, and optional **Hide highlights** / **Show highlights** (`H`) that follow the active wrist or knee and vanish via `selectSynchronizedFrame` whenever tracking is unreliable or stale.
   - **Clickable difference sentence & inline manual marking:** Clicking the difference sentence jumps to and replays the exact shared sequence in `0.25x` slow motion. When a moment couldn't be verified automatically, inline manual marking lets the athlete scrub their clip, mark the moment by eye, label it **`Manually marked`**, and compare without claiming automatic verification.
3. **Deterministic Per-Clip Tracker Reset (`src/analysis/pipeline.ts`):**
   - During live comparison testing, analyzing Zarina Diyas immediately after another clip on a reused `PoseLandmarker` shifted her tossing-hand peak by 1 frame (`0.96s` vs `0.92s`) due to internal MediaPipe `VIDEO`-mode temporal smoothing. Passing `forceFreshInstance: true` per clip eliminated cross-clip drift completely (`0.92s` / `1.46s` every time).

---

## 2. Pre-Comparison Independent Repeatability Rerun (Production Build, Actual Browser UI)

Before adding any comparison code, both bundled clips were rerun independently against the production bundle served on `http://localhost:4173` in real Google Chrome — including uploading the original 63-frame clip through the actual **Choose video** file input (`#input-video-file` -> Setup -> **Analyze serve**), 3× normally (`1×` CPU) and 3× deliberately slowed (`4×` and `6×` CDP CPU throttling):

### A. Original 63-Frame Clip (`sample-serve-side-view.mp4`, `2.52s`, `25 fps`) via **Choose video**

| Run | Mode (CPU Throttle) | Unique Frames | Dup Skipped | Largest Gap (Med / Min–Max) | Timestamp Mode | Processing Time | Toss Peak (ref `1.52s`) | Knees Straighten (ref `1.84s`) | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Normal 1 | `1×` | **63 / 63** | 94 | **40 ms** (`40 / 40–40`) | `Media PTS` | `10,987 ms` | **`1.52s`** (`+0 ms`) | **`1.84s`** (`+0 ms`) | PASS |
| Normal 2 | `1×` | **63 / 63** | 94 | **40 ms** (`40 / 40–40`) | `Media PTS` | `10,267 ms` | **`1.52s`** (`+0 ms`) | **`1.84s`** (`+0 ms`) | PASS |
| Normal 3 | `1×` | **63 / 63** | 94 | **40 ms** (`40 / 40–40`) | `Media PTS` | `9,794 ms` | **`1.52s`** (`+0 ms`) | **`1.84s`** (`+0 ms`) | PASS |
| Slow 1 | `4×` | **63 / 63** | 94 | **40 ms** (`40 / 40–40`) | `Media PTS` | `21,004 ms` | **`1.52s`** (`+0 ms`) | **`1.84s`** (`+0 ms`) | PASS |
| Slow 2 | `4×` | **63 / 63** | 94 | **40 ms** (`40 / 40–40`) | `Media PTS` | `20,424 ms` | **`1.52s`** (`+0 ms`) | **`1.84s`** (`+0 ms`) | PASS |
| Slow 3 | `6×` | **63 / 63** | 94 | **40 ms** (`40 / 40–40`) | `Media PTS` | `26,703 ms` | **`1.52s`** (`+0 ms`) | **`1.84s`** (`+0 ms`) | PASS |

### B. Featured Pro Clip (`pro-serve-zarina-diyas-wimbledon.mp4`, `2.54s`, `23.976 fps`, 61 frames) via **Watch Zarina Diyas serve**

| Run | Mode (CPU Throttle) | Unique Frames | Dup Skipped | Largest Gap (Med / Min–Max) | Timestamp Mode | Processing Time | Toss Peak (ref `0.92s`) | Knees Straighten (ref `1.42s–1.50s`) | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Normal 1 | `1×` | **61 / 61** | 98 | **42 ms** (`42 / 42–42`) | `Media PTS` | `10,097 ms` | **`0.92s`** (`+0 ms`) | **`1.46s`** (≤1 frame) | PASS |
| Normal 2 | `1×` | **61 / 61** | 98 | **42 ms** (`42 / 42–42`) | `Media PTS` | `10,593 ms` | **`0.92s`** (`+0 ms`) | **`1.46s`** (≤1 frame) | PASS |
| Normal 3 | `1×` | **61 / 61** | 98 | **42 ms** (`42 / 42–42`) | `Media PTS` | `10,393 ms` | **`0.92s`** (`+0 ms`) | **`1.46s`** (≤1 frame) | PASS |
| Slow 1 | `4×` | **61 / 61** | 98 | **42 ms** (`42 / 42–42`) | `Media PTS` | `21,026 ms` | **`0.92s`** (`+0 ms`) | **`1.46s`** (≤1 frame) | PASS |
| Slow 2 | `4×` | **61 / 61** | 98 | **42 ms** (`42 / 42–42`) | `Media PTS` | `20,701 ms` | **`0.92s`** (`+0 ms`) | **`1.46s`** (≤1 frame) | PASS |
| Slow 3 | `6×` | **61 / 61** | 98 | **42 ms** (`42 / 42–42`) | `Media PTS` | `27,462 ms` | **`0.92s`** (`+0 ms`) | **`1.46s`** (≤1 frame) | PASS |

**Result:** **12 / 12 runs** decoded 100% of unique source frames with `0 ms` spread across normal and `4×`/`6×` throttled CPU runs and `0` JS/HTTP errors.

---

## 3. Automated Test & Build Results

All checks ran cleanly on the final tree with the SHA-256 model checksum check untouched (`4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad`):

| Check | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | **PASS** — 0 warnings, 0 errors (36 files) |
| Unit, Sync & UI Tests | `npm run test:run` | **PASS** — **63 / 63** tests across 8 suites (`serveTimingDetector` 23, `uiWorkflows` 14, `frameExtractor` 9, `comparisonSync` 4, `filtering` 4, `videoLoader` 4, `geometry` 3, `poseEngine` 2) |
| Production Build + Checksum | `npm run build` | **PASS** — `sync-assets.mjs` verified `pose_landmarker_full.task` SHA-256; clean `tsc -b && vite build` |

New Milestone 1.8 automated tests cover:
- Constant time-shift synchronization at tossing hand and knees (verifying 1:1 rhythm with zero stretching)
- Unequal clip lengths and trim windows (playing strictly the shared time overlap)
- Missing user events (refusing to fabricate a comparison, disabling unavailable sync anchor, exposing inline manual marking)
- Manual corrections (labeling user overrides `Manually marked` / `using your manual marker` and unlocking comparison)
- Differing frame rates (60 fps vs 24 fps combined resolution floor flagging near-ties as too close to distinguish while detecting clear differences)
- Review CTA presence (`Compare with Zarina Diyas` shown on user serves, hidden on Zarina Diyas's bundled demo itself) and shared speed/playback controls

---

## 4. Live Comparison Demonstration (Public Cleared Clips — Desktop & Mobile)

Demonstrated end-to-end in real Chrome against `http://localhost:4173` by uploading `public/samples/sample-serve-side-view.mp4` (`Your serve`: toss `1.52s`, knees `1.84s`, `+0.32s`) through **Choose video** and comparing against `public/samples/pro-serve-zarina-diyas-wimbledon.mp4` (`Zarina Diyas`: toss `0.92s`, knees `1.46s`, `+0.54s`, analyzed live on-device in `10.2s`):

- **Synchronized motion verified:** Both `<video>` elements played continuously (`uPaused: false`, `rPaused: false`) at identical playback rates (`0.5x`, `0.25x`, `1x`) maintaining constant time-shift `uTime - rTime ≈ 0.60s` across the `1.92s` shared overlap window.
- **Sync at tossing hand (`0.00s`):** `Your serve` at `1.52s` aligned frame-for-frame with `Zarina Diyas` at `0.92s`.
- **Sync at knees (`0.00s`):** `Your serve` at `1.84s` aligned frame-for-frame with `Zarina Diyas` at `1.46s`.
- **Observed difference sentence (clickable):** *"After your tossing hand reached its highest point, your knees started straightening about 0.22 seconds sooner than in this example."* Clicking it jumped to the shared toss-to-knee sequence at `0.25x` slow motion.
- **Grounded next step:** *"Record three more serves from this same angle and check whether the same timing repeats."* + *"A difference from one tour player on one serve is not a mistake—every server has their own rhythm."*
- **Mobile viewport (`375×812`):** `overflowPx: 0`, `bothVideosAndControlsInViewport: true` (`Your serve` bottom `415px`, `Zarina Diyas` bottom `641px`, shared playback deck `649px–750px` inside `812px` viewport height).
- **Continuous recordings (cleared open-license footage only):**
  - **Desktop (`1280×800`, 2.02 MB H.264 MP4):** [`docs/recordings/m18-compare-desktop.mp4`](docs/recordings/m18-compare-desktop.mp4)
  - **Mobile walkthrough (`375×812`, 732 KB H.264 MP4):** [`docs/recordings/m18-compare-mobile.mp4`](docs/recordings/m18-compare-mobile.mp4)
- **Screenshots (`docs/screenshots/`):**
  - `m18-desktop-compare-toss.png` (side-by-side toss peak sync `1.52s` vs `0.92s`)
  - `m18-desktop-compare-knees.png` (side-by-side knee straightening sync `1.84s` vs `1.46s`)
  - `m18-mobile-compare.png` (`375×812` stacked view showing both players + shared controls together)
  - `m18-mobile-compare-insight.png` (mobile clickable difference sentence + grounded next step)

---

## 5. Honest Limitations & What Remains Untested

1. **No physical phone footage tested yet:** There is no real iPhone/Android phone recording available on this remote Linux VM, so real iOS Safari (`.MOV`/`.MP4`, 60/120 fps VFR, dual-`<video>` playback sync on iOS Safari) and Android Chrome have **not** been tested on physical mobile hardware yet. Use the local test procedure in Section 6 to test your own phone serve without uploading or committing private footage.
2. **MediaPipe SDK initialization ping (`odml.pa.googleapis.com/v1/log`):** During Chrome network auditing after switching to `forceFreshInstance: true`, MediaPipe's `@mediapipe/tasks-vision` WASM runtime emitted an internal SDK init request to `https://odml.pa.googleapis.com/v1/log`. **Zero video bytes, frames, landmarks, or athlete data are ever sent** (all video decoding and pose inference stay 100% on-device and work offline when blocked), and Replay 360 itself makes zero external requests.
3. **Dual-video iOS Safari quirk to watch for on physical phones:** Both `<video>` elements use `playsInline` and `muted` (which satisfies iOS Safari inline playback rules), plus a clear **Play comparison** fallback if autoplay is blocked. Real-device iOS Safari testing is still needed to verify dual-video rAF drift lock latency on iPhones.
4. **Prior M1.6/M1.7 caveats still apply:** Semi-transparent net-mesh visibility overconfidence remains open; paused deterministic decoding takes ~10s normal / ~21–27s under `4×–6×` CPU throttling for a 2.5s clip; single-camera 2D landmarks only (no ball apex, racket contact, 3D reconstruction, or coaching prescriptions).

---

## 6. Local Phone-Testing Procedure (Keep Personal Video 100% Off GitHub)

Run locally on your own computer to compare your own phone serve with Zarina Diyas without sending any video anywhere:

```bash
git fetch origin
git checkout review/m1-serve-timing
git pull
npm install
npm run setup:assets
npm run build
npm run preview -- --host
```

1. Open the local network URL printed in your terminal on your computer or phone (same local Wi-Fi).
2. Keep your personal serve recording outside this repository (or inside `.gitignore`'d `local-test-videos/` — **never** run `git add` on personal videos).
3. Tap **Choose video**, trim to one serve, choose your racket hand, and tap **Analyze serve**.
4. Inspect your own serve first, then tap **Compare with Zarina Diyas** to watch both serves move continuously in sync at tossing hand and knees, test `1x` / `0.5x` / `0.25x`, tap the difference sentence to replay the sequence, and test manual marking if a moment couldn't be verified automatically.

---

## 7. Questions for Independent Review (ChatGPT)

1. Does `computeComparisonSyncPlan` / `mapRelativeToClipTimes` in `src/analysis/comparisonSync.ts` guarantee pure constant time-shift alignment (zero time-stretching) and strict shared-overlap clamping across unequal trim windows, inverted timing orders, and missing events?
2. Is `computeComparisonResolutionThresholdMs` (`max(50, round((userFrameMs + refFrameMs) * 0.85))`) appropriately conservative for differing frame rates (e.g., 60 fps vs 24 fps, or 15 fps vs 24 fps)?
3. In `CompareScreen.tsx`, does the rAF drift guard (`|rEl.currentTime - clampedRefTime| > 0.055`) keep dual continuous playback smooth across `1x`, `0.5x`, and `0.25x`, and are there any edge cases when switching anchors or manually marking a missing event mid-playback?
4. Does `pipeline.ts` (`forceFreshInstance: true`) cleanly resolve cross-clip temporal state leakage without introducing memory leaks across repeated comparisons in the same tab?
