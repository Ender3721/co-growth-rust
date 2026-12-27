import {z} from "zod";

// A local draft request never carries storage identifiers, a canvas or an account preference.
export const definitionInput=z.object({
  term:z.string().trim().min(1).max(500),
  context:z.string().trim().max(4000).optional(),
  hint:z.string().trim().max(500).optional(),
  intent:z.enum(["question","followUp"]).optional(),
  question:z.string().trim().min(1).max(500).optional()
}).strict().refine(i=>(i.intent==="followUp")===(i.question!==undefined),
  {message:"A follow-up needs its own question",path:["question"]});
export const definitionCard=z.object({
  title:z.string().trim().min(1).max(120),
  content:z.string().trim().min(1).max(12000)
}).strict();
export const grantStatus=z.object({active:z.boolean()}).strict();
export const grantIssued=z.object({token:z.string().regex(/^ex1\.[A-Za-z0-9_-]{43}$/)}).strict();
export type DefinitionInput=z.infer<typeof definitionInput>;
export type DefinitionCard=z.infer<typeof definitionCard>;
