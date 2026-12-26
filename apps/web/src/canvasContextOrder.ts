import { reconstructCanvasConversation } from "./canvasConversation";
import type { ContextItem } from "./canvasObjects";
import type { CanvasNode, CanvasEdge } from "./types";

/** Same relationship/position order as conversation reconstruction; repeats stay independent. */
export function orderCanvasContext(items: ContextItem[], nodes: CanvasNode[], edges: CanvasEdge[]) {
  const ids = new Set(items.map(item => item.nodeId));
  const order = new Map(reconstructCanvasConversation(nodes.filter(node => ids.has(node.id)), edges).turns.map((turn,index) => [turn.id,index]));
  return [...items].sort((a,b) => (order.get(a.nodeId) ?? Infinity) - (order.get(b.nodeId) ?? Infinity));
}
