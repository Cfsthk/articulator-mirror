import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getFaceGeometry, type FaceGeometry, type Point } from './geometry';
import { StableMouthView, type CropBounds } from './mouth-view';

const WIDTH = 800;
const HEIGHT = 600;

function face(span = 160, origin = { x: 0.5, y: 0.2 }, angle = 0): FaceGeometry {
  const points: Point[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.6 }));
  const dx = Math.cos(angle) * span / WIDTH;
  const dy = Math.sin(angle) * span / HEIGHT;
  points[33] = { x: origin.x - dx / 2, y: origin.y - dy / 2 };
  points[263] = { x: origin.x + dx / 2, y: origin.y + dy / 2 };
  return getFaceGeometry(points, WIDTH, HEIGHT)!;
}

function close(actual: number, expected: number, epsilon = 1e-10): void {
  assert.ok(Math.abs(actual - expected) < epsilon, `${actual} differs from ${expected}`);
}

function centre(bounds: CropBounds): Point {
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

function validBounds(bounds: CropBounds, width = WIDTH, height = HEIGHT): void {
  assert.ok(Object.values(bounds).every(Number.isFinite));
  assert.ok(bounds.x >= -1e-12 && bounds.y >= -1e-12);
  assert.ok(bounds.width > 0 && bounds.height > 0);
  assert.ok(bounds.x + bounds.width <= 1 + 1e-12);
  assert.ok(bounds.y + bounds.height <= 1 + 1e-12);
  close(bounds.width * width / (bounds.height * height), 2.1 / 1.75);
}

test('first crop uses eye span and down vector for the requested fixed field of view', () => {
  const view = new StableMouthView();
  const crop = view.update(face(), WIDTH, HEIGHT, 0)!;
  close(crop.width * WIDTH, 2.1 * 160);
  close(crop.height * HEIGHT, 1.75 * 160);
  close(centre(crop).x * WIDTH, 0.5 * WIDTH);
  close(centre(crop).y * HEIGHT, 0.2 * HEIGHT + 1.08 * 160);
  validBounds(crop);
});

test('violent lip and jaw movements cannot change an unchanged eye-reference crop', () => {
  const view = new StableMouthView();
  const initialFace = face();
  const initial = view.update(initialFace, WIDTH, HEIGHT, 0)!;
  for (let index = 1; index <= 60; index++) {
    const changed: FaceGeometry = {
      ...initialFace,
      corners: [{ x: 0.02, y: 0.03 }, { x: 0.98, y: 0.97 }],
      lipCenters: [{ x: 0.1, y: index / 60 }, { x: 0.9, y: 1 - index / 60 }],
      outerLip: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
      innerLip: [{ x: 0.3, y: 0.2 }, { x: 0.7, y: 0.99 }],
      chin: { x: index / 60, y: 0.99 },
      mouthWidth: index,
      mouthOpening: index * 2,
      mouthBounds: { x: 0.1, y: 0.1, width: index / 60, height: 0.9 },
    };
    assert.deepEqual(view.update(changed, WIDTH, HEIGHT, index * 66), initial);
  }
});

test('eye translation noise and small scale noise stay within the dead zone', () => {
  const translation = new StableMouthView();
  const scale = new StableMouthView();
  const initialTranslation = translation.update(face(), WIDTH, HEIGHT, 0);
  const initialScale = scale.update(face(), WIDTH, HEIGHT, 0);
  for (let index = 1; index <= 100; index++) {
    const dx = Math.sin(index) * 160 * 0.01 / WIDTH;
    const dy = Math.cos(index) * 160 * 0.01 / HEIGHT;
    assert.deepEqual(translation.update(face(160, { x: 0.5 + dx, y: 0.2 + dy }), WIDTH, HEIGHT, index * 33), initialTranslation);
    // Scale noise also shifts the centre by only 1.08% of an eye span.
    assert.deepEqual(scale.update(face(160 * (1 + Math.sin(index) * 0.01)), WIDTH, HEIGHT, index * 33), initialScale);
  }
});

test('genuine head translation follows gradually with a bounded per-frame step', () => {
  const view = new StableMouthView();
  const initial = view.update(face(), WIDTH, HEIGHT, 0)!;
  const moved = face(160, { x: 0.58, y: 0.2 });
  const first = view.update(moved, WIDTH, HEIGHT, 66)!;
  assert.ok(centre(first).x > centre(initial).x);
  assert.ok(centre(first).x < 0.58);
  assert.ok((centre(first).x - centre(initial).x) * WIDTH <= 160 * 0.8 * 0.066 + 1e-10);
  close(first.width, initial.width);
  let last = first;
  for (let now = 132; now <= 4000; now += 66) last = view.update(moved, WIDTH, HEIGHT, now)!;
  assert.ok(Math.abs(centre(last).x - 0.58) * WIDTH <= 160 * 0.02 + 0.1);
});

test('head scale changes zoom slowly and converge without changing aspect ratio', () => {
  const view = new StableMouthView();
  const initial = view.update(face(), WIDTH, HEIGHT, 0)!;
  const targetWidth = 2.1 * 200 / WIDTH;
  const first = view.update(face(200), WIDTH, HEIGHT, 66)!;
  assert.ok(first.width > initial.width && first.width < targetWidth);
  assert.ok(first.width / initial.width <= 1 + 0.25 * 0.066 + 1e-10);
  let last = first;
  for (let now = 132; now <= 8000; now += 66) {
    last = view.update(face(200), WIDTH, HEIGHT, now)!;
    validBounds(last);
  }
  assert.ok(Math.abs(last.width - targetWidth) / targetWidth < 0.021);
});

test('edge clamping translates the crop and oversize framing shrinks uniformly', () => {
  for (const origin of [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: -0.3, y: 1.3 }]) {
    const view = new StableMouthView();
    const crop = view.update(face(160, origin), WIDTH, HEIGHT, 0)!;
    validBounds(crop);
    close(crop.width * WIDTH, 160 * 2.1);
  }
  const large = new StableMouthView().update(face(1000), WIDTH, HEIGHT, 0)!;
  validBounds(large);
  close(large.height, 1);
  const portrait = new StableMouthView().update(face(1000), 390, 844, 0)!;
  validBounds(portrait, 390, 844);
  close(portrait.width, 1);
});

test('rotation uses the reference down vector without articulator-dependent recentering', () => {
  const angle = 0.2;
  const crop = new StableMouthView().update(face(160, { x: 0.5, y: 0.2 }, angle), WIDTH, HEIGHT, 0)!;
  close(centre(crop).x * WIDTH, WIDTH * 0.5 - Math.sin(angle) * 160 * 1.08);
  close(centre(crop).y * HEIGHT, HEIGHT * 0.2 + Math.cos(angle) * 160 * 1.08);
  validBounds(crop);
});

test('duplicate or backwards time preserves the crop; long gaps cannot snap it', () => {
  const view = new StableMouthView();
  const initial = view.update(face(), WIDTH, HEIGHT, 100)!;
  const moved = face(160, { x: 0.65, y: 0.2 });
  assert.deepEqual(view.update(moved, WIDTH, HEIGHT, 100), initial);
  assert.deepEqual(view.update(moved, WIDTH, HEIGHT, 50), initial);
  const afterGap = view.update(moved, WIDTH, HEIGHT, 10100)!;
  assert.ok(centre(afterGap).x > centre(initial).x);
  assert.ok((centre(afterGap).x - centre(initial).x) * WIDTH <= 160 * 0.8 * 0.1 + 1e-10);
  assert.ok(centre(afterGap).x < 0.65);
});

test('get returns stable detached snapshots and reset waits for a new frame', () => {
  const view = new StableMouthView();
  assert.equal(view.get(), null);
  const initial = view.update(face(), WIDTH, HEIGHT, 0)!;
  const copy = view.get()!;
  copy.x = 999;
  assert.deepEqual(view.get(), initial);
  view.reset();
  assert.equal(view.get(), null);
  const newFrame = view.update(face(200), WIDTH, HEIGHT, 10)!;
  close(newFrame.width * WIDTH, 2.1 * 200);
});

test('invalid dimensions, time or degenerate references return null and clear stale framing', () => {
  const view = new StableMouthView();
  for (const invalid of [0, -1, NaN, Infinity]) {
    view.update(face(), WIDTH, HEIGHT, 0);
    assert.equal(view.update(face(), invalid, HEIGHT, 10), null);
    assert.equal(view.get(), null);
  }
  view.update(face(), WIDTH, HEIGHT, 0);
  assert.equal(view.update(face(), WIDTH, HEIGHT, NaN), null);
  const bad = face();
  bad.reference.down = { x: 0, y: 0 };
  assert.equal(view.update(bad, WIDTH, HEIGHT, 10), null);
  const nonfinite = face();
  nonfinite.reference.origin.x = Infinity;
  assert.equal(view.update(nonfinite, WIDTH, HEIGHT, 10), null);
});

test('a video resolution change establishes a valid new pixel coordinate frame', () => {
  const view = new StableMouthView();
  view.update(face(), WIDTH, HEIGHT, 0);
  const changed = view.update(face(), WIDTH / 2, HEIGHT / 2, 66)!;
  const fresh = new StableMouthView().update(face(), WIDTH / 2, HEIGHT / 2, 66)!;
  assert.deepEqual(changed, fresh);
  validBounds(changed, WIDTH / 2, HEIGHT / 2);
});
