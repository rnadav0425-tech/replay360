import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { VideoMetadata } from '../src/types/analysis';
import App from '../src/App';

vi.mock('../src/video/videoLoader', async () => {
  const actual = await vi.importActual<typeof import('../src/video/videoLoader')>(
    '../src/video/videoLoader',
  );
  let seq = 0;
  return {
    ...actual,
    loadLocalVideoMetadata: vi.fn(async (file: File): Promise<VideoMetadata> => {
      seq += 1;
      const isLong = file.name.includes('25s');
      return {
        fileName: file.name,
        fileSizeBytes: Math.max(1000, file.size),
        mimeType: file.type || 'video/mp4',
        durationSec: isLong ? 25.0 : 5.2,
        width: 1280,
        height: 720,
        aspectRatio: 16 / 9,
        orientation: 'landscape',
        objectUrl: `blob:mock-fh-${seq}`,
        sourceFingerprint: `fp-${file.name}-${seq}`,
      };
    }),
  };
});

vi.mock('../src/analysis/forehandPoseHelper', () => ({
  buildDecodedFrameId: vi.fn((sourceKey: string, t: number, sig: string) => `frame::${sourceKey}::t${t.toFixed(6)}::${sig}`),
  extractForehandAdjacentFrames: vi.fn(async ({ centerTimeSec, sourceKey = 'mock' }: { centerTimeSec: number; sourceKey?: string }) => ({
    frames: [
      { frameId: `frame::${sourceKey}::m2`, timestampSec: Number((centerTimeSec - 2 / 60).toFixed(4)), isUniqueDecodedFrame: true, dataUrl: 'data:image/jpeg;base64,f1' },
      { frameId: `frame::${sourceKey}::m1`, timestampSec: Number((centerTimeSec - 1 / 60).toFixed(4)), isUniqueDecodedFrame: true, dataUrl: 'data:image/jpeg;base64,f2' },
      { frameId: `frame::${sourceKey}::0`, timestampSec: Number(centerTimeSec.toFixed(4)), isUniqueDecodedFrame: true, dataUrl: 'data:image/jpeg;base64,f3' },
      { frameId: `frame::${sourceKey}::p1`, timestampSec: Number((centerTimeSec + 1 / 60).toFixed(4)), isUniqueDecodedFrame: true, dataUrl: 'data:image/jpeg;base64,f4' },
      { frameId: `frame::${sourceKey}::p1`, timestampSec: Number((centerTimeSec + 2 / 60).toFixed(4)), isUniqueDecodedFrame: false, dataUrl: 'data:image/jpeg;base64,f5' },
    ],
    estimatedFrameStepSec: 1 / 60,
    precision: 'exact_decoded' as const,
  })),
  detectForehandPoseAtMark: vi.fn(async ({ markTimeSec, markFrameId, dominantHand }: { markTimeSec: number; markFrameId?: string | null; dominantHand: 'right' | 'left' }) => ({
    available: true,
    status: 'verified',
    poseTimestampSec: markTimeSec,
    timeDeltaFromMarkMs: 4,
    boundFrameId: markFrameId ?? null,
    isExactFrameMatch: true,
    analyzedHand: dominantHand,
    hipMidpointNormX: 0.44,
    hipMidpointNormY: 0.56,
    torsoHeightNorm: 0.25,
    hipSpanNormX: 0.04,
    shoulderSpanNormX: 0.06,
    hipVisibility: 0.94,
    hittingWristBefore: { normX: 0.35, normY: 0.65, timestampSec: markTimeSec - 0.12, visibility: 0.9 },
    hittingWristAtMark: { normX: 0.55, normY: 0.52, timestampSec: markTimeSec, visibility: 0.92 },
    hittingWristAfter: { normX: 0.62, normY: 0.36, timestampSec: markTimeSec + 0.12, visibility: 0.9 },
    reasonIfUnavailable: null,
  })),
}));

beforeAll(async () => {
  await import('../src/components/ForehandReviewScreen');
  await import('../src/components/ForehandCompareScreen');
  await import('../src/components/ForehandTimelinePicker');
});

describe('Forehand Review, Multi-Swing Timeline Picker & Hold-to-Compare UI Workflow', () => {
  it('switches StartScreen cleanly to Forehand, picks Reference at 6s and Swing 2 at 19s on a 25s clip, uses Hold-to-Compare & Coach Recap, and clears cleanly', async () => {
    render(<App />);

    // Default entry is Serve
    expect(screen.getByText(/See your shots, frame by frame/i)).toBeInTheDocument();
    expect(document.getElementById('btn-shot-serve')?.getAttribute('data-active')).toBe('true');

    // Switch to Forehand in place
    fireEvent.click(document.getElementById('btn-shot-forehand')!);
    expect(document.getElementById('btn-shot-forehand')?.getAttribute('data-active')).toBe('true');
    expect(document.getElementById('start-mode-lead')?.textContent).toMatch(/Where is the ball when you meet it/i);
    expect(document.getElementById('btn-choose-video')?.textContent).toMatch(/Analyze my forehand/i);
    expect(document.getElementById('zverev-demo-status-note')).toBeNull();
    expect(document.body.textContent).not.toMatch(/tossing hand peak/i);

    // Choose a 25-second forehand recording -> lands directly on ForehandReviewScreen
    const fileLong = new File(['dummy-fh-25s'], 'practice-25s.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-video-file')!, { target: { files: [fileLong] } });

    await waitFor(() => expect(document.getElementById('forehand-video')).toBeInTheDocument());
    expect(document.body.textContent).not.toMatch(/tossing wrist|knee bend/i);

    // Inline hitting direction prompt appears right under video when unconfirmed
    expect(document.getElementById('forehand-inline-direction')).toBeInTheDocument();
    fireEvent.click(document.getElementById('btn-dir-left_to_right')!);

    // Scrub to 6.0s and mark Reference
    fireEvent.change(document.getElementById('forehand-scrubber')!, { target: { value: '6' } });
    fireEvent.click(document.getElementById('btn-mark-near-contact')!);

    await waitFor(() => expect(document.getElementById('forehand-adjacent-strip')).toBeInTheDocument());
    expect(document.getElementById('forehand-adjacent-strip')?.textContent).toMatch(/same/i);
    await waitFor(() => expect(document.getElementById('forehand-hip-guide')).toBeInTheDocument());
    expect(document.getElementById('forehand-step-precision')?.textContent).toMatch(/60 fps/i);

    // Pick another swing from the SAME 25s recording -> full timeline picker opens (0..25s!)
    fireEvent.click(document.getElementById('btn-compare-same-video-forehand')!);
    await waitFor(() => expect(document.getElementById('forehand-full-timeline-scrubber')).toBeInTheDocument());
    const fullScrub = document.getElementById('forehand-full-timeline-scrubber') as HTMLInputElement;
    expect(Number(fullScrub.max)).toBe(25);

    // Scrub freely to 19.0s and tap Mark this swing
    fireEvent.change(fullScrub, { target: { value: '19' } });
    fireEvent.click(document.getElementById('btn-picker-mark-this-swing')!);

    // Lands directly in ForehandReviewScreen for Swing 2 at 19.0s -> confirm mark -> Compare!
    await waitFor(() => expect(document.getElementById('btn-finish-swing-b-compare')).toBeInTheDocument());
    fireEvent.click(document.getElementById('btn-mark-near-contact')!);
    await waitFor(() =>
      expect((document.getElementById('btn-finish-swing-b-compare') as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(document.getElementById('btn-finish-swing-b-compare')!);

    // ForehandCompareScreen opens -> test Hold / Flip mode (pointerdown / pointerup + accessible tap toggle)
    await waitFor(() => expect(document.getElementById('forehand-compare-headline')).toBeInTheDocument());
    fireEvent.click(document.getElementById('btn-layout-hold-flip')!);
    await waitFor(() => expect(document.getElementById('btn-hold-to-compare')).toBeInTheDocument());

    expect(document.getElementById('hold-compare-active-badge')?.textContent).toMatch(/Swing 2/i);
    fireEvent.pointerDown(document.getElementById('btn-hold-to-compare')!);
    expect(document.getElementById('hold-compare-active-badge')?.textContent).toMatch(/My reference/i);
    fireEvent.pointerUp(document.getElementById('btn-hold-to-compare')!);
    expect(document.getElementById('hold-compare-active-badge')?.textContent).toMatch(/Swing 2/i);

    // Accessible tap toggle works cleanly too
    fireEvent.click(document.getElementById('btn-tap-flip-compare')!);
    expect(document.getElementById('hold-compare-active-badge')?.textContent).toMatch(/My reference/i);

    // Open Coach Recap -> verify images checkbox is OFF by default
    fireEvent.click(document.getElementById('btn-forehand-coach-recap')!);
    await waitFor(() => expect(document.getElementById('chk-fh-recap-images')).toBeInTheDocument());
    expect((document.getElementById('chk-fh-recap-images') as HTMLInputElement).checked).toBe(false);
    fireEvent.click(document.getElementById('btn-close-fh-recap')!);

    // Switch back to Side-by-side and test checkpoints + Hide guides
    fireEvent.click(document.getElementById('btn-layout-side-by-side')!);
    await waitFor(() => expect(document.getElementById('forehand-compare-panel-A')).toBeInTheDocument());
    expect(document.getElementById('forehand-compare-panel-B')).toBeInTheDocument();
    fireEvent.click(document.getElementById('btn-fh-sync-before')!);
    fireEvent.click(document.getElementById('btn-fh-sync-at_mark')!);
    fireEvent.click(document.getElementById('btn-fh-compare-toggle-guides')!);
    expect(document.getElementById('btn-fh-compare-toggle-guides')?.textContent).toMatch(/Show guides/i);

    // Clear session returns cleanly to StartScreen
    fireEvent.click(document.getElementById('btn-clear-session')!);
    await waitFor(() => expect(document.getElementById('shot-type-selector')).toBeInTheDocument());
  });
});
