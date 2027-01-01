import { z } from "zod";

export const MODEL_REVIEW_CONTRACT_VERSION = 1 as const;
export const MODEL_REVIEW_METRICS = [
  "cost", "long_context", "knowledge_effectiveness", "inference_speed",
  "coding_ability", "multimodal_ability", "stability", "multi_turn_resilience"
] as const;
export type ModelReviewMetric = typeof MODEL_REVIEW_METRICS[number];

export const modelReviewScoreSchema = z.number().int().min(1).max(10);
const inputScores = Object.fromEntries(MODEL_REVIEW_METRICS.map(metric => [metric, modelReviewScoreSchema])) as Record<ModelReviewMetric, typeof modelReviewScoreSchema>;
export const modelReviewScoresSchema = z.object(inputScores);
export type ModelReviewScores = z.infer<typeof modelReviewScoresSchema>;

export const modelReviewRequestSchema = z.object({
  model_id: z.string().min(1).max(160),
  model_label: z.string().min(1).max(200).optional(),
  provider: z.string().min(1).max(100).optional(),
  include_in_public: z.boolean().default(true),
  scores: modelReviewScoresSchema
});
export type ModelReviewRequest = z.infer<typeof modelReviewRequestSchema>;
export type ModelReviewRequestInput = z.input<typeof modelReviewRequestSchema>;

export const modelReviewModelSchema = z.object({
  id: z.string(), label: z.string(), provider: z.string(), supports_images: z.boolean().optional()
});
export type ModelReviewModel = z.infer<typeof modelReviewModelSchema>;

// Aggregates contain decimals; legacy NULL metric columns are emitted as zero.
// These are display values, not valid input scores for a new submission.
const aggregateScore = z.number().min(0).max(10);
const outputScores = Object.fromEntries(MODEL_REVIEW_METRICS.map(metric => [metric, aggregateScore])) as Record<ModelReviewMetric, typeof aggregateScore>;
export const modelReviewDisplayScoresSchema = z.object(outputScores);
export const modelReviewSummarySchema = modelReviewModelSchema.extend({
  review_count: z.number().int().nonnegative(),
  averages: modelReviewDisplayScoresSchema.nullable(),
  my_review: modelReviewDisplayScoresSchema.nullable(),
  my_review_included: z.boolean()
});
export type ModelReviewSummary = z.infer<typeof modelReviewSummarySchema>;
export const modelReviewListSchema = z.object({ models: z.array(modelReviewSummarySchema) });
export type ModelReviewList = z.infer<typeof modelReviewListSchema>;
export const modelReviewSaveResponseSchema = z.object({ ok: z.literal(true) });
export type ModelReviewSaveResponse = z.infer<typeof modelReviewSaveResponseSchema>;
