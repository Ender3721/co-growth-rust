import { branchIds, parentOptions, partitionGraph, planEdit } from "@co-growth/information-core";
import type { LinkedGraphEdge } from "../linked-data";

export type LinkedGraphReparentResult = { edges: LinkedGraphEdge[]; changed: boolean; reason?: "missing_node" | "self" | "descendant" | "edge_limit" };

function edgeId(edges: LinkedGraphEdge[], parentId: string, nodeId: string) {
  const prefix = `attach-${parentId.slice(0, 24)}-${nodeId.slice(0, 24)}`;
  const ids = new Set(edges.map(edge => edge.id));
  let id = prefix, suffix = 1;
  while (ids.has(id)) id = `${prefix}-${suffix++}`;
  return id;
}

/** A lone unlabeled incoming edge is a parent; multiple/labeled edges are references and stay intact. */
export function reparentLinkedGraph(nodes: Array<{ id: string }>, edges: LinkedGraphEdge[], nodeId: string, parentId: string | null): LinkedGraphReparentResult {
  const result = planEdit(nodes, edges, {type:"reparent", node:nodeId, parent:parentId});
  if (result.reason) {
    const reason = result.reason;
    if (reason === "self" || reason === "missing_node" || reason === "descendant" || reason === "edge_limit") {
      return {edges, changed:false, reason};
    }
    throw new Error("Unexpected reparent result: " + reason);
  }
  if (!result.addEdge && !result.removeEdges.size) return {edges, changed:false};
  const retained = edges.filter((_, index) => !result.removeEdges.has(index));
  if (result.addEdge) retained.push({id:edgeId(edges,result.addEdge.source,nodeId),...result.addEdge});
  return {edges:retained, changed:true};
}

/** Only descendants fully owned by this branch follow a drag; cycles and shared references stay put. */
export function linkedGraphBranchIds(nodes: Array<{ id: string }>, edges: LinkedGraphEdge[], nodeId: string): string[] {
  return branchIds(nodes,edges,nodeId);
}

export function linkedGraphComponents(nodes: Array<{ id: string }>, edges: LinkedGraphEdge[]): { components: string[][]; isolatedNodeIds: string[]; connected: boolean } {
  const { components, isolatedNodeIds, connected } = partitionGraph(nodes, edges);
  return { components, isolatedNodeIds, connected };
}

export const topology = {
  parents:parentOptions,
  branch:linkedGraphBranchIds,
  components:linkedGraphComponents,
  reparent:reparentLinkedGraph,
};
