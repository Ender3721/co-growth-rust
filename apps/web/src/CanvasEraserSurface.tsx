import { matchesShortcut, useShortcutBindings } from "./keyboardShortcuts";
import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";

type Point = { x: number; y: number };
const RADIUS = 7;

function distanceToSegment(point: Point, start: Point, end: Point) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const ratio = dx || dy ? Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(point.x - start.x - ratio * dx, point.y - start.y - ratio * dy);
}

/** Hit the rendered strokes, including resized shapes, rather than their empty bounding boxes. */
function hitStroke(shape: SVGGeometryElement, from: Point, to: Point, cache: Map<SVGGeometryElement, Point[]>) {
  const radius = RADIUS + (Number.parseFloat(getComputedStyle(shape).strokeWidth) || 1) / 2;
  const bounds = shape.getBoundingClientRect();
  if (Math.max(from.x, to.x) < bounds.left - radius || Math.min(from.x, to.x) > bounds.right + radius ||
      Math.max(from.y, to.y) < bounds.top - radius || Math.min(from.y, to.y) > bounds.bottom + radius) return false;
  let points = cache.get(shape);
  if (!points) {
    const matrix = shape.getScreenCTM();
    if (!matrix) return false;
    const length = shape.getTotalLength(), scale = Math.max(Math.hypot(matrix.a, matrix.b), Math.hypot(matrix.c, matrix.d));
    if (!length) return false;
    const steps = Math.max(1, Math.ceil(length * scale / 3));
    points = Array.from({ length: steps + 1 }, (_, index) => shape.getPointAtLength(length * index / steps).matrixTransform(matrix));
    cache.set(shape, points);
  }
  return points.some(point => distanceToSegment(point, from, to) <= radius);
}

export function CanvasEraserSurface({ onErase, onContextMenu }: { onErase: (ids: string[]) => void; onContextMenu: (event: MouseEvent<HTMLDivElement>) => void }) {
  const shortcuts = useShortcutBindings();
  const gesture = useRef<{ pointerId: number; point: Point; hits: Map<string, Element>; cache: Map<SVGGeometryElement, Point[]> } | null>(null);
  const clear = () => {
    gesture.current?.hits.forEach(element => element.classList.remove("is-erase-preview"));
    gesture.current = null;
  };
  useEffect(() => clear, []);
  const sweep = (event: PointerEvent<HTMLDivElement>) => {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const point = { x: event.clientX, y: event.clientY };
    const root = event.currentTarget.closest(".react-flow");
    root?.querySelectorAll(".free-object:not(.is-locked) .free-object-picture").forEach(svg => {
      const node = svg.closest<HTMLElement>(".react-flow__node"), id = node?.dataset.id;
      if (!id || active.hits.has(id)) return;
      const shapes = [...svg.querySelectorAll("path,polyline,polygon,rect,ellipse,circle")];
      if (shapes.some(shape => shape instanceof SVGGeometryElement && hitStroke(shape, active.point, point, active.cache))) {
        const object = svg.closest(".free-object")!;
        active.hits.set(id, object); object.classList.add("is-erase-preview");
      }
    });
    active.point = point;
  };
  return <div className="canvas-draw-surface canvas-eraser-surface nodrag nopan" tabIndex={0} aria-label="橡皮擦除区域"
    onPointerDown={event => {
      if (event.button !== 0 || gesture.current) return;
      event.preventDefault(); event.stopPropagation(); event.currentTarget.focus(); event.currentTarget.setPointerCapture(event.pointerId);
      gesture.current = { pointerId: event.pointerId, point: { x: event.clientX, y: event.clientY }, hits: new Map(), cache: new Map() };
      sweep(event);
    }}
    onPointerMove={event => { event.stopPropagation(); sweep(event); }}
    onPointerUp={event => {
      event.stopPropagation();
      if (gesture.current?.pointerId !== event.pointerId) return;
      sweep(event); const ids = [...gesture.current.hits.keys()]; clear();
      event.currentTarget.releasePointerCapture(event.pointerId);
      if (ids.length) onErase(ids);
    }}
    onPointerCancel={clear} onLostPointerCapture={clear}
    onKeyDown={event => {
      // A pending gesture has not changed saved data; cancel it before handling history.
      if (event.key === "Escape" || matchesShortcut(event.nativeEvent, "canvas.undo", shortcuts) || matchesShortcut(event.nativeEvent, "canvas.redo", shortcuts)) {
        if (gesture.current) { clear(); event.preventDefault(); event.stopPropagation(); }
      }
    }}
    onContextMenu={event => { event.preventDefault(); event.stopPropagation(); clear(); onContextMenu(event); }} />;
}
