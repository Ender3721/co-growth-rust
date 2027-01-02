import {z} from "zod";

const id = z.string().min(1).max(64);
const revision = z.number().int().nonnegative();
export const objectKindSchema = z.enum(["card","graph","canvas"]);
export const objectVersionSchema = z.object({id,version:revision});
export const canvasObjectIdentitySchema = z.object({
  card:objectVersionSchema.extend({linked:z.boolean().optional()}),
  graph:objectVersionSchema.extend({title:z.string(),anchor:id,placement:id,linked:z.boolean().optional()}).optional()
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
// A result can be placed in several canvases or in a standalone linked graph.
// A missing node means to open the whole canvas.
export const searchTargetSchema=z.object({kind:z.enum(["canvas","graph"]),id,title:z.string(),node:id.optional()});
export const projectSearchSchema=spaceObjectListSchema.extend({
  items:spaceObjectSchema.extend({targets:searchTargetSchema.array()}).array()
});
export type SearchTarget=z.infer<typeof searchTargetSchema>;
export type SearchHit=z.infer<typeof projectSearchSchema>["items"][number];
export const projectCategorySchema=z.enum(["general","summary","build","conversation","document","local","all","pinned","starred","placed","unplaced","removed"]);
const previewNode=z.object({
  id,title:z.string(),x:z.number().finite(),y:z.number().finite(),width:z.number().positive(),height:z.number().positive(),
  drawing:z.unknown().optional()
});
export const projectSummarySchema=objectVersionSchema.extend({
  title:z.string(),pinned:z.boolean(),favorite:z.boolean(),locations:revision,view:id.nullable(),updated:revision,
  accountCard:z.string().uuid().optional(),accountVersion:revision.optional(),viewProtected:z.boolean().optional(),
  excerpt:z.string().optional(),privacyLocked:z.boolean().optional(),count:revision.optional(),lines:revision.optional(),
  image:z.object({name:z.string(),embedded:z.boolean()}).optional(),
  cardType:z.enum(["knowledge","engineering","personality","learning","work_orientation","basic_info","experience","speech_style"]).optional(),
  keywords:z.array(z.string()).optional(),
  preview_nodes:z.array(previewNode).max(200).optional(),
  preview_edges:z.array(z.object({source:id,target:id,directed:z.boolean().optional()})).max(512).optional()
});
export const projectPageSchema=z.object({
  space:id,kind:objectKindSchema,items:z.array(projectSummarySchema),offset:revision,limit:z.number().int().positive(),total:revision
});
export type ProjectCategory=z.infer<typeof projectCategorySchema>;
export type ProjectSummary=z.infer<typeof projectSummarySchema>;
export type ProjectPage=z.infer<typeof projectPageSchema>;
const libraryGemSchema=z.object({
  ready:z.boolean(),
  appearance:z.object({
    work:z.enum(["cognitive","social_altruistic","instrumental","prestige"]),
    mode:z.enum(["split","complementary","analogous"]),
    shape:z.enum(["diamond","hexagon","octagon"]),
    proportion:z.enum(["slender","balanced","broad"]),
    facets:z.enum(["offset","balanced","aligned"]),
    corners:z.enum(["sharp","soft","rounded"]),reflection:z.enum(["split","continuous"])
  }).nullable(),
  activity:z.object({level:z.union([z.literal(1),z.literal(2),z.literal(3)])})
});
export const cardCatalogSchema=z.object({
  space:id,limit:z.number().int().positive().max(24),available:z.boolean(),
  cards:z.array(z.object({
    id,title:z.string(),pinned:z.boolean(),created:revision,updated:revision,
    type:z.enum(["engineering","personality","learning","work_orientation","basic_info","experience","speech_style"]).optional(),
    length:revision.optional(),privacyLocked:z.boolean().optional()
  })),
  groups:z.array(z.object({id,name:z.string(),cards:id.array()})).optional(),
  gem:libraryGemSchema.nullish()
});
export type CardCatalog=z.infer<typeof cardCatalogSchema>;
export const objectLocationSchema = z.object({
  canvasId:id, title:z.string(), nodeIds:z.array(id), placement:id
});
// UTC milliseconds. Older libraries can omit dates they cannot establish.
const instant=z.number().int().positive().max(8640000000000000);
export const spaceObjectDetailSchema = spaceObjectSchema.extend({
  createdAt:instant.optional(),updatedAt:instant.optional(),
  targets:z.array(searchTargetSchema).optional(),
  positions:z.array(objectLocationSchema),parent:id.nullish().transform(value=>value??undefined),reason:z.string().optional(),
  members:z.array(z.object({id,card:id,title:z.string()})).optional(),
  successors:z.array(objectVersionSchema.extend({title:z.string(),sourceVersion:revision})).optional(),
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

export const linkRequestSchema=z.object({
  object:id,mode:z.enum(["one","all","link","rejoin"]),view:id.optional(),placement:id.optional(),
  base:id.optional(),include:z.array(id).max(10000).optional()
}).strict().superRefine((r,ctx)=>{
  if((r.mode==="one"||r.mode==="rejoin")&&(!r.view||!r.placement))ctx.addIssue({code:"custom",message:"missing_placement"});
  if(r.mode!=="link"&&(r.base||r.include!==undefined))ctx.addIssue({code:"custom",message:"invalid_base"});
});
export const linkPreviewSchema=z.object({
  token:z.string().regex(/^[0-9a-f]{64}$/),base:id,count:revision,
  choices:z.array(objectVersionSchema.extend({
    title:z.string(),reason:z.string(),summary:z.string(),changes:z.array(z.string()),
    different:z.boolean(),selected:z.boolean(),positions:z.array(objectLocationSchema)
  }))
});
export const objectCommandSchema=z.discriminatedUnion("action",[
  z.object({action:z.literal("place"),view:id,version:revision,object:id,independent:z.boolean()}).strict(),
  z.object({action:z.literal("preview"),request:linkRequestSchema}).strict(),
  z.object({action:z.literal("link"),request:linkRequestSchema,token:linkPreviewSchema.shape.token}).strict(),
  z.object({action:z.literal("restore"),object:id,version:revision}).strict()
]);
export const objectReceiptSchema=z.object({
  view:id.optional(),object:id.optional(),node:id.optional(),count:revision.optional(),
  version:revision.optional(),changed:z.array(id).optional()
});
export const objectHistorySchema=z.array(z.object({version:revision,title:z.string(),saved:z.number()}));
export type LinkRequest=z.infer<typeof linkRequestSchema>;
export type LinkPreview=z.infer<typeof linkPreviewSchema>;
export type ObjectCommand=z.infer<typeof objectCommandSchema>;
export type ObjectReceipt=z.infer<typeof objectReceiptSchema>;
