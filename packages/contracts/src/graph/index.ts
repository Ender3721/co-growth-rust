import { z } from "zod";
import { cardMediaSchema } from "../card-editor/index.js";
import { canvasConnectionSchema } from "./objects.js";
export * from "./objects.js";
export * from "./document.js";
export * from "./directory.js";
export * from "./flow.js";
export { makeCanvasDelta, restoreCanvasDelta, type CanvasGraphDelta } from "./delta.js";

export const CANVAS_RELATION_LABEL_LIMIT = 255;
export const LINKED_RELATION_LABEL_LIMIT = 240;

// A transcript entry carries its attribution in question and the quoted text in answer.
// Omitting kind retains the original user/assistant exchange on the wire.
export const canvasConversationTurnSchema = z.object({
  kind: z.literal("transcript").optional(),
  question: z.string().min(1).max(4000),
  answer: z.string().min(1).max(100000),
  segment_start: z.boolean()
});
export type CanvasConversationTurnText = z.infer<typeof canvasConversationTurnSchema>;

const canvasId = z.string().min(1).max(64);
export const canvasAgentIdentitySchema = z.object({ id:z.string().uuid(), name:z.string().max(120), display_no:z.number().int().positive().optional(), canvas_id:canvasId.optional() });
export function agentDisplayNumber(value:number) { return `A-${String(value).padStart(3,"0")}`; }
export type CanvasAgentIdentity = z.infer<typeof canvasAgentIdentitySchema>;
export const listenerPolicySchema = z.object({
  mode:z.enum(["prompt","pause","off"]).default("prompt"),
  context_percent:z.number().int().min(1).max(100).default(80),
  output_chars:z.number().int().min(1000).max(1000000).default(32000)
});
export type ListenerPolicy = z.infer<typeof listenerPolicySchema>;
const linkedId = z.string().trim().min(1).max(120);

// Older clients omit directed. New edges default to directed, and updates can
// distinguish omission from an explicit change back to a directed edge.
export const canvasEdgeSchema = canvasConnectionSchema.extend({
  id: canvasId.optional(),
  source: canvasId,
  target: canvasId,
  label: z.string().max(CANVAS_RELATION_LABEL_LIMIT).default(""),
  description: z.string().optional(),
  directed: z.boolean().optional()
});
export const linkedGraphEdgeSchema = canvasEdgeSchema.omit({role:true,mergeTarget:true}).extend({
  id: linkedId, source: linkedId, target: linkedId,
  label: z.string().max(LINKED_RELATION_LABEL_LIMIT).optional()
});
export type LinkedGraphEdge = z.infer<typeof linkedGraphEdgeSchema>;
export type CanvasEdge = z.infer<typeof canvasEdgeSchema> & { id: string; created_at?: string };

// Stable wire format for building a graph, saving changes and importing
// analyzed material. Editing state and graph permissions stay with the caller.
export const reverseRagTypes = ["knowledge", "engineering", "experience", "personality", "learning", "work_orientation", "basic_info", "speech_style"] as const;
export const linkedGraphKinds = ["build", "conversation", "document"] as const;
export const linkedGraphNodeSchema = z.object({
  id: linkedId,
  title: z.string().trim().min(1),
  content: z.string().max(100000).default(""),
  summary: z.string().max(12000).default(""),
  tags: z.array(z.string().trim().min(1).max(80)).max(100).default([]),
  card_type: z.enum(reverseRagTypes),
  card_id: z.string().uuid().nullable().optional(),
  media: z.array(cardMediaSchema).max(100).optional(),
  x: z.number().finite().min(-1000000).max(1000000).default(0),
  y: z.number().finite().min(-1000000).max(1000000).default(0),
  source_role: z.string().max(80).optional()
}).strip();
export const linkedGraphInputSchema = z.object({
  title: z.string().trim().min(1).max(240),
  kind: z.enum(linkedGraphKinds),
  team_id: z.string().uuid().optional(),
  nodes: z.array(linkedGraphNodeSchema).min(1).max(100),
  edges: z.array(linkedGraphEdgeSchema).max(200),
  source: z.record(z.unknown()).default({}),
  classification_feedback: z.record(z.unknown()).optional()
}).strip();
export type LinkedGraphNode = z.infer<typeof linkedGraphNodeSchema>;
export type LinkedGraphInput = z.infer<typeof linkedGraphInputSchema>;
export type LinkedGraphKind = LinkedGraphInput["kind"];
