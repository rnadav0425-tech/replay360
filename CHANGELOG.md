# Changelog

All notable changes to Replay 360 will be documented in this file.

## [0.1.0-m1] — Milestone 1: Serve Timing Analysis Lab (Pending Founder Approval)

### Added
- **Brand & Multi-Screen Dark Lab UI:** Original Replay 360 geometric SVG logo, custom dark charcoal design system with restrained `#D4FF2A` lime and `#4CC9F0` cyan technical channels, and distinct screens for **Upload** (with illustrated SVG filming guide), **Trim & Setup**, **Review Lab**, and **Method & Privacy**.
- **Local Video Loading & Trimming:** Validates MP4, browser-playable MOV, and WebM files; rejects unsupported, empty, oversized, or undecodable files cleanly; preserves original aspect ratios (portrait/landscape); provides interactive single-serve start/end trim controls and immediate object-URL memory release on video replacement.
- **Self-Hosted MediaPipe Pose Engine:** Runs `@mediapipe/tasks-vision` `PoseLandmarker` (`pose_landmarker_full.task` Float16) locally in browser WASM (WebGL GPU with CPU fallback) with zero third-party video upload and explicit `PoseModelLoadError` handling (no synthetic fallbacks).
- **VFR-Safe Serve Timing Detector:** Captures actual browser decoded timestamps, deduplicates repeated frames, applies visibility-weighted time-domain Gaussian smoothing, computes aspect-corrected 2D knee angles, detects tossing wrist peak and visible leg extension onset, quantifies temporal uncertainty, and surfaces explicit diagnostics for no-person, missing-body-part, minimal-motion, and frame-edge-clipping cases.
- **Centerpiece Review Lab:** 70/30 desktop split (stacked mobile layout), high-DPI Canvas overlay aligned via `computeContainedVideoRect` and `ResizeObserver`, context-aware minimal annotations, individual overlay toggles + instant `Hide All` (`H`), slow-motion playback (`0.1x`, `0.25x`, `0.5x`, `1x`), analyzed-frame stepping, event timeline markers, loop window, zoom/pan, fullscreen, clickable SVG telemetry plots, and manual timestamp override with reset.
- **Automated Verification Suite:** 22 Vitest unit & edge-case tests covering VFR filtering, aspect-corrected geometry, opposite serve timing sequences, handedness, missing body parts, no-person gating, unsupported files, and model load failure.
- **Project & Review Documentation:** Added `README.md`, `PROJECT_BRIEF.md`, `ANALYSIS.md`, `REVIEW.md`, `CHANGELOG.md`, and `scripts/sync-assets.mjs`.
