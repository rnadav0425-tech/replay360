import { describe, expect, it } from 'vitest';
import { compareFrameSignatures } from '../src/video/frameExtractor';

describe('Frame pixel deduplication signatures', () => {
  it('returns 0 difference for identical frame signatures', () => {
    const a = new Uint8Array(256).fill(120);
    const b = new Uint8Array(256).fill(120);
    expect(compareFrameSignatures(a, b)).toBe(0);
  });

  it('returns positive difference when decoded frame pixels change', () => {
    const a = new Uint8Array(256).fill(40);
    const b = new Uint8Array(256).fill(40);
    // Simulate a visible frame-number overlay or moving athlete changing 20% of tiles
    for (let i = 0; i < 50; i++) {
      b[i] = 210;
    }
    expect(compareFrameSignatures(a, b)).toBeGreaterThan(25);
  });
});
