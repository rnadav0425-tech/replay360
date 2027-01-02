import { describe, expect, it } from 'vitest';
import {
  computeContainedVideoRect,
  computeJointAngleDeg,
  projectNormalizedPoint,
} from '../src/measurements/geometry';

describe('Aspect-corrected geometry and overlay alignment', () => {
  it('computes exact 90-degree and 180-degree angles regardless of aspect ratio', () => {
    // On a 16:9 landscape frame (aspectRatio = 16/9), a physical 90-degree angle
    // has horizontal segment dx = 0.2 / aspectRatio and vertical segment dy = 0.2
    const aspect = 16 / 9;
    const knee = { x: 0.5, y: 0.6 };
    const hip = { x: 0.5, y: 0.4 };
    const ankle = { x: 0.5 + 0.2 / aspect, y: 0.6 };

    const angle90 = computeJointAngleDeg(hip, knee, ankle, aspect);
    expect(angle90).not.toBeNull();
    expect(angle90!).toBeCloseTo(90, 2);

    const straightAnkle = { x: 0.5, y: 0.8 };
    const angle180 = computeJointAngleDeg(hip, knee, straightAnkle, aspect);
    expect(angle180!).toBeCloseTo(180, 2);
  });

  it('computes accurate pillarboxed rect for portrait video in landscape viewport', () => {
    // Portrait 1080x1920 video inside 1000x600 desktop stage
    const rect = computeContainedVideoRect(1000, 600, 1080, 1920);
    expect(rect.height).toBeCloseTo(600, 2);
    expect(rect.width).toBeCloseTo(337.5, 2);
    expect(rect.offsetY).toBeCloseTo(0, 2);
    expect(rect.offsetX).toBeCloseTo((1000 - 337.5) / 2, 2);

    const center = projectNormalizedPoint({ x: 0.5, y: 0.5 }, rect);
    expect(center.x).toBeCloseTo(500, 2);
    expect(center.y).toBeCloseTo(300, 2);
  });

  it('computes accurate letterboxed rect for landscape video in portrait mobile viewport', () => {
    // Landscape 1920x1080 video inside 390x600 mobile stage
    const rect = computeContainedVideoRect(390, 600, 1920, 1080);
    expect(rect.width).toBeCloseTo(390, 2);
    expect(rect.height).toBeCloseTo(219.375, 2);
    expect(rect.offsetX).toBeCloseTo(0, 2);
    expect(rect.offsetY).toBeCloseTo((600 - 219.375) / 2, 2);
  });
});
