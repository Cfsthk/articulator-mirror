import assert from 'node:assert/strict';
import test from 'node:test';
import type { FaceGeometry, Point } from './geometry.ts';
import type { PixelImage } from './tracking-types.ts';
import { detectInMouthTongueTip } from './in-mouth-tip.ts';

type RGB = [number, number, number];
const TONGUE: RGB = [195, 98, 122];
const LIP: RGB = [170, 65, 85];
const SKIN: RGB = [190, 145, 110];
const DARK: RGB = [30, 18, 23];
const TEETH: RGB = [235, 221, 211];
type Lobe = { x: number; y: number; rx: number; ry: number };
const CENTRED: Lobe = { x: 0, y: .75, rx: .11, ry: .12 };

function fixture(width = 400, height = 320, span = 180, angle = 0, origin = { x: .5, y: .12 }) {
  const right = { x: Math.cos(angle) * span / width, y: Math.sin(angle) * span / height };
  const down = { x: -Math.sin(angle) * span / width, y: Math.cos(angle) * span / height };
  const toImage = (p: Point): Point => ({ x: origin.x + p.x * right.x + p.y * down.x, y: origin.y + p.x * right.y + p.y * down.y });
  const toLocal = (x: number, y: number): Point => ({ x: ((x - origin.x) * width * Math.cos(angle) + (y - origin.y) * height * Math.sin(angle)) / span,
    y: (-(x - origin.x) * width * Math.sin(angle) + (y - origin.y) * height * Math.cos(angle)) / span });
  const oval = (rx: number, ry: number) => Array.from({ length: 40 }, (_, i) => toImage({ x: rx * Math.cos(i * Math.PI / 20), y: .65 + ry * Math.sin(i * Math.PI / 20) }));
  const face: FaceGeometry = { reference: { origin, right, down }, innerLip: oval(.35, .14), outerLip: oval(.4, .19),
    lipCenters: [toImage({ x: 0, y: .51 }), toImage({ x: 0, y: .79 })],
    corners: [toImage({ x: -.4, y: .65 }), toImage({ x: .4, y: .65 })], chin: toImage({ x: 0, y: 1.3 }), jawline: [],
    faceScale: span, mouthWidth: .8, mouthOpening: .28, rollDegrees: angle * 180 / Math.PI,
    mouthBounds: { x: .3, y: .4, width: .4, height: .2 }, quality: 'good', reason: 'Synthetic automatic contour test' };
  return { width, height, span, face, toImage, toLocal };
}
type Fixture = ReturnType<typeof fixture>;
type Mode = 'normal' | 'no-teeth' | 'upper-gum' | 'lower-gum' | 'uniform-pink' | 'flat-strip' | 'joined';
function picture(f: Fixture, lobes: Lobe[] = [CENTRED], mode: Mode = 'normal'): PixelImage {
  const data = new Uint8ClampedArray(f.width * f.height * 4);
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) {
    const p = f.toLocal((x + .5) / f.width, (y + .5) / f.height);
    const oral = (p.x / .35) ** 2 + ((p.y - .65) / .14) ** 2 <= 1;
    const lip = (p.x / .4) ** 2 + ((p.y - .65) / .19) ** 2 <= 1;
    let rgb = oral ? DARK : lip ? LIP : SKIN;
    if (oral) {
      if (p.y < .56 && mode !== 'no-teeth') rgb = TEETH;
      if ((mode === 'upper-gum' && p.y > .56 && p.y < .61) || (mode === 'lower-gum' && p.y > .72)) rgb = TONGUE;
      if (mode === 'uniform-pink') rgb = TONGUE;
      if (mode === 'flat-strip' && Math.abs(p.x) < .12 && p.y > .63) rgb = TONGUE;
      if (mode === 'joined' && Math.abs(p.x) < .17 && p.y > .745) rgb = TONGUE;
      for (const lobe of lobes) {
        const radius = Math.hypot((p.x - lobe.x) / lobe.rx, (p.y - lobe.y) / lobe.ry);
        const alpha = Math.max(0, Math.min(1, (1 - radius) * 35 + .5));
        if (alpha > 0) rgb = rgb.map((v, i) => v * (1 - alpha) + TONGUE[i] * alpha) as RGB;
      }
    }
    data.set([...rgb, 255], (y * f.width + x) * 4);
  }
  return { width: f.width, height: f.height, data };
}
function near(actual: Point | null, expected: Point, f: Fixture, tolerance = 2): void {
  assert.ok(actual, 'expected a supported visible free contour');
  const error = Math.hypot((actual.x - expected.x) * f.width, (actual.y - expected.y) * f.height);
  assert.ok(error < tolerance, `error=${error.toFixed(3)}px actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`);
}

test('automatically finds a centred pink lobe between lips and teeth at its free edge, not centroid', () => {
  const f = fixture(), point = detectInMouthTongueTip(picture(f), f.face);
  near(point, f.toImage({ x: CENTRED.x, y: CENTRED.y - CENTRED.ry }), f);
  assert.ok(point && point.y < f.toImage({ x: 0, y: .72 }).y - .025);
});

test('a small lateral inside-mouth lobe is detected without a learned reference or protrusion', () => {
  const f = fixture(), lobe = { x: .12, y: .75, rx: .07, ry: .10 };
  near(detectInMouthTongueTip(picture(f, [lobe]), f.face), f.toImage({ x: lobe.x, y: lobe.y - lobe.ry }), f);
  assert.ok(lobe.y - lobe.ry < .79, 'fixture is inside the inner lip aperture');
});

test('hidden tip returns null and reappearance at another position needs no state or action', () => {
  const f = fixture();
  assert.ok(detectInMouthTongueTip(picture(f), f.face));
  assert.equal(detectInMouthTongueTip(picture(f, []), f.face), null);
  const lobe = { x: -.12, y: .75, rx: .07, ry: .1 };
  near(detectInMouthTongueTip(picture(f, [lobe]), f.face), f.toImage({ x: lobe.x, y: .65 }), f);
});

test('lip ring, teeth, upper/lower gum stripes, uniform pink and an untapered strip are rejected', () => {
  const f = fixture();
  for (const mode of ['normal', 'no-teeth', 'upper-gum', 'lower-gum', 'uniform-pink', 'flat-strip'] as const) {
    assert.equal(detectInMouthTongueTip(picture(f, [], mode), f.face), null, mode);
  }
});

test('two separate lobes or two lobes sharing a lower bridge are ambiguous', () => {
  const f = fixture();
  const lobes = [{ x: -.13, y: .75, rx: .07, ry: .1 }, { x: .13, y: .75, rx: .07, ry: .1 }];
  assert.equal(detectInMouthTongueTip(picture(f, lobes), f.face), null);
  assert.equal(detectInMouthTongueTip(picture(f, lobes, 'joined'), f.face), null);
});

test('an upper gum-like island does not have the required lower tongue base', () => {
  const f = fixture();
  assert.equal(detectInMouthTongueTip(picture(f, [{ x: .05, y: .57, rx: .07, ry: .035 }]), f.face), null);
});

test('face-relative contour follows scale, image resolution, translation and roll', () => {
  for (const f of [fixture(800, 640, 360), fixture(640, 480, 200, .2, { x: .46, y: .17 })]) {
    const lobe = { ...CENTRED, x: -.08 };
    near(detectInMouthTongueTip(picture(f, [lobe]), f.face), f.toImage({ x: lobe.x, y: lobe.y - lobe.ry }), f, 2.5);
  }
});

test('closed mouth, poor framing, missing pixels and transparent pixels fail closed', () => {
  const f = fixture(), input = picture(f);
  assert.equal(detectInMouthTongueTip(input, { ...f.face, quality: 'adjust' }), null);
  assert.equal(detectInMouthTongueTip(input, { ...f.face, lipCenters: [f.toImage({ x: 0, y: .65 }), f.toImage({ x: 0, y: .655 })] }), null);
  assert.equal(detectInMouthTongueTip({ ...input, data: input.data.subarray(4) }, f.face), null);
  const transparent = { ...input, data: new Uint8ClampedArray(input.data.length) };
  assert.equal(detectInMouthTongueTip(transparent, f.face), null);
});
