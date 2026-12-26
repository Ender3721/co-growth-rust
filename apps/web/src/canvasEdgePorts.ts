export type CanvasCardBounds = { x: number; y: number; width: number; height: number };
export type CanvasPortSide = "left" | "right" | "top" | "bottom";

function port(bounds: CanvasCardBounds, side: CanvasPortSide) {
  return {
    side,
    x: bounds.x + (side === "left" ? 0 : side === "right" ? bounds.width : bounds.width / 2),
    y: bounds.y + (side === "top" ? 0 : side === "bottom" ? bounds.height : bounds.height / 2)
  };
}

// Prefer facing sides with space between the cards; use the shorter pair when
// both axes are separated. This depends only on saved positions and live sizes.
export function canvasEdgePorts(source: CanvasCardBounds, target: CanvasCardBounds) {
  const dx = target.x + target.width / 2 - source.x - source.width / 2;
  const dy = target.y + target.height / 2 - source.y - source.height / 2;
  const gapX = Math.abs(dx) - (source.width + target.width) / 2;
  const gapY = Math.abs(dy) - (source.height + target.height) / 2;
  const vertical = gapY >= 0
    ? gapX < 0 || dx * dx + gapY * gapY < gapX * gapX + dy * dy
    : gapX < 0 && Math.abs(dy) / (source.height + target.height) > Math.abs(dx) / (source.width + target.width);
  return vertical
    ? { source: port(source, dy < 0 ? "top" : "bottom"), target: port(target, dy < 0 ? "bottom" : "top") }
    : { source: port(source, dx < 0 ? "left" : "right"), target: port(target, dx < 0 ? "right" : "left") };
}

// Keep the source at its highlighted text, but enter the target from the side
// facing that anchor. A fixed left target makes leftward links wrap around it.
export function canvasTextEdgePorts(source: CanvasCardBounds, target: CanvasCardBounds, anchorY: number) {
  const side = target.x + target.width / 2 < source.x + source.width / 2 ? "left" : "right";
  const start = { ...port(source, side), y: Math.max(source.y, Math.min(source.y + source.height, anchorY)) };
  const targetSide = start.x <= target.x ? "left"
    : start.x >= target.x + target.width ? "right"
    : start.y <= target.y ? "top"
    : start.y >= target.y + target.height ? "bottom"
    : side === "left" ? "right" : "left";
  return { source: start, target: port(target, targetSide) };
}
