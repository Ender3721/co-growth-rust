import { z } from "zod";

// Local transport only. Neither a root path nor a client-supplied relative path
// is ever a command input. IDs are scoped to the active connection.
const count=z.number().int().nonnegative();
const id=count.positive();
const token=z.string().uuid();
const node=z.string().uuid();
const meta=z.object({name:z.string(),folder:z.boolean(),size:count});
const entry=meta.extend({id,parent:count,where:z.string().optional()});
const page=z.object({
  folder:id,parent:count,path:z.string(),after:count,loading:z.boolean(),
  denied:z.boolean(),more:z.boolean(),rows:z.array(entry).max(80)
});
const link=z.object({node,path:z.string(),folder:z.boolean(),state:z.enum(["current","changed","moved","missing","replaced","unavailable"])});
const connected=z.object({
  connected:z.literal(true),token,revision:count,label:z.string(),online:z.boolean(),watching:z.boolean(),
  mode:z.enum(["browse","index","paused"]),working:z.boolean(),count,skipped:count,denied:count,
  links:z.array(link).max(512),page:page.nullable()
});
export const directoryStateSchema=z.discriminatedUnion("connected",[
  z.object({connected:z.literal(false),cancelled:z.boolean().optional()}),connected
]);
export const directoryRequestSchema=z.union([
  z.object({op:z.literal("state"),folder:id.optional(),after:count.optional(),query:z.string().max(128).optional()}).strict(),
  z.object({op:z.literal("connect"),english:z.boolean()}).strict(),
  z.object({op:z.literal("wait"),token,since:count}).strict(),
  z.object({op:z.enum(["pin","rebind"]),token,item:id,node}).strict(),
  z.object({op:z.enum(["locate","unlink"]),token,node}).strict(),
  z.object({op:z.enum(["refresh","build","pause","clear","disconnect"]),token}).strict()
]);
export const directoryPinSchema=meta.extend({node,path:z.string()});
export const directoryLocationSchema=z.object({folder:id});
export const directoryWaitSchema=z.object({changed:z.boolean()});
export type DirectoryRequest=z.infer<typeof directoryRequestSchema>;
export type DirectoryState=z.infer<typeof directoryStateSchema>;
export type DirectoryLink=z.infer<typeof link>;
export type DirectoryPin=z.infer<typeof directoryPinSchema>;
export type DirectoryEntry=z.infer<typeof entry>;
