# Replay 360 — Independent Reviewer Guide (`REVIEW.md`)

> **Three Separately Reviewable Commits on `review/m1-serve-timing` (Pull Request #1, unmerged):**
> 1. **Commit 1 (`44b36db`):** Demo architecture & local reference workflow — per-source revisioned segments (`segmentsBySource`, `assetId`, `revision`), honest fallback refusing silent downgrade from a verified native clip into an unverified YouTube compilation, clean minimal mobile Watch header, phone-friendly `"Open a reference clip on this device"` (`LocalReferenceViewer`), demo-to-review carryover question, and compact build identifier inside Method & Privacy (absent from homepage).
> 2. **Commit 2 (`0929132`):** Analysis & consistency bug fixes — content-hashed session `sourceFingerprint` duplicate-serve guard (blocks identical clips across blob URLs/filenames and shifted trims of the same delivery while allowing distinct serves in one long video and identical deltas across different recordings), one shared real-time speed policy (`src/analysis/recordingSpeedPolicy.ts`) enforced across Review, Compare, and Consistency, resolution-aware order vs. gap wording (`"We can see a difference in the gap, but the order is unclear in one serve."`), `rangeMs = null` for a single valid serve, shaded previously-selected trim windows when reusing Serve 1’s video, and clearing old result tags when replacing a serve slot.
> 3. **Commit 3 (HEAD):** Athlete-first coach UX & QA — confident `"See how your serve comes together"` homepage with prominent `Analyze my serve`, `Record a serve`, and compact original side-view framing SVG; inline `Hide marks`, `That frame looks wrong` (with `-1f/+1f` + instant `Undo`), and `Try it again` follow-up comparison on Review; phase-toggled 3-serve thumbnails (`Tossing hand highest` ↔ `Knees start to straighten`), movement-anchored `0s` shared timeline, actionable cropped/duplicate/Replay-only card labels, and `"Why couldn’t you measure this?"` disclosure on Consistency.

---

## 1. Honest 13-Row Verification Table (No Inflated Passes)

| # | Check | Status | Evidence |
| :--- | :--- | :--- | :--- |
| 1 | **Genuine Zverev footage moves inside the app** | **FAIL** | In headless Chromium on `http://localhost:4173/`, clicking Play on default `ZVEREV_VIEWING_DEMO` (`FxLdbzwcbDQ`) transitioned from `ready` → `unavailable` with YouTube `onError` `150/101` and zero clock advance; no authorized native Zverev `.mp4` is supplied yet. |
| 2 | **Verified first serve only** | **FAIL** | `src/analysis/verifiedDemoSegment.json` remains honestly `null` because no authorized Zverev first-serve `.mp4` or unrestricted browser playback has visually confirmed the segment yet. |
| 3 | **Three successful bounded replays** | **FAIL** | Bounded 3× replay works in unit tests (`tests/watchZverevPlayer.test.tsx`) and on local MP4 playback (`LocalReferenceViewer` / `MarkServeDevTool`), but **not** yet on genuine Alexander Zverev footage. |
| 4 | **Two accurate moment jumps** | **FAIL** | Per-source revisioned moment jumps are implemented and unit-tested, but cannot be verified on genuine Zverev footage until verified footage is supplied. |
| 5 | **Playback with YouTube blocked** | **FAIL** | When YouTube is blocked/restricted, Replay 360 surfaces clean recovery (`Try again`, `Watch on YouTube`, `Open a reference clip on this device`, `Analyze my serve`) and refuses silent downgrade; however, without an authorized native Zverev media URL (`VITE_ZVEREV_NATIVE_VIDEO_URL`), Zverev footage itself cannot play when YouTube is blocked. |
| 6 | **Personal video analysis** | **PASS** | Verified live in real Chromium + MediaPipe WASM on `http://localhost:4173/` across 8 real upload cases: Corrupt MP4 (`151 ms` clean reject), MPEG-2 unsupported codec (`86 ms` clean reject), empty court (`no_person` in `4.69s`), cropped upper body (`8.40s`, toss verified / knees unavailable), portrait 9:16 (`9.39s`), left-handed (`9.92s`), 60 fps (`15.92s`), and landscape right-handed (`10.58s`). Zero personal video/filename network leaks (`privacy_leaks: []`). |
| 7 | **Evidence matches the athlete’s actual frames** | **PASS** | Real locally extracted JPEG thumbnails match each detected moment (`1.52s` tossing hand / `1.84s` knees on 25 fps landscape, `1.56s / 1.88s` portrait, `1.50s / 1.83s` 60 fps); cropped clip produced toss thumbnail only (`knee_thumb: false`); inline `Hide marks` and `That frame looks wrong` + `+1f` + `Use this frame` + `Undo frame edit` verified live in Chromium. |
| 8 | **Duplicate serves rejected** | **PASS** | Verified in `tests/consistencyFlow.test.tsx` (Regression 1) and live in Chromium: uploading the exact same file into Serve 1 & Serve 2 flagged Serve 2 as a duplicate (`"Only one distinct serve was found — duplicates were excluded"`, `rangeMs: null`). Distinct serves from one 5.1s multi-serve clip showed shaded `Serve 1` window and defaulted Serve 2 to unused `3.83s–5.08s`. |
| 9 | **Slow-motion comparisons handled honestly** | **PASS** | Verified in `tests/comparisonSync.test.ts` (Regression 2) and live in Chromium: pairing a normal serve with a serve marked `Already slowed` kept visual alignment & replay working while displaying `VISUAL ALIGNMENT ONLY · REAL-TIME COMPARISON WITHHELD`, zero `"seconds sooner/later"` claims, and the `0.25×` playback-speed clarification. |
| 10 | **Three distinct serves reviewed** | **PASS** | Verified in `tests/consistencyFlow.test.tsx` (including Regression 3 resolution-aware order wording) and live in Chromium: phase toggle switched all thumbnails between `Tossing hand highest` and `Knees start to straighten`, cropped Serve 3 displayed `"Knees out of frame — replace this serve"`, and movement-aligned timeline toggled cleanly between `0s = tossing hand` and `0s = knees`. |
| 11 | **Replacement results reset** | **PASS** | Verified in `tests/consistencyFlow.test.tsx` and live in Chromium: tagging Serve 2 `Long` (`data-active="true"`) and replacing Serve 2 with a different video cleared `Long` automatically (`data-active="false"`), while editing frame markers on the same serve preserved its tag. |
| 12 | **Mobile layout** | **PASS** | Verified in headless Chromium across `320×568`, `375×812`, `390×844`, `430×932`, and `1280×860`: `scrollWidth === innerWidth` (`0px` horizontal overflow) and `navClipped: false` on every width across Start, Watch, Local Reference, and Consistency screens. |
| 13 | **Physical-phone testing** | **NOT TESTED** | All browser QA ran in headless desktop Chromium at mobile viewport widths, which is **not** a physical iPhone or Android device test. |

---

## 2. Repository, Branch & Preview Reality Check

- **Repository (PUBLIC):** `https://github.com/rnadav0425-tech/replay360`
- **Default branch (`main`):** `92feb8f` (*initial setup only — no app code merged*)
- **Review branch (`review/m1-serve-timing`):** Commits `44b36db`, `0929132`, and HEAD; Pull Request #1 (`https://github.com/rnadav0425-tech/replay360/pull/1`, unmerged)
- **Build Identifier Location:** Displayed inside **Privacy / Method** (`#method-build-info`, e.g., `review/m1-serve-timing · <short-sha> · <UTC build time>`), never on the public homepage.
- **Shareable HTTPS Preview URL:** **None exists yet** (`has_pages: false`, zero deployments). `http://localhost:4173/` runs inside the remote VM and is not reachable from the founder’s phone or laptop. Awaiting founder yes/no approval to enable a free (`$0`) HTTPS preview host for `review/m1-serve-timing`.

---

## 3. Authorized Alexander Zverev Footage & Licensing Route

- **Creator / Source:** Jason Frausto / **TennisUnleashed** (`https://www.tennisunleashed.net/`, `https://www.youtube.com/@TennisUnleashed`), clip `https://www.youtube.com/watch?v=FxLdbzwcbDQ` (*Alexander Zverev Slow Motion 1st Serve, Kick Serve and Groundstrokes | Cincinnati 2014*).
- **Live Embed Result on This Build:** Pressing Play on `http://localhost:4173/` returned YouTube `onError` `150/101` (classified strictly as an embedding/playback restriction in this environment, never claimed as conclusive proof of a cloud-IP block).
- **Private Local Playback Option (No Terminal/JSON Required):** On any phone or laptop, tap **Watch Zverev’s serve footage → Open a reference clip on this device** (`LocalReferenceViewer`) to play, mark start/end, preview, step `-1f/+1f`, change speed (`0.25×/0.5×/1×`), replace, or clear an authorized local MP4 strictly in local browser memory without uploading or publishing it.
- **Approved External Media Config (Outside Public GitHub):** Set `VITE_ZVEREV_NATIVE_VIDEO_URL`, `VITE_ZVEREV_NATIVE_ASSET_ID`, `VITE_ZVEREV_NATIVE_REVISION`, optional `VITE_ZVEREV_NATIVE_POSTER_URL`, and per-source entry in `src/analysis/verifiedDemoSegment.json` (`segmentsBySource`).

---

## 4. Real-Chromium Upload Matrix & Automated Verification

- **`npm run lint`:** `0` warnings, `0` errors (`oxlint`, 51 files, 116 rules)
- **`npm run test:run`:** **13 test files, `105 / 105` passed** (Vitest)
- **`npm run build`:** Passed (`pose_landmarker_full.task` SHA-256 verified, `tsc -b && vite build`)

| Upload Test Case (Real Chromium + MediaPipe WASM) | Outcome | Measured Timings | Time to Useful Result |
| :--- | :--- | :--- | :--- |
| Corrupt `.mp4` | Clean rejection alert | — | `151 ms` |
| Unsupported codec (MPEG-2 `.mp4`) | Clean rejection alert | — | `86 ms` |
| Empty court (no person) | `"We couldn’t see a player clearly enough"` | — | `4.69s` |
| Cropped upper body (no knees) | Toss verified, knees unavailable | Toss `1.52s` · Knees `Couldn't verify` | `8.40s` |
| Portrait 9:16 serve | Both moments + real thumbs | Toss `1.56s` · Knees `1.88s` (`+0.32s`) | `9.39s` |
| Left-handed serve (flipped) | Right wrist tracked + both thumbs | Toss `1.52s` · Knees `1.84s` (`+0.32s`) | `9.92s` |
| 60 fps serve | Both moments + real thumbs | Toss `1.50s` · Knees `1.83s` (`+0.33s`) | `15.92s` |
| Landscape right-handed serve | Both moments + real thumbs | Toss `1.52s` · Knees `1.84s` (`+0.32s`) | `10.58s` |

- **Network Privacy Check:** Zero personal video bytes, thumbnails, or filenames were transmitted off-device (`privacy_leaks: []`). Only on-demand YouTube player requests (when tapping Watch) and MediaPipe’s default WASM runtime log ping (`odml.pa.googleapis.com/v1/log`, containing no user video or filename data) were observed.

---

## 5. Clean Public-Safe Screenshots

- [`docs/screenshots/m24-start-1280.png`](./docs/screenshots/m24-start-1280.png) — Desktop `1280px` Start screen (`"See how your serve comes together"` + framing guide SVG)
- [`docs/screenshots/m24-start-375.png`](./docs/screenshots/m24-start-375.png) — Mobile `375px` Start screen (`0px` overflow)
- [`docs/screenshots/m24-watch-375.png`](./docs/screenshots/m24-watch-375.png) — Mobile `375px` minimal Watch header & Local Reference entry
