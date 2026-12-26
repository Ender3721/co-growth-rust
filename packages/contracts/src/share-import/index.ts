import { z } from "zod";

export const shareImportRequestSchema = z.object({ input: z.string().min(1).max(2_000_000), auto_adapt: z.boolean().default(true) });
export const shareParserMetadataSchema = z.object({ mode: z.enum(["builtin", "reused", "generated"]), adapter_id: z.string().optional(), code_hash: z.string().optional() });
export const shareImportResponseSchema = z.object({
  title: z.string(), provider: z.string(), source_url: z.string().nullable(), pair_count: z.number(),
  pairs: z.array(z.object({ question: z.string(), answer: z.string() })),
  message_count: z.number().optional(), messages: z.array(z.object({ speaker: z.string(), timestamp: z.string(), content: z.string() })).optional(),
  parser: shareParserMetadataSchema.optional()
});
export type ShareImportResponse = z.infer<typeof shareImportResponseSchema>;
export type ShareParserMetadata = z.infer<typeof shareParserMetadataSchema>;
export const shareAdapterHistorySchema = z.object({
  adapters: z.array(z.object({ id: z.string(), family: z.string(), code_hash: z.string(), uses: z.number(), updated_at: z.string() })),
  failures: z.array(z.object({ id: z.string(), source: z.string(), status: z.string(), reason: z.string(), attempts: z.number(), updated_at: z.string() }))
});
export type ShareAdapterHistory = z.infer<typeof shareAdapterHistorySchema>;
export const shareAdapterCodeResponseSchema = z.object({ code: z.string(), code_hash: z.string() });
export type ShareAdapterCodeResponse = z.infer<typeof shareAdapterCodeResponseSchema>;
