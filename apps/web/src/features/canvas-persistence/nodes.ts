import type { CanvasNode } from "../../types";
import { valueEqual } from "./merge";

/** Server order is not a layout. Keep mounted editors in place across save/merge. */
export function stableCanvasEditorNodes(current: CanvasNode[], incoming: CanvasNode[]): CanvasNode[] {
  if (current === incoming) return current;
  const byId = new Map(incoming.map(node => [node.id, node]));
  const next: CanvasNode[] = [];
  for (const node of current) {
    const received = byId.get(node.id);
    if (!received) continue;
    // Compare fields before serializing nested metadata: long unchanged text is
    // already a primitive value, and server JSON key order is not a node edit.
    const keys = new Set([...Object.keys(node), ...Object.keys(received)] as (keyof CanvasNode)[]);
    next.push(node === received || [...keys].every(key => valueEqual(node[key], received[key])) ? node : received);
    byId.delete(node.id);
  }
  next.push(...byId.values());
  return next.length === current.length && next.every((node, index) => node === current[index]) ? current : next;
}

export function normalizePositions(nodes: CanvasNode[]) {
  // Coordinates are user-authored canvas data. A large span is valid and must
  // never trigger automatic relayout after saving or reopening the canvas.
  let changed = false;
  const next = nodes.map((node, index) => {
    const x = Number.isFinite(Number(node.x)) ? Number(node.x) : 80 + (index % 3) * 380;
    const y = Number.isFinite(Number(node.y)) ? Number(node.y) : 80 + Math.floor(index / 3) * 300;
    if (node.x === x && node.y === y) return node;
    changed = true;
    return { ...node, x, y };
  });
  return changed ? next : nodes;
}
