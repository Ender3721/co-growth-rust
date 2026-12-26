import type { CanvasEdge, CanvasNode } from "./types";
import { canvasHierarchy } from "./features/graph-structure";
export type { CanvasConnectedGroup } from "./features/graph-structure";

/** The visual selection and folding layer includes bound annotations. */
export function canvasConnectedGroups(nodes: CanvasNode[], edges: CanvasEdge[]) {
  const structure = canvasHierarchy(nodes, edges);
  return { groups: structure.folds.groups, byNode: structure.folds.byNode, structure };
}

export function readFoldedCanvasGroups(canvasId: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(`cg.canvas.folded-groups:${canvasId}`) || "[]");
    return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string"))] : [];
  } catch { return []; }
}

export function readCanvasGroupTitles(canvasId: string): Record<string, string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(`cg.canvas.group-titles:${canvasId}`) || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string" && Boolean(entry[1].trim()))
      .map(([id, title]) => [id, title.trim().slice(0, 120)]));
  } catch { return {}; }
}
