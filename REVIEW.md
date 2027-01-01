# Replay 360 — Independent Review Guide (Milestone 1.6: "Show Me a Real Serve")

> **Repository visibility:** **PUBLIC** (`https://github.com/rnadav0425-tech/replay360`)  
> **Active review branch:** `review/m1-serve-timing`  
> **Open Pull Request:** https://github.com/rnadav0425-tech/replay360/pull/1 (not merged into `main`)  
> **Privacy rule:** Never commit personal athlete videos, identifying filenames, or private recordings to this public repository.

---

## 1. Milestone Summary

Milestone 1.6 ("Show me a real serve") builds directly on the Milestone 1.5 visual direction without starting over, merging into `main`, deploying publicly, or adding accounts/dashboards/coaching prescriptions/scores/other sports.

### What Was Completed
1. **"Try a real serve" with Cleared Playable Preview (`src/components/StartScreen.tsx`, `src/App.tsx`, `public/samples/`):**
   - Kept **Choose video** as the primary action and **Record** as the secondary action.
   - Added a compact playable `<video>` preview of a real consenting adult serving from a side view alongside a clearly visible **Try a real serve** button.
   - Bundled `public/samples/sample-serve-side-view.mp4` (231 KB, 2.52s, 480×360, 25 fps, 63 frames) trimmed from Wikimedia Commons `File:0SAQUE.ogv` (`Dardo 86 7`, `source={{own}}`, **CC BY-SA 3.0**), documented in [`public/samples/ATTRIBUTION.md`](public/samples/ATTRIBUTION.md).
   - Clicking **Try a real serve** fetches the MP4, constructs a real `File`, runs `loadLocalVideoMetadata`, and executes the exact same on-device MediaPipe `runServeAnalysisPipeline` as a user-selected video — zero hardcoded timestamps or fabricated outputs.
2. **Video-First Review Playback & Clickable Findings (`src/components/VideoStage.tsx`, `src/components/ReviewScreen.tsx`, `src/coaching/evidenceInterpreter.ts`):**
   - Starts with one uninterrupted normal-speed (`1x`) replay of the selected serve (overlays hidden during the initial clean watch) and renders a prominent **Play serve** button over the video if the browser blocks autoplay.
   - Presents two clickable findings — **Tossing hand at its highest** and **Knees begin to straighten**. Tapping either replays the surrounding movement (`±0.35s`) in slow motion (`0.25x`) with only the relevant body part highlighted (toggleable via **Hide highlight** / **Show highlight** or `H`), and **Pause on frame** snaps directly to the estimated frame.
   - Explains what happened in one plain-English sentence based on that clip; when one or both moments are unclear, states which one and why, shows what was verified, and never invents a timing difference or coaching prescription.
   - Fixed a flex-shrink layout bug in `src/styles/theme.css` (`.inspector-scroll > * { flex-shrink: 0; }` and dedicated `.review-footer-actions` bar) so lower drawers (`Adjust markers`, `Details & graphs`) stay fully clickable on shorter desktop viewports.
3. **Four Targeted Bug Fixes + Permanent Regression Tests:**
   - **Blind no-player reveal (`src/components/ReviewScreen.tsx`):** Moved `#blind-comparison-card` (table + classification + **Copy report**) outside the `!showCleanNoPersonState` branch so revealing a no-player clip keeps both the clean recovery card and the blind comparison/report visible.
   - **Blind keyboard shortcut lockout (`src/components/VideoStage.tsx`):** Blocked `L` and `H` while `hideAutomaticMarkers` is true and forced `loopBounds` to `analysis.trimWindow` so pressing `L` + `R`/`Space` cannot jump to or leak automatic timing before Reveal.
   - **Filename-redacted copied reports (`src/coaching/evidenceInterpreter.ts`):** Removed `video.fileName` from `buildValidationReportMarkdown` by default (`Local serve clip` / `Cleared sample clip`).
   - **Atomic decoding retry isolation (`src/video/frameExtractor.ts`, `src/analysis/pipeline.ts`):** Extracted `orchestrateFrameExtraction` and added `onRestorePreviousAttempt` with observation snapshotting in `pipeline.ts`, guaranteeing a failed or lower-count seek retry can never pair Attempt 1's frame counts with Attempt 2's tracking buffer (or an emptied buffer).

---

## 2. Automated Verification Results

All checks ran cleanly on the final tree with the SHA-256 model checksum check untouched (`4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad`):

| Check | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | **PASS** — 0 warnings, 0 errors (33 files) |
| Unit & Regression Tests | `npm run test:run` | **PASS** — **48 / 48** tests across 7 suites (`serveTimingDetector` 22, `uiWorkflows` 8, `frameExtractor` 5, `filtering` 4, `videoLoader` 4, `geometry` 3, `poseEngine` 2) |
| Production Build + Checksum | `npm run build` | **PASS** — `sync-assets.mjs` verified `pose_landmarker_full.task` SHA-256; `dist/` bundles model (9.0 MB), WASM (27 MB), 10 Latin `.woff2` fonts, and cleared sample clip (231 KB) |

---

## 3. Initial Real-Serve Demonstration (Blind Visual vs. On-Device MediaPipe)

> **Important methodological caveat:** The clips below are an **initial demonstration on publicly cleared open-access footage**, **not** proof of general accuracy across players, angles, clothing, lighting, or high-speed phone cameras. Visual timestamps were marked **by eye** from raw frame grids *before* running MediaPipe, and detector thresholds were **not** retuned afterward.

Tested in real Google Chrome (`1280×820`) against the production bundle served on `http://localhost:4173` (0 failed HTTP requests, 0 JS runtime errors):

| Clip (Cleared Open License) | Unique Frames / Cadence | Visual Toss Peak | Auto Toss Peak (Diff) | Visual Knees Straighten | Auto Knees Straighten (Diff) | Observed Outcome & Honest Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **Serve 1** (`sample-serve-side-view.mp4`, CC BY-SA 3.0 `Dardo 86 7`, 25 fps, side view) | 63 / 63 · 40 ms med (40–40) · `Media PTS` · 100% tracked | `1.52s` | **`1.52s`** (**`+0 ms`**) | `1.84s` | **`1.84s`** (**`+0 ms`**) | Complete (`+320 ms` visual vs `+320 ms` auto). Clean lime wrist + cyan knee alignment. |
| **Serve 2** (second distinct serve from `0SAQUE.ogv`, 38.8s–41.6s, CC BY-SA 3.0, slower rhythm) | 70 / 70 · 40 ms med (40–40) · `Media PTS` · 99% tracked | `1.76s` | **`1.72s`** (**`-40 ms`**, 1 frame) | `2.16s` | **`2.12s`** (**`-40 ms`**, 1 frame) | Complete (`+400 ms` visual vs `+400 ms` auto). Distinguished wider `+400 ms` separation from Serve 1's `+320 ms`. |
| **Difficult Clip 3a — Net-Obscured Legs** (`Movie1.ogv` 3.0s–5.0s, CC BY 4.0 Cacioppo et al. 2014, player behind tennis net) | 50 / 50 · 40 ms med (40–40) · `Media PTS` · 100% tracked | `1.36s` | **`1.36s`** (**`+0 ms`**) | Unclear (shins/ankles behind net tape & mesh) | **`1.56s`** (**overconfident estimate — did not refuse**) | **Real failure / limitation:** MediaPipe still reported high landmark visibility for the left knee/ankle through the translucent net mesh, causing Replay 360 to emit an estimated knee time (`1.56s`) instead of marking knees unclear. |
| **Difficult Clip 3b — Cropped Lower Body** (top 210px crop of Serve 1 removing knees/ankles) | 63 / 63 · 40 ms med (40–40) · `Media PTS` | `1.52s` | **`1.48s`** (**`-40 ms`**, 1 frame) | Unclear (legs out of frame) | **`Couldn't verify`** (0 frames with continuous single-leg visibility) | **Honest partial result:** Reported `"Tossing hand found — knees couldn't be verified"`, named the exact reason, showed toss card only, and refused to invent a timing difference. |

---

## 4. Multi-FPS & Variable-Frame-Rate Browser Verification

Tested in real Google Chrome against controlled `ffprobe`-verified frame-ID clips served from `http://localhost:4173`:

| Clip | Source Frames / Cadence | Unique Frames Analyzed | Reported Frame Spacing | Timestamp Mode | Honest Notes |
| --- | --- | --- | --- | --- | --- |
| `fps24` (M1.5 verified) | 24 frames @ 24 fps | **24 / 24** | `42 ms med (41–42)` | `Media PTS` | Exact 1:1 unique decoding. |
| `fps30.mp4` | 30 frames @ 30 fps (1.00s) | **29 / 30** | `33 ms med (33–67)` | `Media PTS` | 1 frame dropped during play/pause stepping; zero duplicate inflation. |
| `vfr.webm` | 21 frames alternating 40/80 ms VFR (1.00s) | **21 / 21** | `40 ms med (40–80)` | `Media PTS` | Exact 21/21 unique frames; surfaced `"Variable frame spacing detected"` clip note. |
| `fps60.mp4` | 48 frames @ 60 fps (0.80s) | **24 / 48** | `33 ms med (17–50)` | `Media PTS` | **Known limitation:** `requestVideoFrameCallback` at `playbackRate = 1` with synchronous CPU MediaPipe inference drops ~50% of 60 fps frames in headless Chrome. Replay 360 honestly reports the exact 24 unique frames analyzed rather than fabricating 48. |

---

## 5. Visual Evidence & Continuous Screen Recording (Cleared Footage Only)

- **Continuous screen recording (21.84s, 1280×760, 25 fps, H.264 MP4):** [`docs/recordings/m16-real-serve-journey.mp4`](docs/recordings/m16-real-serve-journey.mp4) — shows opening Replay 360, playing the sample preview, clicking **Try a real serve**, live on-device analysis, uninterrupted 1x serve replay, tapping **Tossing hand at its highest** (`1.52s`, slow-mo + lime highlight), tapping **Knees begin to straighten** (`1.84s`, slow-mo + cyan highlight), and toggling **Hide highlight** / **Show highlight**.
- **Sanitized screenshots (`docs/screenshots/`):**
  - `m16-desktop-start.png`, `m16-mobile-start.png` (`375×812`, `0px` horizontal overflow, `Choose video` at `y = 267px`)
  - `m16-real-serve1-review.png`, `m16-real-serve1-toss.png`, `m16-real-serve1-knees.png`
  - `m16-real-serve2-blind.png`
  - `m16-difficult-net-blind.png` (showing the honest net-occlusion failure)
  - `m16-difficult-cropped.png` (showing the honest partial result when legs are cropped out)

---

## 6. Known Limitations & What Remains Untested

1. **Semi-transparent occlusions (net mesh / fences):** MediaPipe Pose Landmarker can output high landmark visibility scores even when legs sit behind a tennis net (`Difficult Clip 3a`), so our visibility gate alone cannot distinguish a clean leg from a net-occluded leg.
2. **60 fps frame skipping during RVFC decoding:** Stepping through `requestVideoFrameCallback` at `1x` playback speed while running CPU pose inference dropped half the frames on our 60 fps fixture (`24/48`). Stepping at slower playback rate (`0.25x`–`0.5x`) or moving inference to a Web Worker / WebCodecs is a clear next improvement.
3. **Physical mobile devices & founder's own serves:** Real iPhone (iOS Safari `.MOV`/`.MP4`, native camera capture, 60/120 fps VFR) and Android Chrome have not been tested on physical phones yet, and thresholds have not been calibrated across multiple athletes or camera angles.
4. **Scope boundaries preserved:** Single-camera 2D pose landmarks only (no ball apex, racket contact, 3D reconstruction, technique scores, accounts, dashboards, or coaching drills).

---

## 7. Zero-Code-Change Local Testing Procedure (Founder's Own Serves)

Run on your own computer (keeps all personal footage strictly off GitHub):

```bash
git fetch origin
git checkout review/m1-serve-timing
git pull
npm install
npm run setup:assets
npm run dev
```

1. Open the local URL printed in your terminal (or run `npm run dev -- --host` to test from your phone on your own local Wi-Fi).
2. Keep personal videos outside the repository (or inside `.gitignore`'d `local-test-videos/` — never run `git add` on personal videos).
3. Select a clip, trim around one serve, check **Mark moments first (blind test)**, mark **Tossing hand at its highest** and **Knees begin to straighten** by eye, then click **Reveal estimate & compare**.
4. Choose a classification, click **Copy report** (original filenames are omitted by default), and share only the text report.

---

## 8. Questions for Independent Review (ChatGPT)

1. Are there any remaining code paths in `src/video/frameExtractor.ts` or `src/analysis/pipeline.ts` where a failed retry or abort could mismatch `extractionSummary` with `observations`?
2. Can any keyboard shortcut, focus event, or URL/initial state in `VideoStage.tsx` / `ReviewScreen.tsx` still leak automatic event timing during blind lock?
3. Does `public/samples/ATTRIBUTION.md` properly satisfy CC BY-SA 3.0 attribution/share-alike requirements for `sample-serve-side-view.mp4` while keeping software source separate?
4. Given the real net-occlusion false confidence (`Difficult Clip 3a`) and 60 fps frame-skipping (`24/48`), what is the cleanest minimal mitigation for Milestone 2 without adding brittle heuristics?
