import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FaceGeometry, Point } from './geometry';
import { AutoTipStabilizer } from './auto-tip-geometry';

const WIDTH = 640;
const HEIGHT = 360;

function face(angle = 0, span = 160, origin = { x: 0.5, y: 0.18 }): FaceGeometry {
  const reference = {
    origin,
    right: { x: Math.cos(angle) * span / WIDTH, y: Math.sin(angle) * span / HEIGHT },
    down: { x: -Math.sin(angle) * span / WIDTH, y: Math.cos(angle) * span / HEIGHT },
  };
  const image = (x: number, y: number): Point => ({
    x: origin.x + x * reference.right.x + y * reference.down.x,
    y: origin.y + x * reference.right.y + y * reference.down.y,
  });
  return {
    reference,
    outerLip: [[-.35, .52], [.35, .52], [.35, .9], [-.35, .9]].map(([x, y]) => image(x!, y!)),
    innerLip: [[-.3, .58], [.3, .58], [.3, .82], [-.3, .82]].map(([x, y]) => image(x!, y!)),
    corners: [image(-.35, .7), image(.35, .7)],
    lipCenters: [image(0, .58), image(0, .82)],
    chin: image(0, 1.35), jawline: [], faceScale: span, mouthWidth: .7, mouthOpening: .24,
    rollDegrees: angle * 180 / Math.PI, mouthBounds: { x: .4, y: .4, width: .2, height: .2 },
    quality: 'good', reason: 'Synthetic stabilization fixture',
  };
}

function imagePoint(geometry: FaceGeometry, x = 0, y = 1.05): Point {
  const { origin, right, down } = geometry.reference;
  return { x: origin.x + x * right.x + y * down.x, y: origin.y + x * right.y + y * down.y };
}

function closePoint(actual: Point | null, expected: Point, epsilon = 1e-6): void {
  assert.ok(actual);
  assert.ok(Math.hypot(actual.x - expected.x, actual.y - expected.y) < epsilon,
    `${JSON.stringify(actual)} differs from ${JSON.stringify(expected)}`);
}

test('spatial gate accepts the bounded mouth region but rejects forehead, cheek and out-of-frame points', () => {
  const geometry = face();
  for (const point of [geometry.lipCenters[0], imagePoint(geometry, 0, .7), geometry.chin, imagePoint(geometry, 0, 1.7)]) {
    const stabilizer = new AutoTipStabilizer();
    stabilizer.update(point, geometry, 0);
    stabilizer.update(point, geometry, 66);
    closePoint(stabilizer.update(point, geometry, 132), point);
  }
  const belowEnvelope = imagePoint(geometry, 0, 1.8);
  assert.ok(belowEnvelope.y < 1, 'lower search limit must reject points even inside the image');
  for (const point of [imagePoint(geometry, 0, .1), imagePoint(geometry, .8, .8), belowEnvelope,
    { x: -.1, y: .5 }, { x: .5, y: -0.05 }]) {
    const stabilizer = new AutoTipStabilizer();
    for (const now of [0, 66, 132]) assert.equal(stabilizer.update(point, geometry, now), null);
  }
  const degenerate = { ...geometry, reference: { ...geometry.reference, down: { x: 0, y: 0 } } };
  assert.equal(new AutoTipStabilizer().update(imagePoint(geometry), degenerate, 0), null);
});

test('rotated head geometry gates in upright coordinates and preserves unmirrored lateral position', () => {
  const geometry = face(.22, 140, { x: .55, y: .16 });
  const point = imagePoint(geometry, -.1, 1.7);
  const stabilizer = new AutoTipStabilizer();
  stabilizer.update(point, geometry, 0);
  stabilizer.update(point, geometry, 66);
  closePoint(stabilizer.update(point, geometry, 132), point);
  assert.equal(stabilizer.update(imagePoint(geometry, .8, .8), geometry, 198), null);
});

test('three visible frames acquire and a single missing frame removes output immediately', () => {
  const stabilizer = new AutoTipStabilizer();
  const geometry = face();
  const point = imagePoint(geometry);
  assert.equal(stabilizer.update(point, geometry, 0), null);
  assert.equal(stabilizer.update(point, geometry, 66), null);
  closePoint(stabilizer.update(point, geometry, 132), point);
  assert.equal(stabilizer.update(null, geometry, 198), null);
  assert.equal(stabilizer.update(point, geometry, 264), null);
  assert.equal(stabilizer.update(point, geometry, 330), null);
  closePoint(stabilizer.update(point, geometry, 396), point);
});

test('stabilizer acquires visible protrusion below the chin and immediately rejects points outside the envelope', () => {
  const stabilizer = new AutoTipStabilizer();
  const geometry = face();
  const point = imagePoint(geometry, 0, 1.7);
  assert.ok(point.y > geometry.chin.y);
  assert.equal(stabilizer.update(point, geometry, 0), null);
  assert.equal(stabilizer.update(point, geometry, 66), null);
  closePoint(stabilizer.update(point, geometry, 132), point);
  assert.equal(stabilizer.update(imagePoint(geometry, 0, 1.8), geometry, 198), null);
  assert.equal(stabilizer.update(point, geometry, 264), null);
  assert.equal(stabilizer.update(point, geometry, 330), null);
  closePoint(stabilizer.update(point, geometry, 396), point);
});

test('acquisition and output follow head translation, scale and roll without interpreting them as tongue movement', () => {
  const stabilizer = new AutoTipStabilizer();
  for (let index = 0; index < 3; index++) {
    const geometry = face(index * .07, 160 + index * 10, { x: .5 + index * .02, y: .18 });
    const point = imagePoint(geometry, .03, 1.05);
    const result = stabilizer.update(point, geometry, index * 66);
    if (index < 2) assert.equal(result, null);
    else closePoint(result, point);
  }
});

test('visible motion is briefly smoothed, but a jump restarts acquisition', () => {
  const stabilizer = new AutoTipStabilizer();
  const geometry = face();
  for (const now of [0, 66, 132]) stabilizer.update(imagePoint(geometry), geometry, now);
  const moved = imagePoint(geometry, .04);
  const smooth = stabilizer.update(moved, geometry, 198)!;
  assert.ok(smooth.x > imagePoint(geometry).x && smooth.x < moved.x);
  const jump = imagePoint(geometry, -.2);
  assert.equal(stabilizer.update(jump, geometry, 264), null);
  assert.equal(stabilizer.update(jump, geometry, 330), null);
  closePoint(stabilizer.update(jump, geometry, 396), jump);
});

test('gaps, invalid geometry, reset and duplicate timestamps cannot leak stale output', () => {
  const stabilizer = new AutoTipStabilizer(250);
  const geometry = face();
  const point = imagePoint(geometry);
  for (const now of [0, 66, 132]) stabilizer.update(point, geometry, now);
  assert.equal(stabilizer.update(point, geometry, 500), null);
  assert.equal(stabilizer.update(point, geometry, 566), null);
  closePoint(stabilizer.update(point, geometry, 632), point);
  assert.equal(stabilizer.update(point, { ...geometry, quality: 'adjust' }, 698), null);
  assert.equal(stabilizer.update(point, geometry, 764), null);
  assert.equal(stabilizer.update(point, geometry, 764), null);
  assert.equal(stabilizer.update(point, geometry, 830), null);
  closePoint(stabilizer.update(point, geometry, 896), point);
  stabilizer.reset();
  assert.equal(stabilizer.update(point, geometry, 962), null);
  assert.equal(stabilizer.update({ x: NaN, y: .5 }, geometry, 1028), null);
  assert.equal(stabilizer.update(point, geometry, 1094), null);
});
