import type { FaceGeometry, Point } from './geometry';

export type CropBounds = { x: number; y: number; width: number; height: number };

type CropState = { x: number; y: number; span: number };
const WIDTH_SPANS = 2.1;
const HEIGHT_SPANS = 1.75;
const CENTRE_DOWN_SPANS = 1.08;
const TRANSLATION_TIME_MS = 400;
const SCALE_TIME_MS = 1200;
const DEAD_ZONE = 0.02;
const MAX_STEP_MS = 100;

function finitePoint(point: Point | undefined): point is Point {
  return Boolean(point) && Number.isFinite(point!.x) && Number.isFinite(point!.y);
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** Fit by moving or uniformly shrinking the whole rectangle, never one edge. */
function fit(state: CropState, width: number, height: number): CropState {
  const span = Math.min(state.span, width / WIDTH_SPANS, height / HEIGHT_SPANS);
  const halfWidth = span * WIDTH_SPANS / 2;
  const halfHeight = span * HEIGHT_SPANS / 2;
  return {
    x: clamp(state.x, halfWidth, width - halfWidth),
    y: clamp(state.y, halfHeight, height - halfHeight),
    span,
  };
}

/**
 * A steady, axis-aligned mouth view derived ONLY from the upper-face reference.
 * Talking cannot change the target crop. Eye jitter is ignored inside a dead
 * zone; larger head movements are followed gently, with still slower zoom.
 * This is framing assistance, not video or anatomical stabilization.
 */
export class StableMouthView {
  private state: CropState | null = null;
  private bounds: CropBounds | null = null;
  private width = 0;
  private height = 0;
  private lastAt: number | null = null;

  reset(): void {
    this.state = null;
    this.bounds = null;
    this.width = 0;
    this.height = 0;
    this.lastAt = null;
  }

  /** Returns a detached snapshot; frozen rendering need not update the crop. */
  get(): CropBounds | null {
    return this.bounds ? { ...this.bounds } : null;
  }

  update(face: FaceGeometry, imageWidth: number, imageHeight: number, now: number): CropBounds | null {
    const reference = face?.reference;
    if (!Number.isFinite(now) || now < 0 || !Number.isFinite(imageWidth) || !Number.isFinite(imageHeight)
        || imageWidth <= 0 || imageHeight <= 0 || !reference
        || ![reference.origin, reference.right, reference.down].every(finitePoint)) {
      this.reset();
      return null;
    }
    const { origin, right, down } = reference;
    const determinant = right.x * down.y - right.y * down.x;
    const eyeSpan = Math.hypot(right.x * imageWidth, right.y * imageHeight);
    const targetCentreX = (origin.x + CENTRE_DOWN_SPANS * down.x) * imageWidth;
    const targetCentreY = (origin.y + CENTRE_DOWN_SPANS * down.y) * imageHeight;
    if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-8 || !Number.isFinite(eyeSpan)
        || eyeSpan < 1e-6 || !Number.isFinite(targetCentreX) || !Number.isFinite(targetCentreY)) {
      this.reset();
      return null;
    }

    const target = fit({ x: targetCentreX, y: targetCentreY, span: eyeSpan }, imageWidth, imageHeight);
    if (!this.state || imageWidth !== this.width || imageHeight !== this.height) {
      // First frame (or a new video resolution) has no previous pixel frame.
      this.state = target;
    } else {
      // Duplicate/out-of-order frames cannot move a frozen or already drawn view.
      if (this.lastAt !== null && now <= this.lastAt) return this.get();
      // A long processing pause must not turn one update into a large crop jump.
      const elapsed = Math.min(MAX_STEP_MS, Math.max(0, now - this.lastAt!));
      const dx = target.x - this.state.x;
      const dy = target.y - this.state.y;
      const distance = Math.hypot(dx, dy);
      if (distance > eyeSpan * DEAD_ZONE) {
        const movement = Math.min(
          distance * (1 - Math.exp(-elapsed / TRANSLATION_TIME_MS)),
          eyeSpan * 0.8 * elapsed / 1000,
        );
        this.state.x += dx * movement / distance;
        this.state.y += dy * movement / distance;
      }

      const scaleDifference = target.span - this.state.span;
      if (Math.abs(scaleDifference) > this.state.span * DEAD_ZONE) {
        const limit = this.state.span * 0.25 * elapsed / 1000;
        const change = scaleDifference * (1 - Math.exp(-elapsed / SCALE_TIME_MS));
        this.state.span += clamp(change, -limit, limit);
      }
      this.state = fit(this.state, imageWidth, imageHeight);
    }

    this.width = imageWidth;
    this.height = imageHeight;
    this.lastAt = now;
    const cropWidth = this.state.span * WIDTH_SPANS;
    const cropHeight = this.state.span * HEIGHT_SPANS;
    this.bounds = {
      x: (this.state.x - cropWidth / 2) / imageWidth,
      y: (this.state.y - cropHeight / 2) / imageHeight,
      width: cropWidth / imageWidth,
      height: cropHeight / imageHeight,
    };
    return this.get();
  }
}
