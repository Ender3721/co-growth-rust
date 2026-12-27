import {invoke} from "./bridge.js";

/** Node IDs identify occurrences. The caller supplies a locked, single-space
 * snapshot and allocates object IDs only when committing the returned plan. */
export type SavedGraph = {id:string; created:number; anchor:string; nodes:readonly string[]};
export type StructuralNode = {id:string; added:number};
export type StructuralLink = {
  id:string; source:string; target:string;
  role?:"auto"|"structure"|"relation";
};
export type StructuralSave = {
  previous:readonly SavedGraph[];
  nodes:readonly StructuralNode[];
  edges:readonly StructuralLink[];
  targets?:readonly string[];
};
export type GraphGroup = {
  /** A one-to-one continuation only. Split and merge results start fresh. */
  retained:string|null;
  anchor:string;
  nodes:string[];
  edges:string[];
  /** Input placements, never redirections. */
  merged:string[];
  sources:string[];
  branch:number|null;
};
export type SavePlan = {graphs:GraphGroup[]; standalone:string[]; relations:string[]; emptied:string[]};
export type SaveProblem = "invalid_history"|"duplicate_node"|"duplicate_edge"|"missing_endpoint"|"invalid_merge_target";

/** Only the structural projection crosses the ABI. Labels, direction, media and
 * geometry remain on the original records, keyed by the returned IDs. */
export function planGraphSave(input:StructuralSave) {
  const result = invoke<{Ok:SavePlan}|{Err:SaveProblem}>({planSave:{
    previous:input.previous.map(({id,created,anchor,nodes})=>({id,created,anchor,nodes})),
    nodes:input.nodes.map(({id,added})=>({id,added})),
    edges:input.edges.map(({id,source,target,role})=>({id,source,target,role})),
    targets:input.targets
  }});
  if ("Err" in result) throw new Error(result.Err);
  return result.Ok;
}
