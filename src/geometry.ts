/** A MediaPipe landmark, in normalized image coordinates. */
export interface Point {
  x: number;
  y: number;
  z?: number;
}

export interface FaceGeometry {
  outerLip: Point[];
  innerLip: Point[];
  corners: [Point, Point];
  /** Upper and lower INNER-lip boundary midpoints (landmarks 13 and 14). */
  lipCenters: [Point, Point];
  /**
   * Eye-centred face basis in normalized image coordinates. Both vectors span
   * one outer-eye-corner distance in pixels; down is pixel-perpendicular.
   */
  reference: { origin: Point; right: Point; down: Point };
  chin: Point;
  /** Visible lower-face contour; not a jaw-joint or bone measurement. */
  jawline: Point[];
  /** Corner-to-corner distance divided by the upper-face reference distance. */
  mouthWidth: number;
  /** Inner-lip opening divided by the same upper-face reference distance. */
  mouthOpening: number;
  /** Outer-eye-corner reference distance in pixels. */
  faceScale: number;
  rollDegrees: number;
  /** Tight outer-lip bounds in normalized image coordinates. */
  mouthBounds: { x: number; y: number; width: number; height: number };
  /** Framing/pose heuristic only: this is not model confidence. */
  quality: 'good' | 'adjust';
  reason: string;
}

// Ordered loops from the official MediaPipe FACEMESH_LIPS connections:
// https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/python/solutions/face_mesh_connections.py
const OUTER_LIP = [
  61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291,
  375, 321, 405, 314, 17, 84, 181, 91, 146,
] as const;
const INNER_LIP = [
  78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308,
  324, 318, 402, 317, 14, 87, 178, 88, 95,
] as const;
const LOWER_FACE = [
  234, 93, 132, 58, 172, 136, 150, 149, 176, 148,
  152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454,
] as const;

function finitePoint(point: Point | undefined): point is Point {
  return typeof point === 'object' && point !== null && Number.isFinite(point.x) && Number.isFinite(point.y)
    && (point.z === undefined || Number.isFinite(point.z));
}

function finitePoints(points: Point[]): boolean {
  // Iteration also visits sparse array slots, unlike Array.every().
  for (const point of points) if (!finitePoint(point)) return false;
  return true;
}

function clonePoint(point: Point): Point {
  return point.z === undefined
    ? { x: point.x, y: point.y }
    : { x: point.x, y: point.y, z: point.z };
}

/**
 * Map a MediaPipe face mesh to the visible features used by the mirror.
 * All metric distances are evaluated in pixels before division, so rectangular
 * video does not distort vertical distances. Ratios are invariant to uniform
 * image scaling and in-plane head rotation, but not to perspective/head yaw.
 */
export function getFaceGeometry(
  landmarks: Point[],
  imageWidth: number,
  imageHeight: number,
): FaceGeometry | null {
  if (!Number.isFinite(imageWidth) || !Number.isFinite(imageHeight)
      || imageWidth <= 0 || imageHeight <= 0 || landmarks.length < 468
      || !finitePoints(landmarks)) {
    return null;
  }

  const point = (index: number): Point => landmarks[index]!;
  const distance = (a: Point, b: Point): number => Math.hypot(
    (b.x - a.x) * imageWidth,
    (b.y - a.y) * imageHeight,
  );
  const eyeA = point(33);
  const eyeB = point(263);
  const faceScale = distance(eyeA, eyeB);
  if (faceScale < 1e-6) return null;

  const eyeDx = (eyeB.x - eyeA.x) * imageWidth;
  const eyeDy = (eyeB.y - eyeA.y) * imageHeight;
  const rollDegrees = Math.atan2(eyeDy, eyeDx) * 180 / Math.PI;
  const outerLip = OUTER_LIP.map((index) => clonePoint(point(index)));
  const innerLip = INNER_LIP.map((index) => clonePoint(point(index)));
  const corners: [Point, Point] = [clonePoint(point(61)), clonePoint(point(291))];
  const lipCenters: [Point, Point] = [clonePoint(point(13)), clonePoint(point(14))];
  const reference: FaceGeometry['reference'] = {
    origin: { x: (eyeA.x + eyeB.x) / 2, y: (eyeA.y + eyeB.y) / 2 },
    right: { x: eyeDx / imageWidth, y: eyeDy / imageHeight },
    down: { x: -eyeDy / imageWidth, y: eyeDx / imageHeight },
  };
  const minX = Math.min(...outerLip.map(({ x }) => x));
  const minY = Math.min(...outerLip.map(({ y }) => y));
  const maxX = Math.max(...outerLip.map(({ x }) => x));
  const maxY = Math.max(...outerLip.map(({ y }) => y));

  // A lateral nose offset along the eye axis catches substantial head turns.
  // The z-based check is supplementary; z is optional and is not metric depth.
  const nose = point(1);
  const noseDx = (nose.x - (eyeA.x + eyeB.x) / 2) * imageWidth;
  const noseDy = (nose.y - (eyeA.y + eyeB.y) / 2) * imageHeight;
  const noseLateralRatio = Math.abs(noseDx * eyeDx + noseDy * eyeDy)
    / (faceScale * faceScale);
  const eyeDepthRatio = eyeA.z !== undefined && eyeB.z !== undefined
    ? Math.abs(eyeB.z - eyeA.z) * imageWidth / faceScale : 0;
  const framingPoints = [point(10), ...LOWER_FACE.map(point), ...outerLip, eyeA, eyeB];
  const clipped = framingPoints.some(({ x, y }) => x < 0.01 || x > 0.99 || y < 0.01 || y > 0.99);

  let quality: FaceGeometry['quality'] = 'good';
  let reason = 'Face positioned for tracking';
  if (clipped) {
    quality = 'adjust';
    reason = 'Keep your whole face inside the camera view';
  } else if (faceScale < Math.max(48, Math.min(imageWidth, imageHeight) * 0.12)) {
    quality = 'adjust';
    reason = 'Move a little closer to the camera';
  } else if (Math.abs(rollDegrees) > 18) {
    quality = 'adjust';
    reason = 'Keep your head upright';
  } else if (noseLateralRatio > 0.28 || eyeDepthRatio > 0.48) {
    quality = 'adjust';
    reason = 'Face the camera straight on';
  }

  return {
    outerLip,
    innerLip,
    corners,
    lipCenters,
    reference,
    chin: clonePoint(point(152)),
    jawline: LOWER_FACE.map((index) => clonePoint(point(index))),
    mouthWidth: distance(corners[0], corners[1]) / faceScale,
    mouthOpening: distance(point(13), point(14)) / faceScale,
    faceScale,
    rollDegrees,
    mouthBounds: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
    quality,
    reason,
  };
}

/** Time-based smoothing. Call reset() immediately when the face is lost. */
export class LandmarkSmoother {
  private previous: Point[] | null = null;
  private previousTime: number | null = null;

  constructor(
    private readonly timeConstantMs = 65,
    private readonly resetAfterMs = 250,
  ) {
    if (!Number.isFinite(timeConstantMs) || timeConstantMs <= 0
        || !Number.isFinite(resetAfterMs) || resetAfterMs <= 0) {
      throw new RangeError('Smoothing intervals must be finite and positive');
    }
  }

  update(points: Point[], nowMs: number): Point[] {
    if (points.length === 0 || !finitePoints(points)) {
      this.reset();
      return [];
    }
    if (!Number.isFinite(nowMs)) {
      this.reset();
      return points.map(clonePoint);
    }

    const delta = this.previousTime === null ? 0 : nowMs - this.previousTime;
    if (!this.previous || this.previous.length !== points.length
        || delta <= 0 || delta > this.resetAfterMs) {
      this.previous = points.map(clonePoint);
    } else {
      const alpha = 1 - Math.exp(-delta / this.timeConstantMs);
      this.previous = points.map((current, index) => {
        const previous = this.previous![index]!;
        const next: Point = {
          x: previous.x + alpha * (current.x - previous.x),
          y: previous.y + alpha * (current.y - previous.y),
        };
        if (current.z !== undefined) {
          next.z = previous.z === undefined ? current.z
            : previous.z + alpha * (current.z - previous.z);
        }
        return next;
      });
    }
    this.previousTime = nowMs;
    // A consumer must not be able to mutate the next frame's smoothing state.
    return this.previous.map(clonePoint);
  }

  reset(): void {
    this.previous = null;
    this.previousTime = null;
  }
}
