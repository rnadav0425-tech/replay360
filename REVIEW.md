# Replay 360 — Independent Review Guide (Milestone 1.9: One-Click Comparison Demo & Pre-Analyzed Example)

> **Repository visibility:** **PUBLIC** (`https://github.com/rnadav0425-tech/replay360`)  
> **Active review branch:** `review/m1-serve-timing`  
> **Open Pull Request:** https://github.com/rnadav0425-tech/replay360/pull/1 (not merged into `main`)  
> **Privacy rule:** Never commit personal athlete videos, identifying filenames, or private recordings to this public repository.

---

## 1. Alexander Zverev First-Serve Footage Audit (Honest Result & What Is Missing)

Per Milestone 1.9 instructions, we searched thoroughly for verified, normal-speed, continuous, full-body side-view footage of **Alexander Zverev hitting a documented first serve** with public redistribution permission:

- **Wikimedia Commons audit:** Queried `Zverev filetype:video` across the entire Commons File namespace (`0` results) and audited all **13 yearly subcategories** under `Category:Alexander Zverev (tennis player) by year` (`0` video files — still photographs only).
- **Open-license repositories & web audit:** Searched Creative Commons YouTube, Vimeo, Flickr, Internet Archive, and open-access sports repositories (`0` verified CC-licensed, normal-speed, full-body side-view clips of Alexander Zverev hitting a documented first serve).
- **Commercial / unauthorized sources rejected:** High-speed side-view clips on `tennisplayer.net` are paid subscription-locked proprietary footage without public redistribution rights, and broadcast/YouTube match clips lack Creative Commons or rights-holder permission.
- **What is missing to switch to Alexander Zverev:** One of the following:
  1. Original court-level normal-speed video filmed personally at an ATP/exhibition match (where personal non-commercial recording is permitted and you own the copyright), showing scoreboard/point-start evidence that the specific serve is a **first serve** and capturing Zverev's full body from shoes to tossing hand, OR
  2. Written redistribution permission / an open license from an accredited videographer or rights holder for a verified normal-speed first-serve clip.
- **Fallback applied (per instructions):** Kept **Zarina Diyas** (`public/samples/pro-serve-zarina-diyas-wimbledon.mp4`, Wimbledon 2017 Court 4, John Lees Edmondson, **CC BY-SA 4.0**) **accurately labeled as the temporary professional reference** (`Zarina Diyas · Temporary reference · Wimbledon 2017`) everywhere in the app and docs, with explicit non-endorsement attribution in [`public/samples/ATTRIBUTION.md`](public/samples/ATTRIBUTION.md).

---

## 2. What Was Built in Milestone 1.9

1. **One-Click Home Experience (`src/components/StartScreen.tsx`, `src/styles/theme.css`):**
   - Replaced separate preview/analysis controls with **one obvious `Try a comparison` button** alongside **`Analyze my serve`** (plus `Record on this device` and collapsible `How to film`).
   - Added a **playable side-by-side preview of both athletes** (`Sample player` and `Zarina Diyas · Temp ref`) right on the home screen so visitors immediately see what they will get before clicking **`Try a comparison`**.
2. **Instant Demo via Pre-Analyzed Example With Automatic Invalidation (`src/analysis/precomputedDemo.ts`, `public/samples/precomputed-demo.json`, `src/App.tsx`):**
   - Generated `public/samples/precomputed-demo.json` (`568 KB`) directly by running our real Chrome MediaPipe `runServeAnalysisPipeline` on `sample-serve-side-view.mp4` (`63/63` frames, `1.52s` / `1.84s`) and `pro-serve-zarina-diyas-wimbledon.mp4` (`61/61` frames, `0.92s` / `1.46s`).
   - At runtime, `loadValidatedPrecomputedDemo` hashes both live fetched MP4 byte buffers with Web Crypto SHA-256 and checks `schemaVersion`, `DETECTOR_VERSION` (`serve-timing-v1.9.0`), `POSE_MODEL_SHA256`, `sampleVideoSha256`, `proVideoSha256`, and `settingsFingerprint`. **Any mismatch automatically invalidates the saved file** and runs live on-device MediaPipe analysis instead.
   - Clearly labeled **`Pre-analyzed example`** with a **`Run analysis again`** button that re-runs the full on-device detector fresh and switches the badge to **`Analyzed live on your device`**.
   - **Strict isolation:** Athlete uploads (`handleSelectFile` and `handleCompareWithPro`) **never** read or reuse `precomputed-demo.json` (`ReferenceComparisonState.source` enforces `live_on_device` for athlete upload comparisons).
3. **Comparison UX & Trimmed-Out Moment Fix (`src/analysis/comparisonSync.ts`, `src/components/CompareScreen.tsx`):**
   - **Accurate labels:** Demo mode labels the two players **`Sample player`** and **`Zarina Diyas`** — **never** calling the sample `"Your serve"`.
   - **Ball-vs-wrist clarity:** Replaced `"Toss peak"` / `"Tossing hand at its highest"` with **`Highest point of the tossing hand`** across sync buttons, pause chips, observation copy, and review cards (`src/coaching/evidenceInterpreter.ts`).
   - **Normal speed first + one prominent `Show me the difference` button:** Plays both serves continuously at **`1x`** normal speed first; clicking **`Show me the difference`** replays the supporting sequence at **`0.25x`** quarter speed with synchronized body highlights and smooth scroll-into-view.
   - **One-tap pause on each event:** Added quick pause chips (`Pause: highest tossing hand`, `Pause: Sample/You knees`, `Pause: Zarina knees`, switching cleanly when synced at knees) that freeze right on each moment with only that body part highlighted.
   - **Trimmed-out moment guard (`excludedMoments`, `trimmed_out_of_shared_window`):** Whenever either clip's trim cuts a detected moment outside the shared playback window, `CompareScreen` hides **`Show me the difference`**, names the exact excluded moment(s) (`#compare-trimmed-out-card`), and offers **`Adjust trim`** and **`Inspect clips separately`** instead of promising a replay that cannot show the evidence.
   - **Plain-English observation + `What to look for` + 3-serve repeatability check:** Explains what to watch during the quarter-speed replay and suggests checking across three serves without calling a difference from one pro a fault, ideal timing target, or score. Technical timing/frame details stay hidden in a collapsed drawer until requested.

---

## 3. Automated Verification Results

All checks passed cleanly with the SHA-256 model checksum check untouched (`4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad`):

| Check | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | **PASS** — `0` warnings, `0` errors across 38 files |
| Unit, Sync, Invalidation & UI Tests | `npm run test:run` | **PASS** — **70 / 70** tests across 9 suites (`serveTimingDetector` 23, `uiWorkflows` 16, `frameExtractor` 9, `comparisonSync` 6, `filtering` 4, `videoLoader` 4, `geometry` 3, `precomputedDemo` 3, `poseEngine` 2) |
| Production Build + Checksum | `npm run build` | **PASS** — `sync-assets.mjs` verified `pose_landmarker_full.task` SHA-256; clean `tsc -b && vite build` |

---

## 4. Production Browser Verification Results (Real Chrome on `http://localhost:4173`)

Every scenario below ran end-to-end against the production `dist/` bundle with **0 JS runtime errors**:

| Browser Test Scenario | Actual Measured Result | Status |
| --- | --- | --- |
| **1. One-click `Try a comparison` (Pre-analyzed demo)** | Opened in **`188 ms`**, badge **`Pre-analyzed example`**, labeled **`Sample player`** & **`Zarina Diyas`** (`"Your serve"` absent: `false`), started playing continuously at **`1x`** (`uPaused: false, rPaused: false`). | **PASS** |
| **2. `Show me the difference` + Event pauses + Sync switch** | **`Show me the difference`** played at **`0.25x`** maintaining exact `0.600s` offset (`1.52s − 0.92s`). Quick pauses landed cleanly at **`1.52s / 0.92s`** (highest tossing hand) and **`1.84s / 1.24s`** (Sample knees). Switching to **`Knees begin to straighten`** at `0.5x` preserved exact `0.379s` offset (`1.84s − 1.46s`) and paused at **`1.84s / 1.46s`**. | **PASS** |
| **3. `Run analysis again` (Live demo re-analysis)** | Ran both clips live through on-device MediaPipe (`49.3s` total under SwiftShader CPU), switched badge to **`Analyzed live on your device`**, matched pre-analyzed timestamps identically (`1.52s / 0.92s`, `0.22 seconds sooner`). | **PASS** |
| **4. Full `Analyze my serve` → Analyze → `Compare` (63-frame regression)** | Uploaded `sample-serve-side-view.mp4` via `#input-video-file`: **`63 / 63`** unique frames (`94 dup skipped`, `40 ms med (40–40)`), **`1.52s` / `1.84s`** (`11.3s`). Clicking **`Compare with Zarina Diyas`** analyzed Zarina live (`12.4s`, `hasPrecomputedBanner: false` — never reused demo data), labeled **`Your serve`**, and reported `0.22 seconds sooner`. | **PASS** |
| **5. 61-frame pro clip regression via `Analyze my serve`** | Uploaded `pro-serve-zarina-diyas-wimbledon.mp4` directly: **`61 / 61`** unique frames (`98 dup skipped`, `42 ms med (42–42)`), **`0.92s` / `1.46s`** (`11.9s`). | **PASS** |
| **6. Unequal trim excluding an event from shared window** | Trimmed `sample-serve-side-view.mp4` end handle via keyboard `#trim-handle-end` to `1.97s` (`+0.45s` after toss, excluding Zarina's `+0.54s` knees). Compare hid **`Show me the difference`**, displayed `#compare-trimmed-out-card` (*"The shared playback window cuts off Zarina Diyas’ knees beginning to straighten (1.46s), so a synced replay can’t show both moments together."*), and **`Adjust trim`** returned cleanly to Setup. | **PASS** |
| **7. Missing moment + Manual correction in Compare** | Uploaded cropped-legs clip (top 210px of Serve 1). Compare refused to invent a timing difference (`hasShowDiffBtn: false`, `Knees begin to straighten` disabled). Scrubbing to `1.84s` and clicking **`Mark knees at 1.84s`** labeled the marker **`Manually marked`**, unlocked **`Show me the difference`**, and appended `(using your manual marker)`. | **PASS** |
| **8. Mobile (`375×812`) Start & One-Click Compare** | Start screen: `0px` overflow, **`Try a comparison`** + **`Analyze my serve`** + dual preview visible. Compare screen: `0px` overflow, `bothVideosAndControlsInViewport: true` (`Sample player` + `Zarina Diyas` + shared scrubber all visible simultaneously). | **PASS** |

---

## 5. Uninterrupted Screen Recording & Visual Evidence (Cleared Footage Only)

- **Uninterrupted desktop recording (`1280×800`, 1.08 MB H.264 MP4):** [`docs/recordings/m19-homepage-to-slowmo-compare.mp4`](docs/recordings/m19-homepage-to-slowmo-compare.mp4) — continuous capture from opening the homepage, previewing both athletes, clicking **`Try a comparison`**, watching normal-speed (`1x`) dual playback, clicking **`Show me the difference`** (`0.25x`), pausing on highest tossing hand / Sample knees / Zarina knees, and switching sync to **`Knees begin to straighten`**.
- **Screenshots (`docs/screenshots/`):**
  - `m19-desktop-start.png`, `m19-mobile-start.png` (single `Try a comparison` alongside `Analyze my serve` + dual playable preview)
  - `m19-desktop-demo-toss.png`, `m19-desktop-demo-knees.png` (`Pre-analyzed example` banner, `Sample player` vs `Zarina Diyas`, event pause chips, prominent `Show me the difference`, `What to look for`)
  - `m19-mobile-demo-compare.png` (`375×812` mobile view with both players + scrubber visible)

---

## 6. Known Limitations & What Remains Untested

1. **Alexander Zverev first-serve clip not yet available:** See Section 1 — no openly licensed normal-speed full-body first-serve footage of Alexander Zverev exists in public CC repositories; Zarina Diyas remains accurately labeled as the temporary reference until an authorized Zverev clip is supplied.
2. **Physical phone hardware untested:** Real iPhone (iOS Safari `.MOV`/`.MP4`, 60/120 fps VFR, dual-`<video>` playback sync) and physical Android Chrome have not been tested on physical mobile devices yet.
3. **Pre-analyzed demo file size & maintenance:** `public/samples/precomputed-demo.json` is `568 KB` (~100 KB gzipped) containing full 33-landmark pose frames for all 124 frames so instant highlights work smoothly. Whenever `DETECTOR_VERSION`, `POSE_MODEL_SHA256`, either demo video, or default trim/hand settings change, the app automatically invalidates the JSON and falls back to live on-device analysis until the JSON is regenerated.
4. **MediaPipe SDK init ping & prior M1.6 caveats:** MediaPipe's WASM SDK still sends an internal init telemetry ping to `odml.pa.googleapis.com/v1/log` on fresh CPU init (zero video frames/athlete data leave the device; works offline). Semi-transparent net-mesh visibility overconfidence remains open from M1.6. Single-camera 2D landmarks only (no ball apex, racket contact, 3D reconstruction, scores, or coaching prescriptions).

---

## 7. Questions for Independent Review (ChatGPT)

1. Does `src/analysis/precomputedDemo.ts` (`validatePrecomputedDemoBundle` + Web Crypto SHA-256 hashing of fetched MP4 bytes) close all stale-cache paths when footage, model, detector, or settings change, and is the `ReferenceComparisonState.source` guard in `src/App.tsx` sufficient to guarantee demo results are never reused for an athlete's upload?
2. Does `computeComparisonSyncPlan` (`excludedMoments` + `evidenceCompleteInSharedWindow`) cleanly catch every case where an unequal trim cuts off an anchor or secondary moment outside `[sharedMinRelSec, sharedMaxRelSec]`?
3. Are there any remaining UI strings that could mislead a player into thinking Replay 360 tracks the tennis ball instead of the highest point of the tossing wrist, or that label the bundled sample as `"Your serve"`?
