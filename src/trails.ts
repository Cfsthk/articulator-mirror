import type { FaceGeometry, Point } from './geometry';

export type TrailKind = 'leftCorner' | 'rightCorner' | 'upperLip' | 'lowerLip' | 'chin' | 'tongueTip';
export type TrailPoint = { point: Point; at: number; segment: number };

const KINDS: TrailKind[] = ['leftCorner', 'rightCorner', 'upperLip', 'lowerLip', 'chin', 'tongueTip'];
const HORIZON_MS = 4000;
const MAX_POINTS = 80;
const SAMPLE_INTERVAL_MS = 50;
const MAX_GAP_MS = 250;
// Distances are fractions of the eye-corner span, not image pixels.
const MIN_MOVEMENT = 0.002;
const MAX_STEP = 0.4;

type Reference = FaceGeometry['reference'];
type Track = {
  points: TrailPoint[];
  lastObserved: { point: Point; at: number } | null;
  segment: number;
};

function finite(point: Point | null | undefined): point is Point {
  return point !== null && point !== undefined
    && Number.isFinite(point.x) && Number.isFinite(point.y);
}

function validReference(reference: Reference | undefined): reference is Reference {
  if (!reference || !finite(reference.origin) || !finite(reference.right) || !finite(reference.down)) return false;
  const { right, down } = reference;
  const determinant = right.x * down.y - right.y * down.x;
  return Number.isFinite(determinant) && Math.abs(determinant) > 1e-8;
}

function localPoint(point: Point | null, reference: Reference): Point | null {
  if (!finite(point)) return null;
  const dx = point.x - reference.origin.x;
  const dy = point.y - reference.origin.y;
  const { right, down } = reference;
  const determinant = right.x * down.y - right.y * down.x;
  const x = (dx * down.y - dy * down.x) / determinant;
  const y = (dy * right.x - dx * right.y) / determinant;
  // A face feature cannot plausibly lie many face widths away from its eyes.
  return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) < 5 && Math.abs(y) < 5 ? { x, y } : null;
}

function project(point: Point, reference: Reference): Point {
  return {
    x: reference.origin.x + point.x * reference.right.x + point.y * reference.down.x,
    y: reference.origin.y + point.x * reference.right.y + point.y * reference.down.y,
  };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Short, in-memory movement traces relative to the upper face. Returned points
 * are reprojected onto the CURRENT face, removing translation, uniform scaling
 * and in-plane rotation. This does not compensate perspective or out-of-plane
 * turns; the caller must clear traces on face loss or unsuitable pose.
 */
export class MovementTrails {
  private tracks: Partial<Record<TrailKind, Track>> = {};
  private lastUpdate: number | null = null;

  clear(kind?: TrailKind): void {
    if (kind !== undefined) {
      delete this.tracks[kind];
    } else {
      this.tracks = {};
      this.lastUpdate = null;
    }
  }

  hasPoints(): boolean {
    return KINDS.some((kind) => (this.tracks[kind]?.points.length ?? 0) > 0);
  }

  update(geometry: FaceGeometry, tongueTip: Point | null, now: number): void {
    if (!Number.isFinite(now) || !validReference(geometry.reference)) {
      this.clear();
      return;
    }
    if (this.lastUpdate !== null && now < this.lastUpdate) this.clear();
    if (now === this.lastUpdate) return;
    this.lastUpdate = now;
    this.expire(now);
    const points: Record<TrailKind, Point | null> = {
      leftCorner: geometry.corners[0],
      rightCorner: geometry.corners[1],
      upperLip: geometry.lipCenters[0],
      lowerLip: geometry.lipCenters[1],
      chin: geometry.chin,
      tongueTip,
    };

    for (const kind of KINDS) {
      const track = this.tracks[kind] ??= { points: [], lastObserved: null, segment: 0 };
      const point = localPoint(points[kind], geometry.reference);
      if (!point) {
        if (track.lastObserved) track.segment += 1;
        track.lastObserved = null;
        continue;
      }

      const previousObservation = track.lastObserved;
      track.lastObserved = { point, at: now };
      if (previousObservation) {
        if (now - previousObservation.at > MAX_GAP_MS) {
          track.segment += 1;
        } else if (distance(point, previousObservation.point) > MAX_STEP) {
          // Reject the jump frame. A following stable observation can establish
          // a new segment, without drawing a line through the tracking jump.
          track.segment += 1;
          continue;
        }
      }

      const previousSample = track.points.at(-1);
      const newSegment = !previousSample || previousSample.segment !== track.segment;
      if (newSegment || (
        now - previousSample.at >= SAMPLE_INTERVAL_MS
        && distance(point, previousSample.point) >= MIN_MOVEMENT
      )) {
        track.points.push({ point, at: now, segment: track.segment });
        if (track.points.length > MAX_POINTS) track.points.splice(0, track.points.length - MAX_POINTS);
      }
    }
  }

  get(geometry: FaceGeometry, now: number): Partial<Record<TrailKind, TrailPoint[]>> {
    if (!Number.isFinite(now) || !validReference(geometry.reference)) return {};
    this.expire(now);
    const result: Partial<Record<TrailKind, TrailPoint[]>> = {};
    for (const kind of KINDS) {
      const track = this.tracks[kind];
      if (track?.points.length) {
        result[kind] = track.points.map(({ point, at, segment }) => ({
          point: project(point, geometry.reference), at, segment,
        }));
      }
    }
    return result;
  }

  private expire(now: number): void {
    for (const kind of KINDS) {
      const track = this.tracks[kind];
      if (track) track.points = track.points.filter(({ at }) => at <= now && now - at <= HORIZON_MS);
    }
  }
}
