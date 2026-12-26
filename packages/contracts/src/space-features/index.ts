import {z} from "zod";

const revision=z.number().int().nonnegative().safe();
export const featureId=z.enum(["favorites","object.reuse","object.history","object.links","guide.tasks",
  "canvas.drawing","canvas.engineering","card.auto-title"]);
export type FeatureId=z.infer<typeof featureId>;
export const featureStatus=z.object({
  id:featureId,name:z.string(),task:z.string(),fallback:z.string(),configured:z.boolean(),active:z.boolean(),
  requires:z.array(z.string()),missing:z.array(z.string())
}).strict();
export const spaceFeatures=z.object({
  team:z.string().uuid(),revision,administrator:z.boolean(),features:z.array(featureStatus)
}).strict();
export const featureChange=z.object({id:featureId,enabled:z.boolean(),revision}).strict();
export type SpaceFeatures=z.infer<typeof spaceFeatures>;
export type FeatureChange=z.infer<typeof featureChange>;

export const guideTask=z.object({
  id:z.string().uuid(),title:z.string().trim().min(1).max(240),node:z.string().min(1).max(64).optional(),done:z.boolean()
}).strict();
export const guideProgress=z.object({
  version:revision,goal:z.string().max(180),tasks:z.array(guideTask).max(500)
}).strict().refine(p=>new Set(p.tasks.map(t=>t.id)).size===p.tasks.length,"duplicate_task");
export const guideWrite=z.object({previous:revision,change:guideProgress}).strict().refine(
  r=>r.previous+1===r.change.version,"invalid_progress_version");
export type GuideProgress=z.infer<typeof guideProgress>;
export type GuideTask=z.infer<typeof guideTask>;
