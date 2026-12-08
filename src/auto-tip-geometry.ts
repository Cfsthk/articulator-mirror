import type { FaceGeometry, Point } from './geometry';

type Frame = {
  toLocal(point: Point): Point;
  toImage(point: Point): Point;
  contains(point: Point): boolean;
};
function finite(point: Point | null | undefined): point is Point {
  return Boolean(point) && Number.isFinite(point!.x) && Number.isFinite(point!.y);
}

/** All spatial gates use the upright eye frame, never screen x/y alone. */
function getFrame(face: FaceGeometry): Frame | null {
  if (!face || face.quality !== 'good' || !face.reference) return null;
  const { origin, right, down } = face.reference;
  if (![origin, right, down].every(finite)
      || face.outerLip.length < 4 || !face.outerLip.every(finite)) return null;
  const determinant = right.x * down.y - right.y * down.x;
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-8) return null;
  const toLocal = (point: Point): Point => {
    const x = point.x - origin.x;
    const y = point.y - origin.y;
    return { x: (x * down.y - y * down.x) / determinant, y: (right.x * y - right.y * x) / determinant };
  };
  const lip = face.outerLip.map(toLocal);
  const minX = Math.min(...lip.map(point => point.x));
  const maxX = Math.max(...lip.map(point => point.x));
  const minY = Math.min(...lip.map(point => point.y));
  const maxY = Math.max(...lip.map(point => point.y));
  const mouthWidth = maxX - minX;
  const margin = mouthWidth * 0.08 + 0.01;
  const top = minY - mouthWidth * 0.06;
  // Both local axes use one physical eye span. Allow up to 1.25 mouth widths
  // below the lower lip, including visible protrusion below the estimated chin.
  // This is a bounded search envelope, not evidence that a tongue is present;
  // the current visible-contour detector must independently supply each point.
  const bottom = maxY + mouthWidth * 1.25;
  if (![minX, maxX, top, bottom, mouthWidth].every(Number.isFinite)
      || mouthWidth < 0.05 || mouthWidth > 2 || bottom <= top) return null;
  return {
    toLocal,
    toImage: point => ({
      x: origin.x + point.x * right.x + point.y * down.x,
      y: origin.y + point.x * right.y + point.y * down.y,
    }),
    contains: point => finite(point) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1
      && (() => {
        const local = toLocal(point);
        return local.x >= minX - margin && local.x <= maxX + margin && local.y >= top && local.y <= bottom;
      })(),
  };
}

/** Require current visible evidence; loss never returns the last known point. */
export class AutoTipStabilizer {
  private lastAt: number | null = null;
  private lastPoint: Point | null = null;
  private smoothed: Point | null = null;
  private consecutive = 0;

  // Configurable for measured device processing cadence; a paused feed resets.
  constructor(private readonly maxGapMs = 500) {
    if (!Number.isFinite(maxGapMs) || maxGapMs <= 0) throw new RangeError('maxGapMs must be finite and positive');
  }

  reset(): void {
    this.lastAt = null;
    this.lastPoint = null;
    this.smoothed = null;
    this.consecutive = 0;
  }

  update(point: Point | null, face: FaceGeometry, now: number): Point | null {
    const frame = getFrame(face);
    if (!frame || !finite(point) || !frame.contains(point) || !Number.isFinite(now) || now < 0) {
      this.reset();
      return null;
    }
    const local = frame.toLocal(point);
    const elapsed = this.lastAt === null ? 0 : now - this.lastAt;
    if (this.lastAt !== null && (elapsed <= 0 || elapsed > this.maxGapMs)) this.reset();
    if (this.lastPoint && Math.hypot(local.x - this.lastPoint.x, local.y - this.lastPoint.y) > 0.1) this.reset();
    if (!this.smoothed) {
      this.smoothed = { ...local };
    } else {
      const alpha = 1 - Math.exp(-Math.min(elapsed, 150) / 70);
      this.smoothed.x += alpha * (local.x - this.smoothed.x);
      this.smoothed.y += alpha * (local.y - this.smoothed.y);
    }
    this.lastAt = now;
    this.lastPoint = local;
    this.consecutive += 1;
    if (this.consecutive < 3) return null;
    const result = frame.toImage(this.smoothed);
    // Keep the output inside the currently observed mouth/face search region.
    if (!frame.contains(result)) { this.reset(); return null; }
    return result;
  }
}
