export interface PrivacyGuarantee {
  id: string;
  title: string;
  description: string;
}

export const LOCAL_PRIVACY_GUARANTEES: ReadonlyArray<PrivacyGuarantee> = [
  {
    id: 'local-processing',
    title: '100% In-Browser Processing',
    description:
      'Your video file, extracted frames, and pose landmarks remain inside browser memory on your device. Replay 360 never uploads video footage to an external server.',
  },
  {
    id: 'self-hosted-model',
    title: 'Self-Hosted Pose Model Assets',
    description:
      'The MediaPipe Pose Landmarker WebAssembly runtime and model weights are served from the app itself with zero third-party API calls during video analysis.',
  },
  {
    id: 'zero-tracking',
    title: 'No Analytics, Ads, or Accounts',
    description:
      'No ad trackers, session recorders, behavioral analytics, or required user accounts—designed with youth and junior athlete privacy as a baseline requirement.',
  },
  {
    id: 'ephemeral-memory',
    title: 'Immediate Memory Release',
    description:
      'Replacing or removing a video immediately revokes its local object URL and clears previous pose frames and timing results from application memory.',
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
