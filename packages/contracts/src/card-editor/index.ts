import { z } from "zod";
import { cardMediaSchema } from "./media.js";
export { cardMediaSchema, type CardMedia } from "./media.js";

export const CARD_EDITOR_CONTRACT_VERSION = 1 as const;
// Card families can be extended on the server; the editor's visible choices are local UI state.
export const cardTypeSchema = z.string().trim().regex(/^[a-z][a-z0-9_]{0,39}$/);
export const cardSourceSchema = z.object({
  type: z.string().max(40).default("manual"),
  url: z.string().max(2048).nullable().optional(),
  title: z.string().max(500).nullable().optional(),
  reference: z.string().max(4000).nullable().optional()
});
export const profileDataSchema = z.record(z.unknown()).refine((value) => JSON.stringify(value).length <= 50000, "profile_data_too_large");

// Only the editor's POST fields. The API composes these into its broader create
// schema without removing capture, agent, search-source or canvas-linking inputs.
export const cardEditorCreateRequestSchema = z.object({
  defer_metadata: z.boolean().default(false),
  team_id: z.string().uuid().optional(),
  media: z.array(cardMediaSchema).default([]),
  card_type: cardTypeSchema.default("knowledge"),
  title: z.string().max(4000).default(""),
  summary: z.string().max(12000).optional(),
  content: z.string().max(100000).optional(),
  personal_understanding: z.string().max(50000).optional(),
  tags: z.array(z.string().max(80)).max(100).default([]),
  relations: z.array(z.unknown()).max(100).default([]),
  source: cardSourceSchema.optional(),
  profile_data: profileDataSchema.default({}),
  knowledge_mastery: z.number().min(0).max(100).default(0),
  original_text: z.string().max(12000).default(""),
  ai_answer: z.string().optional(),
  source_url: z.string().max(2048).optional(),
  source_type: z.string().max(40).default("webpage")
});
export type CardEditorCreateInput = z.input<typeof cardEditorCreateRequestSchema>;
export type CardEditorCreateRequest = z.output<typeof cardEditorCreateRequestSchema>;

// Canvas collection adds provenance to the same card-create input. The API also
// uses these fields individually so its established validation order is retained.
export const cardCanvasSourceFieldsSchema = z.object({
  capture_id: z.string().uuid().optional(),
  expanded_explanation: z.string().optional(),
  source_title: z.string().max(500).optional(),
  source_context_snippet: z.string().optional(),
  ai_tags: z.array(z.string()).default([]),
  difficulty_level: z.enum(["beginner", "intermediate", "advanced", "expert"]).default("beginner"),
  project_id: z.string().max(64).optional(),
  source_node_id: z.string().max(64).optional()
});
export const canvasCardCreateRequestSchema = cardEditorCreateRequestSchema.extend(cardCanvasSourceFieldsSchema.shape);
export type CanvasCardCreateInput = z.input<typeof canvasCardCreateRequestSchema>;
export type CanvasCardCreateRequest = z.output<typeof canvasCardCreateRequestSchema>;

// This is the server's collection read model, not the UI's temporary map/lock.
// Node identifiers may be imported names rather than UUIDs.
export const canvasCollectionStatusResponseSchema = z.object({
  collections: z.array(z.object({ node_id: z.string(), card_id: z.string(), linked: z.boolean() }))
});
export type CanvasCollectionStatusResponse = z.infer<typeof canvasCollectionStatusResponseSchema>;

const selectedCards = z.object({
  team_id: z.string().uuid(),
  card_ids: z.array(z.string().uuid().transform(id => id.toLowerCase())).min(1).max(50000)
    .transform(ids => [...new Set(ids)])
});
export const canvasCardSelectionRequestSchema = z.discriminatedUnion("mode", [
  selectedCards.extend({ mode: z.literal("create"), title: z.string().trim().min(1).max(255), request_id: z.string().uuid() }),
  selectedCards.extend({ mode: z.literal("add"), project_id: z.string().min(1).max(64) })
]);
export const canvasCardSelectionResultSchema = z.object({
  project_id: z.string().min(1).max(64), title: z.string(),
  added: z.number().int().nonnegative(), existing: z.number().int().nonnegative()
});
export type CanvasCardSelection = z.infer<typeof canvasCardSelectionRequestSchema>;
export type CanvasCardSelectionResult = z.infer<typeof canvasCardSelectionResultSchema>;

// This is a patch, not create.partial(): omitted fields preserve stored values;
// a supplied null understanding is accepted and interpreted by the transaction.
export const cardEditorUpdateRequestSchema = z.object({
  media: z.array(cardMediaSchema).optional(),
  expected_version: z.number().int().positive(),
  operation_id: z.string().uuid().toLowerCase().optional(),
  card_type: cardTypeSchema.optional(),
  title: z.string().min(1).max(4000).optional(),
  summary: z.string().max(12000).optional(),
  content: z.string().max(100000).optional(),
  personal_understanding: z.string().max(50000).nullable().optional(),
  tags: z.array(z.string().max(80)).max(100).optional(),
  relations: z.array(z.unknown()).max(100).optional(),
  source: cardSourceSchema.optional(),
  profile_data: profileDataSchema.optional(),
  knowledge_mastery: z.number().min(0).max(100).optional(),
  change_summary: z.string().max(500).optional()
}).refine(patch => patch.operation_id === undefined || patch.content !== undefined, {
  path: ["content"], message: "card_operation_requires_content"
});
export type CardEditorUpdateInput = z.input<typeof cardEditorUpdateRequestSchema>;
export type CardEditorUpdateRequest = z.output<typeof cardEditorUpdateRequestSchema>;

export const cardEditorCreateResponseSchema = z.object({
  card_id: z.string().uuid(), version: z.number().int().positive(), already_collected: z.boolean()
});
export type CardEditorCreateResponse = z.infer<typeof cardEditorCreateResponseSchema>;
export const cardEditorUpdateResponseSchema = z.object({
  ok: z.literal(true), card_id: z.string().uuid(), version: z.number().int().positive()
});
export type CardEditorUpdateResponse = z.infer<typeof cardEditorUpdateResponseSchema>;
