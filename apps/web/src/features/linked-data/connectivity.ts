import { repairConversation } from "@co-growth/information-core";
import { partitionGraph } from "../graph-structure";
import type { LinkedGraphAnalysis, LinkedGraphEdge } from "./model";

export function linkedGraphConnected(nodes: Array<{ id: string }>, edges: LinkedGraphEdge[]) {
  const { connected, valid } = partitionGraph(nodes, edges);
  return connected && valid;
}
export function linkedGraphChain(nodes: Array<{ id: string }>): LinkedGraphEdge[] {
  return nodes.slice(1).map((node, index) => ({ id: `chain-${nodes[index].id}-${node.id}`, source: nodes[index].id, target: node.id }));
}
/** Moving a node rebuilds the two affected topics in source order, preserving every other topic's manual edges. */
export function linkedGraphRegroup(draft: LinkedGraphAnalysis, nodeId: string, groupId: string): LinkedGraphAnalysis {
  const originalGroup = draft.nodes.find(node => node.id === nodeId)?.group;
  if (!originalGroup || originalGroup === groupId || !draft.groups.some(group => group.id === groupId)) return draft;
  const affected = new Set([originalGroup, groupId]);
  const nodes = draft.nodes.map(node => node.id === nodeId ? {...node,group:groupId} : node);
  const affectedIds = new Set(nodes.filter(node => affected.has(node.group)).map(node => node.id));
  const edges = [...draft.edges.filter(edge => !affectedIds.has(edge.source) && !affectedIds.has(edge.target)),
    ...draft.groups.filter(group => affected.has(group.id)).flatMap(group => linkedGraphChain(nodes.filter(node => node.group === group.id)))];
  return {...draft,nodes,edges};
}


/** Import-time guard for older/malformed analysis responses. Never repair a user's later edits. */
export function linkedGraphKeepConversationTogether(draft: LinkedGraphAnalysis): LinkedGraphAnalysis {
  if (!draft.nodes.length) return draft;
  const group = { id: draft.groups[0]?.id || "topic-1", title: draft.title || draft.groups[0]?.title || draft.nodes[0].title };
  const nodes = draft.nodes.map(node => ({ ...node, group: group.id }));
  const {retained, bridges} = repairConversation(nodes, draft.edges);
  const edges = retained.map(i => draft.edges[i]);
  const ids = new Set(edges.map(edge => edge.id));
  for (const {source,target} of bridges) {
    let id = `source-order-${source}-${target}`;
    while (ids.has(id)) id += "-next";
    edges.push({ id, source, target }); ids.add(id);
  }
  return { ...draft, nodes, edges, groups: [group], source: { ...draft.source, single_graph: true } };
}
