import { libraryCard, type CardNode } from "../graph-structure";
import type { Card } from "../../types";

// Content and geometry are editable fields. Keep the wire categories, tags
// and attribution derived from the exact schema accepted by the API.
import { reverseRagTypes, type LinkedGraphEdge, type LinkedGraphKind, type LinkedGraphNode as GraphWireNode } from "@co-growth/contracts/graph";
type ReverseRagType = GraphWireNode["card_type"];
export type { LinkedGraphEdge, LinkedGraphKind } from "@co-growth/contracts/graph";
export type LinkedGraphNode = CardNode & Pick<GraphWireNode, "tags" | "card_type" | "source_role">;
export type LinkedGraph = { team_id?: string; owner_id?: string; permission?: "owner" | "admin" | "editor" | "viewer"; can_delete?: boolean; id: string; title: string; kind: LinkedGraphKind; version: number; nodes: LinkedGraphNode[]; edges: LinkedGraphEdge[]; source: Record<string, unknown>; classification_feedback?: Record<string, unknown>; collected: boolean; created_at?: string; updated_at?: string };
export type LinkedGraphSummary = { team_id?: string; owner_id?: string; permission?: "owner" | "admin" | "editor" | "viewer"; can_delete?: boolean; id: string; title: string; kind: LinkedGraphKind; version: number; node_count: number; collected: boolean; updated_at: string; preview_nodes?: Array<Pick<LinkedGraphNode, "id" | "title" | "card_type" | "x" | "y">>; preview_edges?: Array<Pick<LinkedGraphEdge, "source" | "target">> };
export type LinkedGraphDraftNode = LinkedGraphNode & { group: string; original_group?: string; original_card_type?: string };
export type LinkedGraphAnalysis = { title: string; nodes: LinkedGraphDraftNode[]; edges: LinkedGraphEdge[]; groups: Array<{ id: string; title: string }>; source: Record<string, unknown>; analysis_feedback: Record<string, unknown>; receipt?: string; warning?: string };

export function linkedGraphId() { return crypto.randomUUID(); }
export {linkedGraphConnected,linkedGraphChain,linkedGraphRegroup,linkedGraphKeepConversationTogether} from "./connectivity";
export function linkedGraphCardNode(card: Card, index: number): LinkedGraphNode {
  return { ...libraryCard(card, linkedGraphId(), (index % 4) * 270, Math.floor(index / 4) * 160),
    tags: card.tags || [], card_type: reverseRagTypes.includes(card.card_type as ReverseRagType) ? card.card_type as ReverseRagType : "knowledge" };
}
