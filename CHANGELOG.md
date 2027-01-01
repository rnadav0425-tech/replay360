# Changelog

All notable changes to Replay 360 will be documented in this file.

## [0.9.0-m2.2] — Milestone: Playable & Replayable Zverev First-Serve Player (Official YouTube IFrame API + Private Mark-Serve Dev Tool — Pending Founder Confirmation)

### Added
- **Official YouTube IFrame Player API Engine (`src/video/youtubeIframeApi.ts`, `src/components/WatchZverevScreen.tsx`):** Replaced fire-and-forget `postMessage` iframe calls with the official `https://www.youtube.com/iframe_api` player lifecycle tracking explicit states (`loading`, `ready`, `playing`, `paused`, `ended`, `needs_tap`, `unavailable`). Disables Replay and moment controls until `onReady`, verifies real playback via BOTH `PLAYING` state and an advancing `getCurrentTime()` clock, surfaces a clear Play button on blocked autoplay (`needs_tap`) instead of spinning, and automatically transitions to a clean recovery card (`Try again`, `Watch on YouTube`, `Analyze my serve`) on `onError`, init timeout, or stalled clock—without waiting for a manual report click.
- **Deterministic Bounded Replay & Native Video Support (`src/components/WatchZverevScreen.tsx`, `src/analysis/viewingDemoConfig.ts`):** Uses `player.loadVideoById({ videoId, startSeconds, endSeconds })` on replay and moment jumps paired with independent `getCurrentTime()` polling (`>= endSec - 0.05` → `pauseVideo()` + `ended`) and a seek-reset guard so repeated replays and moment jumps never drop `endSeconds` or bleed into the next stroke. Also supports optional `nativeVideoUrl` inline `<video playsInline controls>` playback when an authorized clip is supplied.
- **Private Development-Only “Mark this serve” Tool (`src/components/MarkServeDevTool.tsx`, `src/App.tsx`):** Added a localhost/DEV-only route (`/?markServe=1` or `#mark-serve`, hidden from public navigation) allowing the founder to play the TennisUnleashed source with normal controls in their own browser, mark first-serve start/end and two optional moments, preview just the bounded selection, test it live in Replay 360, and copy the resulting JSON configuration with one click.
- **10 New Player & Dev-Tool Tests (`87 / 87` passing):** Added `tests/watchZverevPlayer.test.tsx` testing early clicks before readiness, init timeout, real `onError`, blocked autoplay (`needs_tap`), stalled playback, `Try again` recovery, 3 consecutive bounded replays (including after `ended`), both moment jumps + stop boundary, native `<video>` mode, and `MarkServeDevTool`.

### Changed & Fixed
- **Honest Public Copy (Zero Engineering Jargon):** Removed internal bot-check and unlocked-timestamp notices from public UI. Until `verifiedSegment` is visually confirmed, the homepage button honestly reads **`Watch Zverev’s serve footage`**, explains that the TennisUnleashed clip includes several strokes, and offers **`Restart video`** rather than advertising an unverified `"Replay first serve"`.
- **Clean Fallback Teardown & `100%` IFrame Sizing (`src/components/WatchZverevScreen.tsx`, `src/styles/theme.css`):** Explicitly destroys and clears the YouTube host node on `onError` with distinct React keys so a failed YouTube iframe never lingers above the fallback card, and passes `width: '100%'` / `height: '100%'` cleanly.

---

## [0.8.0-m2.1] — Milestone: Watch Alexander Zverev’s First Serve (Viewing Demo Wired; Timestamps Pending Non-Bot Browser Verification — Pending Founder Approval)

### Added
- **On-Demand Viewing-Only Zverev Demo (`src/analysis/viewingDemoConfig.ts`, `src/components/WatchZverevScreen.tsx`, `src/components/StartScreen.tsx`):** Placed **Watch Zverev’s first serve** beside **Analyze my serve** on desktop and directly beneath on mobile (`0` YouTube network requests on the homepage until clicked). Opens a single-player official `youtube-nocookie.com` embed for TennisUnleashed’s Cincinnati 2014 slow-motion clip (`FxLdbzwcbDQ`, oEmbed `200 OK`), with **Slow motion** and **Viewing only · via YouTube** labels, full source credit (*Not an endorsement*), stable-`src` **Replay from start**, **Video not playing?** unavailable-video fallback + **Watch on YouTube** link, and direct **Analyze my serve** handoff. Kept `verifiedSegment` explicitly `null` (never guessing timestamps) because YouTube’s anti-bot check blocked automated viewing in the remote VM.
- **Serve B Independent Setup (`src/App.tsx`, `src/components/SetupScreen.tsx`):** Selecting **Compare with another serve** or **Replace video** now opens **Prepare Serve B for comparison** (`mode="serve_b"`) with independent draggable trim handles, independent **Right-handed / Left-handed** selector, and safe **Cancel** that preserves Serve A (and any existing Serve B) untouched.
- **Wired `onCompareWithVerifiedReference` (`src/App.tsx`, `tests/appCompareFlows.test.tsx`):** Implemented and tested `handleCompareWithVerifiedReference` so an athlete who uploads first can compare with a verified analysis-ready reference without losing their video, trim, handedness, or manual frame overrides, while keeping the synchronized Zverev compare button hidden when only the YouTube viewing demo is available.
- **2 New App-Level Integration Tests (`77 / 77` passing) + Real-Chrome Validation & Walkthrough Recording:** Added `tests/appCompareFlows.test.tsx`, expanded `tests/uiWorkflows.test.tsx`, verified `1280px` / `390px` / `375px` layouts in headless Chrome, and recorded `docs/recordings/m21-watch-zverev-and-serve-b.mp4`.

### Changed & Fixed
- **Renamed Second-Recording Labels (`src/analysis/comparisonSync.ts`, `src/components/CompareScreen.tsx`, `src/App.tsx`):** Renamed `"Second serve"` → **`"Serve B"`**, `"2nd"` → **`"B"`**, and `"Swap 2nd serve"` → **`"Replace video"`** everywhere it refers to a second recording rather than a tennis second serve, and displayed independent handedness + trim ranges for both clips in Technical details.
- **Credible Coaching Copy (`src/coaching/evidenceInterpreter.ts`, `src/components/ReviewScreen.tsx`):** Removed the unvalidated `380 ms` drill cutoff and `~0.08s` repeatability target; now presents **Measured observation** first, **Show me** slow-motion replay, clearly labeled **Suggested practice experiment (not a diagnosed mistake)**, and multi-recording comparison guidance (**Compare with another serve**) instead of generalizing from a single serve.

---

## [0.7.0-m2.0] — Milestone: Alexander Zverev First Serve (Footage Blocked; Core Fixes & Local Compare Ready — Pending Founder Approval)

### Removed
- **Old Public Players Removed Completely (`public/samples/` removed, `src/`, `dist/`):** Removed **Sample player** (`Dardo 86 7`) and **Zarina Diyas** (`Wimbledon 2017`) completely from the homepage, preview, default comparison, labels, credits, `public/`, and `dist/` (as well as `public/samples/precomputed-demo.json`). Both open-licensed clips were moved strictly into `tests/fixtures/` (excluded from Vite's production build) with CC BY-SA attribution preserved in `tests/fixtures/ATTRIBUTION.md`.

### Added
- **Local Second-Serve Comparison (`src/App.tsx`, `src/components/ReviewScreen.tsx`, `src/components/CompareScreen.tsx`):** Added **Compare with another serve** on `ReviewScreen` and **Swap 2nd serve** on `CompareScreen` so athletes can compare any two local serve videos side by side through the live on-device MediaPipe pipeline without hardcoded player names or credits.
- **Evidence-Grounded, Non-Generic Coaching (`src/coaching/evidenceInterpreter.ts`, `src/components/ReviewScreen.tsx`):** Added `buildServeCoachingGuidance` showing one clip-specific observation, a **`Show me`** control jumping straight to `0.25x` slow-motion evidence, one tailored practical exercise, and a concrete check for the next recording (or specific filming instructions when footage is cropped/unclear).
- **Verified Reference Loader Ready for Alexander Zverev (`src/analysis/precomputedDemo.ts`, `DETECTOR_VERSION = 'serve-timing-v2.0.0'`):** Replaced the old two-player demo loader with a strict single-reference validator (`validatePrecomputedReferenceBundle`, `ACTIVE_VERIFIED_REFERENCE = null` while verified Zverev footage is absent — zero dead buttons or fake previews).
- **5 New Regression Tests (`75 / 75` passing) + Real-Chrome Validation & Walkthrough:** Added `tests/publicAssetHygiene.test.ts`, expanded `tests/comparisonSync.test.ts`, `tests/precomputedDemo.test.ts`, and `tests/uiWorkflows.test.tsx`, validated 2 real serves + 2 unsuitable clips in Chrome at `1280px`, `390px`, and `375px`, and recorded `docs/recordings/m20-local-review-and-compare.mp4`.

### Fixed
- **Comparison Sync-Point `"What to look for"` Bug (`src/analysis/comparisonSync.ts`, `src/components/CompareScreen.tsx`):** Dynamically generated **What to look for**, timeline tick labels, pause chips, and replay window from the active sync anchor (`toss_peak` vs `leg_extension`) without altering underlying measured intervals; removed hardcoded `"her knee bend"`, `"Wimbledon 2017"`, and `"Temp ref"` strings.
- **Mobile Navigation Clipping & Timeline Label Crowding (`src/styles/theme.css`, `src/components/CompareScreen.tsx`):** Fixed clipped `Privacy` nav tab at `375px` and `390px` (`0px` overflow across all 5 tabs) and added two-lane staggered timeline marker placement with clean below-pill stems (`0` bounding-box overlaps).

---

## [0.6.0-m1.9] — Milestone 1.9: One-Click Comparison Demo & Pre-Analyzed Example (Pending Founder Approval)

### Added
- **One-Click Home Experience (`src/components/StartScreen.tsx`, `src/styles/theme.css`):** Replaced separate preview/analysis controls with one obvious **Try a comparison** button alongside **Analyze my serve** (plus `Record on this device` and collapsible `How to film`), paired with a playable side-by-side preview of both **Sample player** and temporary pro reference **Zarina Diyas**.
- **Pre-Analyzed Demo With Automatic Hash Invalidation (`src/analysis/precomputedDemo.ts`, `public/samples/precomputed-demo.json`, `src/App.tsx`):** Precomputed genuine Chrome MediaPipe outputs for the bundled demo pair (`63/63` and `61/61` frames) so clicking **Try a comparison** starts playback in ~`188 ms`, clearly labeled **`Pre-analyzed example`** with **`Run analysis again`**. Validates SHA-256 hashes of both video files, `POSE_MODEL_SHA256`, `DETECTOR_VERSION` (`serve-timing-v1.9.0`), and `settingsFingerprint` at runtime, automatically invalidating on any change and strictly preventing athlete uploads from ever reusing demo results.
- **Enhanced Comparison Controls (`src/components/CompareScreen.tsx`):** Plays both serves continuously at normal speed (`1x`) first, highlights one prominent **`Show me the difference`** button (`0.25x` slow-motion replay), adds one-tap pause-on-event chips with single-body-part highlights, adds **`What to look for`** guidance plus a practical 3-serve repeatability check, and hides technical frame/timing details behind a collapsed drawer until requested.
- **7 New Unit & UI Tests (`70 / 70` passing) + 8 Real-Chrome Production Browser Tests:** Added `tests/precomputedDemo.test.ts` (3 tests), expanded `tests/comparisonSync.test.ts` (6 tests) and `tests/uiWorkflows.test.tsx` (16 tests), and captured an uninterrupted homepage-to-slowmo comparison recording (`docs/recordings/m19-homepage-to-slowmo-compare.mp4`).

### Fixed
- **Trimmed-Out Moment Guard (`src/analysis/comparisonSync.ts`, `src/components/CompareScreen.tsx`):** Explicitly checks whether every detected moment falls inside the shared trim overlap (`excludedMoments`); when a clip's trim cuts off an event, hides **`Show me the difference`**, names the missing moment, and offers **`Adjust trim`** and **`Inspect clips separately`** instead of promising a replay that cannot show the evidence.
- **Wrist-vs-Ball Clarity & Honest Sample Labeling:** Standardized copy on **`Highest point of the tossing hand`** (replacing `"Toss peak"`) and labeled demo serves **`Sample player`** and **`Zarina Diyas · Temporary reference · Wimbledon 2017`** (never calling the sample `"Your serve"`).

### Documented (Alexander Zverev Footage Audit)
- Audited Wikimedia Commons (0 videos across all 13 yearly Zverev categories and full-text video search) and open-license repositories; documented exactly what is missing to replace temporary reference Zarina Diyas with a verified, openly licensed normal-speed Alexander Zverev first-serve clip in `REVIEW.md` and `public/samples/ATTRIBUTION.md`.

---

## [0.5.0-m1.8] — Milestone 1.8: Synchronized Serve Comparison With Zarina Diyas (Pending Founder Approval)

### Added
- **Pure Time-Shift Comparison Engine (`src/analysis/comparisonSync.ts`):** Aligns an athlete's serve and Zarina Diyas's serve via constant time shift at **Sync at tossing hand** or **Sync at knees** without ever stretching playback speed, plays strictly the shared time overlap across unequal clip lengths, accounts for differing frame rates via combined resolution thresholding, generates one clickable plain-English difference sentence + one grounded next step, and refuses to invent comparisons when an event is missing.
- **Dedicated Side-by-Side / Stacked Comparison Screen (`src/components/CompareScreen.tsx`, `src/components/ReviewScreen.tsx`, `src/App.tsx`, `src/components/TopNav.tsx`):** Added one prominent **Compare with Zarina Diyas** button on user serve reviews (hidden on Zarina Diyas's own demo), running Zarina Diyas through the live on-device MediaPipe pipeline. Displays **`Your serve`** and **`Zarina Diyas`** moving continuously side by side on desktop and stacked cleanly on mobile (`375×812`, both players + shared controls visible, `0px` overflow) with shared Play/Pause, scrubber with `Sync`/`You`/`Pro` markers, `1x` / `0.5x` / `0.25x`, sync anchor toggle, optional toggleable highlights (`selectSynchronizedFrame`), clickable difference sentence replaying the supporting sequence in slow motion, and inline manual marking labeled **`Manually marked`**.
- **Pre-Comparison 12× Browser Repeatability Audit & Desktop/Mobile Recordings:** Independently reran both bundled clips on the production build (3× normal + 3× slowed each, including the original 63-frame clip through **Choose video**): 12/12 runs decoded 100% of unique frames with `0 ms` timestamp spread. Added continuous cleared comparison recordings (`docs/recordings/m18-compare-desktop.mp4`, `docs/recordings/m18-compare-mobile.mp4`) and desktop/mobile screenshots.
- **7 New Automated Tests (`63 / 63` passing):** Added `tests/comparisonSync.test.ts` (4 suites covering pure time-shift sync, unequal clip lengths, missing events + manual corrections, and differing frame rates) and 3 UI workflow tests in `tests/uiWorkflows.test.tsx`.

### Fixed
- **Cross-Clip Tracker Determinism (`src/analysis/pipeline.ts`):** Passed `forceFreshInstance: true` per clip so sequential analyses in the same tab (such as user serve followed by Zarina Diyas comparison) never inherit prior MediaPipe `VIDEO`-mode temporal smoothing (`0.92s` / `1.46s` identically every time).
- **Mobile Navigation & Screen Scroll Reset (`src/App.tsx`, `src/styles/theme.css`):** Reset scroll position to top on screen transitions so mobile Compare opens with both videos and shared controls immediately visible, and tightened mobile nav tab spacing for `375px` viewports.

---

## [0.4.0-m1.7] — Milestone 1.7: Device-Independent Repeatability & Verified Pro Serve Demo (Pending Founder Approval)

### Fixed (Priority #1 — Repeatability on Slow Devices)
- **Eliminated Slow-Device Frame Skipping (`src/video/frameExtractor.ts`):** Replaced real-time playback `rVFC` (which dropped frames across 360–480 ms holes during slow CPU MediaPipe inference) with paused deterministic stepping (`extractFramesViaPausedSeek`, `paused_seek_pts`) that captures genuine presentation timestamps (`metadata.mediaTime`) while keeping `<video>` paused during pose inference. Deduplicates strictly by exact `mediaTime` when available, falling back to 16×16 luma signatures on browsers without paused-seek `rVFC`.
- **Interior-Gap Coverage Rejection & Automatic Fallback (`evaluateExtractionCoverage`, `extractFramesViaDecoupledRVFC`):** Rejects decoding passes with interior gaps `> 160 ms`, `< 10 fps` effective coverage, or `< 72%` span coverage (even when the final frame reaches clip end) and automatically retries using a decoupled `0.5×` capture-first / pose-second `rVFC` pass while preserving atomic attempt isolation.
- **Honest Device-Skipped Attribution (`src/analysis/serveTimingDetector.ts`, `src/coaching/evidenceInterpreter.ts`, `src/components/ReviewScreen.tsx`):** Distinguishes large consecutive-frame decoding gaps (`device_skipped_frames`) from genuine wrist/leg invisibility and shows *"This device skipped part of the video"* with **Analyze again** instead of telling athletes to refilm a good clip.
- **Stale Body Highlight Suppression (`src/visualization/overlayRenderer.ts`, `src/components/VideoStage.tsx`):** Added `selectSynchronizedFrame` to hide overlays whenever the nearest analyzed frame is `> min(90 ms, max(55 ms, 1.5 × medianIntervalMs))` from the currently displayed video frame.
- **Post-Serve Landing Rebound Guard (`src/analysis/serveTimingDetector.ts`):** Fixed `detectSingleLegExtension` so extreme post-serve landing knee tucks (`> 1.15s` after toss peak) cannot outscore a moderate serve-drive knee extension inside the physiological serve window (`[-0.65s, +1.15s]`).

### Added (Priority #2 — Featured Professional Tour Player Demo & Benchmarks)
- **Verified Tour Player Featured Demo (`public/samples/pro-serve-zarina-diyas-wimbledon.mp4`):** Replaced the Start-screen featured clip with CC BY-SA 4.0 court-level 2017 Wimbledon footage of former WTA World No. 31 **Zarina Diyas** (filmed by John Lees Edmondson via Wikimedia Commons `File:Zarina Diyas.webm`, documented with ShareAlike & non-endorsement notice in `public/samples/ATTRIBUTION.md`), while permanently retaining the exact M1.6 `2.52s`, `25 fps` `sample-serve-side-view.mp4` clip for repeatability regression testing.
- **Prominent Two-Column Desktop / Stacked Mobile Showcase (`src/components/StartScreen.tsx`, `src/styles/theme.css`, `src/coaching/evidenceInterpreter.ts`):** Made the playable `16:9` Wimbledon video prominent above the fold on desktop and full-width on mobile (`0px` overflow), kept **Choose video** easy to find, replaced technical detector copy with **`Watch Zarina Diyas serve`**, and explained observed timing neutrally without claiming one professional's timing is ideal for everyone.
- **10× Repeatability + Multi-FPS + Pro Serve Evidence (`REVIEW.md`, `docs/recordings/m17-pro-serve-journey.mp4`):** Verified 10/10 identical `63/63` (`40 ms`, `1.52s` / `1.84s`, `+0 ms`) runs on `sample-serve-side-view.mp4` across 5× normal + 5× slowed (`4×`–`6×` CPU) Chrome runs, `30/30` (30 fps), `48/48` (60 fps), `21/21` (VFR), and identical `61/61` (`0.92s` / `1.46s`) runs on Zarina Diyas at `1×` and `4×` CPU.
- **8 New Automated Tests (`56 / 56` passing):** Added coverage for interior-gap rejection, decoupled `rVFC` retry, stale highlight hiding, device-skipped UI recovery, landing-tuck scoring regression, and neutral pro-serve review copy.

---

## [0.3.0-m1.6] — Milestone 1.6: "Show Me a Real Serve" (Pending Founder Approval)

### Added
- **"Try a real serve" with Playable Preview (`src/components/StartScreen.tsx`, `src/App.tsx`, `public/samples/`):** Kept **Choose video** primary and **Record** secondary, and added a clearly visible **Try a real serve** CTA beside a playable `<video>` preview of a cleared consenting-adult side-view serve (`public/samples/sample-serve-side-view.mp4`, CC BY-SA 3.0 `Dardo 86 7` via Wikimedia Commons, documented in `public/samples/ATTRIBUTION.md`). Clicking **Try a real serve** runs the clip through the exact same on-device `loadLocalVideoMetadata` + MediaPipe `runServeAnalysisPipeline` path (zero hardcoded timestamps).
- **Video-First Review Playback & Clickable Findings (`src/components/VideoStage.tsx`, `src/components/ReviewScreen.tsx`, `src/coaching/evidenceInterpreter.ts`):** Starts with one uninterrupted normal-speed (`1x`) replay with a prominent **Play serve** button if browser autoplay is blocked; tapping **Tossing hand at its highest** or **Knees begin to straighten** replays the surrounding movement (`±0.35s`) in slow motion (`0.25x`) with a toggleable body-part highlight and **Pause on frame** control; partial/unclear results explain plainly which moment was verified and why the other wasn't without inventing a timing difference.
- **Initial Real-Serve & Multi-FPS Browser Evidence:** Tested 2 clear real serves (`+0 ms` / `-40 ms` vs. blind visual marks), 2 difficult real clips (net-obscured legs revealing an honest MediaPipe visibility false-confidence limitation; cropped legs producing a clean honest partial result), plus 30 fps (`29/30`), VFR (`21/21`), and 60 fps (`24/48`, documenting current RVFC frame skipping). Added continuous cleared journey recording (`docs/recordings/m16-real-serve-journey.mp4`).
- **7 New Regression & Workflow Tests (`48 / 48` passing):** Covered blind no-player Reveal, blind keyboard lockout, filename-redacted copied reports, atomic decoding retry isolation, StartScreen sample CTA, autoplay-blocked Play overlay, and slow-motion finding replay.

### Fixed
- **Blind No-Player Reveal (`src/components/ReviewScreen.tsx`):** Rendered `#blind-comparison-card` and **Copy report** even when automatic analysis finds no player.
- **Blind Keyboard Lockout (`src/components/VideoStage.tsx`):** Disabled `L` and `H` shortcuts and pinned `loopBounds` to `analysis.trimWindow` while blind mode is locked so keyboard shortcuts cannot reveal automatic timing before marking.
- **Filename Redaction (`src/coaching/evidenceInterpreter.ts`):** Omitted original video filenames from copied validation reports by default (`Local serve clip` / `Cleared sample clip`).
- **Atomic Retry Attempt Isolation (`src/video/frameExtractor.ts`, `src/analysis/pipeline.ts`):** Added `orchestrateFrameExtraction` and `onRestorePreviousAttempt` snapshotting so a failed or lower-count seek retry can never pair Attempt 1 frame counts with Attempt 2 tracking data.
- **Sidebar Scroll Containment (`src/styles/theme.css`):** Added `.inspector-scroll > * { flex-shrink: 0; }` and a dedicated `.review-footer-actions` container so lower drawers remain clickable on shorter desktop screens.

---

## [0.2.0-m1.5] — Milestone 1.5: Reliability, Timestamp Integrity & Athlete UX (Pending Founder Approval)

### Fixed (Independent Review Regressions & Timestamp Bug)
- **Occluded / Monotonic Wrist False Positives:** Rebuilt `src/measurements/filtering.ts` with 3-point median spike suppression and gap-breaking Gaussian smoothing (`maxGapSec = 0.14s`) and rebuilt `detectTossingWristPeak` to require prior upward rise plus post-peak descent or supported plateau within the same contiguous segment—rejecting occluded-gap edges, continuously downward clips, continuously upward clips, and flagging ambiguous multi-peak clips (`ambiguous_multiple_peaks`).
- **Leg Visibility-Switch False Extension:** Rebuilt knee tracking to analyze Left and Right knee interior angles completely independently (`detectSingleLegExtension`), requiring sustained opening (`>= 3` samples, `>= 75 ms`, `>= 10°`) on the same leg, handling trophy-position pauses and landing knee bends, and combining legs only when both agree within `0.18s`.
- **Manual Override Provenance:** Fixed `applyUserEventOverride` so manual markers never upgrade automatic `status` (e.g. `insufficient_data` on no-person clips), preserve all automatic warnings, mark manual points as `confidence: 'manual'` (`Manually marked` / `Mixed`), and restore exact original automatic state on reset.
- **Duplicate-Seek Timestamp Inflation:** Rewrote `src/video/frameExtractor.ts` to prefer `requestVideoFrameCallback` (`metadata.mediaTime` PTS) with pixel-deduplicated seek fallback (`approximate_seek`), strict seek timeout rejection, full `PoseLandmarker` reset on fallback, and incomplete-decoding reporting. Verified on a 24-source-frame 24fps clip (`Unique frames: 24`, `42 ms med (41–42)`, `Media PTS` vs. M1's inflated 48 samples @ 39.9 Hz).
- **Uncertainty Honesty:** Removed unvalidated `±ms` accuracy guarantees; uses local frame spacing and reports *"These moments are too close to tell which came first."* when separation falls within local temporal resolution.
- **Session Isolation & Race Safety:** Added monotonic run guards in `src/App.tsx`, immediate stale-result invalidation when changing racket hand or trim window, clean cancellation when switching screens during processing, and pooled warm `PoseLandmarker` reuse across clips.

### Changed (Athlete-First UI, Privacy & Build Hygiene)
- **Start Screen:** Replaced engineering copy with *"Review your serve"* / *"See when your tossing hand peaks and your legs begin to straighten."*, prominent `Choose video` + `Record` actions, collapsible `How to film` with a clearer proportional anatomical court illustration, and removed all internal dev labels (`Milestone 1`, `Planned` cards).
- **Setup Screen:** Removed unused movement selector and optional note textarea; replaced disconnected trim sliders with a single unified draggable trim timeline with keyboard/touch handle controls, `Replay selected serve`, and a `Mark moments first (blind test)` toggle.
- **Review Screen:** Prioritizes one natural main finding, `Replay both in slow motion`, two moment cards (`Tossing hand at its highest`, `Knees begin to straighten`) with real locally extracted frame thumbnails and `Show me` jump controls, clean single-card no-person recovery UI, collapsible `Adjust markers` and `Details & graphs` drawers, face-avoiding video-clamped overlays, and gap-broken SVG telemetry curves.
- **Blind Validation Workflow:** Built local blind marking before revealing automatic estimates with signed millisecond diff table, footage classification, and copyable text-only Markdown report.
- **Self-Hosted Fonts, Pinned Model Checksum & Public Repo Hygiene:** Replaced Google Fonts with self-hosted `@fontsource` Latin `.woff2` files, pinned `pose_landmarker_full.task` (v1) with SHA-256 checksum verification wired into `prebuild`, updated docs to reflect **PUBLIC** repository visibility, and replaced blacklist export exclusions with an explicit allowlist in `scripts/export-sanitized-bundle.mjs`.

### Added
- 19 new automated tests (`41 / 41` total passing across 7 test suites): 5 permanent independent-review regressions, 7 unseen biomechanical stress tests, gap-breaking filter test, frame signature dedup tests, and 4 React UI integration tests.

---

## [0.1.0-m1] — Milestone 1: Initial Serve Timing Analysis Lab
- Initial local-first MediaPipe Pose Landmarker prototype, dark sports-lab UI, 22 baseline Vitest tests, and GitHub PR #1 setup.
