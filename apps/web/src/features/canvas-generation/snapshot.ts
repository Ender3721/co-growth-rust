import { canvasRequestImageError } from "../../canvasChatImages";
import { canvasFollowUpContext } from "../../canvasFollowUp";
import type { CanvasNode } from "../../types";

export type CanvasGenerationKind = "explain" | "follow-up" | "standalone" | "conversation";
export type CanvasGeneration = {
  version: 1;
  kind: CanvasGenerationKind;
  status: "pending" | "failed" | "stopped";
  partial_answer?: string;
  request: Record<string, unknown>;
};
export type CanvasRetryHint = "saved" | "legacy-branch" | "legacy-source" | "legacy-standalone" | "missing-source" | null;
export type CanvasRetryValidationError =
  | { reason: "question-too-long" | "selection-too-long"; limit: number }
  | { reason: "missing-question" | "missing-source" | "invalid-context" };

const failures = new Set(["生成失败", "追问回答 · 生成失败", "独立问答 · 生成失败", "Generation failed", "Follow-up · Failed", "Standalone Q&A · Failed"]);
const standaloneFailures = new Set(["独立问答 · 生成失败", "Standalone Q&A · Failed"]);

export function canvasGenerationPath(kind: CanvasGenerationKind) {
  switch (kind) {
    case "explain": return "/explain";
    case "follow-up": return "/follow-up";
    case "standalone": return "/canvas-standalone-question";
    case "conversation": return "/canvas-conversation-question";
  }
}

function hasGeneration(node: CanvasNode) {
  const value = node.generation;
  return value?.version === 1 && ["pending", "failed", "stopped"].includes(value.status)
    && ["explain", "follow-up", "standalone", "conversation"].includes(value.kind)
    && value.request && typeof value.request === "object" && !Array.isArray(value.request);
}

export function canvasRetryHint(node: CanvasNode, byId: ReadonlyMap<string, CanvasNode>): CanvasRetryHint {
  if (!['qa', 'explanation'].includes(node.type) || node.cardId || node.collectionCardId) return null;
  if (hasGeneration(node)) return "saved";
  if (!failures.has(node.subtitle || "")) return null;
  const question = (node.sourceTerm || node.title).trim();
  if (!question || /^(capture|page):/.test(question)) return "missing-source";
  if (node.type === "qa" && !node.parentNodeId && standaloneFailures.has(node.subtitle || "")) return "legacy-standalone";
  if (!node.parentNodeId || !byId.has(node.parentNodeId)) return "missing-source";
  return node.type === "explanation" ? "legacy-source" : "legacy-branch";
}

export function canvasGenerationContext(content: string, term: string, limit = 5000) {
  if (content.length <= limit) return content;
  const index = content.toLocaleLowerCase().indexOf(term.toLocaleLowerCase());
  if (index < 0) return content.slice(0, limit);
  const start = Math.max(0, index - Math.floor((limit - term.length) / 2));
  return content.slice(start, start + limit);
}

/** Old releases did not retain selected conversation turns. Their fallback is
 * explicitly labelled as the current branch, never as the original selection. */
export function canvasRetryGeneration(node: CanvasNode, nodes: CanvasNode[], pendingIds = new Set<string>(), includeHistory = false): CanvasGeneration | null {
  const byId = new Map(nodes.map(value => [value.id, value]));
  const hint = canvasRetryHint(node, byId);
  if (!hint || hint === "missing-source") return null;
  if (hint === "saved") {
    const saved=structuredClone(node.generation!);
    // Retry this question's own images, never reactivate historical attachments.
    for(const key of ["conversation_history","turns"])if(Array.isArray(saved.request[key]))
      saved.request[key]=(saved.request[key] as Record<string,unknown>[]).map(({images:_images,...turn})=>turn);
    return saved;
  }
  const question = (node.sourceTerm || node.title).trim();
  if (hint === "legacy-standalone") return { version: 1, kind: "standalone", status: "failed", request: { question, web_search_mode: "auto" } };
  const parent = byId.get(node.parentNodeId!)!;
  if (hint === "legacy-source") return { version: 1, kind: "explain", status: "failed", request: {
    selected_text: question, source_type: "canvas", source_context_snippet: canvasGenerationContext(parent.content, question),
    source_context_method: "canvas_node", use_personal_context: false, web_search_mode: "auto"
  } };
  const context = canvasFollowUpContext(parent.id, nodes, new Set([...pendingIds, node.id]), includeHistory);
  return { version: 1, kind: "follow-up", status: "failed", request: {
    selected_text: context.selectedText, user_question: question, conversation_history: context.conversationHistory,
    source_type: "canvas", source_context_snippet: context.sourceContextSnippet,
    source_context_method: "canvas_node", use_personal_context: true, web_search_mode: "auto"
  } };
}

/** Validate before attaching legacy requests to a node: an invalid snapshot
 * would otherwise make every later save of the whole canvas fail validation. */
export function canvasRetryValidationError(generation: CanvasGeneration): CanvasRetryValidationError | null {
  const request = generation.request;
  const invalid = { reason: "invalid-context" } as const;
  if (!request || typeof request !== "object" || Array.isArray(request)) return invalid;
  if (canvasRequestImageError(request)) return invalid;
  if (!["off", "auto", "always"].includes(String(request.web_search_mode))
    || (request.html_embed_enabled !== undefined && typeof request.html_embed_enabled !== "boolean")
    || (request.model_selected !== undefined && (typeof request.model_selected !== "string" || request.model_selected.length > 120))) return invalid;
  if (generation.kind !== "explain") {
    const question = request[generation.kind === "follow-up" ? "user_question" : "question"];
    if (typeof question !== "string" || !question.trim()) return { reason: "missing-question" };
    const limit = generation.kind === "standalone" ? 4000 : 2000;
    if (question.trim().length > limit) return { reason: "question-too-long", limit };
  }
  if (generation.kind === "standalone") return null;
  if (generation.kind === "conversation") {
    const turns = request.turns;
    if (!Array.isArray(turns) || !turns.length || turns.length > 100) return invalid;
    let total = 0;
    for (const turn of turns) {
      if (!turn || typeof turn !== "object" || typeof turn.question !== "string" || !turn.question.length || turn.question.length > 4000
        || (turn.kind !== undefined && turn.kind !== "transcript")
        || typeof turn.answer !== "string" || !turn.answer.length || turn.answer.length > 100000 || typeof turn.segment_start !== "boolean") return invalid;
      total += turn.question.length + turn.answer.length;
    }
    return total > 200000 ? invalid : null;
  }
  if (typeof request.selected_text !== "string" || !request.selected_text.trim()) return { reason: "missing-source" };
  if (request.selected_text.length > 4000) return { reason: "selection-too-long", limit: 4000 };
  if (request.source_type !== "canvas" || request.source_context_method !== "canvas_node" || typeof request.use_personal_context !== "boolean"
    || typeof request.source_context_snippet !== "string" || request.source_context_snippet.length > 12000) return invalid;
  if (generation.kind === "explain") return null;
  const history = request.conversation_history;
  if (!Array.isArray(history) || history.length > 24 || history.length % 2 !== 0) return invalid;
  let total = 0;
  for (const [index, message] of history.entries()) {
    if (!message || typeof message !== "object" || message.role !== (index % 2 ? "assistant" : "user")
      || typeof message.content !== "string" || !message.content.trim() || message.content.trim().length > 24000) return invalid;
    total += message.content.trim().length;
  }
  return total > 48000 ? invalid : null;
}

export function canvasFailureDisplayContent(node: CanvasNode) {
  if (!failures.has(node.subtitle || "")) return node.content;
  const obsoleteHints = [
    "可以回到原卡片重新提交这个问题。", "可以回到原文卡片再次点击“解释划词”重试。", "请在画布空白处右键，重新发起这个问题。",
    "Return to the original card to submit the question again.", 'Return to the original card and click "Explain selection" to retry.',
    "Right-click an empty area of the canvas to ask this question again."
  ];
  const suffix = obsoleteHints.find(text => node.content.endsWith("\n\n" + text));
  return suffix ? node.content.slice(0, -(suffix.length + 2)) : node.content;
}
