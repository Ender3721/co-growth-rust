import { canvasImageContextText } from "./canvasSourceImages";
import { canvasQuestionImages } from "./canvasChatImages";
import { objectOf, isCanvasContentNode, hasCanvasContext } from "./canvasObjects";
import { sharedAiCanvasPair } from "./sharedAiCanvasLayout";
import { presentationOf } from "./canvasPresentation";
import { defaultSpeakerSides, type MessageAttribution, type SpeakerSide } from "./conversationSpeakers";
import type { CanvasConversationTurnText } from "@co-growth/contracts/graph";
import type { ChatImage } from "./chatImages";
import { t } from "./i18n";
import type { CanvasEdge, CanvasNode } from "./types";

export type ConversationOrderBasis = "parent" | "edge" | "position";

export type ReconstructedConversationTurn = {
  id: string;
  question: string;
  answer: string;
  /** Plain card reading, without inventing user/assistant roles. */
  content?: string;
  speaker?: MessageAttribution;
  assistantName?: string;
  images?: ChatImage[];
  depth: number;
  parentId?: string;
  basis: ConversationOrderBasis;
  relationLabel: string;
  createdAt?: string;
  nodeType: CanvasNode["type"];
};

export type ReconstructedConversation = {
  turns: ReconstructedConversationTurn[];
  selectedCount: number;
  parentFieldCount: number;
  edgeRelationCount: number;
  rootCount: number;
  branchCount: number;
};

type ParentAssignment = {
  parentId: string;
  basis: "parent" | "edge";
  relationLabel: string;
};

export const isConversationNode = (node: CanvasNode) => isCanvasContentNode(node) && (!objectOf(node) || hasCanvasContext(node));

export function reconstructCanvasConversation(nodes: CanvasNode[], edges: CanvasEdge[]): ReconstructedConversation {
  const selectedNodes = nodes.filter(isConversationNode);
  const nodeById = new Map(selectedNodes.map((node) => [node.id, node]));
  const selectedIds = new Set(nodeById.keys());
  const parentByChild = new Map<string, ParentAssignment>();

  for (const node of [...selectedNodes].sort(compareNodes)) {
    const parentId = node.parentNodeId;
    if (!parentId || parentId === node.id || !selectedIds.has(parentId)) continue;
    if (wouldCreateCycle(node.id, parentId, parentByChild)) continue;
    parentByChild.set(node.id, { parentId, basis: "parent", relationLabel: t("父子字段") });
  }

  const selectedEdges = edges
    .filter((edge) => selectedIds.has(edge.source) && selectedIds.has(edge.target) && edge.source !== edge.target)
    .sort(compareEdges);
  for (const edge of selectedEdges) {
    if (parentByChild.has(edge.target) || wouldCreateCycle(edge.target, edge.source, parentByChild)) continue;
    parentByChild.set(edge.target, {
      parentId: edge.source,
      basis: "edge",
      relationLabel: edge.label?.trim() || t("有向关系")
    });
  }

  const childrenByParent = new Map<string, CanvasNode[]>();
  for (const node of selectedNodes) {
    const assignment = parentByChild.get(node.id);
    if (!assignment) continue;
    childrenByParent.set(assignment.parentId, [...(childrenByParent.get(assignment.parentId) ?? []), node]);
  }
  for (const children of childrenByParent.values()) children.sort((a,b) => comparableTime(a.createdAt)-comparableTime(b.createdAt) || compareNodes(a,b));

  const roots = selectedNodes.filter((node) => !parentByChild.has(node.id)).sort(compareNodes);
  const ordered: Array<{ node: CanvasNode; depth: number }> = [];
  const visited = new Set<string>();
  const visit = (node: CanvasNode, depth: number) => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    ordered.push({ node, depth });
    for (const child of childrenByParent.get(node.id) ?? []) visit(child, depth + 1);
  };
  for (const root of roots) visit(root, 0);
  for (const remaining of selectedNodes.filter((node) => !visited.has(node.id)).sort(compareNodes)) visit(remaining, 0);

  // Older WeChat imports encoded the source header in both the subtitle and body.
  const legacy = new Map<string, { speaker: string; timestamp: string; content: string }>();
  for (const { node } of ordered) {
    if (node.type !== "note" || presentationOf(node)?.conversationMessage || !node.subtitle?.startsWith("微信 · ")) continue;
    const timestamp = node.subtitle.slice("微信 · ".length);
    const speaker = node.content.split("\n", 1)[0];
    const header = `${speaker}\n${timestamp}\n\n`;
    if (speaker && timestamp && node.content.startsWith(header)) legacy.set(node.id, { speaker, timestamp, content: node.content.slice(header.length) });
  }
  const legacySides = defaultSpeakerSides([...new Set([...legacy.values()].map(message => message.speaker))]);
  const turns = ordered.map(({ node, depth }) => {
    const assignment = parentByChild.get(node.id);
    const importedPair = sharedAiCanvasPair(node);
    const old = legacy.get(node.id);
    const stored = presentationOf(node)?.conversationMessage;
    const speaker = stored && typeof stored.speaker === "string" && typeof stored.timestamp === "string" && (stored.side === "left" || stored.side === "right")
      ? stored : old && { speaker: old.speaker, timestamp: old.timestamp, side: legacySides.get(old.speaker)! };
    const messageBody = old?.content ?? node.content;
    const assistantName = importedPair && /^(.*?) · (?:分享对话|Shared conversation)$/.exec(node.subtitle ?? "")?.[1];
    const originalQuestion = node.type === "qa" && node.sourceTerm && !/^(?:capture|page):/.test(node.sourceTerm) ? node.sourceTerm.trim() : "";
    const images = canvasQuestionImages(node);
    return {
      id: node.id,
      question: speaker ? [speaker.speaker, speaker.timestamp].filter(Boolean).join(" · ") : importedPair?.question || originalQuestion || node.title.trim() || node.sourceTerm?.trim() || t("未命名问题"),
      answer: speaker ? messageBody : importedPair?.answer || node.content.trim() || t("（这张卡片没有可还原的回答正文）"),
      ...(speaker ? { speaker, content: messageBody } : !importedPair && node.type !== "qa" ? { content: mergeCardReading(node.title, node.content) } : {}),
      ...(assistantName && !/^(?:文本|Text)$/i.test(assistantName) ? { assistantName } : {}),
      depth,
      parentId: assignment?.parentId,
      basis: assignment?.basis ?? "position",
      relationLabel: assignment?.relationLabel ?? t("画布位置"),
      createdAt: node.createdAt,
      ...(images.length ? { images } : {}),
      nodeType: node.type
    } satisfies ReconstructedConversationTurn;
  });

  return {
    turns,
    selectedCount: selectedNodes.length,
    parentFieldCount: [...parentByChild.values()].filter((assignment) => assignment.basis === "parent").length,
    edgeRelationCount: [...parentByChild.values()].filter((assignment) => assignment.basis === "edge").length,
    rootCount: roots.length || (selectedNodes.length ? 1 : 0),
    branchCount: [...childrenByParent.values()].filter((children) => children.length > 1).length
  };
}

export function conversationForRequest(conversation: ReconstructedConversation) {
  return conversation.turns.map((turn,index)=>({
    question:canvasImageContextText(turn.question),answer:canvasImageContextText(turn.answer),
    ...(turn.speaker ? { kind: "transcript" as const } : {}),
    segment_start:index>0&&turn.parentId!==conversation.turns[index-1].id
  } satisfies CanvasConversationTurnText));
}

type DisplayMessage = { name?: string; side?: SpeakerSide; text: string; plain?: boolean; timestamp?: string; images?: ChatImage[] };
export function conversationMessages(turn: ReconstructedConversationTurn): DisplayMessage[] {
  if (turn.speaker) return [{ name: turn.speaker.speaker, side: turn.speaker.side, timestamp: turn.speaker.timestamp, text: turn.content ?? turn.answer, plain: true, images: turn.images }];
  if (turn.content !== undefined) return [{ text: turn.content, images: turn.images }];
  return [{ name: t("用户"), side: "right", text: turn.question, plain: true, images: turn.images }, { name: turn.assistantName ?? "AI", side: "left", text: turn.answer }];
}

export function conversationAsText(conversation: ReconstructedConversation) {
  return conversation.turns.map((turn, index) => turn.speaker
    ? (turn.speaker.timestamp ? `${turn.speaker.speaker}\n${turn.speaker.timestamp}\n\n` : `${turn.speaker.speaker}：`) + turn.answer
    : turn.content !== undefined ? turn.content : [
    t("## {0}. 用户", index + 1),
    turn.question,
    ...(turn.images?.length ? [t("附图 {0} 张", turn.images.length)] : []),
    "",
    `### ${turn.assistantName ?? "AI"}`,
    turn.answer
  ].join("\n")).join("\n\n");
}

/** Remove only a repeated opening title; preserve the body's Markdown and later repetitions. */
export function mergeCardReading(title: string, content: string) {
  const heading = title.trim(), body = content.trim();
  if (!heading) return body;
  if (!body) return heading;
  const plainHeading = heading.replace(/^#{1,6}\s+/, "").replace(/\*\*|__/g, "").replace(/\s+/g, "");
  const opening = body.replace(/^#{1,6}\s+/, "").replace(/\*\*|__/g, "").replace(/\s+/g, "");
  return plainHeading && opening.startsWith(plainHeading) ? body : `${heading}\n\n${body}`;
}

function compareNodes(left: CanvasNode, right: CanvasNode) {
  return Number(left.y || 0) - Number(right.y || 0)
    || Number(left.x || 0) - Number(right.x || 0)
    || left.id.localeCompare(right.id);
}

function compareEdges(left: CanvasEdge, right: CanvasEdge) {
  return relationPriority(left.label) - relationPriority(right.label)
    || comparableTime(left.created_at) - comparableTime(right.created_at)
    || left.id.localeCompare(right.id);
}

function comparableTime(value?: string) {
  if (!value) return Number.MAX_SAFE_INTEGER;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : Number.MAX_SAFE_INTEGER;
}

function relationPriority(label: string) {
  return /^(ask|追问|问答)$/i.test(label.trim()) ? 0 : 1;
}

function wouldCreateCycle(childId: string, parentId: string, parentByChild: Map<string, ParentAssignment>) {
  let cursor: string | undefined = parentId;
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor)) {
    if (cursor === childId) return true;
    seen.add(cursor);
    cursor = parentByChild.get(cursor)?.parentId;
  }
  return false;
}
