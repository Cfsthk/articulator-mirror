import type { FaceGeometry, Point } from './geometry.ts';
import type { PixelImage } from './tracking-types.ts';

type RGB = [number, number, number];
const COLUMNS = 128;
const ROWS = 96;
const finite = (point: Point): boolean => !!point && Number.isFinite(point.x) && Number.isFinite(point.y);

function inside(point: Point, polygon: Point[]): boolean {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) result = !result;
  }
  return result;
}
function edgeDistance(point: Point, polygon: Point[]): number {
  let distance = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length], dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    distance = Math.min(distance, Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy));
  }
  return distance;
}
function pink([r, g, b]: RGB): boolean {
  // Bright, nearly neutral teeth/highlights are not pink tissue evidence.
  const maximum = Math.max(r, g, b), minimum = Math.min(r, g, b);
  if (maximum > 160 && maximum - minimum < maximum * .24) return false;
  return r > 45 && r - g > Math.max(11, r * .075) && r - b > 4
    && b - g > -Math.max(5, (r - g) * .1) && b > r * .18 && g > r * .1;
}

/**
 * Stateless, experimental visible-contour estimate inside the mouth aperture.
 * A pink component must form one rounded upward-facing lobe with a broader
 * lower base and a contrasting free edge. Its supported upper boundary is
 * returned, never its colour centroid. Lips, broad gum bands, teeth, competing
 * lobes and unsupported shapes return null. These image rules do not identify
 * anatomical tongue tissue or infer a hidden/flat/ambiguous tongue tip.
 */
export function detectInMouthTongueTip(image: PixelImage, face: FaceGeometry): Point | null {
  if (!image || !Number.isInteger(image.width) || !Number.isInteger(image.height)
      || image.width < 2 || image.height < 2 || image.data.length !== image.width * image.height * 4
      || !face?.reference || face.quality !== 'good' || face.innerLip.length < 4 || face.outerLip.length < 4
      || face.lipCenters.length !== 2 || ![...face.innerLip, ...face.outerLip, ...face.lipCenters].every(finite)) return null;
  const { origin, right, down } = face.reference;
  if (![origin, right, down].every(finite)) return null;
  const determinant = right.x * down.y - right.y * down.x;
  const scale = Math.hypot(right.x * image.width, right.y * image.height);
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-8 || scale < 40) return null;
  const toLocal = (point: Point): Point => ({
    x: ((point.x - origin.x) * down.y - (point.y - origin.y) * down.x) / determinant,
    y: (right.x * (point.y - origin.y) - right.y * (point.x - origin.x)) / determinant,
  });
  const toImage = (point: Point): Point => ({ x: origin.x + point.x * right.x + point.y * down.x,
    y: origin.y + point.x * right.y + point.y * down.y });
  const inner = face.innerLip.map(toLocal);
  const left = Math.min(...inner.map(p => p.x)), rightEdge = Math.max(...inner.map(p => p.x));
  const top = Math.min(...inner.map(p => p.y)), bottom = Math.max(...inner.map(p => p.y));
  const width = rightEdge - left, opening = bottom - top;
  const centreOpening = toLocal(face.lipCenters[1]).y - toLocal(face.lipCenters[0]).y;
  if (width < .06 || width > 2 || opening < width * .06 || centreOpening * scale < 3 || opening * scale < 5) return null;
  const dx = width / COLUMNS, dy = opening / ROWS;
  const margin = Math.max(.9 / scale, Math.min(width * .008, opening * .06));
  const localAt = (column: number, row: number): Point => ({ x: left + (column + .5) * dx, y: top + (row + .5) * dy });
  const sample = (local: Point): RGB | null => {
    const point = toImage(local), x = point.x * image.width - .5, y = point.y * image.height - .5;
    const l = Math.floor(x), t = Math.floor(y);
    if (l < 0 || t < 0 || l + 1 >= image.width || t + 1 >= image.height) return null;
    const fx = x - l, fy = y - t;
    const indices = [(t * image.width + l) * 4, (t * image.width + l + 1) * 4,
      ((t + 1) * image.width + l) * 4, ((t + 1) * image.width + l + 1) * 4];
    const weights = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
    const rgb: RGB = [0, 0, 0];
    for (let corner = 0; corner < 4; corner++) {
      if (image.data[indices[corner] + 3] < 240) return null;
      for (let channel = 0; channel < 3; channel++) rgb[channel] += image.data[indices[corner] + channel] * weights[corner];
    }
    return rgb;
  };
  const raw = new Uint8Array(COLUMNS * ROWS), aperture = new Uint8Array(raw.length);
  let apertureArea = 0;
  for (let row = 0; row < ROWS; row++) for (let column = 0; column < COLUMNS; column++) {
    const point = localAt(column, row), index = row * COLUMNS + column;
    if (!inside(point, inner) || edgeDistance(point, inner) < margin) continue;
    aperture[index] = 1; apertureArea++;
    const rgb = sample(point);
    if (rgb && pink(rgb)) raw[index] = 1;
  }
  const mask = new Uint8Array(raw.length);
  for (let row = 1; row < ROWS - 1; row++) for (let column = 1; column < COLUMNS - 1; column++) {
    const index = row * COLUMNS + column;
    if (!aperture[index]) continue;
    let neighbours = 0;
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) neighbours += raw[index + y * COLUMNS + x];
    if (neighbours >= (raw[index] ? 4 : 7)) mask[index] = 1;
  }
  const visited = new Uint8Array(mask.length), queue = new Int32Array(mask.length), candidates: Point[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || visited[start]) continue;
    let head = 0, tail = 1;
    queue[0] = start; visited[start] = 1;
    const component: number[] = [];
    while (head < tail) {
      const index = queue[head++], col = index % COLUMNS;
      component.push(index);
      for (const next of [index - COLUMNS, index + COLUMNS, col > 0 ? index - 1 : -1, col + 1 < COLUMNS ? index + 1 : -1]) {
        if (next >= 0 && next < mask.length && mask[next] && !visited[next]) { visited[next] = 1; queue[tail++] = next; }
      }
    }
    if (component.length < apertureArea * .012 || component.length > apertureArea * .60) continue;
    const frontier = new Int16Array(COLUMNS).fill(ROWS);
    const rowLeft = new Int16Array(ROWS).fill(COLUMNS), rowRight = new Int16Array(ROWS).fill(-1);
    let minCol = COLUMNS, maxCol = -1, minRow = ROWS, maxRow = -1;
    for (const index of component) {
      const col = index % COLUMNS, row = Math.floor(index / COLUMNS);
      minCol = Math.min(minCol, col); maxCol = Math.max(maxCol, col); minRow = Math.min(minRow, row); maxRow = Math.max(maxRow, row);
      frontier[col] = Math.min(frontier[col], row); rowLeft[row] = Math.min(rowLeft[row], col); rowRight[row] = Math.max(rowRight[row], col);
    }
    const componentWidth = (maxCol - minCol + 1) * dx, componentHeight = (maxRow - minRow + 1) * dy;
    if (componentWidth < width * .08 || componentWidth > width * .62 || componentHeight < opening * .18
        || componentHeight * scale < 3 || componentWidth > componentHeight * 3.2
        || localAt(0, maxRow).y < top + opening * .64) continue;
    const midCol = (minCol + maxCol) / 2;
    let tipColumn = -1, tipRow = ROWS;
    for (let col = minCol + 2; col <= maxCol - 2; col++) {
      const supported = Array.from(frontier.slice(col - 2, col + 3)).sort((a, b) => a - b)[2];
      if (supported < tipRow || (supported === tipRow && Math.abs(col - midCol) < Math.abs(tipColumn - midCol))) { tipColumn = col; tipRow = supported; }
    }
    if (tipColumn < 0) continue;
    const supported = [tipColumn - 2, tipColumn - 1, tipColumn, tipColumn + 1, tipColumn + 2]
      .filter(col => Math.abs(frontier[col] - tipRow) <= 1).sort((a, b) => Math.abs(a - midCol) - Math.abs(b - midCol));
    if (!supported.length) continue;
    tipColumn = supported[0]; tipRow = frontier[tipColumn];
    const tip = localAt(tipColumn, tipRow), height = localAt(0, maxRow).y - tip.y;
    if (tip.y < top + opening * .16 || tip.y > top + opening * .78 || edgeDistance(tip, inner) < Math.max(1.5 / scale, margin * 1.5)) continue;
    const rowAt = (fraction: number) => Math.min(maxRow, Math.max(tipRow, Math.round(tipRow + (maxRow - tipRow) * fraction)));
    const rowWidth = (row: number) => Math.max(0, rowRight[row] - rowLeft[row] + 1) * dx;
    const distalWidth = rowWidth(rowAt(.12)), bodyWidth = rowWidth(rowAt(.65));
    if (bodyWidth < width * .10 || distalWidth > bodyWidth * .76 || distalWidth < dx * 3) continue;
    // A stripe lacks bilateral shoulder curvature; two joined lobes have a
    // second comparable extremity well away from the selected boundary point.
    const shoulder = Math.max(3, Math.round(bodyWidth * .32 / dx));
    const a = frontier[tipColumn - shoulder], b = frontier[tipColumn + shoulder];
    if (a === undefined || b === undefined || a === ROWS || b === ROWS
        || (a - tipRow) * dy < height * .075 || (b - tipRow) * dy < height * .075) continue;
    let competing = false;
    for (let col = minCol; col <= maxCol; col++) if (Math.abs(col - tipColumn) * dx > bodyWidth * .42
        && (frontier[col] - tipRow) * dy < height * .065) competing = true;
    if (competing) continue;
    const bodyRow = rowAt(.65);
    let gap = 0, largestGap = 0;
    for (let col = rowLeft[bodyRow]; col <= rowRight[bodyRow]; col++) {
      if (mask[bodyRow * COLUMNS + col]) gap = 0;
      else largestGap = Math.max(largestGap, ++gap);
    }
    if (largestGap * dx > bodyWidth * .12) continue;
    const probe = Math.max(1.1 / scale, Math.min(height * .14, width * .025));
    const radius = Math.max(3, Math.round(bodyWidth * .22 / dx));
    let examined = 0, edges = 0;
    for (let col = tipColumn - radius; col <= tipColumn + radius; col += 2) {
      if (frontier[col] === undefined || frontier[col] === ROWS) continue;
      const boundary = localAt(col, frontier[col]);
      if (boundary.y - tip.y > height * .25) continue;
      const above = { x: boundary.x, y: boundary.y - probe }, below = { x: boundary.x, y: boundary.y + probe };
      if (!inside(above, inner) || edgeDistance(above, inner) < margin) continue;
      const background = sample(above), foreground = sample(below);
      if (!background || !foreground) continue;
      examined++;
      if (pink(foreground) && !pink(background) && Math.hypot(...foreground.map((value, channel) => value - background[channel])) > 30) edges++;
    }
    if (examined < 5 || edges / examined < .7) continue;
    candidates.push(toImage(tip));
  }
  return candidates.length === 1 ? candidates[0] : null;
}
