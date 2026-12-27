import { z } from "zod";

// A plan is portable. Input text, actual endpoints, and all results belong to
// one explicit execution of a particular editor snapshot.
const id = z.string().min(1).max(128);
export const flowOpSchema = z.enum(["input", "inbox", "when", "split", "filter", "unique", "sort", "count", "frequency", "highest", "lowest", "collect"]);
export const flowPortSchema = z.enum(["data", "names", "counts", "feedback"]);
const action = z.object({id, op: flowOpSchema}).strict();
const wire = z.object({id, port: flowPortSchema}).strict();
const uniqueIds = (all:{id:string}[]) => new Set(all.map(v => v.id)).size === all.length;
export const flowPlanSchema = z.object({
  version: z.literal(1),
  nodes: z.array(action).max(64).refine(uniqueIds),
  edges: z.array(wire).max(256).refine(uniqueIds)
}).strict();
export const flowRequestSchema = z.object({
  version: z.literal(1),
  nodes: z.array(action.extend({text:z.string().optional(),signal:z.string().optional()})).min(1).max(64).refine(uniqueIds),
  edges: z.array(wire.extend({source:id, target:id, directed:z.boolean()})).max(256).refine(uniqueIds)
}).strict();
const event = z.object({id, values:z.array(z.string()).max(4096)}).strict();
export const flowReportSchema = z.object({
  stop:z.enum(["complete","limit"]),
  rounds:z.array(z.object({nodes:z.array(event.extend({waiting:z.array(z.string()).max(4096).optional()})).max(64), edges:z.array(event).max(256)}).strict()).min(1).max(32),
  outputs:z.array(event).max(64)
}).strict();
export const flowFailureSchema = z.object({
  code:z.enum(["plan","size","endpoint","direction","port","pair","feedback","incoming","empty","keyword","condition","cycle","budget"]),
  node:id.optional(), edge:id.optional()
}).strict();
export const flowReplySchema = z.union([flowReportSchema, flowFailureSchema]);
export type FlowOp = z.infer<typeof flowOpSchema>;
export type FlowPort = z.infer<typeof flowPortSchema>;
export type FlowPlan = z.infer<typeof flowPlanSchema>;
export type FlowRequest = z.infer<typeof flowRequestSchema>;
export type FlowReport = z.infer<typeof flowReportSchema>;
export type FlowFailure = z.infer<typeof flowFailureSchema>;
