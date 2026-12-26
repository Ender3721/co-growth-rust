import type { LinkedGraphEdge } from "@co-growth/contracts/graph";
import { layoutLinkedGraphTree } from "./tree";
import { linkedColumnGap, linkedNodeDiameter, linkedRowGap } from "./geometry";
export * from "./tree";
export * from "./geometry";

/** Space each branch by the compact circles. Reader dimensions are transient. */
export function linkedGraphTree<T extends { id: string; x: number; y: number }>(nodes: T[], edges: Pick<LinkedGraphEdge, "source" | "target">[]): T[] {
  const positions = layoutLinkedGraphTree(nodes.map(node => ({ ...node, width: linkedNodeDiameter, height: linkedNodeDiameter })), edges,
    { gridSize: 0, horizontalGap: linkedColumnGap, verticalGap: linkedRowGap, componentGap: 84 });
  return nodes.map((node, index) => ({ ...node, x: positions[index].x, y: positions[index].y }));
}
