import { createObject, objectOf, objectMedia, type ObjectStyle } from './canvasObjects';

export type DrawingPoint = [number, number];
export type Brush = 'pen' | 'marker' | 'highlighter';
export const brushStyles: Record<Brush, Pick<ObjectStyle, 'strokeWidth' | 'colorOpacity'>> = {
  pen: { strokeWidth: 3, colorOpacity: 1 }, marker: { strokeWidth: 8, colorOpacity: 1 }, highlighter: { strokeWidth: 18, colorOpacity: .3 }
};
const distance = (a: DrawingPoint, b: DrawingPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Equal-distance samples keep pointer speed and event frequency out of the score.
function resample(points: DrawingPoint[], length: number): DrawingPoint[] {
  const result: DrawingPoint[] = [points[0]];
  let index = 1, traversed = 0;
  for (let n = 1; n < 64; n++) {
    const target = length * n / 63;
    while (index < points.length - 1 && traversed + distance(points[index - 1], points[index]) < target) {
      traversed += distance(points[index - 1], points[index]); index++;
    }
    const a = points[index - 1], b = points[index], segment = distance(a, b), t = segment ? Math.min(1, (target - traversed) / segment) : 0;
    result.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return result;
}

/** Conservative fits: ambiguous handwriting, arcs, scribbles and tiny marks stay freehand. */
export function recognizeDrawing(input: DrawingPoint[]) {
  if (input.length < 2 || input.some(p => !p.every(Number.isFinite))) return null;
  const length = input.slice(1).reduce((sum, p, i) => sum + distance(input[i], p), 0);
  if (length < 32) return null;
  const points = resample(input, length), first = points[0], last = points[points.length - 1], chord = distance(first, last);
  if (chord >= 32 && length / chord < 1.12) {
    const deviations = points.map(p => Math.abs((last[0] - first[0]) * (first[1] - p[1]) - (first[0] - p[0]) * (last[1] - first[1])) / chord);
    if (Math.max(...deviations) <= Math.max(2, chord * .035)) return { kind: 'line' as const, points: [first, last], rotation: 0 };
  }
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const left = Math.min(...xs), top = Math.min(...ys), width = Math.max(...xs) - left, height = Math.max(...ys) - top;
  if (Math.min(width, height) < 24 || chord > Math.hypot(width, height) * .16) return null;
  const cx = left + width / 2, cy = top + height / 2;
  const radii = points.map(p => Math.hypot(p[0] - cx, p[1] - cy)), radius = radii.reduce((s, r) => s + r, 0) / radii.length;
  const circleError = Math.sqrt(radii.reduce((s, r) => s + (r - radius) ** 2, 0) / radii.length) / radius;
  const sectors = new Set(points.map(p => Math.floor((Math.atan2(p[1] - cy, p[0] - cx) + Math.PI) / (2 * Math.PI) * 16) % 16));
  if (Math.max(width, height) / Math.min(width, height) < 1.23 && circleError < .075 && Math.max(...radii.map(r => Math.abs(r - radius))) / radius < .18 && sectors.size >= 15 && length / (2 * Math.PI * radius) > .85 && length / (2 * Math.PI * radius) < 1.2) {
    return { kind: 'ellipse' as const, points: [[cx - radius, cy - radius], [cx + radius, cy + radius]] as DrawingPoint[], rotation: 0 };
  }
  // Find the tightest oriented box, then require coverage near every corner and edge.
  let best: { area: number; angle: number; x: number; y: number; w: number; h: number; local: DrawingPoint[] } | undefined;
  for (let degree = 0; degree < 90; degree += 2) {
    const angle = degree * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
    const local: DrawingPoint[] = points.map(([x, y]) => [(x - cx) * c + (y - cy) * s, -(x - cx) * s + (y - cy) * c]);
    const x = Math.min(...local.map(p => p[0])), y = Math.min(...local.map(p => p[1]));
    const w = Math.max(...local.map(p => p[0])) - x, h = Math.max(...local.map(p => p[1])) - y;
    if (!best || w * h < best.area) best = { area: w * h, angle, x, y, w, h, local };
  }
  const b = best!; if (Math.min(b.w, b.h) < 24) return null;
  const errors = b.local.map(([x, y]) => Math.min(Math.abs(x - b.x), Math.abs(x - b.x - b.w), Math.abs(y - b.y), Math.abs(y - b.y - b.h)) / Math.min(b.w, b.h));
  const corners: DrawingPoint[] = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
  if (Math.sqrt(errors.reduce((sum, e) => sum + e * e, 0) / errors.length) > .055 || Math.max(...errors) > .14 || !corners.every(corner => b.local.some(p => distance(corner, p) < Math.min(b.w, b.h) * .2)) || length / (2 * (b.w + b.h)) < .82 || length / (2 * (b.w + b.h)) > 1.18) return null;
  const mx = b.x + b.w / 2, my = b.y + b.h / 2, centerX = cx + mx * Math.cos(b.angle) - my * Math.sin(b.angle), centerY = cy + mx * Math.sin(b.angle) + my * Math.cos(b.angle);
  return { kind: 'rectangle' as const, points: [[centerX - b.w / 2, centerY - b.h / 2], [centerX + b.w / 2, centerY + b.h / 2]] as DrawingPoint[], rotation: b.angle * 180 / Math.PI };
}

export function createPenDrawing(points: DrawingPoint[], style: ObjectStyle, autoShape: boolean) {
  const fit = autoShape ? recognizeDrawing(points) : null;
  const node = createObject(fit?.kind ?? 'pen', fit?.points ?? points, { ...style, fill: 'transparent' });
  if (fit?.rotation) node.media = objectMedia(node, { ...objectOf(node)!, rotation: fit.rotation });
  return node;
}
