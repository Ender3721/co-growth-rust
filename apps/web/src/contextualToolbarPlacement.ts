export type ToolbarRect = { left: number; top: number; right: number; bottom: number };

type PlacementOptions = {
  boundary: ToolbarRect;
  anchor: ToolbarRect;
  protectedRects: readonly ToolbarRect[];
  obstacles?: readonly ToolbarRect[];
  width: number;
  height: number;
  gap?: number;
};

/** Protected text/objects are a hard constraint, not another overlap penalty. */
export function placeFloatingToolbar({ boundary, anchor, protectedRects, obstacles = [], width, height, gap = 8 }: PlacementOptions): { left: number; top: number } | null {
  if (![boundary.left, boundary.top, boundary.right, boundary.bottom, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null;
  const left = boundary.left + gap, top = boundary.top + gap;
  const right = boundary.right - gap - width, bottom = boundary.bottom - gap - height;
  if (right < left || bottom < top) return null;
  const clampX = (x: number) => Math.max(left, Math.min(x, right));
  const clampY = (y: number) => Math.max(top, Math.min(y, bottom));
  const origin = { left: clampX((anchor.left + anchor.right - width) / 2), top: clampY(anchor.top - height - gap) };
  const visible = (rect: ToolbarRect) => rect.right >= boundary.left && rect.left <= boundary.right && rect.bottom >= boundary.top && rect.top <= boundary.bottom;
  const protectedAreas = protectedRects.filter(visible);
  // Sampling ordinary obstacles bounds the search on large canvases; protected
  // targets are deliberately never sampled, including objects after node 24.
  const nearby = obstacles.filter(visible).sort((a, b) => Math.hypot(a.left - origin.left, a.top - origin.top) - Math.hypot(b.left - origin.left, b.top - origin.top)).slice(0, 32);
  const edges = [...protectedAreas, ...nearby];
  const xs = [...new Set([left, right, origin.left, clampX(anchor.right + gap), clampX(anchor.left - width - gap), ...edges.flatMap(rect => [clampX(rect.right + gap), clampX(rect.left - width - gap)])])];
  const ys = [...new Set([top, bottom, origin.top, clampY(anchor.bottom + gap), ...edges.flatMap(rect => [clampY(rect.bottom + gap), clampY(rect.top - height - gap)])])];
  const overlap = (x: number, y: number, rect: ToolbarRect, padding: number) => Math.max(0, Math.min(x + width, rect.right + padding) - Math.max(x, rect.left - padding)) * Math.max(0, Math.min(y + height, rect.bottom + padding) - Math.max(y, rect.top - padding));
  let best: { left: number; top: number } | null = null, bestOverlap = Infinity, bestDistance = Infinity;
  for (const x of xs) for (const y of ys) {
    if (protectedAreas.some(rect => overlap(x, y, rect, gap) > 0.01)) continue;
    const obstruction = nearby.reduce((sum, rect) => sum + overlap(x, y, rect, gap), 0);
    const distance = Math.hypot(x - origin.left, y - origin.top);
    if (obstruction < bestOverlap || obstruction === bestOverlap && distance < bestDistance) {
      best = { left: x, top: y }; bestOverlap = obstruction; bestDistance = distance;
    }
  }
  return best;
}
