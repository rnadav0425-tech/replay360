export interface PrivacyGuarantee {
  id: string;
  title: string;
  description: string;
}

export const LOCAL_PRIVACY_GUARANTEES: ReadonlyArray<PrivacyGuarantee> = [
  {
    id: 'local-processing',
    title: '100% On-Device Video Processing',
    description:
      'Your video file, extracted frames, filenames, and pose landmarks stay inside browser memory on your device. Replay 360 never uploads footage or analysis results to any server.',
  },
  {
    id: 'self-hosted-model',
    title: 'Self-Hosted Pose Model & Network Transparency',
    description:
      'The MediaPipe Pose Landmarker WebAssembly runtime and model weights are served from this app. During initial pose-model startup, the MediaPipe Web SDK attempts one lightweight initialization log request to odml.pa.googleapis.com/v1/log (no video, filename, frames, or pose data; no public SDK flag disables it). Replay 360 works identically if that endpoint is blocked or offline, and makes zero external calls while processing your video.',
  },
  {
    id: 'zero-tracking',
    title: 'No Replay 360 Analytics, Ads, or Accounts',
    description:
      'Replay 360 includes no ad trackers, session recorders, third-party analytics, external AI uploads, or required user accounts—designed with youth and junior athlete privacy as a baseline.',
  },
  {
    id: 'ephemeral-memory',
    title: 'Temporary Session & Immediate Memory Release',
    description:
      'Practice sets and baselines stay in temporary browser memory only. Refreshing the page or tapping Clear session revokes local object URLs and clears frames and timing results immediately.',
  },
];

/**
 * Safely releases a previously created browser object URL to avoid memory leaks
 * and ensure cleared videos cannot be referenced after removal.
 */
export function releaseVideoObjectUrl(url: string | null | undefined): void {
  if (!url) return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    // Ignore revoke errors if the URL was already released or invalid.
  }
}
