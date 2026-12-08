import type { FaceGeometry, Point } from './geometry.ts';

/** Fixed display scales, not targets, scores, or normative ranges. */
export const MOUTH_DISPLAY_MAX = Object.freeze({ opening: 0.65, spread: 1.25 });

export interface MouthMeasurements {
  /** Inner-lip gap divided by the outer-eye-corner distance. */
  opening: number;
  /** Mouth-corner distance divided by the same eye reference. */
  spread: number;
  openingFraction: number;
  spreadFraction: number;
}

function finitePoint(point: Point | undefined): point is Point {
  return !!point && Number.isFinite(point.x) && Number.isFinite(point.y)
    && (point.z === undefined || Number.isFinite(point.z));
}

function hasUsableReference(face: FaceGeometry | null | undefined): face is FaceGeometry {
  if (!face || face.quality !== 'good' || !Number.isFinite(face.faceScale) || face.faceScale <= 0) return false;
  const basis = face.reference;
  if (!basis || !finitePoint(basis.origin) || !finitePoint(basis.right) || !finitePoint(basis.down)) return false;
  const determinant = basis.right.x * basis.down.y - basis.right.y * basis.down.x;
  return Number.isFinite(determinant) && Math.abs(determinant) > 1e-8;
}

/**
 * Geometry already measures in image pixels before normalizing by eye span, so
 * these ratios tolerate uniform scale and in-plane rotation. They are not
 * millimetres and do not compensate for perspective or substantial head turns.
 * Only the display fractions saturate; raw measurements remain unchanged.
 */
export function getMouthMeasurements(face: FaceGeometry | null | undefined): MouthMeasurements | null {
  if (!hasUsableReference(face) || !Number.isFinite(face.mouthOpening) || face.mouthOpening < 0
      || !Number.isFinite(face.mouthWidth) || face.mouthWidth < 0) return null;
  return {
    opening: face.mouthOpening,
    spread: face.mouthWidth,
    openingFraction: Math.min(1, face.mouthOpening / MOUTH_DISPLAY_MAX.opening),
    spreadFraction: Math.min(1, face.mouthWidth / MOUTH_DISPLAY_MAX.spread),
  };
}

/**
 * An upper-face reference guide, not an anatomical symmetry assessment.
 * Fixed endpoints span 0.4–1.6 eye widths below the eye midpoint. Lip and chin
 * movement cannot move the guide. Keep endpoints unclipped to preserve its axis;
 * the renderer clips the line to the camera/crop viewport.
 */
export function getFaceMidline(face: FaceGeometry | null | undefined): [Point, Point] | null {
  if (!hasUsableReference(face)) return null;
  const { origin, down } = face.reference;
  const at = (distance: number): Point => ({
    x: origin.x + down.x * distance,
    y: origin.y + down.y * distance,
  });
  return [at(0.4), at(1.6)];
}
