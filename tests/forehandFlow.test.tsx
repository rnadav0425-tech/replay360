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
      return {
        fileName: file.name,
        fileSizeBytes: Math.max(1000, file.size),
        mimeType: file.type || 'video/mp4',
        durationSec: 5.2,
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
});

describe('Forehand Review & A/B Compare UI Workflow', () => {
  it('switches StartScreen cleanly to Forehand with zero serve wording, marks Swing A & Swing B, compares them, and clears cleanly', async () => {
    render(<App />);

    // Default entry is Serve
    expect(screen.getByText(/See your shots, frame by frame/i)).toBeInTheDocument();
    expect(document.getElementById('btn-shot-serve')?.getAttribute('data-active')).toBe('true');

    // Switch to Forehand in place
    fireEvent.click(document.getElementById('btn-shot-forehand')!);
    expect(document.getElementById('btn-shot-forehand')?.getAttribute('data-active')).toBe('true');
    expect(document.getElementById('start-mode-lead')?.textContent).toMatch(/Where is the ball when you meet it/i);
    expect(document.getElementById('btn-choose-video')?.textContent).toMatch(/Analyze my forehand/i);
    // Serve-only Zverev paused note must NOT appear in Forehand mode
    expect(document.getElementById('zverev-demo-status-note')).toBeNull();
    expect(document.body.textContent).not.toMatch(/tossing hand peak/i);

    // Choose Swing A video -> lands directly on ForehandReviewScreen (no blocking form)
    const fileA = new File(['dummy-fh-a'], 'fh-a.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-video-file')!, { target: { files: [fileA] } });

    await waitFor(() => expect(document.getElementById('forehand-video')).toBeInTheDocument());
    expect(document.body.textContent).not.toMatch(/tossing wrist|knee bend/i);

    // Confirm hitting direction and mark near contact
    fireEvent.click(document.getElementById('btn-dir-left_to_right')!);
    fireEvent.click(document.getElementById('btn-mark-near-contact')!);

    await waitFor(() => expect(document.getElementById('forehand-adjacent-strip')).toBeInTheDocument());
    // Adjacent strip flags repeated decoded frames honestly
    expect(document.getElementById('forehand-adjacent-strip')?.textContent).toMatch(/same/i);
    // Verified hip guide appears on marked frame
    await waitFor(() => expect(document.getElementById('forehand-hip-guide')).toBeInTheDocument());

    // Designate Swing A as My reference (never "Perfect technique")
    fireEvent.click(document.getElementById('btn-forehand-my-reference')!);
    expect(document.body.textContent).toMatch(/My reference/i);
    expect(document.body.textContent).not.toMatch(/Perfect technique/i);

    // Add Swing B from a second file -> mark near contact -> Compare A vs B
    const fileB = new File(['dummy-fh-b'], 'fh-b.mp4', { type: 'video/mp4' });
    fireEvent.change(document.getElementById('input-forehand-b-file')!, { target: { files: [fileB] } });

    await waitFor(() =>
      expect(document.getElementById('btn-finish-swing-b-compare')).toBeInTheDocument(),
    );
    fireEvent.click(document.getElementById('btn-mark-near-contact')!);
    await waitFor(() =>
      expect((document.getElementById('btn-finish-swing-b-compare') as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(document.getElementById('btn-finish-swing-b-compare')!);

    // ForehandCompareScreen opens with A & B, Before / At my mark / After, and Hide guides
    await waitFor(() => expect(document.getElementById('forehand-compare-headline')).toBeInTheDocument());
    expect(document.getElementById('forehand-compare-panel-A')).toBeInTheDocument();
    expect(document.getElementById('forehand-compare-panel-B')).toBeInTheDocument();
    fireEvent.click(document.getElementById('btn-fh-sync-before')!);
    fireEvent.click(document.getElementById('btn-fh-sync-after')!);
    fireEvent.click(document.getElementById('btn-fh-sync-at_mark')!);
    fireEvent.click(document.getElementById('btn-fh-compare-toggle-guides')!);
    expect(document.getElementById('btn-fh-compare-toggle-guides')?.textContent).toMatch(/Show guides/i);

    // Return to Swing A cleanly without losing work, then Clear session
    fireEvent.click(document.getElementById('btn-forehand-compare-back')!);
    await waitFor(() => expect(document.getElementById('forehand-video')).toBeInTheDocument());
    expect(document.getElementById('btn-open-forehand-compare')).toBeInTheDocument();

    fireEvent.click(document.getElementById('btn-clear-session')!);
    await waitFor(() => expect(document.getElementById('shot-type-selector')).toBeInTheDocument());
  });
});
