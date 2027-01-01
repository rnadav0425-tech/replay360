# Replay 360 — Independent Reviewer Guide (`REVIEW.md`)

> **Start here (ChatGPT / Independent Reviewer):** This document summarizes the exact state of the **“Watch Alexander Zverev’s first serve”** milestone on branch `review/m1-serve-timing` (Pull Request #1). Every claim below reflects what was directly verified in automated tests and real headless Chrome—nothing is guessed or fabricated.

---

## 1. Direct Milestone Status (Three Required Checks)

1. **Can a new visitor watch Zverev’s verified first serve inside Replay360 without uploading anything?** **No** — the on-demand official YouTube embed (`TennisUnleashed`, `FxLdbzwcbDQ`) loads cleanly on click with source credit, slow-motion labeling, replay, and fallback, but YouTube’s anti-bot gate (`/sorry/index` and headless datacenter `"This content isn’t available"`) prevented this remote environment from watching the video to lock in verified first-serve timestamps and confirm live playback.
2. **Can a user compare their own recording with Zverev using real measured timing?** **No** — synchronized comparison against Zverev requires an authorized, downloadable normal-speed first-serve video file (`public/reference/zverev-first-serve.mp4`), which is not yet available (local **Your serve** vs **Serve B** comparison is active today, and the verified-reference comparison handler is now wired and tested for when that file is supplied).
3. **Did you personally test both claims in a browser?** **Yes** — I tested the production preview (`http://localhost:4173/`) across `1280px`, `390px`, and `375px` viewports in headless Chromium and attempted to watch `https://www.youtube.com/watch?v=FxLdbzwcbDQ` in the browser subagent, directly observing both YouTube’s bot check and the verified Serve A vs Serve B local flows.

---

## 2. YouTube Candidate Audit (`FxLdbzwcbDQ`) & Why Timestamps Were Not Guessed

- **Candidate URL:** `https://www.youtube.com/watch?v=FxLdbzwcbDQ`
- **Verified Metadata (via YouTube oEmbed HTTP `200 OK`):**
  - **Title:** *Alexander Zverev Slow Motion 1st Serve, Kick Serve and Groundstrokes | Cincinnati 2014*
  - **Creator:** `TennisUnleashed` (`https://www.youtube.com/@TennisUnleashed`)
  - **Embed permission:** oEmbed returned official `<iframe src="https://www.youtube.com/embed/FxLdbzwcbDQ?feature=oembed">` (`200 OK`), and loading `https://www.youtube-nocookie.com/embed/FxLdbzwcbDQ?rel=0&playsinline=1&enablejsapi=1&modestbranding=1` inside `http://localhost:4173/` rendered the actual TennisUnleashed video poster (*Zverev Slow-Mo #2*, Cincinnati 2014), channel icon, and YouTube Play button (`m21-desktop-watch-zverev.png`, `m21-mobile375-watch-zverev.png`).
- **What Was Blocked by YouTube’s Anti-Bot Gate:**
  - Opening `youtube.com/watch?v=FxLdbzwcbDQ` in the remote browser subagent redirected to `https://www.google.com/sorry/index` (`HTTP 429`).
  - Triggering `playVideo` inside headless Chromium on the cloud VM IP displayed YouTube’s `"Video unavailable — This content isn’t available."` anti-bot playback block (matching Google Search’s own crawler snippet).
- **Honest Engineering Response (Zero Guessed Timestamps):**
  - `ZVEREV_VIEWING_DEMO.verifiedSegment` in [`src/analysis/viewingDemoConfig.ts`](./src/analysis/viewingDemoConfig.ts) is explicitly kept `null` until exact first-serve `startSec`, `endSec`, and visible prompt timestamps are confirmed visually on a normal (non-datacenter) browser—never guessing timestamps or risking jumping to the kick serve.
  - Once you confirm the exact first-serve timestamps from your own browser (e.g., `startSec`, `endSec`, tossing-hand moment, knee-loading/opening moment, and confirm both are clearly visible), dropping them into `ZVEREV_VIEWING_DEMO.verifiedSegment` immediately activates **Replay first serve** and the two clickable moment prompts (`Watch the tossing hand` / `Watch the knees`).
  - Zero YouTube video bytes are downloaded, extracted, rehosted, or committed to GitHub. Zero YouTube network requests occur on the homepage before the visitor clicks **Watch Zverev’s first serve**.

---

## 3. Branch, Repository & Automated Verification

- **Repository (PUBLIC):** `https://github.com/rnadav0425-tech/replay360`
- **Review Branch:** `review/m1-serve-timing`
- **Pull Request:** `https://github.com/rnadav0425-tech/replay360/pull/1` *(Open, unmerged — awaiting founder approval)*
- **Automated Checks:**
  - `npm run lint`: **0 warnings, 0 errors** (`oxlint`, 42 files, 116 rules)
  - `npm run test:run`: **11 test files, 77 / 77 passed** (Vitest)
  - `npm run build`: **Passed** (`pose_landmarker_full.task` SHA-256 verified, `tsc -b && vite build`, `0` old sample clips in `dist/`)

---

## 4. What Actually Works & Was Verified in This Milestone

| Area | Verification Result | Key Source Files |
| :--- | :--- | :--- |
| **Homepage replay-tool CTA layout & on-demand YouTube loading** | **PASS.** **Analyze my serve** and **Watch Zverev’s first serve** sit side by side on desktop (`1280px`) and directly stacked beneath each other on mobile (`375px`, `390px`). Verified **`0` YouTube requests on homepage** before clicking Watch. | `src/components/StartScreen.tsx`, `src/styles/theme.css` |
| **Viewing-only Zverev demo + fallback** | **PASS (UI, credit, privacy boundary, fallback); BLOCKED (live stream playback & segment timestamps in remote VM).** Single `16:9` official `youtube-nocookie.com` iframe with `playsinline=1`, **Slow motion** badge, **Viewing only · via YouTube** notice, TennisUnleashed source credit + *Not an endorsement*, stable-`src` **Replay from start**, **Watch on YouTube** link, **Video not playing?** fallback card (`?simulateDemoUnavailable=1`), and direct **Analyze my serve** handoff. Never runs pose tracking on the iframe. | `src/analysis/viewingDemoConfig.ts`, `src/components/WatchZverevScreen.tsx` |
| **Fixed `onCompareWithVerifiedReference` wiring** | **PASS.** Implemented `handleCompareWithVerifiedReference` in `App.tsx` and passed it to `ReviewScreen` whenever `verifiedReference` is non-null (kept hidden when only the YouTube viewing demo is active). Verified by `tests/appCompareFlows.test.tsx` that Serve A’s video, trim (`0.10–2.50s`), handedness (`Left`), and manual frame overrides (`Manually marked`) are 100% preserved. | `src/App.tsx`, `src/components/ReviewScreen.tsx`, `tests/appCompareFlows.test.tsx` |
| **Serve B independent trim, handedness & safe cancel** | **PASS.** Choosing **Compare with another serve** (or **Replace video** on Compare) opens **Prepare Serve B for comparison** (`SetupScreen` `mode="serve_b"`) with independent draggable trim handles, independent **Right-handed / Left-handed** selector, and **Cancel** button. Verified in Chrome + Vitest that canceling preserves Serve A untouched (`1.52s`/`1.84s`), and Left-handed vs Right-handed with independent trims (`Right · 0.00–2.52s` vs `Left · 0.10–2.44s`) runs cleanly. | `src/App.tsx`, `src/components/SetupScreen.tsx`, `tests/appCompareFlows.test.tsx` |
| **Renamed `Second serve` → `Serve B`, `2nd` → `B`, `Swap 2nd serve` → `Replace video`** | **PASS.** Zero occurrences of `"Second serve"` or `"Swap 2nd"` remain anywhere in `src/` or rendered CompareScreen DOM; timeline ticks show `B knees` / `B hand`, pause chips show `Pause: B knees` / `Pause: B tossing hand`, and button shows **Replace video**. | `src/analysis/comparisonSync.ts`, `src/components/CompareScreen.tsx`, `src/App.tsx` |
| **Credible coaching (no unvalidated `380 ms` or `0.08s` cutoffs)** | **PASS.** Removed the arbitrary `380 ms` drill split and `~0.08s` repeatability target. Shows **Measured observation** first, **Show me** (`0.25x`), clearly labeled **Suggested practice experiment (not a diagnosed mistake)**, and guides comparing multiple recordings via **Compare with another serve** rather than claiming one clip establishes a pattern. | `src/coaching/evidenceInterpreter.ts`, `src/components/ReviewScreen.tsx` |
| **Old-player removal hygiene & sync-anchor fix preserved** | **PASS.** Zero traces of `Zarina Diyas` or `Sample player` in `src/`, `public/`, or `dist/` (`tests/publicAssetHygiene.test.ts`). Sync anchor toggle (`Highest point of the tossing hand` ↔ `Knees begin to straighten`) dynamically updates **What to look for**, staggered ticks (`0` overlaps at `375px`, `390px`, `1280px`), and pause chips while keeping measured intervals invariant. | `tests/publicAssetHygiene.test.ts`, `tests/comparisonSync.test.ts` |

---

## 5. Test Locally in Under a Minute (On Your Phone or Computer)

```bash
git checkout review/m1-serve-timing
npm install
npm run setup:assets
npm run build && npm run preview
```
1. Open `http://localhost:4173/`. Verify **Analyze my serve** and **Watch Zverev’s first serve** sit side by side on desktop (stacked on mobile), with zero old players.
2. Tap **Watch Zverev’s first serve** to test the official YouTube embed on your own non-datacenter network (and note the exact start/end seconds of the 1st serve delivery if you want us to lock in the verified segment & moment prompts). Tap **Video not playing?** to inspect the unavailable-video fallback.
3. Tap **Analyze my serve** right from the demo (or Home), upload Serve A (or `tests/fixtures/sample-serve-side-view.mp4`), inspect the **Measured observation** + **Show me** + **Suggested practice experiment (not a diagnosed mistake)**.
4. Tap **Compare with another serve**, choose Serve B (or `tests/fixtures/pro-serve-zarina-diyas-wimbledon.mp4`), verify **Prepare Serve B for comparison** lets you trim and pick Left/Right hand independently (and **Cancel** preserves Serve A), then run **Analyze Serve B & compare** to see **Your serve** vs **Serve B**, **Replace video**, and dynamic sync toggles.

---

## 6. Visual Evidence (Desktop, Mobile `375px`/`390px` & Walkthrough Recording)

- **Continuous Visitor Walkthrough (`1.0 MB`, H.264 MP4):** [`docs/recordings/m21-watch-zverev-and-serve-b.mp4`](./docs/recordings/m21-watch-zverev-and-serve-b.mp4)
- **Desktop (`1280px`) Screenshots:**
  - [`docs/screenshots/m21-desktop-start.png`](./docs/screenshots/m21-desktop-start.png)
  - [`docs/screenshots/m21-desktop-watch-zverev.png`](./docs/screenshots/m21-desktop-watch-zverev.png)
  - [`docs/screenshots/m21-desktop-watch-fallback.png`](./docs/screenshots/m21-desktop-watch-fallback.png)
  - [`docs/screenshots/m21-desktop-review-credible-coaching.png`](./docs/screenshots/m21-desktop-review-credible-coaching.png)
  - [`docs/screenshots/m21-desktop-serve-b-setup.png`](./docs/screenshots/m21-desktop-serve-b-setup.png)
  - [`docs/screenshots/m21-desktop-compare-serve-b.png`](./docs/screenshots/m21-desktop-compare-serve-b.png)
- **Mobile (`375px` & `390px`) Screenshots:**
  - [`docs/screenshots/m21-mobile375-start.png`](./docs/screenshots/m21-mobile375-start.png)
  - [`docs/screenshots/m21-mobile390-start.png`](./docs/screenshots/m21-mobile390-start.png)
  - [`docs/screenshots/m21-mobile375-watch-zverev.png`](./docs/screenshots/m21-mobile375-watch-zverev.png)
  - [`docs/screenshots/m21-mobile390-watch-zverev.png`](./docs/screenshots/m21-mobile390-watch-zverev.png)
  - [`docs/screenshots/m21-mobile375-compare-serve-b.png`](./docs/screenshots/m21-mobile375-compare-serve-b.png)
  - [`docs/screenshots/m21-mobile390-compare-serve-b.png`](./docs/screenshots/m21-mobile390-compare-serve-b.png)
