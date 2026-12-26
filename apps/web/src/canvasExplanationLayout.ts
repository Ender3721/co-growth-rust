import type { CanvasNode } from "./types";

export type HorizontalAnchorSide = "left" | "right";

export function horizontalAnchorSide(source: CanvasNode, target: CanvasNode): HorizontalAnchorSide {
  const sourceCenterX = source.x + (source.width ?? 330) / 2;
  const targetCenterX = target.x + (target.width ?? 330) / 2;
  return targetCenterX >= sourceCenterX ? "right" : "left";
}

/** Preferred upper-left corner centers the new card on the selected text.
 * The canvas resolves collisions after reading the current rendered bounds. */
export function explanationPlacement(parent: CanvasNode, selectionY?: number, selectionX?: number) {
  const width = 320, height = 360;
  return {
    x: parent.x + (selectionX ?? (parent.width ?? 330)) - width / 2,
    y: parent.y + (selectionY ?? (parent.height ?? 240) / 2) - height / 2,
    width, height
  };
}

type Measured = { width?: number; height?: number };

/** For each possible horizontal boundary, find the closest free vertical gap.
 * Stop once even a zero vertical displacement cannot improve the best result. */
export function freeCardPosition(card: CanvasNode, occupied: CanvasNode[], measured?: (id: string) => Measured | undefined) {
  const gap = 24, width = card.width ?? 330, height = card.height ?? 360;
  const boxes = occupied.map(node => {
    const size = measured?.(node.id);
    return { x: node.x, y: node.y, right: node.x + (size?.width ?? node.width ?? 330),
      bottom: node.y + (size?.height ?? (node.collapsed ? 46 : node.height ?? 360)) };
  });
  const xs = new Set([card.x]);
  for (const box of boxes) { xs.add(box.right + gap); xs.add(box.x - width - gap); }
  const columns = [...xs].sort((a,b) => Math.abs(a-card.x) - Math.abs(b-card.x) || b-a);
  let best = {x: card.x, y: card.y}, distance = Infinity;
  for (const x of columns) {
    const dx = (x-card.x) ** 2;
    if (dx >= distance) break;
    const intervals = boxes.filter(box => x < box.right+gap && x+width+gap > box.x)
      .map(box => [box.y-height-gap, box.bottom+gap]).sort((a,b) => a[0]-b[0]);
    let y = card.y;
    for (let i=0; i<intervals.length; i++) {
      const low = intervals[i][0];
      let high = intervals[i][1];
      while (i+1<intervals.length && intervals[i+1][0]<high) high = Math.max(high, intervals[++i][1]);
      if (low >= y) break;
      if (y < high) { y = y-low < high-y ? low : high; break; }
    }
    const score = dx + (y-card.y) ** 2;
    if (score < distance) { best = {x,y}; distance = score; }
  }
  return distance === 0 ? card : {...card, ...best};
}
