# Replay 360 — Independent Reviewer Guide (`REVIEW.md`)

> **Status Summary:** **Zverev demo: blocked** — no authorized, publicly distributable or unrestrictedly embeddable single-delivery Alexander Zverev first-serve clip exists in the repo or open media sources yet. The public homepage keeps the Zverev lesson honestly marked **Temporarily unavailable** (zero dead demo buttons, zero old players, zero YouTube requests on load) while the complete guided-lesson player, source-isolated validation, and on-device athlete review workflow are implemented, tested (`110 / 110` automated tests, `0` lint warnings), and verified in real Chromium.

---

## 1. Honest Verification Table (No Inflated Passes)

| # | Check | Status | Evidence |
| :--- | :--- | :--- | :--- |
| 1 | **Genuine Zverev footage moves inside the app** | **BLOCKED / FAIL** | No authorized single-delivery Zverev first-serve `.mp4` is supplied yet, and default TennisUnleashed YouTube embed (`FxLdbzwcbDQ`) returns `onError 150/101` with zero clock advance in this environment. Public homepage honestly marks the demo **Temporarily unavailable**. |
| 2 | **Verified first serve only** | **BLOCKED / FAIL** | `src/analysis/verifiedDemoSegment.json` keeps `segmentsBySource: {}` and `verifiedSegment: null` until authorized footage is visually reviewed frame by frame. |
| 3 | **Three successful bounded replays on Zverev** | **BLOCKED / FAIL** | Bounded 3× replay + lead-in checkpoint auto-pause pass in unit tests (`tests/watchZverevPlayer.test.tsx`), but **not** yet on genuine Alexander Zverev footage. |
| 4 | **Two verified checkpoints on Zverev** | **BLOCKED / FAIL** | `validateGuidedLesson()` strictly requires 2 distinct usable verified checkpoints before unlocking `Try the demo`, preventing partial or empty segments from advertising a ready lesson. |
| 5 | **Cross-source YouTube timestamp isolation** | **PASS** | Removed `externalTargetSec` cross-source transfer completely (`resolveYouTubeDestinationUrl`). Verified by 3-case regression test in `tests/watchZverevPlayer.test.tsx`: native knee at `2.6s` resolves to YouTube’s own `14s` when mapped, and bare `watchUrl` (no `&t=`) when YouTube has no verified segment or lacks a matching checkpoint. |
| 6 | **Boundary-clamped honest step controls & backgrounding** | **PASS** | `WatchZverevScreen` and `LocalReferenceViewer` clamp stepping strictly inside `[startSec, endSec]`, label unknown-fps steps honestly (`−0.03s` / `+0.03s`) instead of `-1f/+1f` unless `frameRateFps` is verified, and pause cleanly on `visibilitychange`. |
| 7 | **Personal video analysis & honest failure handling** | **PASS** | Verified live in real Chromium + MediaPipe WASM on `http://localhost:4173/`: landscape normal-speed serve detected both moments, `Hide marks` toggled cleanly, inline `That frame looks wrong` + `Use this frame` + `Undo` worked, `Try another serve` preserved left-handed selection while resetting clip-specific frames/results (`0.92s` on second serve), direct uploads showed zero Zverev references, and cropped clip honestly reported `Couldn't verify` on knees. |
| 8 | **Duplicate serves, slow-motion policy & 3-serve consistency** | **PASS** | All existing regression tests in `tests/consistencyFlow.test.tsx`, `tests/comparisonSync.test.ts`, and `tests/serveTimingDetector.test.ts` pass (`110 / 110`). |
| 9 | **Mobile & desktop layout (`320px–1280px`)** | **PASS (Simulated)** | Verified in headless desktop Chromium at `1280×860`, `390×844`, `375×812`, and `320×568`: `scrollWidth === innerWidth` (`0px` horizontal overflow) across Start, Privacy/Method, and Review screens. |
| 10 | **Physical-phone testing (iOS Safari / Android Chrome)** | **NOT TESTED** | Headless desktop Chromium mobile viewports are **not** a physical iPhone or Android device test. |

---

## 2. Source Audit & Recommended Licensing Path

Sources checked (time-boxed audit):
1. **Repository & configured build assets (`public/`, `verifiedDemoSegment.json`):** Zero Zverev media files; `segmentsBySource: {}`, `verifiedSegment: null`.
2. **Wikimedia Commons:** Zero Zverev serve videos (only an unrelated 1933 photograph).
3. **Vimeo, Internet Archive, Pexels, Pixabay:** Zero openly licensed Alexander Zverev first-serve clips.
4. **TennisPlayer.net (`https://www.tennisplayer.net/players/alexander-zverev/`):** Proprietary subscription library (not cleared for redistribution or public web demo).
5. **TennisUnleashed (`https://www.youtube.com/watch?v=FxLdbzwcbDQ` — *Cincinnati 2014*):** Recommended licensing partner. Contact page verified at `https://www.tennisunleashed.net/contact/`. Embedding alone does not authorize trimming, freeze frames, or instructional annotation, and its YouTube embed returned `150/101` in this runner.

Once an authorized single-delivery MP4 or approved HTTPS media URL is supplied, configure `VITE_ZVEREV_NATIVE_VIDEO_URL`, `VITE_ZVEREV_NATIVE_ASSET_ID`, `VITE_ZVEREV_NATIVE_REVISION`, optional `VITE_ZVEREV_NATIVE_POSTER_URL`, and populate the matching source entry with two verified checkpoints in `src/analysis/verifiedDemoSegment.json` — no redesign required.

---

## 3. Repository, Branch & Preview Status

- **Repository (PUBLIC):** `https://github.com/rnadav0425-tech/replay360`
- **Default branch (`main`):** `92feb8f` (*initial setup only — unmerged*)
- **Review branch (`review/m1-serve-timing`):** Pull Request #1 (`https://github.com/rnadav0425-tech/replay360/pull/1`, unmerged)
- **Build Identifier:** Visible in **Privacy** (`#method-build-info`), omitted from the public homepage.
- **Shareable HTTPS Preview URL:** **None enabled yet** (`has_pages: false`, zero external deployments). `http://localhost:4173/` runs inside the remote VM only and requires founder approval before enabling a free (`$0`) HTTPS preview host.

---

## 4. Automated Verification & Clean Public Screenshots

- **`npm run lint`:** `0` warnings, `0` errors (`oxlint`, 51 files, 116 rules)
- **`npm run test:run`:** **13 test files, `110 / 110` passed** (Vitest)
- **`npm run build`:** Passed (`pose_landmarker_full.task` SHA-256 verified, `tsc -b && vite build`)

Public-safe screenshots committed to `docs/screenshots/`:
- [`docs/screenshots/m25-start-1280.png`](./docs/screenshots/m25-start-1280.png) — Desktop `1280px` two-choice athlete workspace with honest `Temporarily unavailable` Zverev demo card
- [`docs/screenshots/m25-start-375.png`](./docs/screenshots/m25-start-375.png) — Mobile `375px` two-choice workspace (`0px` overflow)
- [`docs/screenshots/m25-privacy-1280.png`](./docs/screenshots/m25-privacy-1280.png) — Privacy & Method screen with build identifier and quiet optional local reference viewer
