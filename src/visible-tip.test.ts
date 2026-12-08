import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FaceGeometry, Point } from './geometry';
import type { PixelImage } from './tracking-types';
import { detectVisibleTongueTip } from './visible-tip';

type RGB = [number, number, number];
const SKIN: RGB = [190, 145, 110];
const TONGUE: RGB = [175, 80, 94];
const LIP: RGB = [165, 57, 71];
const DARK: RGB = [25, 14, 14];
const WIDTH = 480;
const HEIGHT = 400;

function fixture(angle = 0, span = 160) {
  const reference = {
    origin: { x: .5, y: .12 },
    right: { x: Math.cos(angle) * span / WIDTH, y: Math.sin(angle) * span / HEIGHT },
    down: { x: -Math.sin(angle) * span / WIDTH, y: Math.cos(angle) * span / HEIGHT },
  };
  const toImage = (x: number, y: number): Point => ({
    x: reference.origin.x + x * reference.right.x + y * reference.down.x,
    y: reference.origin.y + x * reference.right.y + y * reference.down.y,
  });
  const ellipse = (rx: number, ry: number, cy: number) => Array.from({ length: 40 }, (_, i) => {
    const theta = i * Math.PI * 2 / 40;
    return toImage(rx * Math.cos(theta), cy + ry * Math.sin(theta));
  });
  const face: FaceGeometry = {
    reference, outerLip: ellipse(.35, .2, .7), innerLip: ellipse(.30, .12, .7),
    lipCenters: [toImage(0, .58), toImage(0, .82)], corners: [toImage(-.35, .7), toImage(.35, .7)],
    chin: toImage(0, 1.2), jawline: [], mouthWidth: .7, mouthOpening: .24,
    faceScale: span, rollDegrees: angle * 180 / Math.PI,
    mouthBounds: { x: .3, y: .3, width: .4, height: .3 }, quality: 'good', reason: 'Synthetic image fixture',
  };
  const toLocal = (x: number, y: number): Point => {
    const px = (x - reference.origin.x) * WIDTH;
    const py = (y - reference.origin.y) * HEIGHT;
    return { x: (px * Math.cos(angle) + py * Math.sin(angle)) / span,
      y: (-px * Math.sin(angle) + py * Math.cos(angle)) / span };
  };
  return { face, toImage, toLocal };
}

function mouth(x: number, y: number): RGB {
  if ((x / .30) ** 2 + ((y - .7) / .12) ** 2 <= 1) return DARK;
  if ((x / .35) ** 2 + ((y - .7) / .2) ** 2 <= 1) return LIP;
  return SKIN;
}

function lobe(x: number, y: number, centre = .04, halfWidth = .19): boolean {
  return y >= .71 && ((x - centre) / halfWidth) ** 2 + ((y - 1.04) / .46) ** 2 <= 1;
}

function picture(geometry: ReturnType<typeof fixture>, draw: (x: number, y: number) => RGB): PixelImage {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    const point = geometry.toLocal((x + .5) / WIDTH, (y + .5) / HEIGHT);
    const rgb = draw(point.x, point.y);
    const index = (y * WIDTH + x) * 4;
    data[index] = rgb[0]; data[index + 1] = rgb[1]; data[index + 2] = rgb[2]; data[index + 3] = 255;
  }
  return { width: WIDTH, height: HEIGHT, data };
}

test('visible connected rounded lobe produces its distal contour, not the region centroid', () => {
  const geometry = fixture();
  const input = picture(geometry, (x, y) => lobe(x, y) ? TONGUE : mouth(x, y));
  const tip = detectVisibleTongueTip(input, geometry.face);
  assert.ok(tip);
  const local = geometry.toLocal(tip.x, tip.y);
  assert.ok(Math.abs(local.x - .04) < .04, `tip x=${local.x}`);
  assert.ok(local.y > 1.46 && local.y < 1.53, `tip y=${local.y}; expected the free lower edge, not centroid near 1.1`);
});

test('mouth-relative sampling follows roll and scale without mirroring the candidate', () => {
  for (const [angle, span] of [[-.22, 140], [.2, 190]]) {
    const geometry = fixture(angle, span);
    const input = picture(geometry, (x, y) => lobe(x, y, -.06) ? TONGUE : mouth(x, y));
    const tip = detectVisibleTongueTip(input, geometry.face);
    assert.ok(tip);
    const local = geometry.toLocal(tip.x, tip.y);
    assert.ok(local.x < 0 && Math.abs(local.x + .06) < .05);
    assert.ok(local.y > 1.45 && local.y < 1.54);
  }
});

test('lip ring, upper gums, teeth and ordinary skin cannot create a free tongue contour', () => {
  const geometry = fixture();
  const scenes = [mouth,
    (x: number, y: number): RGB => Math.abs(x) < .23 && y > .58 && y < .68 ? TONGUE : mouth(x, y),
    (x: number, y: number): RGB => Math.abs(x) < .24 && y > .6 && y < .79 ? [235, 230, 215] : mouth(x, y),
    (): RGB => SKIN,
  ];
  for (const scene of scenes) assert.equal(detectVisibleTongueTip(picture(geometry, scene), geometry.face), null);
});

test('disconnected red object and lip-only ring are rejected even with a plausible rounded outline', () => {
  const geometry = fixture();
  const input = picture(geometry, (x, y) => y > .99 && lobe(x, y) ? TONGUE : mouth(x, y));
  assert.equal(detectVisibleTongueTip(input, geometry.face), null);
});

test('no free edge, untapered strip and competing distal lobes are rejected', () => {
  const geometry = fixture();
  const scenes = [
    (): RGB => TONGUE,
    (x: number, y: number): RGB => Math.abs(x) < .16 && y > .7 && y < 1.5 ? TONGUE : mouth(x, y),
    (x: number, y: number): RGB => lobe(x, y, -.16, .08) || lobe(x, y, .16, .08) ? TONGUE : mouth(x, y),
  ];
  for (const scene of scenes) assert.equal(detectVisibleTongueTip(picture(geometry, scene), geometry.face), null);
});

test('closed mouth, poor pose, invalid pixels and degenerate reference return null', () => {
  const geometry = fixture();
  const input = picture(geometry, (x, y) => lobe(x, y) ? TONGUE : mouth(x, y));
  assert.equal(detectVisibleTongueTip(input, { ...geometry.face, lipCenters: [geometry.toImage(0, .7), geometry.toImage(0, .71)] }), null);
  assert.equal(detectVisibleTongueTip(input, { ...geometry.face, quality: 'adjust' }), null);
  assert.equal(detectVisibleTongueTip(input, { ...geometry.face, reference: { ...geometry.face.reference, down: { x: 0, y: 0 } } }), null);
  assert.equal(detectVisibleTongueTip({ ...input, data: input.data.subarray(4) }, geometry.face), null);
  input.data.fill(0);
  assert.equal(detectVisibleTongueTip(input, geometry.face), null);
});
