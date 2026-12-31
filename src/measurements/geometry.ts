import type { PoseLandmark, VideoViewportRect } from '../types/analysis';

export interface Point2D {
  x: number;
  y: number;
}

/**
 * Computes the 2D interior joint angle at vertex B formed by segments B->A and B->C in degrees [0, 180].
 * Coordinates are aspect-corrected by video width/height so non-square videos do not distort angles.
 */
export function computeJointAngleDeg(
  a: Point2D,
  b: Point2D,
  c: Point2D,
  aspectRatio: number = 1,
): number | null {
  const bax = (a.x - b.x) * aspectRatio;
  const bay = a.y - b.y;
  const bcx = (c.x - b.x) * aspectRatio;
  const bcy = c.y - b.y;

  const magBA = Math.hypot(bax, bay);
  const magBC = Math.hypot(bcx, bcy);
  if (magBA < 1e-5 || magBC < 1e-5) {
    return null;
  }

  const cosTheta = Math.max(-1, Math.min(1, (bax * bcx + bay * bcy) / (magBA * magBC)));
  return (Math.acos(cosTheta) * 180) / Math.PI;
}

/**
 * Computes Euclidean distance between two normalized landmarks in aspect-corrected units
 * (where height = 1.0 and width = aspectRatio).
 */
export function computeAspectDistance(a: Point2D, b: Point2D, aspectRatio: number = 1): number {
  return Math.hypot((a.x - b.x) * aspectRatio, a.y - b.y);
}

export function midpoint2D(a: PoseLandmark, b: PoseLandmark): Point2D {
  return {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
  };
}

/**
 * Computes the exact rendered rectangle of a video inside a container using `object-fit: contain`.
 * Guarantees overlays align tightly with the athlete for portrait, landscape, or resized viewports.
 */
export function computeContainedVideoRect(
  containerWidth: number,
  containerHeight: number,
  videoWidth: number,
  videoHeight: number,
): VideoViewportRect {
  if (containerWidth <= 0 || containerHeight <= 0 || videoWidth <= 0 || videoHeight <= 0) {
    return { offsetX: 0, offsetY: 0, width: 0, height: 0 };
  }

  const containerAspect = containerWidth / containerHeight;
  const videoAspect = videoWidth / videoHeight;

  if (videoAspect > containerAspect) {
    const width = containerWidth;
    const height = containerWidth / videoAspect;
    return {
      offsetX: 0,
      offsetY: (containerHeight - height) / 2,
      width,
      height,
    };
  }

  const height = containerHeight;
  const width = containerHeight * videoAspect;
  return {
    offsetX: (containerWidth - width) / 2,
    offsetY: 0,
    width,
    height,
  };
}

/**
 * Maps a normalized landmark coordinate (x, y in [0, 1]) into canvas pixel space
 * aligned with the rendered video rect.
 */
export function projectNormalizedPoint(
  point: Point2D,
  videoRect: VideoViewportRect,
): Point2D {
  return {
    x: videoRect.offsetX + point.x * videoRect.width,
    y: videoRect.offsetY + point.y * videoRect.height,
  };
}
