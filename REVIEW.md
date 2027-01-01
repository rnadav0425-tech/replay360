# Replay 360 — Independent Review Guide (Milestone 1.7: Repeatability & Verified Pro Serve Demo)

> **Repository visibility:** **PUBLIC** (`https://github.com/rnadav0425-tech/replay360`)  
> **Active review branch:** `review/m1-serve-timing`  
> **Open Pull Request:** https://github.com/rnadav0425-tech/replay360/pull/1 (not merged into `main`)  
> **Privacy rule:** Never commit personal athlete videos, identifying filenames, or private recordings to this public repository.

---

## 1. Milestone Summary & Root-Cause Fix

Milestone 1.7 addressed two priorities in strict order without starting over, merging into `main`, deploying publicly, or adding coaching prescriptions, technique scores, accounts, dashboards, or other sports:

### Priority #1 — Device-Independent Frame Decoding & Repeatability
**Root cause of the independent reviewer's M1.6 failure:**
In Milestone 1.6, the primary decoder (`extractFramesViaRVFC`) played the `<video>` element at `playbackRate = 1` and ran synchronous MediaPipe WASM pose inference inside `requestVideoFrameCallback`. On slower devices or CPU-bound Chrome runs, the browser's media clock kept advancing during inference, skipping 360–480 ms stretches of video (`20/63` and `12/63` frames in the reviewer's two Chrome runs). Meanwhile, the old completion check only verified whether `lastMediaTime` reached `>= 72%` of clip duration — so reaching the end of the clip with massive interior gaps still counted as "complete" and caused the wrist/knee detectors to fail with misleading visibility/gap messages.

**What changed:**
1. **Paused Deterministic Stepping with Exact Media PTS (`src/video/frameExtractor.ts` — `extractFramesViaPausedSeek`):**
   - Keeps a hidden DOM-attached `<video>` **100% paused** while running MediaPipe inference, completely decoupling frame selection from CPU/WASM speed.
   - Steps deterministically at `<= 1/62s` (`~16.1 ms`) across `[trimStart, trimEnd]`, reading genuine presentation timestamps (`metadata.mediaTime`) via `requestVideoFrameCallback` on each paused seek (`extractionMethod: 'paused_seek_pts'`, `timestampPrecision: 'exact_media_time'`).
   - Deduplicates strictly by exact `mediaTime` when available (preventing duplicate inflation without losing frames on static-background 30/60 fps fixtures), falling back to 16×16 Rec.601 luma-signature dedup (`approximate_seek`) on browsers without paused-seek `rVFC`.
2. **Interior-Gap Coverage Rejection & Automatic Fallback (`evaluateExtractionCoverage`, `extractFramesViaDecoupledRVFC`, `orchestrateFrameExtraction`):**
   - Rejects any decoding pass with interior gaps `> 160 ms`, `< 10 fps` effective coverage, or `< 72%` trim span coverage — even if the final frame reached the end of the clip.
   - Automatically retries using a decoupled two-phase `rVFC` pass (`decoupled_rvfc`: Phase 1 captures frames at `0.5×` with zero pose inference; Phase 2 runs pose detection on captured frames) while preserving atomic attempt isolation (`onReset` + `onRestorePreviousAttempt`).
3. **Honest Device-Skipped Attribution (`src/analysis/serveTimingDetector.ts`, `src/coaching/evidenceInterpreter.ts`, `src/components/ReviewScreen.tsx`):**
   - Distinguishes consecutive-frame decoding gaps (`rightStartIdx === leftEndIdx + 1 && gapMs > 160`) and sparse decoding from genuine landmark invisibility, emitting `unavailableCode: 'device_skipped_frames'`.
   - Renders `#device-skipped-card` (*"This device skipped part of the video"*) with **Analyze again** instead of telling the athlete to refilm a good clip.
4. **Stale Body Highlight Guard (`src/visualization/overlayRenderer.ts` — `selectSynchronizedFrame`, `src/components/VideoStage.tsx`):**
   - Automatically hides body highlights whenever the nearest analyzed frame is `> min(90 ms, max(55 ms, 1.5 × medianIntervalMs))` from the video frame currently on screen.
5. **Post-Serve Landing Rebound Fix (`src/analysis/serveTimingDetector.ts` — `detectSingleLegExtension`):**
   - Discovered during live Wimbledon validation: an extreme post-serve landing knee tuck (`> 1.15s` after toss peak, e.g., `143°` rebound at `2.29s`) outscored a genuine `45°` serve-drive knee extension inside the serve window (`[-0.65s, +1.15s]`). Capping `extensionRange` score contribution at `65°` and prioritizing candidates inside the physiological serve window fixed this cleanly without special-casing any clip.

### Priority #2 — Featured Real Professional Tour Player Demo
- Replaced the Start-screen featured clip with a verified former WTA tour player: **Zarina Diyas** (former WTA World No. 31, 2017 Japan Women's Open singles champion, 2× Wimbledon 4th round), filmed court-level at **2017 Wimbledon Championships (Court 4)** (`public/samples/pro-serve-zarina-diyas-wimbledon.mp4`, 287 KB, 2.54s, 61 frames @ 23.976 fps, 640×360).
- **Retained** the exact M1.6 `2.52s`, `25 fps` (`63`-frame) clip (`public/samples/sample-serve-side-view.mp4`) untouched as a permanent repeatability regression asset.
- Updated `StartScreen.tsx` & `theme.css` into a balanced desktop two-column showcase (stacking cleanly on mobile with `0px` overflow): prominent `16:9` playable video of Zarina Diyas, easy-to-find **Choose video** + **Record**, athlete-friendly **`Watch Zarina Diyas serve`** CTA (zero internal detector jargon), neutral non-prescriptive review wording (*"Every server has their own rhythm—one tour player’s timing isn’t an ideal target for everyone."*), and explicit **CC BY-SA 4.0** + non-endorsement attribution in [`public/samples/ATTRIBUTION.md`](public/samples/ATTRIBUTION.md).

---

## 2. Automated Verification Results

All checks ran cleanly on the final tree with the SHA-256 model checksum check untouched (`4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad`):

| Check | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | **PASS** — 0 warnings, 0 errors (33 files) |
| Unit & Regression Tests | `npm run test:run` | **PASS** — **56 / 56** tests across 7 suites (`serveTimingDetector` 23, `uiWorkflows` 11, `frameExtractor` 9, `filtering` 4, `videoLoader` 4, `geometry` 3, `poseEngine` 2) |
| Production Build + Checksum | `npm run build` | **PASS** — `sync-assets.mjs` verified `pose_landmarker_full.task` SHA-256; `dist/samples/` bundles both `pro-serve-zarina-diyas-wimbledon.mp4` (287 KB) and retained regression clip `sample-serve-side-view.mp4` (231 KB) |

---

## 3. Repeatability Benchmark — Retained M1.6 Sample (`2.52s`, `25 fps`, 63 Source Frames)

Tested in real Google Chrome against the production build on `http://localhost:4173` using the exact retained `public/samples/sample-serve-side-view.mp4` clip (blind visual reference: Toss **`1.52s`**, Knees **`1.84s`**, `+320 ms` delta; 0 HTTP errors across all 10 runs):

### A. 5× Normal Chrome Runs (`1×` CPU)

| Run | CPU Throttle | Unique Frames | Dup Skipped | Largest Gap (Med / Min–Max) | Timestamp Mode | Processing Time | Toss Peak (vs. `1.52s`) | Knees Straighten (vs. `1.84s`) | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Normal 1 | `1×` | **63 / 63** | 94 | **40 ms** (`40 / 40–40`) | `Media PTS` | `9,815 ms` | **`1.52s`** (`+0 ms`) | **`1.84s`** (`+0 ms`) | PASS |
| Normal 2 | `1×` | **63 / 63** | 94 | **40 ms** (`40 / 40–40`) | `Media PTS` | `9,631 ms` | **`1.52s`** (`+0 ms`) | **`1.84s`** (`+0 ms`) | PASS |
| Normal 3 | `1×` | **63 / 63** | 94 | **40 ms** (`40 / 40–40`) | `Media PTS` | `10,210 ms` | **`1.52s`** (`+0 ms`) | **`1.84s`** (`+0 ms`) | PASS |
| Normal 4 | `1×` | **63 / 63** | 94 | **40 ms** (`40 / 40–40`) | `Media PTS` | `9,658 ms` | **`1.52s`** (`+0 ms`) | **`1.84s`** (`+0 ms`) | PASS |
| Normal 5 | `1×` | **63 / 63** | 94 | **40 ms** (`40 / 40–40`) | `Media PTS` | `9,667 ms` | **`1.52s`** (`+0 ms`) | **`1.84s`** (`+0 ms`) | PASS |

### B. 5× Deliberately Slowed Chrome Runs (`4×` and `6×` CDP CPU Throttling)

| Run | CPU Throttle | Unique Frames | Dup Skipped | Largest Gap (Med / Min–Max) | Timestamp Mode | Processing Time | Toss Peak (vs. `1.52s`) | Knees Straighten (vs. `1.84s`) | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Slow 1 | `4×` | **63 / 63** | 94 | **40 ms** (`40 / 40–40`) | `Media PTS` | `22,729 ms` | **`1.52s`** (`+0 ms`) | **`1.84s`** (`+0 ms`) | PASS |
| Slow 2 | `4×` | **63 / 63** | 94 | **40 ms** (`40 / 40–40`) | `Media PTS` | `21,975 ms` | **`1.52s`** (`+0 ms`) | **`1.84s`** (`+0 ms`) | PASS |
| Slow 3 | `4×` | **63 / 63** | 94 | **40 ms** (`40 / 40–40`) | `Media PTS` | `22,469 ms` | **`1.52s`** (`+0 ms`) | **`1.84s`** (`+0 ms`) | PASS |
| Slow 4 | `6×` | **63 / 63** | 94 | **40 ms** (`40 / 40–40`) | `Media PTS` | `30,529 ms` | **`1.52s`** (`+0 ms`) | **`1.84s`** (`+0 ms`) | PASS |
| Slow 5 | `6×` | **63 / 63** | 94 | **40 ms** (`40 / 40–40`) | `Media PTS` | `30,082 ms` | **`1.52s`** (`+0 ms`) | **`1.84s`** (`+0 ms`) | PASS |

**Summary:** 10 / 10 runs decoded all `63 / 63` unique frames (`40 ms` max gap, zero dropped frames) and matched the independently marked reference (`1.52s` / `1.84s`) to **`+0 ms`** even under `6×` CPU throttling.

---

## 4. Multi-FPS & Variable-Frame-Rate Chrome Checks

Tested in real Google Chrome against controlled `ffprobe`-verified clips served from `http://localhost:4173`:

| Clip | Source Frames / Cadence | M1.6 Result | M1.7 Result (Unique / Dup Skipped) | Reported Spacing (Med / Min–Max) | Timestamp Mode | Processing Time |
| --- | --- | --- | --- | --- | --- | --- |
| `fps30.mp4` | 30 frames @ 30 fps (1.00s) | 29 / 30 | **30 / 30** (33 dup skipped) | `33 ms med (33–33)` | `Media PTS` | `2,910 ms` |
| `fps60.mp4` | 48 frames @ 60 fps (0.80s) | 24 / 48 (50% skipped) | **48 / 48** (3 dup skipped) | `17 ms med (17–17)` | `Media PTS` | `3,386 ms` |
| `vfr.webm` | 21 frames alternating 40/80 ms VFR (1.00s) | 21 / 21 | **21 / 21** (44 dup skipped) | `40 ms med (40–80)` | `Media PTS` | `2,875 ms` |
| Physical phone clip (iOS/Android) | Not available on remote Linux VM | Untested | **Still untested** (see Section 7) | — | — | — |

---

## 5. Featured Pro Serve Demo Validation (`Zarina Diyas`, Wimbledon 2017)

### Identity, Source & Redistribution Permission
- **Player:** **Zarina Diyas** (former WTA World No. 31, 2017 Japan Women's Open WTA singles champion, 2× Wimbledon fourth-round player).
- **Source:** [Wikimedia Commons `File:Zarina Diyas.webm`](https://commons.wikimedia.org/wiki/File:Zarina_Diyas.webm) — original court-level spectator footage filmed July 4, 2017 on Court 4 at The Championships, Wimbledon (`source={{own}}`, not broadcast television).
- **Author:** John Lees Edmondson (`User:John Lees Edmondson`).
- **License:** [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) — explicitly documented with ShareAlike and non-endorsement notice in [`public/samples/ATTRIBUTION.md`](public/samples/ATTRIBUTION.md).

### Live Chrome Runs (Before & After Landing-Rebound Fix)

| Run | Mode | Unique Frames | Spacing | Toss Peak (Visual `0.92s`) | Knees Straighten (Visual `1.42s–1.50s`) | Processing Time | Honest Outcome |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Initial pre-fix probe | `1×` CPU | 61 / 61 | `42 ms (42–42)` | `0.92s` (`+0 ms`) | **`2.29s` (FAILED — picked post-serve landing tuck)** | — | **Caught real bug:** deep `143°` landing tuck outscored the `45°` serve drive. Fixed in `detectSingleLegExtension` + permanent unit regression test added. |
| Final Run 1 (Normal) | `1×` CPU | **61 / 61** (98 dup skipped) | `42 ms (42–42)` | **`0.92s`** (`+0 ms`) | **`1.46s`** (within 1 frame / `±42 ms`, `both` legs) | `15,591 ms` | **PASS** — 0 JS/HTTP errors, 0 external network requests. |
| Final Run 2 (Slowed) | `4×` CPU | **61 / 61** (98 dup skipped) | `42 ms (42–42)` | **`0.92s`** (`+0 ms`) | **`1.46s`** (within 1 frame / `±42 ms`, `both` legs) | `23,960 ms` | **PASS** — exact millisecond match under `4×` CPU throttling. |

---

## 6. Visual Evidence & Continuous Screen Recording (Cleared Footage Only)

- **Continuous screen recording (H.264 MP4, 1.35 MB, 1280×800):** [`docs/recordings/m17-pro-serve-journey.mp4`](docs/recordings/m17-pro-serve-journey.mp4) — shows opening Replay 360, previewing Zarina Diyas's serve on the Start screen, clicking **`Watch Zarina Diyas serve`**, live on-device MediaPipe analysis, uninterrupted normal-speed (`1x`) serve replay, clicking **Tossing hand at its highest** (`0.92s`, slow-mo + lime highlight), clicking **Knees begin to straighten** (`1.46s`, slow-mo + cyan highlight), toggling **Hide highlight** / **Show highlight**, and **Replay both in slow motion**.
- **Desktop & Mobile Screenshots (`docs/screenshots/`):**
  - `m17-desktop-start.png` (`1280×800`, `0px` overflow — two-column above-the-fold layout with `Choose video` + `Record` left, `583×327` playable Wimbledon video + `Watch Zarina Diyas serve` right)
  - `m17-mobile-start.png` (`375×812`, `0px` overflow — `Choose video` at top, full-width `345×193` playable video + `Watch Zarina Diyas serve` cleanly stacked below)
  - `m17-diyas-toss.png` (`0.92s`, `Sample 23/61`, lime wrist trajectory & marker aligned on tossing wrist)
  - `m17-diyas-knees.png` (`1.46s`, `Sample 36/61`, cyan `KNEE 120°` angle aligned cleanly on leg, clear of face)

---

## 7. Known Limitations & What Remains Untested

1. **Physical phone recordings & mobile Safari:** Real iPhone (iOS Safari `.MOV`/`.MP4`, native camera capture, 60/120 fps VFR) and physical Android Chrome have not been tested on real mobile hardware yet. On browsers where paused-seek `requestVideoFrameCallback` does not fire, the decoder falls back to luma-deduplicated seeking (`approximate_seek`) and `decoupled_rvfc` fallback, which should be verified on real iOS Safari.
2. **Processing time trade-off:** Prioritizing zero dropped frames via paused stepping (`paused_seek_pts`) takes ~9.6–15.6s on normal desktop CPU and ~22–30.5s under `4×–6×` throttling for a 2.5s clip. Users can cancel at any time, and future optimization (e.g., Web Worker / WebCodecs) can speed this up without sacrificing frame coverage.
3. **Semi-transparent occlusions (net mesh / fences):** Documented in M1.6 (`Difficult Clip 3a`): MediaPipe can still emit high landmark visibility scores through a translucent tennis net mesh, so visibility gating alone cannot guarantee rejection of net-occluded legs.
4. **General accuracy not yet proven across diverse players/angles:** Both bundled clips (`Zarina Diyas` and `Dardo 86 7`) are side/angled views with clear backgrounds; thresholds remain uncalibrated across diverse court lighting, loose clothing, left-handed servers, and real phone footage.
5. **Scope boundaries preserved:** Single-camera 2D landmarks only — no ball apex, racket contact, 3D reconstruction, technique scores, accounts, dashboards, coaching drills, or additional sports.

---

## 8. Questions for Independent Review (ChatGPT)

1. Does `extractFramesViaPausedSeek` + `evaluateExtractionCoverage` + `extractFramesViaDecoupledRVFC` in `src/video/frameExtractor.ts` cleanly handle browsers where `requestVideoFrameCallback` is missing or fires late on paused seeks without silently returning incomplete or mismatched observations?
2. Is `selectSynchronizedFrame` (`min(90 ms, max(55 ms, 1.5 × medianIntervalMs))`) in `src/visualization/overlayRenderer.ts` strict enough to suppress stale highlights on sparse/VFR clips while remaining smooth during `0.25x` slow-motion playback on 24–30 fps clips?
3. Does the landing-tuck scoring fix in `detectSingleLegExtension` (`src/analysis/serveTimingDetector.ts`, capping `extensionRange` contribution at `65°` and prioritizing `[-0.65s, +1.15s]` around toss peak) introduce any risk of missing legitimate serve drives for players with unusually delayed leg drives?
4. Do `public/samples/ATTRIBUTION.md`, `StartScreen.tsx`, and `ReviewScreen.tsx` properly satisfy CC BY-SA 4.0 attribution/ShareAlike requirements and non-endorsement standards for `pro-serve-zarina-diyas-wimbledon.mp4`?
