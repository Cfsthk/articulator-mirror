import assert from 'node:assert/strict';
import test from 'node:test';
import { getFaceGeometry, type FaceGeometry, type Point } from './geometry.ts';
import { getFaceMidline, getMouthMeasurements, MOUTH_DISPLAY_MAX } from './measurements.ts';

const WIDTH = 800;
const HEIGHT = 600;

function landmarks(): Point[] {
  const points = Array.from({ length: 478 }, (): Point => ({ x: 0.5, y: 0.5, z: 0 }));
  for (const [index, x, y] of [
    [33, 0.35, 0.35], [263, 0.65, 0.35], [1, 0.5, 0.48],
    [61, 0.4, 0.6], [291, 0.6, 0.6], [0, 0.5, 0.57], [17, 0.5, 0.66],
    [13, 0.5, 0.59], [14, 0.5, 0.65], [152, 0.5, 0.8],
    [10, 0.5, 0.15], [234, 0.25, 0.5], [454, 0.75, 0.5],
  ]) points[index] = { x, y, z: 0 };
  return points;
}

function face(points = landmarks()): FaceGeometry {
  const result = getFaceGeometry(points, WIDTH, HEIGHT);
  assert.ok(result);
  assert.equal(result.quality, 'good');
  return result;
}

function near(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} should equal ${expected}`);
}

test('opening and spread use aspect-correct eye-span ratios with neutral display scales', () => {
  const measurements = getMouthMeasurements(face());
  assert.ok(measurements);
  near(measurements.opening, 36 / 240);
  near(measurements.spread, 160 / 240);
  near(measurements.openingFraction, measurements.opening / MOUTH_DISPLAY_MAX.opening);
  near(measurements.spreadFraction, measurements.spread / MOUTH_DISPLAY_MAX.spread);
});

test('scale, head translation and physical in-plane roll preserve measurements and rotate the guide', () => {
  const angle = 12 * Math.PI / 180;
  const transform = (point: Point): Point => {
    const x = (point.x - 0.5) * WIDTH * 0.8;
    const y = (point.y - 0.5) * HEIGHT * 0.8;
    return {
      x: 0.52 + (x * Math.cos(angle) - y * Math.sin(angle)) / WIDTH,
      y: 0.49 + (x * Math.sin(angle) + y * Math.cos(angle)) / HEIGHT,
      z: point.z,
    };
  };
  const original = face();
  const moved = face(landmarks().map(transform));
  const a = getMouthMeasurements(original)!;
  const b = getMouthMeasurements(moved)!;
  for (const name of ['opening', 'spread', 'openingFraction', 'spreadFraction'] as const) near(a[name], b[name]);
  const before = getFaceMidline(original)!;
  const after = getFaceMidline(moved)!;
  before.forEach((point, index) => {
    const expected = transform(point);
    near(after[index].x, expected.x);
    near(after[index].y, expected.y);
  });
});

test('articulator movement does not anchor or bend the midline', () => {
  const original = face();
  const moved = { ...original,
    chin: { x: 0.7, y: 0.95 },
    corners: [{ x: 0.2, y: 0.55 }, { x: 0.8, y: 0.65 }] as [Point, Point],
    lipCenters: [{ x: 0.6, y: 0.5 }, { x: 0.6, y: 0.9 }] as [Point, Point],
    mouthOpening: 1, mouthWidth: 2,
  };
  assert.deepEqual(getFaceMidline(moved), getFaceMidline(original));
  const line = getFaceMidline(original)!;
  line[0].x = -10;
  assert.equal(getFaceMidline(original)![0].x, 0.5);
});

test('only display fills saturate, retaining raw values outside the display range', () => {
  const original = face();
  assert.deepEqual(getMouthMeasurements({ ...original, mouthOpening: 0.9, mouthWidth: 1.8 }), {
    opening: 0.9, spread: 1.8, openingFraction: 1, spreadFraction: 1,
  });
  assert.deepEqual(getMouthMeasurements({ ...original, mouthOpening: 0, mouthWidth: 0 }), {
    opening: 0, spread: 0, openingFraction: 0, spreadFraction: 0,
  });
});

test('absent, unsuitable and invalid reference geometry never produces measurements or a guide', () => {
  const original = face();
  const invalid: (FaceGeometry | null | undefined)[] = [
    null, undefined, { ...original, quality: 'adjust' },
    { ...original, faceScale: 0 }, { ...original, faceScale: Infinity },
    { ...original, reference: { ...original.reference, origin: { x: NaN, y: 0.5 } } },
    { ...original, reference: { ...original.reference, down: { ...original.reference.right } } },
  ];
  for (const candidate of invalid) {
    assert.equal(getMouthMeasurements(candidate), null);
    assert.equal(getFaceMidline(candidate), null);
  }
  for (const value of [-0.1, NaN, Infinity]) {
    assert.equal(getMouthMeasurements({ ...original, mouthOpening: value }), null);
    assert.equal(getMouthMeasurements({ ...original, mouthWidth: value }), null);
  }
});
