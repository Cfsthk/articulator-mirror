import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getFaceGeometry, type Point } from './geometry';
import { MovementTrails } from './trails';

const WIDTH = 800;
const HEIGHT = 600;

function landmarks(): Point[] {
  const points: Point[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  points[33] = { x: 0.35, y: 0.35 };
  points[263] = { x: 0.65, y: 0.35 };
  points[61] = { x: 0.4, y: 0.6 };
  points[291] = { x: 0.6, y: 0.6 };
  points[13] = { x: 0.5, y: 0.58 };
  points[14] = { x: 0.5, y: 0.64 };
  points[152] = { x: 0.5, y: 0.8 };
  return points;
}

function geometry(points = landmarks()) {
  return getFaceGeometry(points, WIDTH, HEIGHT)!;
}

function close(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} differs from ${expected}`);
}

function closePoint(actual: Point, expected: Point): void {
  close(actual.x, expected.x);
  close(actual.y, expected.y);
}

function rigid(point: Point): Point {
  const angle = 0.2;
  const x = (point.x - 0.5) * WIDTH * 0.8;
  const y = (point.y - 0.5) * HEIGHT * 0.8;
  return {
    x: 0.54 + (x * Math.cos(angle) - y * Math.sin(angle)) / WIDTH,
    y: 0.48 + (x * Math.sin(angle) + y * Math.cos(angle)) / HEIGHT,
  };
}

test('rigid head translation, scale and roll do not create articulation trails', () => {
  const trails = new MovementTrails();
  const initial = geometry();
  const transformed = geometry(landmarks().map(rigid));
  const tongue = { x: 0.5, y: 0.62 };
  trails.update(initial, tongue, 0);
  trails.update(transformed, rigid(tongue), 100);
  const result = trails.get(transformed, 100);
  for (const path of Object.values(result)) assert.equal(path!.length, 1);
  closePoint(result.leftCorner![0]!.point, transformed.corners[0]);
  closePoint(result.upperLip![0]!.point, transformed.lipCenters[0]);
  closePoint(result.chin![0]!.point, transformed.chin);
  closePoint(result.tongueTip![0]!.point, rigid(tongue));
});

test('actual lip movement is retained and reprojected with the current face', () => {
  const trails = new MovementTrails();
  const points = landmarks();
  trails.update(geometry(points), null, 0);
  points[14]!.y += 0.03;
  const moved = geometry(points.map(rigid));
  trails.update(moved, null, 100);
  const path = trails.get(moved, 100).lowerLip!;
  assert.equal(path.length, 2);
  assert.equal(path[0]!.segment, path[1]!.segment);
  closePoint(path[0]!.point, rigid(landmarks()[14]!));
  closePoint(path[1]!.point, moved.lipCenters[1]);
  assert.equal(trails.get(moved, 100).upperLip!.length, 1);
});

test('tongue disappearance breaks the trace without affecting other articulators', () => {
  const trails = new MovementTrails();
  const face = geometry();
  trails.update(face, { x: 0.5, y: 0.62 }, 0);
  trails.update(face, { x: 0.51, y: 0.62 }, 60);
  trails.update(face, null, 80);
  trails.update(face, { x: 0.52, y: 0.62 }, 100);
  trails.update(face, { x: 0.53, y: 0.62 }, 160);
  const result = trails.get(face, 160);
  const path = result.tongueTip!;
  assert.equal(path.length, 4);
  assert.equal(path[0]!.segment, path[1]!.segment);
  assert.notEqual(path[1]!.segment, path[2]!.segment);
  assert.equal(path[2]!.segment, path[3]!.segment);
  assert.equal(result.leftCorner!.length, 1);
});

test('long frame gaps and implausible jumps never form a connected line', () => {
  const trails = new MovementTrails();
  const points = landmarks();
  trails.update(geometry(points), null, 0);
  points[61]!.x += 0.01;
  trails.update(geometry(points), null, 300);
  let path = trails.get(geometry(points), 300).leftCorner!;
  assert.equal(path.length, 2);
  assert.notEqual(path[0]!.segment, path[1]!.segment);
  points[61]!.x += 0.2;
  trails.update(geometry(points), null, 360);
  assert.equal(trails.get(geometry(points), 360).leftCorner!.length, 2);
  trails.update(geometry(points), null, 420);
  path = trails.get(geometry(points), 420).leftCorner!;
  assert.equal(path.length, 3);
  assert.notEqual(path[1]!.segment, path[2]!.segment);
});

test('traces expire after four seconds and can be cleared independently', () => {
  const trails = new MovementTrails();
  const face = geometry();
  trails.update(face, { x: 0.5, y: 0.62 }, 0);
  assert.equal(trails.hasPoints(), true);
  trails.clear('tongueTip');
  assert.equal(trails.get(face, 1).tongueTip, undefined);
  assert.ok(trails.get(face, 1).chin);
  assert.deepEqual(trails.get(face, 4001), {});
  assert.equal(trails.hasPoints(), false);
  trails.update(face, null, 4010);
  assert.equal(trails.hasPoints(), true);
  trails.clear();
  assert.deepEqual(trails.get(face, 4010), {});
  assert.equal(trails.hasPoints(), false);
});

test('history is bounded at high frame rates and returned points cannot mutate it', () => {
  const trails = new MovementTrails();
  const face = geometry();
  for (let now = 0; now <= 4000; now += 10) {
    trails.update(face, { x: 0.5 + 0.03 * Math.sin(now / 100), y: 0.62 }, now);
  }
  const result = trails.get(face, 4000);
  assert.ok(result.tongueTip!.length > 20);
  assert.ok(result.tongueTip!.length <= 80);
  assert.equal(result.chin!.length, 1);
  const saved = result.tongueTip![0]!.point.x;
  result.tongueTip![0]!.point.x = 999;
  close(trails.get(face, 4000).tongueTip![0]!.point.x, saved);
});

test('invalid reference resets state and invalid tongue points break only tongue continuity', () => {
  const trails = new MovementTrails();
  const face = geometry();
  trails.update(face, { x: 0.5, y: 0.62 }, 0);
  trails.update(face, { x: NaN, y: 0.62 }, 50);
  trails.update(face, { x: 0.51, y: 0.62 }, 100);
  const tongue = trails.get(face, 100).tongueTip!;
  assert.notEqual(tongue[0]!.segment, tongue[1]!.segment);
  const bad = { ...face, reference: { ...face.reference, down: { x: 0, y: 0 } } };
  assert.deepEqual(trails.get(bad, 100), {});
  trails.update(bad, null, 120);
  assert.equal(trails.hasPoints(), false);
  trails.update(face, null, 160);
  trails.update(face, null, NaN);
  assert.equal(trails.hasPoints(), false);
});

test('backwards timestamps reset the timebase without carrying future traces', () => {
  const trails = new MovementTrails();
  const face = geometry();
  trails.update(face, null, 500);
  trails.update(face, null, 100);
  const result = trails.get(face, 100);
  assert.equal(result.chin!.length, 1);
  assert.equal(result.chin![0]!.at, 100);
});
