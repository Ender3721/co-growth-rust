import {flowPlanSchema,type FlowPlan} from "@co-growth/contracts/graph";
import type {CanvasDraft} from "../../types";
import type {Graph} from "./format";

// The bilingual graph vocabulary already preserves namespaced extensions.
// Classic copies carry this field inertly, so converting back restores the plan.
export const flowKey="CoGrowth.Flow";
export function readPlan(graph:Graph):FlowPlan|undefined{
  const value=graph.header[flowKey];
  if(value===undefined)return {version:1,nodes:[],edges:[]};
  const parsed=flowPlanSchema.safeParse(value);
  return parsed.success?parsed.data:undefined;
}
export function currentPlan(plan:FlowPlan,draft:CanvasDraft):FlowPlan{
  const nodes=new Set(draft.nodes.map(n=>n.id)),edges=new Set(draft.edges.map(e=>e.id));
  return {version:1,nodes:plan.nodes.filter(n=>nodes.has(n.id)),edges:plan.edges.filter(e=>edges.has(e.id))};
}
export function writePlan(graph:Graph,plan:FlowPlan|undefined,draft:CanvasDraft){
  // Older versions can still edit a document with a newer plan. Never replace
  // an unfamiliar plan or drop its unknown properties while saving a card.
  if(!plan)return;
  const live=currentPlan(plan,draft);
  if(live.nodes.length||live.edges.length)graph.header[flowKey]=live;
  else delete graph.header[flowKey];
}
