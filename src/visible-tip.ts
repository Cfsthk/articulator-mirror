import type { FaceGeometry, Point } from './geometry';
import type { PixelImage } from './tracking-types';

const COLUMNS = 128;
const ROWS = 160;
type RGB = [number, number, number];
type Bounds = { left: number; right: number; top: number; bottom: number };

function finite(point: Point): boolean {
  return Boolean(point) && Number.isFinite(point.x) && Number.isFinite(point.y);
}

function inside(point: Point, polygon: Point[]): boolean {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if ((a.y > point.y) !== (b.y > point.y)
        && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) result = !result;
  }
  return result;
}

function bounds(points: Point[]): Bounds {
  return {
    left: Math.min(...points.map(point => point.x)), right: Math.max(...points.map(point => point.x)),
    top: Math.min(...points.map(point => point.y)), bottom: Math.max(...points.map(point => point.y)),
  };
}

// Broad pink/red chroma gate; yellow/orange skin and white teeth are excluded.
// Colour alone never produces a candidate: connected shape and free-edge tests follow.
function pink([r, g, b]: RGB): boolean {
  return r > 45 && r - g > Math.max(11, r * 0.075) && r - b > 4
    && b - g > -Math.max(3, (r - g) * 0.08) && b > r * 0.18 && g > r * 0.1;
}

/**
 * Experimental visible-contour estimate for a downward/protruding tongue.
 * This is not an anatomical model or hidden-tongue inference. It deliberately
 * returns null for a closed mouth, an enclosed colour patch, an unsupported
 * edge, or competing lobes. Coordinates are raw/unmirrored image coordinates.
 */
export function detectVisibleTongueTip(image: PixelImage, face: FaceGeometry): Point | null {
  if (!image || !Number.isInteger(image.width) || !Number.isInteger(image.height)
      || image.width < 2 || image.height < 2 || image.data.length !== image.width * image.height * 4
      || !face || face.quality !== 'good' || !face.reference
      || face.innerLip.length < 4 || face.outerLip.length < 4
      || ![...face.innerLip, ...face.outerLip, ...face.lipCenters].every(finite)) return null;
  const { origin, right, down } = face.reference;
  if (![origin, right, down].every(finite)) return null;
  const determinant = right.x * down.y - right.y * down.x;
  const scale = Math.hypot(right.x * image.width, right.y * image.height);
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-8 || scale < 24) return null;
  const toLocal = (point: Point): Point => {
    const x = point.x - origin.x;
    const y = point.y - origin.y;
    return { x: (x * down.y - y * down.x) / determinant, y: (right.x * y - right.y * x) / determinant };
  };
  const toImage = (point: Point): Point => ({
    x: origin.x + point.x * right.x + point.y * down.x,
    y: origin.y + point.x * right.y + point.y * down.y,
  });
  const inner = face.innerLip.map(toLocal);
  const outer = bounds(face.outerLip.map(toLocal));
  const innerBounds = bounds(inner);
  const upper = toLocal(face.lipCenters[0]);
  const lower = toLocal(face.lipCenters[1]);
  const width = outer.right - outer.left;
  const opening = lower.y - upper.y;
  if (width < 0.05 || width > 2 || opening < width * 0.07 || opening * scale < 3) return null;
  const centreX = (outer.left + outer.right) / 2;
  const roi: Bounds = {
    left: centreX - width * 0.58, right: centreX + width * 0.58,
    top: upper.y + opening * 0.2, bottom: outer.bottom + width * 1.25,
  };
  const dx = (roi.right - roi.left) / COLUMNS;
  const dy = (roi.bottom - roi.top) / ROWS;
  const localAt = (column: number, row: number): Point => ({
    x: roi.left + (column + 0.5) * dx, y: roi.top + (row + 0.5) * dy,
  });
  const sample = (local: Point): RGB | null => {
    const point = toImage(local);
    const x = point.x * image.width - 0.5;
    const y = point.y * image.height - 0.5;
    const left = Math.floor(x);
    const top = Math.floor(y);
    if (left < 0 || top < 0 || left + 1 >= image.width || top + 1 >= image.height) return null;
    const fx = x - left;
    const fy = y - top;
    const indices = [(top * image.width + left) * 4, (top * image.width + left + 1) * 4,
      ((top + 1) * image.width + left) * 4, ((top + 1) * image.width + left + 1) * 4];
    const weights = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
    const rgb: RGB = [0, 0, 0];
    for (let corner = 0; corner < 4; corner++) {
      if (image.data[indices[corner]! + 3]! < 240) return null;
      for (let channel = 0; channel < 3; channel++) rgb[channel]! += image.data[indices[corner]! + channel]! * weights[corner]!;
    }
    return rgb;
  };
  const raw = new Uint8Array(COLUMNS * ROWS);
  const seeds = new Uint8Array(raw.length);
  for (let row = 0; row < ROWS; row++) for (let column = 0; column < COLUMNS; column++) {
    const point = localAt(column, row);
    // Preserve the central exit below the mouth, but exclude lateral lip/skin bands.
    if (Math.abs(point.x - centreX) > width * 0.48) continue;
    const rgb = sample(point);
    if (!rgb || !pink(rgb)) continue;
    const index = row * COLUMNS + column;
    raw[index] = 1;
    if (Math.abs(point.x - centreX) < width * 0.31 && point.y > upper.y + opening * 0.35
        && point.y < lower.y - opening * 0.08 && inside(point, inner)) seeds[index] = 1;
  }
  // Remove isolated colour pixels and bridge only single-cell texture gaps.
  const mask = new Uint8Array(raw.length);
  for (let row = 1; row < ROWS - 1; row++) for (let column = 1; column < COLUMNS - 1; column++) {
    const index = row * COLUMNS + column;
    let neighbours = 0;
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) neighbours += raw[index + y * COLUMNS + x]!;
    if (neighbours >= (raw[index] ? 4 : 7)) mask[index] = 1;
  }
  const visited = new Uint8Array(mask.length);
  const queue = new Int32Array(mask.length);
  const candidates: Point[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || visited[start]) continue;
    let head = 0;
    let tail = 1;
    let seedCount = 0;
    queue[0] = start;
    visited[start] = 1;
    const component: number[] = [];
    while (head < tail) {
      const index = queue[head++]!;
      component.push(index);
      seedCount += seeds[index]!;
      for (const next of [index - COLUMNS, index + COLUMNS, index - 1, index + 1]) {
        if (next >= 0 && next < mask.length && mask[next] && !visited[next]) {
          visited[next] = 1;
          queue[tail++] = next;
        }
      }
    }
    if (seedCount < 6 || component.length * dx * dy < width * width * 0.035) continue;
    const frontier = new Int16Array(COLUMNS).fill(-1);
    const rowLeft = new Int16Array(ROWS).fill(COLUMNS);
    const rowRight = new Int16Array(ROWS).fill(-1);
    for (const index of component) {
      const row = Math.floor(index / COLUMNS);
      const column = index % COLUMNS;
      frontier[column] = Math.max(frontier[column]!, row);
      rowLeft[row] = Math.min(rowLeft[row]!, column);
      rowRight[row] = Math.max(rowRight[row]!, column);
    }
    // Supported deepest boundary: a five-column median ignores thin red spikes.
    let tipColumn = -1;
    let tipRow = -1;
    for (let column = 2; column < COLUMNS - 2; column++) {
      const supported = Array.from(frontier.slice(column - 2, column + 3)).sort((a, b) => a - b)[2]!;
      if (supported > tipRow || (supported === tipRow && Math.abs(localAt(column, 0).x - centreX)
          < Math.abs(localAt(tipColumn, 0).x - centreX))) {
        tipColumn = column;
        tipRow = supported;
      }
    }
    if (tipRow < 0 || tipRow >= ROWS - 3) continue;
    // Return a real boundary pixel supported by the neighbouring columns,
    // rather than an isolated maximum hidden by the median calculation.
    const supportedColumns = [tipColumn - 2, tipColumn - 1, tipColumn, tipColumn + 1, tipColumn + 2]
      .filter(column => Math.abs(frontier[column]! - tipRow) <= 1);
    if (!supportedColumns.length) continue;
    tipColumn = supportedColumns.sort((a, b) => Math.abs(localAt(a, 0).x - centreX) - Math.abs(localAt(b, 0).x - centreX))[0]!;
    const tip = localAt(tipColumn, frontier[tipColumn]!);
    const protrusion = tip.y - outer.bottom;
    if (protrusion < width * 0.12 || tip.y < innerBounds.bottom + width * 0.08) continue;
    const rowAt = (y: number) => Math.max(0, Math.min(ROWS - 1, Math.round((y - roi.top) / dy - 0.5)));
    const bodyRow = rowAt(outer.bottom + protrusion * 0.35);
    const distalRow = rowAt(outer.bottom + protrusion * 0.9);
    const rowWidth = (row: number) => Math.max(0, rowRight[row]! - rowLeft[row]! + 1) * dx;
    const bodyWidth = rowWidth(bodyRow);
    const distalWidth = rowWidth(distalRow);
    if (bodyWidth < width * 0.13 || bodyWidth > width * 0.95
        || distalWidth < width * 0.06 || distalWidth > bodyWidth * 0.88) continue;
    // A split distal outline is ambiguous, even if the two lobes share a lip-colour bridge.
    const splitRow = rowAt(outer.bottom + protrusion * 0.7);
    let largestGap = 0;
    let gap = 0;
    for (let column = rowLeft[splitRow]!; column <= rowRight[splitRow]!; column++) {
      if (!mask[splitRow * COLUMNS + column]) largestGap = Math.max(largestGap, ++gap);
      else gap = 0;
    }
    if (largestGap * dx > width * 0.09) continue;
    let edges = 0;
    let examined = 0;
    const radius = Math.max(2, Math.round(width * 0.07 / dx));
    for (let column = tipColumn - radius; column <= tipColumn + radius; column += 2) {
      const boundaryRow = frontier[column];
      if (boundaryRow === undefined || boundaryRow < 0) continue;
      const boundary = localAt(column, boundaryRow);
      if (tip.y - boundary.y > width * 0.12) continue;
      const foreground = sample({ x: boundary.x, y: boundary.y - width * 0.035 });
      const background = sample({ x: boundary.x, y: boundary.y + width * 0.045 });
      if (!foreground || !background) continue;
      examined++;
      if (pink(foreground) && !pink(background)
          && Math.hypot(...foreground.map((value, channel) => value - background[channel]!)) > 28) edges++;
    }
    if (examined < 5 || edges * 2 <= examined) continue;
    candidates.push(toImage(tip));
  }
  return candidates.length === 1 ? candidates[0]! : null;
}
