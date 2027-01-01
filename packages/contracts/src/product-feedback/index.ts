import { z } from "zod";

export const feedbackLimits = { text: 4000, screenshots: 9, imageBytes: 4 * 1024 * 1024 } as const;
export const feedbackImageTypes = ["image/png", "image/jpeg", "image/webp"] as const;

const screenshotChars = 4 * Math.ceil(feedbackLimits.imageBytes / 3) + 40;
// Data URLs are ASCII. Reserve space for the escaped message, environment and JSON framing.
export const feedbackBodyBytes = feedbackLimits.screenshots * screenshotChars + 64 * 1024;
const screenshot = z.string().min(1).max(screenshotChars)
  .regex(/^data:image\/(png|jpeg|webp);base64,/);
const screenshots = z.array(screenshot).max(feedbackLimits.screenshots);
const environmentLabel = z.string().trim().min(1).max(80);
export const feedbackEnvironment = z.object({
  browser: environmentLabel.optional(),
  platform: environmentLabel.optional(),
  app_version: environmentLabel,
  language: environmentLabel,
  viewport: z.object({ width: z.number().int().nonnegative(), height: z.number().int().nonnegative() }).strict()
}).strict();
export type FeedbackEnvironment = z.infer<typeof feedbackEnvironment>;
export const feedbackRequest = z.object({
  request_id: z.string().uuid(),
  message: z.string().trim().max(feedbackLimits.text),
  screenshots, environment: feedbackEnvironment.optional()
}).strict().refine(input => input.message.length > 0 || input.screenshots.length > 0, "feedback_empty");

export const feedbackReceipt = z.object({ id: z.string().uuid() });
export const feedbackStatuses = ["pending", "done", "confirmed"] as const;
export const feedbackStatus = z.enum(feedbackStatuses);
export const feedbackAction = z.enum(["done", "pending", "delete", "restore", "confirm", "reopen"]);
export const feedbackView = z.enum(["active", "pending", "done", "deleted"]);
export type FeedbackStatus = z.infer<typeof feedbackStatus>;
export type FeedbackAction = z.infer<typeof feedbackAction>;
export type FeedbackView = z.infer<typeof feedbackView>;
const version = z.number().int().nonnegative();
const note = z.string().trim().max(feedbackLimits.text);
const release = z.string().trim().max(80);
const target = feedbackReceipt.extend({ version });
export type FeedbackTarget = z.infer<typeof target>;
export const feedbackBatch = z.object({
  request_id: z.string().uuid(), items: z.array(target).min(1).max(200),
  action: z.enum(["done", "pending", "delete", "restore"]), note: note.optional(), release: release.optional()
}).strict().refine(v => new Set(v.items.map(item => item.id)).size === v.items.length);
export const feedbackVerification = z.object({
  request_id: z.string().uuid(), version, action: z.enum(["confirm", "reopen"]), note: note.optional(), screenshots: screenshots.optional()
}).strict().refine(v => v.action === "reopen" || (!v.note && !v.screenshots?.length));
const workflow = { status: feedbackStatus, deleted: z.boolean(), version, reporter: z.string() };
const event = z.object({ version, action: feedbackAction, actor: z.string(), at: z.string().datetime(),
  note: z.string(), release: z.string(), screenshots });
export type FeedbackEvent = z.infer<typeof event>;
const feedbackSummary = feedbackReceipt.extend({
  ...workflow,
  submitted_at: z.string().datetime(),
  preview: z.string(),
  screenshot_count: z.number().int().min(0).max(feedbackLimits.screenshots)
});
export type FeedbackSummary = z.infer<typeof feedbackSummary>;
export const feedbackPageQuery = z.object({ before: z.string().uuid().optional(), rank: z.coerce.number().int().min(0).max(2).optional(), view: feedbackView.default("active") }).strict();
export const feedbackPage = z.object({ items: z.array(feedbackSummary), next: z.string().uuid().nullable(), next_rank: version.nullable(),
  can_manage: z.boolean(), can_view_deleted: z.boolean() });
export const feedbackDetail = feedbackReceipt.extend({
  ...workflow, history: z.array(event),
  submitted_at: z.string().datetime(), message: z.string(), screenshots, environment: feedbackEnvironment.optional()
});
export type FeedbackDetail = z.infer<typeof feedbackDetail>;
export type FeedbackPage = z.infer<typeof feedbackPage>;

export const repairState = z.enum(["queued","running","needs_info","failed","review","accepted"]);
export const repairModel=z.enum(["gpt-6.2-astra","gpt-6.2-sol","gpt-6.1-terra","gpt-6.1-sol","gpt-6-astra","gpt-6-sol","gpt-6-luna","gpt-5.6-luna"]);
export const repairEffort=z.enum(["low","medium","high","xhigh","max","ultra"]);
export const repairProfile=z.object({model:repairModel,effort:repairEffort}).strict()
  .refine(p=>p.effort!=="ultra"||!p.model.endsWith("-luna"));
export type RepairProfile=z.infer<typeof repairProfile>;
export const defaultRepairProfile:RepairProfile={model:"gpt-6.2-astra",effort:"max"};
export const dispatchRepair = z.object({ request_id: z.string().uuid(), items: z.array(target).min(1).max(200),
  instruction: note.default(""), mode: z.enum(["direct","queue"]).optional(),profile:repairProfile.default(defaultRepairProfile) }).strict().refine(input => new Set(input.items.map(item => item.id)).size === input.items.length);
export const reviewRepair = z.object({ revision: version, action: z.enum(["accept","return"]), note: note.default(""),profile:repairProfile.optional() })
  .strict().refine(input => input.action === "return" ? !!input.note : !input.profile);
export const repairOutcome = z.object({
  summary: z.string().trim().min(1).max(4000), checks: z.array(z.string().trim().min(1).max(600)).max(20),
  execution: z.object({model:z.string().min(1).max(100),effort:z.string().min(1).max(32)}).optional(),
  item_results: z.array(z.object({position:z.number().int().min(1).max(200),
    state:z.enum(["verified","blocked","needs_info"]),detail:z.string().trim().min(1).max(600)})).max(200).optional(),
  commit: z.string().regex(/^[a-f0-9]{40}$/).optional(), release: z.string().regex(/^update-\d{8}-\d{6}$/).optional(),
  route: z.string().regex(/^\/#(?:[a-z0-9/-]{0,100})$/).optional()
}).strict();
export type RepairOutcome = z.infer<typeof repairOutcome>;
export const repairJob = z.object({ id:z.string().uuid(), title:z.string(), state:repairState, attempt:z.number().int().positive(), revision:version,
  instruction:note, progress:z.string(), profile:repairProfile.nullable().optional(),result:repairOutcome.nullable(), returned:z.string(), updated_at:z.string(), evidence_count:z.number().int().nonnegative(),
  items:z.array(target), previous:z.array(z.object({attempt:z.number(),result:repairOutcome.nullable(),note:z.string()})) });
export const repairList = z.object({ allowed:z.boolean(), online:z.boolean(), running:z.boolean(), queued:version,
  jobs:z.array(repairJob), next:z.string().uuid().nullable() });
export type RepairJob = z.infer<typeof repairJob>;
