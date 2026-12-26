import { z } from "zod";

const id = z.string().uuid();
export const bundlePermissionsSchema = z.object({ view: z.boolean(), copy: z.boolean() }).strict();
export const bundleSourcesSchema = z.array(id).min(1).max(20).refine(items => new Set(items).size === items.length, "duplicate_sources");
export const bundlePreviewRequestSchema = z.object({ sources: bundleSourcesSchema }).strict();
export const bundlePublishSchema = z.object({
  creation_id: id.optional(),
  title: z.string().trim().min(1).max(120), introduction: z.string().trim().max(600).default(""),
  sources: bundleSourcesSchema, hash: z.string().regex(/^[a-f0-9]{64}$/), confirmed: z.literal(true),
  permissions: bundlePermissionsSchema, passphrase: z.string().min(8).max(128).optional(),
  version: z.number().int().positive().optional()
}).strict().refine(value => value.permissions.view || value.permissions.copy, "choose_permission");
export const bundleManageSchema = z.object({
  version: z.number().int().positive(), permissions: bundlePermissionsSchema,
  active: z.boolean(), passphrase: z.string().min(8).max(128).optional()
}).strict();
export const bundleUnlockSchema = z.object({ passphrase: z.string().min(1).max(128) }).strict();
export const bundleCopySchema = z.object({ version: z.number().int().positive() }).strict();
export const bundleSummarySchema = z.object({
  id, title: z.string(), introduction: z.string(), version: z.number().int(),
  permissions: bundlePermissionsSchema, active: z.boolean(), mine: z.boolean(),
  author: z.string(), item_count: z.number().int(), updated_at: z.string()
});
export const bundleItemSchema = z.object({ id, title: z.string(), available: z.boolean() });
export const bundleDetailSchema = z.object({ bundle: bundleSummarySchema, items: z.array(bundleItemSchema), sources: z.array(id).optional() });
export const bundlePreviewSchema = z.object({ hash: z.string(), items: z.array(z.object({
  id, title: z.string(), snapshot: z.unknown(), privacy: z.object({ removed_nodes: z.number(), removed_edges: z.number() })
})) });
export type BundleSummary = z.infer<typeof bundleSummarySchema>;
export type BundleDetail = z.infer<typeof bundleDetailSchema>;
export type BundlePreview = z.infer<typeof bundlePreviewSchema>;
export type BundlePublish = z.infer<typeof bundlePublishSchema>;
