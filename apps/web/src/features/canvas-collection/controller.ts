import { canvasCard, collectionId } from "../graph-structure";
import { cardMediaSchema, type CanvasCardCreateInput } from "@co-growth/contracts/card-editor";
import { t } from "../../i18n";
import type { CanvasNode } from "../../types";
import type { CanvasCollectionController, CanvasCollectionControllerOptions, CanvasCollectionSnapshot } from "./contracts";
import { CanvasCollectionRefresh, equalCollectionMaps } from "./refresh";

function collectionMapFromNodes(nodes: readonly CanvasNode[]) {
  return new Map(nodes.flatMap(node => {
    const cardId = collectionId(node);
    return cardId ? [[node.id, cardId] as const] : [];
  }));
}

function captureIdFromSourceTerm(value?: string) {
  return String(value || "").match(/^capture:([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}):explanation$/i)?.[1];
}

export function createCanvasCollectionController(options: CanvasCollectionControllerOptions): CanvasCollectionController {
  const reader = new CanvasCollectionRefresh(), listeners = new Set<() => void>();
  let active = false, generation = 0, action: object | undefined;
  let snapshot: CanvasCollectionSnapshot = Object.freeze({ cardIds: collectionMapFromNodes(options.initialNodes), collectingNodeId: "" });
  const current = () => active && options.isCurrent();
  const publish = (cardIds: ReadonlyMap<string, string>, collectingNodeId = snapshot.collectingNodeId) => {
    if (cardIds === snapshot.cardIds || equalCollectionMaps(snapshot.cardIds, cardIds)) cardIds = snapshot.cardIds;
    if (cardIds === snapshot.cardIds && collectingNodeId === snapshot.collectingNodeId) return;
    snapshot = Object.freeze({ cardIds, collectingNodeId });
    listeners.forEach(listener => listener());
  };
  const refresh = (force = false) => {
    if (!options.token || !current()) return Promise.resolve();
    return reader.refresh(signal => options.transport.read(options.canvasId, signal), result => {
      publish(new Map(result.collections.map(item => [item.node_id, item.card_id])));
    }, current, force);
  };
  const dispose = () => {
    active = false; generation++; action = undefined; reader.cancel();
    publish(snapshot.cardIds, "");
  };
  return {
    getSnapshot: () => snapshot,
    subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    activate() { dispose(); active = true; reader.activate(); },
    dispose,
    replaceFromNodes(nodes) { if (current()) publish(collectionMapFromNodes(nodes)); },
    refresh,
    async collect(nodeId) {
      if (!current() || action) return;
      const ports = options.ports(), draft = ports.capture();
      let node = draft.nodes.find(item => item.id === nodeId);
      if (!node || draft.blocked || collectionId(node, snapshot.cardIds)) return;
      if (!options.token) { ports.error(t("请先登录后收藏")); return; }
      const operation = {}, epoch = generation;
      const valid = () => current() && generation === epoch && action === operation;
      action = operation; publish(snapshot.cardIds, nodeId);
      try {
        if (!valid()) return;
        const captureId = captureIdFromSourceTerm(node.sourceTerm);
        if (!draft.persistedNodeIds.includes(nodeId)) {
          if (!ports.save) throw new Error(t("请先保存画布后再收藏"));
          ports.notice(t("正在先保存新节点，再收藏为个人卡片…"));
          const saved = await ports.save({ title: draft.title, nodes: draft.nodes, edges: draft.edges });
          if (!valid()) return;
          if (!saved) throw new Error(t("新节点保存失败，请重试"));
          const savedNode = saved.nodes.find(item => item.id === nodeId);
          if (!savedNode) throw new Error(t("新节点保存后未找到，请重试"));
          node = savedNode; options.ports().applySaved(saved);
        }
        if (!valid()) return;
        const card = canvasCard(node);
        const input: CanvasCardCreateInput = {
          capture_id: captureId, title: card.title, summary: card.summary || card.title,
          content: card.content || card.title, media: (card.media ?? []).map(item => cardMediaSchema.parse(item)), personal_understanding: "",
          original_text: node.sourceTerm || node.title, ai_answer: node.subtitle || node.title,
          expanded_explanation: node.content || node.title, source_type: "canvas", source_title: draft.title,
          source_context_snippet: node.content, ai_tags: [ports.label(node.type)], difficulty_level: "intermediate",
          project_id: options.canvasId, source_node_id: node.id
        };
        const result = await options.transport.create(input);
        if (!valid()) return;
        options.ports().collected(nodeId, result.card_id);
        if (!valid()) return;
        publish(new Map(snapshot.cardIds).set(nodeId, result.card_id));
        if (!valid()) return;
        void refresh(true);
        options.ports().applyCollected(nodeId, result.card_id);
        if (valid()) options.ports().notice(result.already_collected
          ? t("这条解释已经收藏，已同步当前状态") : t("已收藏为个人卡片；画布节点与收藏卡片会保持一致"));
      } catch (error) {
        if (valid()) options.ports().error(error instanceof Error ? error.message : t("收藏失败"));
      } finally {
        if (action === operation) { action = undefined; publish(snapshot.cardIds, ""); }
      }
    }
  };
}
