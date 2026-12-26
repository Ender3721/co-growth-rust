import type { ChatImage } from "./chatImages";
import type { CanvasNode } from "./types";
import { canvasImageContextText } from "./canvasSourceImages";
import { sharedAiCanvasPair } from "./sharedAiCanvasLayout";

export type FollowUpMessage = { role: "user" | "assistant"; content: string; images?: ChatImage[] };
const MAX_MESSAGES = 24;
const MAX_CONTENT = 24000;
const MAX_HISTORY = 48000;
const FAILED_GENERATION_LABELS = new Set([
  "生成失败", "追问回答 · 生成失败", "独立问答 · 生成失败",
  "Generation failed", "Follow-up · Failed", "Standalone Q&A · Failed"
]);
function questionText(node: CanvasNode) {
  const term = node.sourceTerm?.trim();
  return term && !/^(?:capture|page):/.test(term) ? term : node.title.trim();
}

/** Default to the addressed card; ancestor history requires an explicit opt-in. */
export function canvasFollowUpContext(nodeId: string, nodes: CanvasNode[], excludedIds = new Set<string>(), includeHistory = false) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const selected = byId.get(nodeId);
  if (!selected) return { selectedText: "", sourceContextSnippet: "", conversationHistory: [] as FollowUpMessage[] };
  const chain: CanvasNode[] = [];
  const visited = new Set<string>();
  let current: CanvasNode | undefined = selected;
  let source: CanvasNode | undefined;
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    if (current.type !== "qa" && current.type !== "explanation") { source = current; break; }
    if (!current.generation && !excludedIds.has(current.id) && !FAILED_GENERATION_LABELS.has(current.subtitle || "") && current.content.trim()) chain.unshift(current);
    current = includeHistory && current.parentNodeId ? byId.get(current.parentNodeId) : undefined;
  }
  const pairs = chain.map(node => [
    { role: "user" as const, content: canvasImageContextText(questionText(node)).slice(0, 4000) },
    { role: "assistant" as const, content: canvasImageContextText(sharedAiCanvasPair(node)?.answer ?? node.content).trim().slice(0, MAX_CONTENT) }
  ]).filter(pair => pair.every(message => message.content));
  if (pairs[0]) pairs[0][1].content = pairs[0][1].content.slice(0, 20000 - pairs[0][0].content.length);
  let total = pairs.reduce((sum, pair) => sum + pair[0].content.length + pair[1].content.length, 0);
  while (pairs.length > 1 && (pairs.length * 2 > MAX_MESSAGES || total > MAX_HISTORY)) {
    // Retain the original exchange and discard the oldest intermediate exchange.
    const removed = pairs.splice(1, 1)[0];
    total -= removed[0].content.length + removed[1].content.length;
  }
  const first = chain[0] || selected;
  const selectedMaterial = !selected.generation && !excludedIds.has(selected.id) && !FAILED_GENERATION_LABELS.has(selected.subtitle || "") ? selected.content : "";
  return {
    selectedText: (questionText(first) || selected.title).slice(0, 4000),
    sourceContextSnippet: canvasImageContextText(source?.content || (chain.length ? "" : selectedMaterial)).slice(0, 12000),
    conversationHistory: pairs.flat()
  };
}
