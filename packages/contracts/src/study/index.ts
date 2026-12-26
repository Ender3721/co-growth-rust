import { z } from "zod";

// Version 1 is the existing HTTP wire format. Additive fields are accepted;
// changing required fields, grade values or request limits is a contract change.
export const STUDY_CONTRACT_VERSION = 1 as const;
export const studyGradeSchema = z.enum(["incorrect", "vague", "partially_correct", "correct", "correct_and_detailed"]);
export type StudyGrade = z.infer<typeof studyGradeSchema>;

export const studyFeedbackSchema = z.object({
  score: z.number().int().min(0).max(100),
  grade: studyGradeSchema,
  feedback: z.string(),
  strengths: z.array(z.string()),
  gaps: z.array(z.string()),
  review_suggestion: z.string()
});
export type StudyFeedback = z.infer<typeof studyFeedbackSchema>;

export const studyReviewRequestSchema = z.object({
  card_id: z.string().uuid(),
  user_answer: z.string().trim().min(1).max(12000),
  model_selected: z.string().max(120).optional()
});
export type StudyReviewRequest = z.infer<typeof studyReviewRequestSchema>;

export const studyEvaluationSchema = studyFeedbackSchema.extend({
  // Optional on the wire for older consumers/fixtures; current POST returns all three.
  review_id: z.string().optional(),
  question: z.string().optional(),
  user_answer: z.string().optional(),
  card_id: z.string().min(1),
  previous_mastery: z.number().min(0).max(100),
  knowledge_mastery: z.number().min(0).max(100),
  total_attempts: z.number().int().min(1),
  studied_at: z.string(),
  next_review_at: z.string(),
  remaining_quota: z.number().int().nonnegative().nullable()
});
export type StudyEvaluation = z.infer<typeof studyEvaluationSchema>;

export const studyEnabledRequestSchema = z.object({ enabled: z.boolean() });
export type StudyEnabledRequest = z.infer<typeof studyEnabledRequestSchema>;
export const studyEnabledResponseSchema = z.object({
  ok: z.literal(true), card_id: z.string().min(1), study_enabled: z.boolean()
});
export type StudyEnabledResponse = z.infer<typeof studyEnabledResponseSchema>;

export const studyReadingDurationMs = 15_000;
export const studyReadingPoints = 5;
export const studyReadingRequestSchema = z.object({ card_id: z.string().uuid() });
export const studyReadingStartSchema = studyReadingRequestSchema.extend({
  reading_id: z.string().uuid(), duration_ms: z.number().int().positive(), already_read_today: z.boolean().optional()
});
export const studyReadingReceiptSchema = studyReadingStartSchema.omit({ duration_ms: true, already_read_today: true }).extend({
  gained: z.number().int().min(0).max(studyReadingPoints), knowledge_mastery: z.number().int().min(0).max(100)
});
export type StudyReadingStart = z.infer<typeof studyReadingStartSchema>;
export type StudyReadingReceipt = z.infer<typeof studyReadingReceiptSchema>;

export const studyStatisticsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(90),
  utc_offset_minutes: z.coerce.number().int().min(-720).max(840).default(0)
});
export type StudyStatisticsQuery = z.infer<typeof studyStatisticsQuerySchema>;
export const studyDaySchema = z.object({
  day: z.string(), review_count: z.number().int().nonnegative(), card_count: z.number().int().nonnegative(),
  mastery_before: z.number().nullable(), mastery_after: z.number().nullable(), mastery_change: z.number().nullable()
});
export const studyStatisticsSchema = z.object({
  days: z.array(studyDaySchema), utc_offset_minutes: z.number().int(), generated_at: z.string()
});
export type StudyStatistics = z.infer<typeof studyStatisticsSchema>;
