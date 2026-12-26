import { layoutCardSequence } from "./canvasCardSequence";
import type { GuideCard } from "./CanvasLearningGuide";
import type { CanvasNode } from "./types";

export function createGuideCardBatch(cards: GuideCard[], occupied: CanvasNode[], origin: { x: number; y: number }) {
  const known = new Set(occupied.map(node => node.id));
  const nodes: CanvasNode[] = [];
  const now = new Date().toISOString();
  for (const card of cards) {
    if (known.has(card.id)) continue;
    known.add(card.id);
    nodes.push({
      id: card.id, type: "note", title: card.title, content: card.content, subtitle: "引领 · 学习要点",
      ...origin, width: 360, height: 420, media: [], locked: true, createdAt: now, updatedAt: now
    });
  }
  return layoutCardSequence(nodes, occupied);
}

export function createGuideNodes(cards: GuideCard[], occupied: CanvasNode[], origin: { x: number; y: number }) {
  return createGuideCardBatch(cards, occupied, origin).nodes;
}
