# Replay 360 — Independent Reviewer Guide (`REVIEW.md`)

> **Start here (ChatGPT / Independent Reviewer):** This milestone is delivered in **two separate commits** on branch `review/m1-serve-timing` (Pull Request #1) so each area can be reviewed independently:
> 1. **Commit 1 (`9f1a16a`):** Demo repair — dual-delivery source selection (approved native `<video>` + official YouTube IFrame Player API), native startup timeout, accurate `play()` error classification, YouTube retry script cleanup, error 150 vs 153 handling, embedded-control first-play watchdog, source-bound persistent segment validation, and local MP4 + YouTube private dev marker.
> 2. **Commit 2 (HEAD):** **“Check my consistency”** 3-serve practice workflow, original recording-speed guard (`normal` / `slow_motion` / `unknown`), optional athlete-reported result tags (`In`, `Net`, `Long`, `Wide`, `Not sure`), coach-style `"What should I look at on my next serve?"` review, homepage refinement, `Clear session`, and `320px–1280px` mobile/desktop responsiveness.

---

## 1. Honest Verification Table (No Inflated Passes)

| Check | Status | Evidence |
| :--- | :--- | :--- |
| **Zverev video moves inside Replay360** | **FAIL** | In headless Chromium on this VM, YouTube’s official IFrame API returned `onError` `150/101` on `FxLdbzwcbDQ` with `clock_advanced: false`, and no authorized native Zverev `.mp4` is bundled or configured yet. |
| **Correct first serve verified** | **FAIL** | No reviewer or browser in this VM has been able to visually watch `FxLdbzwcbDQ` to confirm the first-serve start/end timestamps (`verifiedSegment` remains honestly `null` in `src/analysis/verifiedDemoSegment.json`). |
| **Three consecutive replays work** | **FAIL** | Verified on a permitted non-Zverev local MP4 (`sample-serve-side-view.mp4`, 3/3 bounded replays stopping cleanly at `2.25–2.26s`) and in unit tests (`tests/watchZverevPlayer.test.tsx`), but **not** yet verified on genuine Alexander Zverev footage. |
| **Works when YouTube is blocked** | **FAIL** | When YouTube hosts are aborted at the network layer, Replay 360 automatically shows the clean fallback card (`Try again`, `Watch on YouTube`, `Analyze my serve`), and dual-delivery native failover is unit-tested, **but** without an authorized native Zverev media URL configured (`VITE_ZVEREV_NATIVE_VIDEO_URL`), visitors cannot watch Zverev while YouTube is blocked. |
| **Three-serve consistency review works** | **PASS** | Verified end-to-end in headless Chromium on the production preview (`http://localhost:4173/`) with 3 real local serve clips (2 normal-speed + 1 cropped lower-body clip), optional `In`/`Long` tags, shared timeline, excluded-serve note (not counted as `0 ms`), median (`+0.32s`), range (`0.00s` within `~40 ms` resolution), direct `Compare Serve 1 (In) vs Serve 2 (Long)`, `Clear session`, and 5 automated tests in `tests/consistencyFlow.test.tsx`. |
| **Tested on a physical phone** | **NOT TESTED** | Verified in headless Chromium at `320px`, `375px`, `390px`, `430px`, and `1280px` (`0px` horizontal overflow on every width), which is **not** a physical iPhone or Android device test. |

---

## 2. Repository, Branch & Preview Reality Check

- **Repository (PUBLIC):** `https://github.com/rnadav0425-tech/replay360`
- **Default branch (`main`):** `92feb8f` (*initial repo setup only — no app code merged*)
- **Review branch (`review/m1-serve-timing`):** Commit 1 `9f1a16a` + Commit 2 (HEAD), open Pull Request #1 (`https://github.com/rnadav0425-tech/replay360/pull/1`, unmerged)
- **Shareable HTTPS Preview URL:** **None exists yet.** GitHub Deployments (`[]`), GitHub Pages (`404`), and `.github/workflows` are not enabled. The Vite preview server (`http://localhost:4173/`) runs only inside the remote Linux VM and is **not reachable** from the founder’s computer or phone. To test locally on your own computer/phone today, run:
  ```bash
  git checkout review/m1-serve-timing && git pull
  npm install && npm run setup:assets
  npm run preview:mark-serve
  # Then open http://localhost:4173/ (or http://localhost:4173/?markServe=1 for the private local dev marker)
  ```
  If you want a shareable HTTPS preview URL (e.g. Cloudflare Pages, Vercel, or GitHub Pages on a branch preview), please approve which hosting provider and privacy level you prefer before we configure or publish anything.

---

## 3. Authorized Alexander Zverev Footage Audit & Licensing Route

- **Project assets check:** `public/` contains only `favicon.svg`, `models/`, and `wasm/` — no Zverev video exists in the repo, and zero old players (`Zarina Diyas` / `Sample player`) exist in `src/`, `public/`, or `dist/`.
- **YouTube candidate audit (`FxLdbzwcbDQ`):**
  - **Source:** `https://www.youtube.com/watch?v=FxLdbzwcbDQ`
  - **Creator:** Jason Frausto / `TennisUnleashed` (`https://www.youtube.com/@TennisUnleashed`, `TennisUnleashed.net`)
  - **Title:** *Alexander Zverev Slow Motion 1st Serve, Kick Serve and Groundstrokes | Cincinnati 2014*
  - **oEmbed check:** HTTP `200 OK`; video ID, watch URL, creator, title, and embedded player all match the same recording (`referrerpolicy="strict-origin-when-cross-origin"` now explicitly enforced on the player iframe).
  - **Playback test result:** Pressing Play in headless Chromium on the VM returned YouTube `onError` `150` (equivalent to `101`, an embedding/playback restriction reported by YouTube in this browser environment—not claimed as conclusive proof of a cloud-IP block; error `153` is handled separately for referrer/origin config).
- **Approved External Media Host Configuration (outside public GitHub):**
  - When permission covers website playback without GitHub redistribution, configure at build/deploy time:
    - `VITE_ZVEREV_NATIVE_VIDEO_URL` — direct HTTPS URL to the authorized browser-compatible `.mp4` (must support HTTP `Range` seeking)
    - `VITE_ZVEREV_NATIVE_POSTER_URL` — optional real poster frame from that authorized footage
    - `VITE_ZVEREV_VERIFIED_SEGMENT_JSON` (or [`src/analysis/verifiedDemoSegment.json`](./src/analysis/verifiedDemoSegment.json)) — verified `{ sourceKey, startSec, endSec, prompts }` bound strictly to that exact source
- **Ready-to-Send Direct Licensing Request (Founder Action):**
  - **Creator:** Jason Frausto (`TennisUnleashed` / `TennisUnleashed.net`, `https://www.youtube.com/@TennisUnleashed`)
  - **Source clip:** `https://www.youtube.com/watch?v=FxLdbzwcbDQ` (*Alexander Zverev Slow Motion 1st Serve, Kick Serve and Groundstrokes | Cincinnati 2014*)
  - **Short message you can send:**
    > Hi Jason — I’m building Replay 360, a tennis serve review web app, and I’d love to feature a short (~10-second) 1st-serve clip from your Cincinnati 2014 Alexander Zverev slow-motion video (`youtu.be/FxLdbzwcbDQ`) with full TennisUnleashed attribution and a link back to your channel. Would you be open to licensing a short MP4 of that 1st serve for inline playback on our website (hosted privately on our media server, not redistributed on GitHub), and what would your licensing fee and terms be?

---

## 4. Automated Checks & Before/After Workflow Comparison

- **`npm run lint`:** `0` warnings, `0` errors (`oxlint`, 48 files, 116 rules)
- **`npm run test:run`:** **13 test files, `95 / 95` passed** (Vitest)
  - [`tests/watchZverevPlayer.test.tsx`](./tests/watchZverevPlayer.test.tsx) (`13` tests): native startup timeout, `NotSupportedError` vs `NotAllowedError` play rejection, YouTube script retry cleanup & shared script preservation, error 150 vs 153, source-selection & invalid/stale segment rejection, embedded-control first-play watchdog, stale callback guard + audio stop on unmount, blocked embed → native failover, 3 consecutive bounded replays + both moment jumps, strict `isLocalMarkServeAllowed` security gate, and local MP4 `MarkServeDevTool` (frame step, sanitized export with zero `blob:` / filename leakage, `Clear file`).
  - [`tests/consistencyFlow.test.tsx`](./tests/consistencyFlow.test.tsx) (`5` tests): 3 distinct recordings median/range, cropped recording excluded (never `0 ms`), slow-motion & unknown-speed real-world ms withholding, within-frame-resolution tie reporting, `In` vs `Long` direct compare shortcut, mid-analysis cancellation preserving Serve 1, manual edit recomputation, and `Clear session` blob URL revocation.
- **`npm run build`:** Passed (`pose_landmarker_full.task` SHA-256 verified, `tsc -b && vite build`, `0` old sample clips in `dist/`).

### Review Workflow: Before vs. Now
| Aspect | Previous Version (`b63a6c5`) | New Version (Commits `9f1a16a` + HEAD) |
| :--- | :--- | :--- |
| **Homepage copy** | 3-line multi-feature explanation | Crisp one-line sports video tool lead (*"Replay your serve in slow motion and see how your tossing arm and legs move together."*) |
| **Zverev demo engine** | YouTube-only; native had no startup timeout; failed YT script tag blocked retries; `isLocalMarkServeAllowed` allowed remote `DEV` | Dual-delivery (`native` preferred → `youtube` failover), native startup timeout + accurate error classification, owned YT script cleanup on retry, strict loopback+flag dev marker supporting **Local MP4** + frame stepping + YouTube |
| **Single-serve review** | Single timing observation + generic multi-clip note | Coach-style **"What should I look at on my next serve?"** separating **Camera measured**, **Show me**, optional **You reported** (`In`/`Net`/`Long`/`Wide`/`Not sure`), and neutral **Optional practice experiment** |
| **Multi-serve consistency** | Manual 1-vs-1 compare only | Full **Check my consistency** 3-serve practice set (separate files OR multiple serve windows from Serve 1's video), recording-speed guard, shared timeline, cropped/missing serve notes, expandable median/range/resolution drawer, and `Clear session` |

---

## 5. Desktop & Mobile Screenshots (Production Preview `http://localhost:4173/`)

- [`docs/screenshots/m23-desktop-start.png`](./docs/screenshots/m23-desktop-start.png) — Refined Desktop `1280px` Start screen
- [`docs/screenshots/m23-mobile320-start.png`](./docs/screenshots/m23-mobile320-start.png) — Narrow `320px` Phone Start screen (`0px` overflow)
- [`docs/screenshots/m23-mobile375-watch.png`](./docs/screenshots/m23-mobile375-watch.png) — `375px` Phone Watch screen (`0px` overflow)
- [`docs/screenshots/m23-desktop-mark-local-mp4.png`](./docs/screenshots/m23-desktop-mark-local-mp4.png) — Private Local Dev Tool (`Mark this serve` — Local MP4 mode with frame stepping & sanitized JSON)
- [`docs/screenshots/m23-desktop-review-coach.png`](./docs/screenshots/m23-desktop-review-coach.png) — Coach-style Review screen (`What should I look at on my next serve?`, optional `In` result tag, `Check my consistency`, `Clear session`)
- [`docs/screenshots/m23-desktop-consistency.png`](./docs/screenshots/m23-desktop-consistency.png) — 3-Serve **Check my consistency** view (Serve 1 `In`, Serve 2 `Long`, Serve 3 cropped missing-moment note, shared timeline, expandable median/range)
