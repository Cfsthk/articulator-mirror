import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getFaceGeometry, LandmarkSmoother, type Point } from './geometry';

/** Synthetic points test the geometry, not landmark-detection accuracy. */
function fixture(): Point[] {
  const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  points[33] = { x: 0.35, y: 0.35, z: 0 };
  points[263] = { x: 0.65, y: 0.35, z: 0 };
  points[1] = { x: 0.5, y: 0.48, z: -0.08 };
  points[61] = { x: 0.4, y: 0.6, z: 0 };
  points[291] = { x: 0.6, y: 0.6, z: 0 };
  points[0] = { x: 0.5, y: 0.57, z: 0 };
  points[17] = { x: 0.5, y: 0.66, z: 0 };
  points[13] = { x: 0.5, y: 0.59, z: 0 };
  points[14] = { x: 0.5, y: 0.65, z: 0 };
  points[152] = { x: 0.5, y: 0.8, z: 0 };
  points[10] = { x: 0.5, y: 0.15, z: 0 };
  points[234] = { x: 0.25, y: 0.5, z: 0 };
  points[454] = { x: 0.75, y: 0.5, z: 0 };
  return points;
}

function close(actual: number, expected: number, epsilon = 1e-10): void {
  assert.ok(Math.abs(actual - expected) < epsilon, `${actual} differs from ${expected}`);
}

test('maps lip and chin landmarks without mutating the input', () => {
  const points = fixture();
  const geometry = getFaceGeometry(points, 800, 600)!;
  assert.equal(geometry.outerLip.length, 20);
  assert.equal(geometry.innerLip.length, 20);
  assert.deepEqual(geometry.corners, [points[61], points[291]]);
  assert.deepEqual(geometry.lipCenters, [points[13], points[14]]);
  assert.notDeepEqual(geometry.lipCenters, [points[0], points[17]]);
  assert.deepEqual(geometry.chin, points[152]);
  assert.equal(geometry.quality, 'good');
  geometry.corners[0].x = 0;
  assert.equal(points[61]!.x, 0.4);
});

test('mouth measurements use pixel aspect ratio before normalization', () => {
  const geometry = getFaceGeometry(fixture(), 800, 600)!;
  close(geometry.faceScale, 240);
  close(geometry.mouthWidth, 160 / 240);
  close(geometry.mouthOpening, 36 / 240);
  const samePixelsInWideFrame = fixture().map((p) => ({ ...p, x: p.x / 2 }));
  const wider = getFaceGeometry(samePixelsInWideFrame, 1600, 600)!;
  close(wider.mouthWidth, geometry.mouthWidth);
  close(wider.mouthOpening, geometry.mouthOpening);
});

test('eye-centred reference spans one eye distance with a pixel-perpendicular down axis', () => {
  const points = fixture();
  points[263]!.y = 0.41;
  const width = 800;
  const height = 600;
  const { reference, faceScale } = getFaceGeometry(points, width, height)!;
  close(reference.origin.x, (points[33]!.x + points[263]!.x) / 2);
  close(reference.origin.y, (points[33]!.y + points[263]!.y) / 2);
  const rightPx = { x: reference.right.x * width, y: reference.right.y * height };
  const downPx = { x: reference.down.x * width, y: reference.down.y * height };
  close(Math.hypot(rightPx.x, rightPx.y), faceScale);
  close(Math.hypot(downPx.x, downPx.y), faceScale);
  close(rightPx.x * downPx.x + rightPx.y * downPx.y, 0);
  assert.ok(downPx.y > 0);
});

test('normalized measurements are invariant to uniform scaling and in-plane rotation', () => {
  const imageWidth = 800;
  const imageHeight = 600;
  const original = getFaceGeometry(fixture(), imageWidth, imageHeight)!;
  const angle = 12 * Math.PI / 180;
  const transformed = fixture().map((p) => {
    const dx = (p.x - 0.5) * imageWidth * 0.8;
    const dy = (p.y - 0.5) * imageHeight * 0.8;
    return {
      x: 0.5 + (dx * Math.cos(angle) - dy * Math.sin(angle)) / imageWidth,
      y: 0.5 + (dx * Math.sin(angle) + dy * Math.cos(angle)) / imageHeight,
    };
  });
  const rotated = getFaceGeometry(transformed, imageWidth, imageHeight)!;
  close(rotated.mouthWidth, original.mouthWidth);
  close(rotated.mouthOpening, original.mouthOpening);
  close(rotated.faceScale, original.faceScale * 0.8);
  close(rotated.rollDegrees, 12);
  assert.equal(rotated.quality, 'good');
});

test('invalid dimensions, incomplete/invalid landmarks, and degenerate scale return null', () => {
  assert.equal(getFaceGeometry([], 800, 600), null);
  assert.equal(getFaceGeometry(new Array<Point>(478), 800, 600), null);
  assert.equal(getFaceGeometry(fixture().slice(0, 467), 800, 600), null);
  for (const dimension of [0, -1, NaN, Infinity]) {
    assert.equal(getFaceGeometry(fixture(), dimension, 600), null);
    assert.equal(getFaceGeometry(fixture(), 800, dimension), null);
  }
  const invalid = fixture();
  invalid[13]!.y = NaN;
  assert.equal(getFaceGeometry(invalid, 800, 600), null);
  const degenerate = fixture();
  degenerate[263] = { ...degenerate[33]! };
  assert.equal(getFaceGeometry(degenerate, 800, 600), null);
});

test('framing and large pose changes request adjustment', () => {
  const small = fixture().map((p) => ({ x: 0.5 + (p.x - 0.5) * 0.1, y: 0.5 + (p.y - 0.5) * 0.1 }));
  assert.match(getFaceGeometry(small, 800, 600)!.reason, /closer/);
  const clipped = fixture();
  clipped[152]!.y = 1.01;
  assert.match(getFaceGeometry(clipped, 800, 600)!.reason, /whole face/);
  const turned = fixture();
  turned[1]!.x = 0.61;
  assert.match(getFaceGeometry(turned, 800, 600)!.reason, /straight/);
  const rolled = fixture();
  rolled[263]!.y += 0.25;
  assert.match(getFaceGeometry(rolled, 800, 600)!.reason, /upright/);
});

test('time-based smoothing has the same response over equal elapsed time', () => {
  const a = new LandmarkSmoother();
  const b = new LandmarkSmoother();
  a.update([{ x: 0, y: 0, z: 0 }], 0);
  b.update([{ x: 0, y: 0, z: 0 }], 0);
  a.update([{ x: 1, y: 1, z: 1 }], 16);
  const frequent = a.update([{ x: 1, y: 1, z: 1 }], 32)[0]!;
  const infrequent = b.update([{ x: 1, y: 1, z: 1 }], 32)[0]!;
  close(frequent.x, infrequent.x);
  close(frequent.y, infrequent.y);
  close(frequent.z!, infrequent.z!);
  assert.ok(frequent.x > 0 && frequent.x < 1);
});

test('reset and long gaps do not interpolate from a stale face', () => {
  const smoother = new LandmarkSmoother();
  smoother.update([{ x: 0, y: 0 }], 0);
  assert.deepEqual(smoother.update([{ x: 1, y: 1 }], 300), [{ x: 1, y: 1 }]);
  smoother.reset();
  assert.deepEqual(smoother.update([{ x: 0, y: 0 }], 316), [{ x: 0, y: 0 }]);
  assert.deepEqual(smoother.update([], 332), []);
  assert.deepEqual(smoother.update([{ x: 1, y: 1 }], 348), [{ x: 1, y: 1 }]);
});

test('smoother rejects invalid points and isolates internal state from callers', () => {
  const smoother = new LandmarkSmoother();
  const input = [{ x: 0.2, y: 0.2 }];
  const output = smoother.update(input, 0);
  input[0]!.x = 0.9;
  output[0]!.x = 0.9;
  close(smoother.update([{ x: 0.2, y: 0.2 }], 16)[0]!.x, 0.2);
  assert.deepEqual(smoother.update([{ x: NaN, y: 0 }], 32), []);
  assert.deepEqual(smoother.update(new Array<Point>(1), 40), []);
  assert.deepEqual(smoother.update([{ x: 0.8, y: 0.8 }], 48), [{ x: 0.8, y: 0.8 }]);
});
