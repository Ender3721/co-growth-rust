import {z} from "zod";

const id = z.string().min(1).max(64);
const revision = z.number().int().nonnegative();
export const objectKindSchema = z.enum(["card","graph","canvas"]);
export const objectVersionSchema = z.object({id,version:revision});
export const canvasObjectIdentitySchema = z.object({
  card:objectVersionSchema,
  graph:objectVersionSchema.extend({title:z.string(),anchor:id,placement:id}).optional()
});
export const canvasConnectionSchema = z.object({
  role:z.enum(["structure","relation"]).optional(),
  mergeTarget:id.optional()
});
export const spaceObjectSchema = objectVersionSchema.extend({
  kind:objectKindSchema, teamId:id, title:z.string(), favorite:z.boolean(), linked:z.boolean(),
  origins:z.array(objectVersionSchema), locations:z.number().int().nonnegative()
});
export const spaceObjectListSchema = z.object({items:z.array(spaceObjectSchema),more:z.boolean()});
export const objectLocationSchema = z.object({
  canvasId:id, title:z.string(), nodeIds:z.array(id), placement:id
});
export const spaceObjectDetailSchema = spaceObjectSchema.extend({
  positions:z.array(objectLocationSchema),
  members:z.array(z.object({id,card:id,title:z.string()})).optional(),
  content:z.string().optional()
});
export const favoriteRequestSchema = z.object({favorite:z.boolean()}).strict();
export const favoriteResultSchema = favoriteRequestSchema.extend({id});
export const favoriteIdsSchema = z.object({ids:z.array(id)});
export type ObjectKind = z.infer<typeof objectKindSchema>;
export type ObjectVersion = z.infer<typeof objectVersionSchema>;
export type CanvasObjectIdentity = z.infer<typeof canvasObjectIdentitySchema>;
export type SpaceObject = z.infer<typeof spaceObjectSchema>;
export type ObjectLocation = z.infer<typeof objectLocationSchema>;
export type SpaceObjectDetail = z.infer<typeof spaceObjectDetailSchema>;
