import type { CanvasMedia } from "./types";

export type SketchStroke = { color: string; width: number; points: [number, number][] };
export type SketchData = { version: 1; width: number; height: number; strokes: SketchStroke[] };
export type SketchPosition = { x: number; y: number };
export const emptySketch = (): SketchData => ({ version: 1, width: 800, height: 500, strokes: [] });

export function sketchPosition(item: CanvasMedia, index = 0, cardWidth = 320): SketchPosition {
  const p = item.sketchPosition;
  return p && Number.isFinite(p.x) && Number.isFinite(p.y)
    ? { x: Math.max(-10000, Math.min(10000, p.x)), y: Math.max(-10000, Math.min(10000, p.y)) }
    : { x: cardWidth + 24, y: index * 250 };
}
export function movedSketchPosition(start: SketchPosition, dx: number, dy: number, zoom: number): SketchPosition {
  const scale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return { x: Math.round(Math.max(-10000, Math.min(10000, start.x + dx / scale))), y: Math.round(Math.max(-10000, Math.min(10000, start.y + dy / scale))) };
}
export function drawSketch(context: CanvasRenderingContext2D, sketch: SketchData) {
  context.clearRect(0, 0, sketch.width, sketch.height);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, sketch.width, sketch.height);
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const stroke of sketch.strokes) {
    if (!stroke.points.length) continue;
    context.strokeStyle = stroke.color;
    context.fillStyle = stroke.color;
    context.lineWidth = stroke.width;
    context.beginPath();
    if (stroke.points.length === 1) {
      context.arc(stroke.points[0][0], stroke.points[0][1], stroke.width / 2, 0, 2 * Math.PI);
      context.fill();
    } else {
      context.moveTo(...stroke.points[0]);
      for (const point of stroke.points.slice(1)) context.lineTo(...point);
      context.stroke();
    }
  }
}


type Point = [number, number];
export type SketchTool = "pen" | "eraser" | "stroke-eraser" | "line" | "rectangle" | "ellipse";

// Store shapes as v1 polylines so old sketch readers can still render them.
export function shapePoints(tool: SketchTool, start: Point, end: Point): Point[] {
  const [x, y] = start, [right, bottom] = end;
  if (tool === "rectangle") return [start, [right, y], end, [x, bottom], start];
  if (tool === "ellipse") {
    const cx = (x + right) / 2, cy = (y + bottom) / 2;
    const points: Point[] = Array.from({ length: 96 }, (_, i) => {
      const angle = i * Math.PI * 2 / 96;
      return [cx + (right - x) / 2 * Math.cos(angle), cy + (bottom - y) / 2 * Math.sin(angle)];
    });
    return [...points, points[0]];
  }
  return [start, end];
}

function pointSegmentDistance(p: Point, a: Point, b: Point) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const length = dx * dx + dy * dy;
  const ratio = length ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
  return Math.hypot(p[0] - a[0] - ratio * dx, p[1] - a[1] - ratio * dy);
}

function segmentsDistance(a: Point, b: Point, c: Point, d: Point) {
  const cross = (u: Point, v: Point, w: Point) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
  if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return 0;
  return Math.min(pointSegmentDistance(a, c, d), pointSegmentDistance(b, c, d), pointSegmentDistance(c, a, b), pointSegmentDistance(d, a, b));
}

export function eraseSketchStrokes(strokes: SketchStroke[], from: Point, to: Point, radius: number) {
  const kept = strokes.filter(stroke => !stroke.points.some((point, i) =>
    segmentsDistance(from, to, i ? stroke.points[i - 1] : point, point) <= radius + stroke.width / 2));
  return kept.length === strokes.length ? strokes : kept;
}
