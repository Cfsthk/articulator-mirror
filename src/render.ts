import type { FaceGeometry, Point } from './geometry.ts';
import { getFaceMidline } from './measurements.ts';
import type { TongueTipObservation } from './tracking-types';
import type { TrailKind, TrailPoint } from './trails.ts';

export type LayerName = 'corners' | 'centres' | 'lips' | 'jaw' | 'tongue';
export type Bounds = { x: number; y: number; width: number; height: number };
const COLOURS: Record<LayerName, string> = {
  corners: '#69e0c2', centres: '#ff9f8a', lips: '#89c7ff',
  jaw: '#c0a2ff', tongue: '#f498cc',
};

function sizeCanvas(canvas: HTMLCanvasElement): { context: CanvasRenderingContext2D; width: number; height: number } | null {
  const parent = canvas.parentElement;
  const bounds = parent?.getBoundingClientRect() ?? canvas.getBoundingClientRect();
  const width = Math.max(1, bounds.width || canvas.clientWidth || 640);
  const height = Math.max(1, bounds.height || canvas.clientHeight || 480);
  const ratio = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  const bitmapWidth = Math.round(width * ratio);
  const bitmapHeight = Math.round(height * ratio);
  if (canvas.width !== bitmapWidth) canvas.width = bitmapWidth;
  if (canvas.height !== bitmapHeight) canvas.height = bitmapHeight;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.fillStyle = '#102a32';
  context.fillRect(0, 0, width, height);
  return { context, width, height };
}

export function clearView(canvas: HTMLCanvasElement): void {
  sizeCanvas(canvas);
}

function validCrop(crop: Bounds | undefined): Bounds {
  if (!crop || ![crop.x, crop.y, crop.width, crop.height].every(Number.isFinite)
      || crop.width <= 0 || crop.height <= 0) return { x: 0, y: 0, width: 1, height: 1 };
  const x = Math.max(0, Math.min(0.999, crop.x));
  const y = Math.max(0, Math.min(0.999, crop.y));
  return { x, y, width: Math.max(0.001, Math.min(1 - x, crop.width)), height: Math.max(0.001, Math.min(1 - y, crop.height)) };
}

function roundedBox(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius = 5): void {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
}

type Label = { point: Point; text: string; colour: string; dx: number; dy: number; align: 'left' | 'right' | 'center' };

export function renderView(
  canvas: HTMLCanvasElement,
  source: HTMLCanvasElement,
  geometry: FaceGeometry | null,
  tongue: TongueTipObservation | null,
  options: {
    mirrored: boolean;
    labels: boolean;
    midline?: boolean;
    layers: Record<LayerName, boolean>;
    crop?: Bounds;
    paths?: Partial<Record<TrailKind, TrailPoint[]>>;
    now?: number;
  },
): void {
  const surface = sizeCanvas(canvas);
  if (!surface || !source.width || !source.height) return;
  const { context, width, height } = surface;
  const crop = validCrop(options.crop);
  const sourceWidth = crop.width * source.width;
  const sourceHeight = crop.height * source.height;
  const scale = Math.min(width / sourceWidth, height / sourceHeight);
  const destination: Bounds = {
    x: (width - sourceWidth * scale) / 2,
    y: (height - sourceHeight * scale) / 2,
    width: sourceWidth * scale,
    height: sourceHeight * scale,
  };
  const transform = {
    map(point: Point) {
      const horizontal = (point.x - crop.x) / crop.width;
      return {
        x: destination.x + (options.mirrored ? 1 - horizontal : horizontal) * destination.width,
        y: destination.y + ((point.y - crop.y) / crop.height) * destination.height,
      };
    },

  };

  context.save();
  context.beginPath();
  context.rect(destination.x, destination.y, destination.width, destination.height);
  context.clip();
  context.save();
  if (options.mirrored) {
    context.translate(destination.x + destination.width, destination.y);
    context.scale(-1, 1);
  } else context.translate(destination.x, destination.y);
  context.drawImage(source, crop.x * source.width, crop.y * source.height, sourceWidth, sourceHeight,
    0, 0, destination.width, destination.height);
  context.restore();

  const inside = (point: Point): boolean => point.x >= crop.x && point.x <= crop.x + crop.width
    && point.y >= crop.y && point.y <= crop.y + crop.height;
  const line = (points: Point[], colour: string, closed: boolean, thickness = 1.7, dashed = false): void => {
    if (points.length < 2) return;
    context.save();
    context.lineWidth = thickness;
    context.strokeStyle = colour;
    context.lineJoin = 'round';
    context.lineCap = 'round';
    context.setLineDash(dashed ? [3, 5] : []);
    context.beginPath();
    points.forEach((point, index) => {
      const screen = transform.map(point);
      if (index === 0) context.moveTo(screen.x, screen.y);
      else context.lineTo(screen.x, screen.y);
    });
    if (closed) context.closePath();
    context.stroke();
    context.restore();
  };
  const dot = (point: Point, colour: string, radius: number, halo = false): void => {
    if (!inside(point)) return;
    const screen = transform.map(point);
    context.save();
    if (halo) {
      context.beginPath();
      context.arc(screen.x, screen.y, radius + 4, 0, Math.PI * 2);
      context.fillStyle = `${colour}28`;
      context.fill();
    }
    context.beginPath();
    context.arc(screen.x, screen.y, radius, 0, Math.PI * 2);
    context.fillStyle = colour;
    context.fill();
    context.lineWidth = radius > 3 ? 1.5 : 0.65;
    context.strokeStyle = '#102a32';
    context.stroke();
    context.restore();
  };
  if (options.midline) {
    const midline = getFaceMidline(geometry);
    if (midline) line(midline, '#d6eee780', false, 1.1, true);
  }
  // History is already reprojected into the current face reference by MovementTrails.
  const pathLayers: Record<TrailKind, LayerName> = {
    leftCorner: 'corners', rightCorner: 'corners', upperLip: 'centres',
    lowerLip: 'centres', chin: 'jaw', tongueTip: 'tongue',
  };
  if (geometry && options.paths) {
    for (const [name, points] of Object.entries(options.paths)) {
      const layer = pathLayers[name as TrailKind];
      if (!options.layers[layer] || !points) continue;
      context.save();
      context.strokeStyle = COLOURS[layer];
      context.lineWidth = 2.2;
      context.lineCap = 'round';
      for (let index = 1; index < points.length; index++) {
        const a = points[index - 1];
        const b = points[index];
        if (a.segment !== b.segment) continue;
        const age = Math.max(0, (options.now ?? b.at) - b.at);
        context.globalAlpha = Math.max(0, 1 - age / 4000) * .34;
        const from = transform.map(a.point);
        const to = transform.map(b.point);
        context.beginPath(); context.moveTo(from.x, from.y); context.lineTo(to.x, to.y); context.stroke();
      }
      context.restore();
    }
  }
  const labels: Label[] = [];
  const short = destination.width < 430;
  if (geometry) {
    if (options.layers.lips) {
      line(geometry.outerLip, COLOURS.lips, true, 2);
      line(geometry.innerLip, `${COLOURS.lips}c9`, true, 1.3);
    }
    if (options.layers.jaw) {
      dot(geometry.chin, COLOURS.jaw, 5, true);
      labels.push({ point: geometry.chin, text: 'Chin', colour: COLOURS.jaw, dx: 40, dy: 9, align: 'left' });
    }
    if (options.layers.corners) {
      for (const point of geometry.corners) {
        dot(point, COLOURS.corners, 5, true);
        const onLeft = transform.map(point).x < destination.x + destination.width / 2;
        labels.push({ point, text: short ? 'Corner' : 'Mouth corner', colour: COLOURS.corners,
          dx: onLeft ? -29 : 29, dy: -20, align: onLeft ? 'right' : 'left' });
      }
    }
    if (options.layers.centres) {
      geometry.lipCenters.forEach((point, index) => {
        dot(point, COLOURS.centres, 4.5, true);
        labels.push({ point, text: index === 0 ? 'Upper lip' : 'Lower lip',
          colour: COLOURS.centres, dx: 0, dy: index === 0 ? -50 : 49, align: 'center' });
      });
    }
    if (options.layers.tongue && tongue?.status === 'tracked' && tongue.point) {
      dot(tongue.point, COLOURS.tongue, 5, true);
      labels.push({ point: tongue.point, text: 'Tongue tip', colour: COLOURS.tongue,
        dx: -65, dy: 65, align: 'right' });
    }
  }

  if (options.labels) {
    const used: Bounds[] = [];
    const fontSize = short ? 10 : 11;
    const labelHeight = 23;
    context.font = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    context.textBaseline = 'middle';
    const overlap = (a: Bounds, b: Bounds): number => Math.max(0, Math.min(a.x + a.width + 4, b.x + b.width) - Math.max(a.x - 4, b.x))
      * Math.max(0, Math.min(a.y + a.height + 4, b.y + b.height) - Math.max(a.y - 4, b.y));
    for (const label of labels) {
      if (!inside(label.point)) continue;
      const anchor = transform.map(label.point);
      const labelWidth = context.measureText(label.text).width + 16;
      const initialX = anchor.x + label.dx - (label.align === 'right' ? labelWidth : label.align === 'center' ? labelWidth / 2 : 0);
      const initialY = anchor.y + label.dy - labelHeight / 2;
      const choices: Bounds[] = [];
      for (const dy of [0, -28, 28, -56, 56, -84, 84]) {
        for (const dx of [0, -40, 40]) {
          choices.push({
            x: Math.max(destination.x + 6, Math.min(destination.x + destination.width - labelWidth - 6, initialX + dx)),
            y: Math.max(destination.y + 6, Math.min(destination.y + destination.height - labelHeight - 6, initialY + dy)),
            width: labelWidth, height: labelHeight,
          });
        }
      }
      const score = (box: Bounds): number => used.reduce((sum, item) => sum + overlap(box, item) * 100, 0)
        + Math.hypot(box.x - initialX, box.y - initialY);
      choices.sort((a, b) => score(a) - score(b));
      const box = choices[0];
      used.push(box);
      const endX = Math.max(box.x, Math.min(box.x + box.width, anchor.x));
      const endY = Math.max(box.y, Math.min(box.y + box.height, anchor.y));
      context.beginPath();
      context.moveTo(anchor.x, anchor.y);
      context.lineTo(endX, endY);
      context.strokeStyle = `${label.colour}b0`;
      context.lineWidth = 0.8;
      context.stroke();
      roundedBox(context, box.x, box.y, box.width, box.height);
      context.fillStyle = '#102a32e8';
      context.fill();
      context.strokeStyle = `${label.colour}66`;
      context.lineWidth = 0.7;
      context.stroke();
      context.fillStyle = label.colour;
      context.fillText(label.text, box.x + 8, box.y + box.height / 2 + 0.5);
    }
  }


  context.restore();
}
