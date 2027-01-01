# Replay 360 — Independent Reviewer Guide (`REVIEW.md`)

> **Start here (ChatGPT / Independent Reviewer):** This document summarizes the exact state of the **Zverev First-Serve Playable & Replayable Viewing Demo** milestone on branch `review/m1-serve-timing` (Pull Request #1). Every claim below reflects what was directly verified in automated tests and real headless Chromium—nothing is guessed, mocked as live proof, or fabricated.

---

## 1. Honest Playback Verification Summary

**Status: Playback is blocked.**

- **Why:** In this cloud datacenter VM, YouTube rejects embedded playback for **both** the TennisUnleashed Zverev video (`FxLdbzwcbDQ`) **and** YouTube’s own official IFrame API reference video (`M7lc1UVf-VE`), returning `YT.Player` **`onError` code `150`** (on both `youtube-nocookie.com` and `youtube.com`) and redirecting direct `youtube.com/watch` visits to `google.com/sorry/index` (`HTTP 429`).
- **What IS proven vs. what still needs the founder’s own browser:**
  - **Proven in real Chromium on production preview (`http://localhost:4173/`):** On-demand official `https://www.youtube.com/iframe_api` loading (`0` YouTube requests on Home), explicit player readiness tracking (`loading` → `ready`), honest unverified UI copy (`Watch Zverev’s serve footage`, `Restart video`, zero `"bot check"` or `"unlocked"` engineering jargon), real automatic failure detection when YouTube blocks playback (`onError` / non-advancing clock → clean fallback card with **Try again**, **Watch on YouTube**, and **Analyze my serve**), private dev-only **Mark this serve** tool (`http://localhost:4173/?markServe=1`), mobile `375px`/`390px` zero-overflow layouts, and full on-device local serve analysis (`sample-serve-side-view.mp4` → `1.52s` tossing wrist peak, `1.84s` knee extension).
  - **Proven in deterministic official-API unit/integration tests (`tests/watchZverevPlayer.test.tsx`, 10/10 passing):** Clicking Replay before readiness, init timeout, stalled/buffering non-advancing clock, real `onError` (`150`/`101`), blocked autoplay (`needs_tap` → clear Play button), `Try again` destroy+recreate recovery, **3 consecutive bounded replays** (`loadVideoById({ videoId, startSeconds, endSeconds })` + independent clock stop at `endSec`), both moment jumps stopping at `endSec`, native `<video playsInline>` alternative, and the full **Mark this serve** workflow.
  - **Still blocked by YouTube’s datacenter restriction (requires founder’s non-datacenter browser):** Visually watching `FxLdbzwcbDQ` to confirm the exact first-serve start/end seconds and two visible moment timestamps, and verifying live clock advancement + 3 live bounded replays in a residential browser.

---

## 2. Source & Playback Test Report

- **Source URL:** `https://www.youtube.com/watch?v=FxLdbzwcbDQ`
- **Creator:** `TennisUnleashed` (`https://www.youtube.com/@TennisUnleashed`)
- **Title:** *Alexander Zverev Slow Motion 1st Serve, Kick Serve and Groundstrokes | Cincinnati 2014*
- **oEmbed Check:** HTTP `200 OK` (embeddable by creator; no YouTube bytes downloaded, extracted, or committed to GitHub)
- **Verified First-Serve Timestamps:** `null` (intentionally unpopulated until visually confirmed via `http://localhost:4173/?markServe=1` — zero guessed timestamps)
- **Browser & Viewports Tested:** Playwright Chromium (headless) on Ubuntu 24.04 cloud VM against production build preview (`http://localhost:4173/`) at Desktop `1280×840` and Mobile `375×812` & `390×812`

| Live Production Preview Check | Result | Observed Evidence |
| :--- | :--- | :--- |
| **Homepage YouTube isolation & honest CTA** | **PASS** | `0` YouTube requests before click; CTA reads **`Watch Zverev’s serve footage`** (not `"Watch Zverev’s first serve"` while `verifiedSegment === null`); `0` old players; `0` internal engineering jargon (`bot check` / `not locked in`). |
| **Official YouTube IFrame API load & readiness** | **PASS** | Clicking Watch loads `https://www.youtube.com/iframe_api` on demand and transitions `loading` → `ready`. |
| **Did the live YouTube video clock advance?** | **NO (BLOCKED)** | Clicking **Restart video** triggered YouTube’s datacenter block (`onError: 150` / non-advancing clock). Control test against YouTube’s own official demo video `M7lc1UVf-VE` also returned `onError: 150` on both `youtube-nocookie.com` and `youtube.com`, confirming a cloud-VM IP block rather than a disabled embed. |
| **Did Replay 360 automatically detect the block & show clean recovery?** | **PASS** | Automatically destroyed the failed iframe and rendered the centered fallback card (`Video playback couldn’t start here`) with **Try again**, **Watch on YouTube**, and **Analyze my serve**—no stuck spinner, no manual `"Video not playing?"` click required. |
| **Was Zverev’s verified first serve visible & did 3 live replays stop before the kick serve?** | **UNVERIFIED (BLOCKED IN VM)** | Blocked in remote VM by YouTube `onError: 150`. Bounded `loadVideoById({ startSeconds, endSeconds })` + independent clock-stop logic across 3 consecutive replays and both moment buttons is verified in `tests/watchZverevPlayer.test.tsx`, ready for live confirmation in the founder’s browser. |
| **Private dev-only “Mark this serve” tool (`/?markServe=1`)** | **PASS** | Loads cleanly on localhost only (`isLocalMarkServeAllowed()`), renders official YouTube player host, live `Current time`, **Mark first-serve start**, **Mark first-serve end**, optional Moment 1 & Moment 2 editors, **Preview marked first serve**, **Copy configuration**, and **Test in Replay360 demo now**. |
| **On-device local serve analysis regression check** | **PASS** | `tests/fixtures/sample-serve-side-view.mp4` analyzed privately on-device (`1.52s` tossing wrist peak, `1.84s` knee straightening, `0.32s` separation, **Compare with another serve** active). |
| **Mobile `375px` & `390px` layouts** | **PASS** | `0px` horizontal overflow on Start (`375/375`, `390/390`) and Watch (`375/375`, `390/390`). |

---

## 3. Branch, Repository & Automated Checks

- **Repository (PUBLIC):** `https://github.com/rnadav0425-tech/replay360`
- **Review Branch:** `review/m1-serve-timing`
- **Pull Request:** `https://github.com/rnadav0425-tech/replay360/pull/1` *(Open, unmerged — awaiting founder approval)*
- **Automated Verification:**
  - `npm run lint`: **0 warnings, 0 errors** (`oxlint`, 45 files, 116 rules)
  - `npm run test:run`: **12 test files, 87 / 87 passed** (Vitest — including 10 new tests in [`tests/watchZverevPlayer.test.tsx`](./tests/watchZverevPlayer.test.tsx))
  - `npm run build`: **Passed** (`pose_landmarker_full.task` SHA-256 verified, `tsc -b && vite build`, `0` old sample clips in `dist/`)

---

## 4. Key Files Added or Updated in This Milestone

| File | Purpose |
| :--- | :--- |
| [`src/video/youtubeIframeApi.ts`](./src/video/youtubeIframeApi.ts) | Official on-demand `https://www.youtube.com/iframe_api` loader with timeout, `YT_PLAYER_STATE`, `describeYouTubeErrorCode`, and testable `YouTubePlayerFactory` interface. |
| [`src/analysis/viewingDemoConfig.ts`](./src/analysis/viewingDemoConfig.ts) | Clean public config (`verifiedSegment: null` until visually confirmed), optional `nativeVideoUrl` inline `<video>` alternative, `getViewingDemoCtaLabel`, and localhost-only `?markServe=1` route helper. |
| [`src/components/WatchZverevScreen.tsx`](./src/components/WatchZverevScreen.tsx) | Full official YouTube IFrame Player API state machine (`loading`, `ready`, `playing`, `paused`, `ended`, `needs_tap`, `unavailable`), real clock-advancement confirmation, automatic error/stall/autoplay-block handling, bounded `loadVideoById` + independent end-time polling, and clean public copy. |
| [`src/components/MarkServeDevTool.tsx`](./src/components/MarkServeDevTool.tsx) | Private, development-only (`localhost` / `DEV`) tool at `/?markServe=1` to play the clip with normal YouTube controls, mark first-serve start/end + two moments, preview the bounded selection, test it live in Replay 360, and copy the resulting JSON config in one click. |
| [`src/components/StartScreen.tsx`](./src/components/StartScreen.tsx), [`src/App.tsx`](./src/App.tsx), [`src/styles/theme.css`](./src/styles/theme.css) | Honest dynamic CTA label (`Watch Zverev’s serve footage` → `Watch Zverev’s first serve` once verified), private `/?markServe=1` routing with session preview handoff, and overlay/dev-tool styling. |
| [`tests/watchZverevPlayer.test.tsx`](./tests/watchZverevPlayer.test.tsx), [`tests/uiWorkflows.test.tsx`](./tests/uiWorkflows.test.tsx) | 10 dedicated player/dev-tool tests covering pre-ready clicks, init timeout, stalled playback, real `onError`, blocked autoplay (`needs_tap`), `Try again`, 3 consecutive bounded replays, both moment jumps + stop boundary, native inline `<video>`, and `MarkServeDevTool`. |

---

## 5. How the Founder Can Mark & Confirm the First Serve in Under 60 Seconds

```bash
git checkout review/m1-serve-timing
npm install
npm run setup:assets
npm run build && npm run preview
```
1. Open **`http://localhost:4173/?markServe=1`** in your own browser (private dev-only route, hidden from public navigation).
2. Play the TennisUnleashed video with normal YouTube controls, pause just before Zverev’s **1st serve** begins, and click **`Mark first-serve start`**.
3. Pause right after his landing (before the kick serve) and click **`Mark first-serve end`** (optionally mark Moment 1 and Moment 2 as well).
4. Click **`Preview marked first serve`** (or **`Test in Replay360 demo now`**) to verify the exact serve plays and stops before the kick serve, then click **`Copy configuration`** and paste the JSON back so we can lock it into `ZVEREV_VIEWING_DEMO.verifiedSegment`.

---

## 6. Visual Evidence (Desktop & Mobile `375px`/`390px`)

- **Desktop (`1280px`):**
  - [`docs/screenshots/m22-desktop-start.png`](./docs/screenshots/m22-desktop-start.png) — Clean Start screen (`Analyze my serve` + `Watch Zverev’s serve footage`, zero jargon)
  - [`docs/screenshots/m22-desktop-watch-footage.png`](./docs/screenshots/m22-desktop-watch-footage.png) — Automatic fallback card after real YouTube `onError` / playback block (`Try again`, `Watch on YouTube`, `Analyze my serve`)
  - [`docs/screenshots/m22-desktop-mark-serve-tool.png`](./docs/screenshots/m22-desktop-mark-serve-tool.png) — Private dev-only `Mark this serve` tool (`http://localhost:4173/?markServe=1`)
- **Mobile (`375px` & `390px`):**
  - [`docs/screenshots/m22-mobile375-start.png`](./docs/screenshots/m22-mobile375-start.png) — Stacked `375px` Start screen (`0px` overflow)
  - [`docs/screenshots/m22-mobile375-watch-footage.png`](./docs/screenshots/m22-mobile375-watch-footage.png) — `375px` Watch screen (`READY` state, full-width player, honest multi-stroke copy)
  - [`docs/screenshots/m22-mobile390-watch-footage.png`](./docs/screenshots/m22-mobile390-watch-footage.png) — `390px` Watch screen (`0px` overflow)
