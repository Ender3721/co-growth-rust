import type { LinkedGraphEdge } from "@co-growth/contracts/graph";

export type RelationAction = "reverse" | "toggle-directed";

export function changeRelation<T extends LinkedGraphEdge>(edge: T, action: RelationAction): T {
  if (action === "toggle-directed") return { ...edge, directed: edge.directed === false };
  return edge.directed === false ? edge : { ...edge, source: edge.target, target: edge.source };
}

// A full editor snapshot must also send the default when undo restores a legacy edge.
export function withRelationDirection<T extends LinkedGraphEdge>(edge: T) {
  return edge.directed === undefined ? { ...edge, directed: true } : edge;
}

export function relationMarkers<T>(directed: boolean | undefined, reverse: boolean, arrow: T) {
  if (directed === false) return {};
  return reverse ? { markerStart: arrow } : { markerEnd: arrow };
}
