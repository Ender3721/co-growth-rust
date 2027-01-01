import { z } from "zod";

const version = z.number().int().positive();
const reviewStatus = z.enum(["pending", "approved", "rejected"]);
export const reviewQueueQuery = z.object({
  status: reviewStatus.default("pending"),
  after: z.string().uuid().optional()
}).strict();
export const reviewDecision = z.discriminatedUnion("decision", [
  z.object({ version, decision: z.literal("approved") }).strict(),
  z.object({ version, decision: z.literal("rejected"), reason: z.string().trim().min(1).max(600) }).strict()
]);
export const reviewItem = z.object({
  id: z.string().uuid(), version, status: reviewStatus,
  kind: z.enum(["card", "graph", "canvas"]), title: z.string(), introduction: z.string(),
  author: z.string(), submitted_at: z.string(), reviewer: z.string().nullable(),
  reviewed_at: z.string().nullable(), reason: z.string().nullable()
});
export const reviewQueue = z.object({ posts: z.array(reviewItem), next: z.string().uuid().nullable(), can_manage_staff: z.boolean() });
export const staffQuery = z.object({
  account: z.union([z.string().trim().email().max(254), z.string().uuid()]).optional(),
  after: z.string().uuid().optional()
}).strict();
export const staffChange = z.object({ role: z.enum(["developer", "manager"]), enabled: z.boolean() }).strict();
const managedAccountType = z.enum(["manager", "test"]);
export const managementAccess = z.object({ can_review: z.boolean(), can_manage_staff: z.boolean() });
export const createManagedAccount = z.object({
  request_id: z.string().uuid(),
  account_type: managedAccountType,
  email: z.string().trim().email().max(254).toLowerCase().optional(),
  display_name: z.string().trim().min(1).max(80).regex(/^[^\u0000-\u001f\u007f]+$/).optional(),
  password: z.string().min(8).max(128).regex(/[a-zA-Z]/).regex(/[0-9]/)
}).strict().refine(value => value.account_type === "test" || Boolean(value.email), { path: ["email"], message: "email_required" });
export const managedAccountReceipt = z.object({
  id: z.string().uuid(), email: z.string().email(), account_type: managedAccountType, verification_required: z.boolean()
});
export const staffMember = z.object({
  id: z.string().uuid(), email: z.string(), name: z.string(),
  core: z.boolean(), manager: z.boolean(), developer: z.boolean(), account_type: managedAccountType.nullable().optional()
});
export type ManagedAccountType = z.infer<typeof managedAccountType>;
export type ManagementAccess = z.infer<typeof managementAccess>;
export type ManagedAccountReceipt = z.infer<typeof managedAccountReceipt>;
export const staffPage = z.object({ members: z.array(staffMember), next: z.string().uuid().nullable() });
export type StaffChange = z.infer<typeof staffChange>;
export type StaffMember = z.infer<typeof staffMember>;
export type StaffPage = z.infer<typeof staffPage>;
export type ReviewItem = z.infer<typeof reviewItem>;
export type ReviewQueue = z.infer<typeof reviewQueue>;
export type ReviewDecision = z.infer<typeof reviewDecision>;
