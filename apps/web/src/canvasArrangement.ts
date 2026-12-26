import type { CanvasNode } from "./types";
import { envelopeBinding, objectOf } from "./canvasObjects";
import { displayedNode, moveCanvasSelection, objectGroupSelection } from "./canvasPresentation";

export type ArrangementAction = "left" | "center" | "right" | "top" | "middle" | "bottom" | "horizontal" | "vertical";
export type ArrangementSize = { width?: number; height?: number };
type Unit = { nodes: CanvasNode[]; x: number; y: number; width: number; height: number };
const unitKey = (node: CanvasNode) => objectOf(node)?.groupId ? `group:${objectOf(node)!.groupId}` : `node:${node.id}`;

export function arrangementCount(nodes: CanvasNode[], ids: readonly string[]): number {
  const selected = new Set(ids);
  return new Set(nodes.filter(node => selected.has(node.id) && !envelopeBinding(objectOf(node))).map(unitKey)).size;
}

/** A drawing group is one layout unit; its members retain their offsets. */
export function arrangementUnits(nodes: CanvasNode[], ids: readonly string[], sizes: ReadonlyMap<string, ArrangementSize> = new Map()): Unit[] {
  const selected = new Set(objectGroupSelection(nodes, ids));
  const groups = new Map<string, CanvasNode[]>();
  for (const node of nodes) {
    if (!selected.has(node.id) || envelopeBinding(objectOf(node))) continue;
    const key = unitKey(node), members = groups.get(key);
    if (members) members.push(node); else groups.set(key, [node]);
  }
  return [...groups.values()].map(members => {
    const boxes = members.map(node => {
      const shown = displayedNode(node), measured = sizes.get(node.id);
      const valid = (value: number | undefined, fallback: number) => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
      return { x: shown.x, y: shown.y, width: valid(measured?.width, shown.width || 320), height: valid(measured?.height, shown.collapsed ? 46 : shown.height || 240) };
    });
    const x = Math.min(...boxes.map(box => box.x)), y = Math.min(...boxes.map(box => box.y));
    return { nodes: members, x, y, width: Math.max(...boxes.map(box => box.x + box.width)) - x, height: Math.max(...boxes.map(box => box.y + box.height)) - y };
  });
}

export function arrangeCanvasNodes(nodes: CanvasNode[], ids: readonly string[], action: ArrangementAction, sizes: ReadonlyMap<string, ArrangementSize> = new Map()): CanvasNode[] {
  const units = arrangementUnits(nodes, ids, sizes);
  const distributing = action === "horizontal" || action === "vertical";
  if (units.length < (distributing ? 3 : 2) || units.some(unit => unit.nodes.some(node => node.generation || objectOf(node) && node.locked))) return nodes;
  const left = Math.min(...units.map(unit => unit.x)), top = Math.min(...units.map(unit => unit.y));
  const right = Math.max(...units.map(unit => unit.x + unit.width)), bottom = Math.max(...units.map(unit => unit.y + unit.height));
  const positions = new Map<string, { x: number; y: number }>();
  const place = (unit: Unit, x: number, y: number) => {
    if (Math.abs(x - unit.x) < 1e-7 && Math.abs(y - unit.y) < 1e-7) return;
    for (const node of unit.nodes) {
      const shown = displayedNode(node);
      positions.set(node.id, { x: shown.x + x - unit.x, y: shown.y + y - unit.y });
    }
  };
  if (distributing) {
    const horizontal = action === "horizontal", axis = horizontal ? "x" : "y", length = horizontal ? "width" : "height";
    const ordered = [...units].sort((a, b) => a[axis] - b[axis]);
    const first = ordered[0], last = ordered[ordered.length - 1];
    // Keep the two end objects fixed. Crowded selections retain equal overlap.
    const gap = (last[axis] + last[length] - first[axis] - ordered.reduce((sum, unit) => sum + unit[length], 0)) / (ordered.length - 1);
    let cursor = first[axis];
    for (const [index, unit] of ordered.entries()) {
      if (index > 0 && index < ordered.length - 1) place(unit, horizontal ? cursor : unit.x, horizontal ? unit.y : cursor);
      cursor += unit[length] + gap;
    }
  } else {
    for (const unit of units) place(unit,
      action === "left" ? left : action === "center" ? (left + right - unit.width) / 2 : action === "right" ? right - unit.width : unit.x,
      action === "top" ? top : action === "middle" ? (top + bottom - unit.height) / 2 : action === "bottom" ? bottom - unit.height : unit.y);
  }
  if (!positions.size) return nodes;
  // Unmoved selected units are explicit too, so a selected concise child does
  // not accidentally follow a separately aligned source a second time.
  for (const unit of units) for (const node of unit.nodes) if (!positions.has(node.id)) {
    const shown = displayedNode(node); positions.set(node.id, { x: shown.x, y: shown.y });
  }
  return moveCanvasSelection(nodes, positions, new Map());
}
