import type { CanvasNode } from "./types";
import { objectOf, objectMedia } from "./canvasObjects";
import { presentationOf, withPresentation } from "./canvasPresentation";

export type LayerAction = "forward" | "backward" | "front" | "back";
export function canvasLayer(node: CanvasNode): number {
  const value = objectOf(node)?.layer ?? presentationOf(node)?.layer;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** New instances retain their relative order and start above the current canvas. */
export function appendCanvasNodes(nodes: CanvasNode[], added: CanvasNode[]): CanvasNode[] {
  let top = Math.max(0, ...nodes.map(canvasLayer));
  return [...nodes, ...[...added].sort((a, b) => canvasLayer(a) - canvasLayer(b)).map(node => {
    const layer = ++top, object = objectOf(node);
    return object ? { ...node, media: objectMedia(node, { ...object, layer }) } : withPresentation(node, { layer });
  })];
}

/** Sort a copy only: storage, conversation and directory order are independent. */
export function reorderCanvasLayers(nodes: CanvasNode[], ids: readonly string[], action: LayerAction): CanvasNode[] {
  const selected = new Set(ids);
  const chosen = nodes.filter(node => selected.has(node.id));
  if (!chosen.length || chosen.some(node => node.generation || objectOf(node) && node.locked)) return nodes;
  const ordered = [...nodes].sort((a, b) => canvasLayer(a) - canvasLayer(b));
  let next = [...ordered];
  if (action === "front" || action === "back") {
    const moving = next.filter(node => selected.has(node.id)), rest = next.filter(node => !selected.has(node.id));
    next = action === "front" ? [...rest, ...moving] : [...moving, ...rest];
  } else if (action === "forward") {
    for (let i = next.length - 2; i >= 0; i--) {
      if (selected.has(next[i].id) && !selected.has(next[i + 1].id)) [next[i], next[i + 1]] = [next[i + 1], next[i]];
    }
  } else {
    for (let i = 1; i < next.length; i++) {
      if (selected.has(next[i].id) && !selected.has(next[i - 1].id)) [next[i], next[i - 1]] = [next[i - 1], next[i]];
    }
  }
  if (next.every((node, index) => node === ordered[index])) return nodes;
  // Bounded integer ranks resolve legacy ties without accumulating huge z-indices.
  const ranks = new Map(next.map((node, index) => [node.id, index]));
  return nodes.map(node => {
    const layer = ranks.get(node.id)!;
    if (canvasLayer(node) === layer) return node;
    const object = objectOf(node);
    return object ? { ...node, media: objectMedia(node, { ...object, layer }) } : withPresentation(node, { layer });
  });
}
