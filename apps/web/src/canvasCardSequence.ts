import { layoutCanvasGroup } from "./canvasGroupLayout";
import type { CanvasEdge, CanvasNode } from "./types";

/** Consecutive points form one connected group, using its ordinary downward layout. */
export function layoutCardSequence(cards: CanvasNode[], occupied: CanvasNode[] = [], edgeId: () => string = () => crypto.randomUUID()) {
  const edges: CanvasEdge[] = [];
  const linked = cards.map((card, index) => {
    if (!index) return card;
    const parent = cards[index - 1].id;
    edges.push({ id: edgeId(), source: parent, target: card.id, label: "" });
    return { ...card, parentNodeId: parent };
  });
  if (!linked.length) return { nodes: linked, edges };
  const group = { representative: linked[0], nodeIds: new Set(linked.map(node => node.id)), cards: linked, cardCount: linked.length };
  const nodes = layoutCanvasGroup([...occupied, ...linked], edges, group, "down").slice(occupied.length);
  return { nodes, edges };
}
