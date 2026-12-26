import { t } from "./i18n";
import type { CanvasEdge, CanvasNode } from "./types";
import type { ShareImportResponse } from "@co-growth/contracts/share-import";
import { defaultSpeakerSides, type SpeakerMessage, type SpeakerSide } from "./conversationSpeakers";
import { withPresentation } from "./canvasPresentation";

export type SharedAiCanvasDirection = "right" | "down";

export type SharedAiParseResponse = ShareImportResponse;

export function buildSpeakerCanvasStructure(
  messages: SpeakerMessage[], sides: ReadonlyMap<string, SpeakerSide>,
  origin: { x: number; y: number }, direction: SharedAiCanvasDirection = "down",
  idFactory: () => string = () => crypto.randomUUID(), timestamp = new Date().toISOString(), provider = ""
): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const nodes: CanvasNode[] = [], edges: CanvasEdge[] = [];
  const baseTime = Date.parse(timestamp);
  for (const [index, message] of messages.entries()) {
    if (message.content.length > 100_000) throw new Error(t("单条消息正文超过画布容量，请拆分后导入。"));
    const parent = nodes[index - 1], id = idFactory();
    const createdAt = Number.isFinite(baseTime) ? new Date(baseTime + index).toISOString() : timestamp;
    nodes.push(withPresentation({
      id, type: "note", title: message.speaker, subtitle: [provider, message.timestamp].filter(Boolean).join(" · "),
      content: message.content, comment: "", parentNodeId: parent?.id, locked: true,
      x: origin.x + (direction === "right" ? index * 440 : 0),
      y: origin.y + (direction === "down" ? index * 560 : 0), width: 360,
      ...(direction === "down" ? { height: 480 } : {}), createdAt, updatedAt: createdAt
    }, { conversationMessage: { speaker: message.speaker, timestamp: message.timestamp, side: sides.get(message.speaker) ?? "left" } }));
    if (parent) edges.push({ id: idFactory(), source: parent.id, target: id, label: t("下一条") });
  }
  return { nodes, edges };
}

export function buildSharedAiCanvasStructure(
  conversation: Pick<SharedAiParseResponse, "provider" | "pairs" | "messages"> & { sides?: ReadonlyMap<string, SpeakerSide> },
  origin: { x: number; y: number },
  direction: SharedAiCanvasDirection = "down",
  idFactory: () => string = () => crypto.randomUUID(),
  timestamp: string = new Date().toISOString()
): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const nodes: CanvasNode[] = [];
  const edges: CanvasEdge[] = [];
  if (conversation.messages?.length) {
    const names = [...new Set(conversation.messages.map(message => message.speaker))];
    return buildSpeakerCanvasStructure(conversation.messages, conversation.sides ?? defaultSpeakerSides(names), origin, direction, idFactory, timestamp, conversation.provider);
  }
  for (let index = 0; index < conversation.pairs.length; index += 1) {
    const pair = conversation.pairs[index];
    const question = pair.question.trim(), answer = pair.answer.trim();
    const content = `${t("## 提问")}\n\n${question}\n\n${t("## 回答")}\n\n${answer}`;
    if (content.length > 100_000) throw new Error(t("单组问答正文超过画布容量，请拆分后导入。"));
    const parent = nodes[index - 1];
    const id = idFactory();
    const baseTime = Date.parse(timestamp);
    const createdAt = Number.isFinite(baseTime) ? new Date(baseTime + index).toISOString() : timestamp;
    nodes.push({
      id,
      type: "qa",
      title: question.slice(0, 4000),
      subtitle: t("{0} · 分享对话", conversation.provider),
      content,
      comment: "",
      media: [],
      sourceTerm: question,
      parentNodeId: parent?.id,
      locked: true,
      x: origin.x + (direction === "right" ? index * 440 : 0),
      y: origin.y + (direction === "down" ? index * 560 : 0),
      width: 360,
      ...(direction === "down" ? { height: 480 } : {}),
      createdAt,
      updatedAt: createdAt
    });
    if (parent) edges.push({ id: idFactory(), source: parent.id, target: id, label: "ask" });
  }
  return { nodes, edges };
}

/** Reconstruct from the full source question even if the visible title was edited or length-limited. */
export function sharedAiCanvasPair(node: CanvasNode) {
  const question = node.sourceTerm?.trim();
  if (node.type !== "qa" || !question) return undefined;
  const heading = /^(## (?:提问|Question)\n\n)/.exec(node.content)?.[0];
  if (!heading || !node.content.startsWith(heading + question)) return undefined;
  const rest = node.content.slice(heading.length + question.length);
  const answerHeading = /^\n\n## (?:回答|Answer)\n\n/.exec(rest)?.[0];
  return answerHeading ? { question, answer: rest.slice(answerHeading.length) } : undefined;
}
