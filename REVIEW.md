# Replay 360 — Independent Reviewer Guide (`REVIEW.md`)

> **Live Temporary HTTPS Preview (Sanitized `dist/` Only):** [`https://rnadav0425-tech.github.io/replay360/`](https://rnadav0425-tech.github.io/replay360/)
> - **Development Branch / PR:** `review/m1-serve-timing` · [Pull Request #1](https://github.com/rnadav0425-tech/replay360/pull/1) (unmerged — `main` remains at initial setup `92feb8f`)
> - **Deployed Preview Branch:** Orphan `gh-pages` branch built by `scripts/deploy-gh-pages-preview.mjs` containing **only** the 29 sanitized `dist/` artifacts + `.nojekyll`.
> - **How to Verify the Deployed Build:** Tap **Privacy** in the top navigation bar and read `#method-build-info` (`branch · short-sha · UTC timestamp`) — intentionally omitted from the public homepage.
> - **Zverev First-Serve Lesson Status:** **BLOCKED** — no authorized, single-delivery Alexander Zverev first-serve clip has been supplied or cleared for public web playback yet. The public homepage keeps the Zverev lesson disabled with a quiet status note while the full on-device personal coaching session works live right now.

---

## 1. What Changed in This Milestone (Separately Reviewable Commits)

1. **Commit 1 (`150649f`) — Coaching Evidence Hierarchy, Async Override Race Guard & Zverev Lesson Consistency:**
   - Rebuilt `src/coaching/evidenceInterpreter.ts` around one unified `describeServeEvidence` decision order: `(1)` unreadable/no-person/skipped frames → `(2)` missing/unreliable body checkpoints (never hidden by `unknown` or `slow_motion` recording speed) → `(3)` frame-resolution separability (`"I can see both moments, but I can’t tell which came first at this frame rate."`) → `(4)` recording-speed restriction on real-world milliseconds.
   - Fixed manual correction copy so marking tossing hand on a cropped-knee clip reports `"You marked the tossing hand (1.00s). We couldn’t verify the knees."` (and the reverse) — never claiming the camera estimated an unverified joint.
   - Fixed `handleOverrideEvent` async thumbnail race in `src/App.tsx` with a monotonic per-slot edit sequence (`overrideEditSeqRef`) + `activeRunIdRef`, `analysisId`, `objectUrl`, and `origin === 'user_adjusted'` guards across primary review, 3-serve slots, and Serve B comparison.
   - Added frame-spacing-aware `resolveLessonOrder` and rejected reversed `reviewedOrder` or conflicting `recordingSpeed` / `isSlowMotion` flags in `src/analysis/viewingDemoConfig.ts`.
   - Permanent regression tests: `tests/evidenceInterpreter.test.ts` (7 cases), `tests/overrideRace.test.tsx`, and 3 new cases in `tests/watchZverevPlayer.test.tsx`.

2. **Commit 2 (`6516433`) — One Continuous Recording → 3-Serve Manual Filmstrip Selector & Sequential Batch Analysis:**
   - Added `src/analysis/multiServeSelection.ts`, capped `sampleVideoFilmstrip` (`<= 12` lightweight thumbs) in `src/video/frameExtractor.ts`, and `src/components/MultiServeSelector.tsx`.
   - Recordings `>= 4.5s` offer **Single serve** vs **Review up to 3 serves from this video**: tap/scrub to each serve, press **Mark this serve** (playhead-anchored window with immediate looping preview, never blindly slicing a long video into thirds), overlap guard (`>= 60%` overlap rejected), numbered cards `1–3` with Move/Remove + **Undo**, and sequential batch analysis (`Reviewing serve X of N`) that reuses the loaded pose model once across all serves, preserves completed serves on Cancel, isolates single-serve failure, and lands straight on the Practice Set view for 2–3 serves.
   - Permanent regression tests: `tests/multiServeSelection.test.tsx`.

3. **Commit 3 (`214f693`) & CSS Polish — Homepage Framing, 5-Second Practice Set Answer & Aspect-Preserving Practice Recap:**
   - Enlarged interactive SVG silhouette on `StartScreen.tsx` with clean outside controls (`Tossing hand peak` vs `Knees start straightening`), unified framing rule (`"Move back until your shoes and fully raised tossing hand fit with space above."`), honest desktop vs. touch `Record a serve` label, and a 3-tile visual framing comparison (**Good framing** vs **Cropped wrist** vs **Hidden knees**) in `FilmingGuide.tsx` (removing the old `6–8 m` distance conflict).
   - Centered `ConsistencyScreen.tsx` on **“Does my serve start the same way each time?”** with 5-second plain-English headlines, **Compare the difference** shortcut (only when spread exceeds frame resolution, with transparent reason), **Hand highest** / **Knees start to straighten** toggle, **Next check** card, **See measurements** disclosure, and **Back to my set** return button from `ReviewScreen.tsx`.
   - Replaced fixed-box recap rendering with `src/visualization/practiceRecap.ts` (`fitAspectPreservingRect`, pixel-measured wrapping with zero truncation, dynamic canvas height, athlete frame images **OFF by default** for privacy, single-serve & 3-serve set PNG + text copy + open-image fallback).
   - Fixed undefined `--accent-lime-muted` CSS token (→ `--accent-lime-dim`) and `:hover` specificity overriding selected recording-speed pills in `src/styles/theme.css`.
   - Permanent regression tests: `tests/practiceRecap.test.ts` (4 tests covering portrait 9:16, landscape 16:9, long text, manual labels, missing images, image-free default, pro-frame block, and canvas failure fallback).

---

## 2. Live Hosted HTTPS Preview QA (`https://rnadav0425-tech.github.io/replay360/`)

Tested directly against the deployed GitHub Pages preview in fresh unauthenticated headless Linux Chromium (`1280×860` desktop and `375×812` simulated narrow width):

| Check | Status | Measured Live Result |
| :--- | :--- | :--- |
| **Build ID under Privacy matches deployed commit** | **PASS** | `#method-build-info` matched deployed commit (`214f693` before docs commit; re-verified after final docs redeploy) |
| **Homepage & Filming Guide framing consistency** | **PASS** | `0 px` horizontal overflow at `1280 px` and `375 px`; 3 framing tiles rendered; zero `6–8 m` conflict |
| **1 continuous recording (`11.56s`) → mark 3 serves → batch analysis** | **PASS** | Overlap rejection blocked duplicate window (`"This window overlaps Serve 1..."`), all 3 serves analyzed sequentially in **`25.87 s` cold** (including first-time 8.35 MB model fetch + WASM init), **pose model fetched once (`1` request total across all 3 serves + subsequent runs)**, landed directly in Practice Set (`3 of 3 usable`, `"Your tossing hand peaked first in all 3 serves."`) |
| **Warm single short serve (`2.52s`, 25 fps, 63 frames)** | **PASS** | **`9.33 s`** on headless CPU-only Chromium (no GPU delegate) |
| **Inspect Serve 1 → Review → Recap → Rapid double edit + Undo → Compare → Return** | **PASS** | `Back to my set` worked; Practice Recap defaulted images **unchecked**, generated crisp `960×740` (landscape) & `960×830` (portrait `360×640`) PNGs with preserved aspect ratio; rapid `0.85s` → `1.05s` → `Undo` cleanly restored `0.85s`; tab-hidden `visibilitychange` paused video; Compare opened and returned cleanly |
| **Cropped-knee clip + Unknown speed (default)** | **PASS** | Headline: `"I found your tossing hand, but your knees aren’t visible enough to compare."` Next step prioritized framing/crop adjustment — NOT `"Confirm normal speed"` |
| **Corrupt file upload** | **PASS** | Graceful inline error (`"Your browser could not decode this video file..."`), zero crash |
| **Privacy network audit on personal uploads** | **PASS (with 1 transparent SDK note)** | **Zero** outgoing requests containing personal video bytes, filenames, extracted frames, pose landmarks, or analysis results. Note: `@mediapipe/tasks-vision` WASM internally sends an initialization telemetry ping to `https://odml.pa.googleapis.com/v1/log` when initializing `PoseLandmarker` (no user media, filename, or pose data). |
| **Physical phone test (iOS Safari / Android Chrome)** | **NOT TESTED** | Headless desktop Chromium at `375 px` is **not** a physical phone test. See Section 5 for the 60-second phone checklist. |

---

## 3. Honest Validation Footage Inventory (Independent vs. Transformed)

- **Genuine independent serve recordings tested (`2` total, kept as excluded test fixtures):**
  1. `sample-serve-side-view.mp4` (25 fps, 63 frames) — blind human marks `f38` (`1.520s`) / `f46` (`1.840s`) vs. live detector `1.52s` / `1.84s` (**0 frames** discrepancy).
  2. `pro-serve-zarina-diyas-wimbledon.mp4` (23.976 fps, 61 frames) — blind human marks `f22` (`0.918s`) / `f35` (`1.460s`) vs. live detector `0.92s` / `1.46s` (**0 frames** discrepancy).
- **Transformed / synthetic QA clips (`8` variants, NOT independent players):** `continuous_3_serves.mp4` (11.56s 3-serve concatenation of Fixture 1), `lefthanded_serve.mp4`, `portrait_serve.mp4`, `slowmo_export.mp4`, `cropped_no_knees.mp4`, `cropped_no_wrist.mp4`, `no_person_court.mp4`, `corrupt_file.mp4`.
- **What is needed next to validate accuracy broadly (not just these 2 clips):** 5–10 independent phone recordings across different players, right- and left-handed servers, portrait & landscape, 30/60/120 fps VFR phone exports, varied court backgrounds/lighting, and real multi-serve continuous recordings.

---

## 4. Zverev First-Serve Source Status & Ready-to-Send Request

- **Status:** **BLOCKED** — still zero openly licensed Alexander Zverev first-serve recordings available, and the TennisUnleashed Cincinnati 2014 YouTube embed (`FxLdbzwcbDQ`) remains blocked by embed error `150/101` (and embedding does not grant rights to trim, freeze-frame, or annotate).
- **Contact page:** TennisUnleashed — [`https://www.tennisunleashed.net/contact/`](https://www.tennisunleashed.net/contact/)
- **Ready-to-send request (not sent — requires founder approval):**
  > Hello TennisUnleashed team, we are building a non-commercial tennis serve learning prototype (Replay 360) and would like permission to license or use one continuous Alexander Zverev first-serve clip (full body, tossing hand, and knees visible from preparation through landing) for interactive inline playback, replay, and pausing at two instructional moments on our web preview with full source attribution—plus, only if approved, a poster frame and simple coaching markers. Could you let us know if you offer a short clip or licensing terms for this use?

---

## 5. Automated Verification & Public-Safe Screenshots

- **`npm run lint`:** `0` warnings, `0` errors (`oxlint`)
- **`npm run test:run`:** **17 test files, `126 / 126` passed** (Vitest)
- **`npm run build`:** Passed (`pose_landmarker_full.task` SHA-256 verified, `tsc -b && vite build`, `0` chunk warnings)

Public-safe screenshots committed to `docs/screenshots/` (using only cleared/permitted test fixture footage):
- [`docs/screenshots/m27-start-1280.png`](./docs/screenshots/m27-start-1280.png) & [`docs/screenshots/m27-start-375.png`](./docs/screenshots/m27-start-375.png) — Updated homepage with clean interactive silhouette & unified framing rule
- [`docs/screenshots/m27-multi-select-1280.png`](./docs/screenshots/m27-multi-select-1280.png) — One continuous recording → 3-serve filmstrip selector with numbered slots
- [`docs/screenshots/m27-review-1280.png`](./docs/screenshots/m27-review-1280.png) & [`docs/screenshots/m27-review-375.png`](./docs/screenshots/m27-review-375.png) — Athlete evidence review with `Show me`, `Back to my set`, and two-frame evidence strip
- [`docs/screenshots/m27-practice-set-1280.png`](./docs/screenshots/m27-practice-set-1280.png) & [`docs/screenshots/m27-practice-set-375.png`](./docs/screenshots/m27-practice-set-375.png) — Completed 3-serve practice set answering `"Does my serve start the same way each time?"`

---

## 6. 60-Second Physical-Phone Test Checklist (iOS Safari / Android Chrome)

1. Open [`https://rnadav0425-tech.github.io/replay360/`](https://rnadav0425-tech.github.io/replay360/) on your phone and tap **Privacy** to confirm the live build ID matches the latest commit.
2. Record one continuous side-view video of 3 serves (or pick an existing multi-serve video from your camera roll) with your shoes and fully raised tossing hand inside the frame.
3. Tap **Review up to 3 serves from this video**, scrub to each serve, tap **Mark this serve**, tap **Normal speed**, and tap **Review 3 serves**.
4. Verify you land directly on **Does my serve start the same way each time?**, toggle **Hand highest** / **Knees start to straighten**, tap **Inspect / mark** on Serve 1, test **That frame looks wrong** + **Undo**, tap **Back to my set**, and check **Save set recap** (images off by default).
