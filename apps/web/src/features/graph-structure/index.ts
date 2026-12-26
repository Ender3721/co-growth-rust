import type { CanvasEdge, CanvasNode, Card } from "../../types";
import { objectOf } from "../../canvasObjects";

import { cardBinding, canvasTopology, type Partition } from "@co-growth/information-core";
export { parseObjectReference, partitionGraph, type ObjectReference } from "@co-growth/information-core";

// Content belongs to the node, regardless of whether it has a library record.
// A node's position, identity and edges are local to the graph.
export type CardContent = Pick<Card, "title" | "summary" | "content" | "media">;
export type CardNode = CardContent & { id: string; card_id?: string; x: number; y: number };

export function collectionId(node: Pick<CanvasNode, "id" | "cardId" | "collectionCardId">, collected?: ReadonlyMap<string, string>) {
  return cardBinding(node.cardId, node.collectionCardId, collected?.get(node.id));
}

export function canvasCard(node: CanvasNode): CardNode {
  return {
    id: node.id, card_id: cardBinding(node.cardId, node.collectionCardId, undefined, true), x: node.x, y: node.y,
    title: node.title, content: node.content, summary: node.subtitle || "",
    media: node.media?.filter(item => !item.canvasPresentation && !item.canvasObject && !item.canvasAnnotations)
  };
}

export function libraryCard(card: Card, id: string, x: number, y: number): CardNode {
  return { id, card_id: card.id, x, y, title: card.title, summary: card.summary || "", media: card.media,
    content: card.content || card.original_text || card.ai_answer || card.summary || card.title };
}

type Link = Pick<CanvasEdge, "source" | "target">;

export type CanvasConnectedGroup = {
  representative: CanvasNode;
  nodeIds: Set<string>;
  cardCount: number;
  cards: CanvasNode[];
};
export type CanvasLinkedGraph = CanvasConnectedGroup & { edges: CanvasEdge[]; identity?: NonNullable<CanvasNode["identity"]>["graph"] };

function groupIndex({ components, incoming, isolatedNodeIds }: Partition, cards: ReadonlyMap<string, CanvasNode>) {
  const groups: CanvasLinkedGraph[] = [], byNode = new Map<string, CanvasLinkedGraph>();
  for (const ids of components) {
    if (ids.length < 2 && !cards.get(ids[0])?.identity?.graph) continue;
    const members = ids.flatMap(id => cards.get(id) ?? []);
    if (!members.length || (members.length < 2 && !members[0].identity?.graph)) continue;
    members.sort((a,b) => Number(incoming.has(a.id)) - Number(incoming.has(b.id)) || a.id.localeCompare(b.id));
    const identity = members.find(n=>n.identity?.graph?.anchor===n.id)?.identity?.graph;
    const group = { representative: members[0], nodeIds: new Set(ids), cardCount: members.length, cards: members, edges: [] as CanvasEdge[],identity };
    groups.push(group);
    for (const id of ids) byNode.set(id, group);
  }
  return { groups, byNode, isolatedNodeIds };
}

/** A canvas contains connected card graphs, standalone cards and a visual layer.
 * A drawing may move with a group but must never turn two unrelated cards into
 * a single linked graph. No aggregation writes back to the underlying canvas. */
export function canvasHierarchy(nodes: readonly CanvasNode[], edges: readonly CanvasEdge[]) {
  const cards = new Map<string, CanvasNode>(), objects = new Map<string, CanvasNode>();
  const drawingGroups = new Map<string, string>();
  const attachments: (Link & { kind: "annotation" | "drawing" })[] = [];
  for (const node of nodes) {
    const object = objectOf(node);
    if (!object) { cards.set(node.id, node); continue; }
    objects.set(node.id, node);
    if (object.annotation) attachments.push({kind:"annotation", source: object.annotation.sourceNodeId, target: node.id});
    if (object.groupId) {
      const first = drawingGroups.get(object.groupId);
      if (first) attachments.push({kind:"drawing", source:first, target:node.id});
      else drawingGroups.set(object.groupId, node.id);
    }
  }
  const structural:CanvasEdge[] = [], relationsOnly:CanvasEdge[] = [];
  for (const edge of edges) {
    const from = cards.get(edge.source)?.identity?.graph;
    const to = cards.get(edge.target)?.identity?.graph;
    if (edge.role==="relation" || (!edge.role && from && to && from.placement!==to.placement)) {
      if ((cards.has(edge.source)||objects.has(edge.source)) && (cards.has(edge.target)||objects.has(edge.target))) relationsOnly.push(edge);
    } else structural.push(edge);
  }
  const topology = canvasTopology(nodes, structural, objects.keys(), attachments);
  const objectEdges = [...topology.visualEdges.map(i => structural[i]),...relationsOnly];
  const cardGraphs = groupIndex(topology.content, cards);
  for (const index of topology.cardEdges) {
    const edge = structural[index];
    cardGraphs.byNode.get(edge.source)!.edges.push(edge);
  }
  const standalone = cardGraphs.isolatedNodeIds.filter(id=>!cardGraphs.byNode.has(id)).map(id => cards.get(id)!);
  // A canvas-level link can refer to a card inside a linked graph without
  // changing that graph's own edges. Keep both the graph and the exact endpoint.
  function endpoint(id: string) {
    return { node: cards.get(id) ?? objects.get(id)!, graph: cardGraphs.byNode.get(id) };
  }
  const relations = [
    ...objectEdges.map(edge => ({kind:"edge" as const, from:endpoint(edge.source), to:endpoint(edge.target), edge})),
    ...topology.attachments.map(index => attachments[index])
      .map(link => ({kind:link.kind, from:endpoint(link.source), to:endpoint(link.target)}))
  ];
  // Folding also includes annotations and drawing groups. Reuse the card
  // partition on ordinary canvases, including those with thousands of nodes.
  const folds = topology.visual ? groupIndex(topology.visual, cards) : cardGraphs;
  return {
    cards, graphs: cardGraphs.groups, byCard: cardGraphs.byNode, standalone,
    objects, objectEdges, relations, folds
  };
}

export type CanvasHierarchy = ReturnType<typeof canvasHierarchy>;
