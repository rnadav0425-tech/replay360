import { describe, expect, it } from 'vitest';
import { analyzeServeTiming, applyUserEventOverride } from '../src/analysis/serveTimingDetector';
import { analyzeConsistencySet } from '../src/analysis/consistencyAnalyzer';
import {
  buildPracticeSetRecapText,
  buildSingleServeRecapText,
  fitAspectPreservingRect,
  renderPracticeRecapCard,
  wrapMeasuredText,
} from '../src/visualization/practiceRecap';
import { LANDMARK } from '../src/pose/landmarks';
import type { PoseLandmark, PracticeServeSlot, ServeTimingAnalysis, VideoMetadata } from '../src/types/analysis';

function makeServe(tossSec = 1.0, kneeSec = 1.32): ServeTimingAnalysis {
  const obs = Array.from({ length: 85 }, (_, i) => {
    const ts = Number((0.2 + i * 0.025).toFixed(4));
    const lms: PoseLandmark[] = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      visibility: 0.9,
    }));
    const lift = Math.exp(-((ts - tossSec) ** 2) / (2 * 0.25 * 0.25));
    lms[LANDMARK.LEFT_WRIST] = { x: 0.55, y: 0.52 - 0.36 * lift, z: 0, visibility: 0.95 };

    const bend = Math.exp(-((ts - kneeSec) ** 2) / (2 * 0.2 * 0.2));
    const kneeAngleDeg = 172 - 54 * bend;
    const rad = ((180 - kneeAngleDeg) * Math.PI) / 180;
    const hipY = 0.56;
    const segLen = 0.16;
    const kneeX = 0.5 + Math.sin(rad * 0.5) * segLen;
    const kneeY = hipY + Math.cos(rad * 0.5) * segLen;
    const ankleY = kneeY + Math.cos(rad * 0.5) * segLen;
    lms[LANDMARK.LEFT_HIP] = { x: 0.5, y: hipY, z: 0, visibility: 0.95 };
    lms[LANDMARK.RIGHT_HIP] = { x: 0.5, y: hipY, z: 0, visibility: 0.95 };
    lms[LANDMARK.LEFT_KNEE] = { x: kneeX, y: kneeY, z: 0, visibility: 0.95 };
    lms[LANDMARK.RIGHT_KNEE] = { x: kneeX, y: kneeY, z: 0, visibility: 0.95 };
    lms[LANDMARK.LEFT_ANKLE] = { x: 0.5, y: ankleY, z: 0, visibility: 0.95 };
    lms[LANDMARK.RIGHT_ANKLE] = { x: 0.5, y: ankleY, z: 0, visibility: 0.95 };
    return { timestampSec: ts, landmarks: lms };
  });

  const res = analyzeServeTiming({
    observations: obs,
    dominantHand: 'right',
    aspectRatio: 9 / 16,
    trimWindow: { startSec: 0.2, endSec: 2.3 },
    delegateUsed: 'TEST',
    modelName: 'Test Model',
  });
  res.recordingSpeed = 'normal';
  return res;
}

function mockCanvasContext() {
  const calls: Array<{ fn: string; args: unknown[] }> = [];
  const fakeCtx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    fillRect: (...args: unknown[]) => calls.push({ fn: 'fillRect', args }),
    strokeRect: (...args: unknown[]) => calls.push({ fn: 'strokeRect', args }),
    fillText: (...args: unknown[]) => calls.push({ fn: 'fillText', args }),
    drawImage: (...args: unknown[]) => calls.push({ fn: 'drawImage', args }),
    measureText: (str: string) => ({ width: str.length * 9 }),
  };
  const origGetContext = HTMLCanvasElement.prototype.getContext;
  const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.getContext = (() => fakeCtx) as unknown as typeof origGetContext;
  HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,FAKE_PNG_DATA';
  return {
    calls,
    restore: () => {
      HTMLCanvasElement.prototype.getContext = origGetContext;
      HTMLCanvasElement.prototype.toDataURL = origToDataURL;
    },
  };
}

describe('Practice Recap — Aspect Preservation, Measured Wrapping, Privacy & Failure Handling', () => {
  it('preserves exact aspect ratios for both portrait (9:16) and landscape (16:9) frames without stretching', () => {
    const portraitFit = fitAspectPreservingRect(1080, 1920, 420, 320);
    expect(portraitFit.drawH).toBe(320);
    expect(portraitFit.drawW).toBe(180);
    expect(portraitFit.drawW / portraitFit.drawH).toBeCloseTo(1080 / 1920, 2);
    expect(portraitFit.offsetX).toBe(120);

    const landscapeFit = fitAspectPreservingRect(1920, 1080, 420, 230);
    expect(landscapeFit.drawW).toBe(409);
    expect(landscapeFit.drawH).toBe(230);
    expect(landscapeFit.drawW / landscapeFit.drawH).toBeCloseTo(1920 / 1080, 2);
  });

  it('wraps long observations and caveats cleanly without truncating a single word', () => {
    const longText =
      'Real-world milliseconds are withheld because original recording speed was left as Not sure, and this very long coaching caveat must remain completely readable from start to finish without any character slicing or ellipsis truncation.';
    const lines = wrapMeasuredText(longText, 360, (s) => s.length * 8);
    expect(lines.length).toBeGreaterThanOrEqual(4);
    expect(lines.join(' ')).toBe(longText);
  });

  it('renders portrait and landscape recaps with growing dynamic height, manual corrections, missing images, and image-free mode', async () => {
    const mock = mockCanvasContext();
    try {
      const manualServe = applyUserEventOverride(makeServe(1.0, 1.32), 'toss_peak', 1.05);
      const textModel = buildSingleServeRecapText({
        analysis: manualServe,
        includeImages: true,
      });
      expect(textModel.provenanceLine).toMatch(/marked by you/i);
      expect(textModel.plainTextSummary).not.toMatch(/IMG_|MOV|\.mp4/i);

      // 1. Portrait frames -> taller box, aspect-preserving drawImage
      const portraitOut = await renderPracticeRecapCard({
        textModel,
        includeImages: true,
        images: [
          { label: 'Tossing hand', timestampText: '1.05s', provenanceText: 'Marked by you', dataUrl: 'data:image/jpeg;base64,P1' },
          { label: 'Knees', timestampText: '1.35s', provenanceText: 'Estimated', dataUrl: 'data:image/jpeg;base64,P2' },
        ],
        deps: {
          loadImage: async () => ({ width: 1080, height: 1920, element: {} as HTMLImageElement }),
          canvasToBlob: async () => new Blob(['png'], { type: 'image/png' }),
        },
      });
      expect(portraitOut.ok).toBe(true);
      if (portraitOut.ok) {
        expect(portraitOut.includedImagesCount).toBe(2);
        expect(portraitOut.height).toBeGreaterThan(600);
      }

      // 2. Landscape frames -> shorter box
      const landscapeOut = await renderPracticeRecapCard({
        textModel,
        includeImages: true,
        images: [
          { label: 'Tossing hand', timestampText: '1.05s', provenanceText: 'Marked by you', dataUrl: 'data:image/jpeg;base64,L1' },
        ],
        deps: {
          loadImage: async () => ({ width: 1920, height: 1080, element: {} as HTMLImageElement }),
          canvasToBlob: async () => new Blob(['png'], { type: 'image/png' }),
        },
      });
      expect(landscapeOut.ok).toBe(true);
      if (landscapeOut.ok && portraitOut.ok) {
        expect(landscapeOut.height).toBeLessThan(portraitOut.height);
      }

      // 3. Image-free export (default privacy mode) -> 0 images included
      const textOnlyOut = await renderPracticeRecapCard({
        textModel,
        includeImages: false,
        images: [
          { label: 'Tossing hand', timestampText: '1.05s', provenanceText: 'Marked by you', dataUrl: 'data:image/jpeg;base64,L1' },
        ],
        deps: {
          canvasToBlob: async () => new Blob(['png'], { type: 'image/png' }),
        },
      });
      expect(textOnlyOut.ok).toBe(true);
      if (textOnlyOut.ok) {
        expect(textOnlyOut.includedImagesCount).toBe(0);
      }

      // 4. Reference / pro clip NEVER exports frames even if includeImages=true
      const refOut = await renderPracticeRecapCard({
        textModel,
        includeImages: true,
        isReferenceClip: true,
        images: [
          { label: 'Tossing hand', timestampText: '1.05s', provenanceText: 'Estimated', dataUrl: 'data:image/jpeg;base64,PRO' },
        ],
        deps: {
          canvasToBlob: async () => new Blob(['png'], { type: 'image/png' }),
        },
      });
      expect(refOut.ok).toBe(true);
      if (refOut.ok) {
        expect(refOut.includedImagesCount).toBe(0);
      }

      // 5. Missing/unreadable images degrade cleanly without crashing
      const missingImgOut = await renderPracticeRecapCard({
        textModel,
        includeImages: true,
        images: [
          { label: 'Tossing hand', timestampText: '1.05s', provenanceText: 'Estimated', dataUrl: 'data:image/jpeg;base64,BROKEN' },
        ],
        deps: {
          loadImage: async () => null,
          canvasToBlob: async () => new Blob(['png'], { type: 'image/png' }),
        },
      });
      expect(missingImgOut.ok).toBe(true);
      if (missingImgOut.ok) {
        expect(missingImgOut.includedImagesCount).toBe(0);
      }

      // 6. Failed canvas conversion returns explicit error + preserved text summary (never silent!)
      const failedBlobOut = await renderPracticeRecapCard({
        textModel,
        includeImages: false,
        images: [],
        deps: {
          canvasToBlob: async () => null,
        },
      });
      expect(failedBlobOut.ok).toBe(false);
      if (!failedBlobOut.ok) {
        expect(failedBlobOut.errorMessage).toMatch(/could not export/i);
        expect(failedBlobOut.textSummary).toContain('Replay 360');
      }
    } finally {
      mock.restore();
    }
  });

  it('builds a clean 3-serve practice set recap listing usable vs excluded serves without wall of statistics', () => {
    const fakeVid = (id: string): VideoMetadata => ({
      fileName: `private-${id}.mp4`,
      fileSizeBytes: 5000,
      mimeType: 'video/mp4',
      durationSec: 2.5,
      width: 1080,
      height: 1920,
      aspectRatio: 9 / 16,
      orientation: 'portrait',
      objectUrl: `blob:http://localhost/${id}`,
      sourceFingerprint: `fp-${id}`,
    });

    const slots: Array<PracticeServeSlot | null> = [
      {
        slotIndex: 0,
        label: 'Serve 1',
        video: fakeVid('1'),
        trimWindow: { startSec: 0, endSec: 2.4 },
        dominantHand: 'right',
        recordingSpeed: 'normal',
        resultTag: 'in',
        analysis: makeServe(1.0, 1.3),
      },
      {
        slotIndex: 1,
        label: 'Serve 2',
        video: fakeVid('2'),
        trimWindow: { startSec: 0, endSec: 2.4 },
        dominantHand: 'right',
        recordingSpeed: 'normal',
        resultTag: 'net',
        analysis: makeServe(1.0, 1.34),
      },
      null,
    ];

    const report = analyzeConsistencySet(slots);
    const setRecap = buildPracticeSetRecapText({ slots, report, includeImages: false });
    expect(setRecap.title).toMatch(/Order visible in 2 of 2/i);
    expect(setRecap.serveLines).toHaveLength(2);
    expect(setRecap.plainTextSummary).not.toContain('private-1.mp4');
  });
});
