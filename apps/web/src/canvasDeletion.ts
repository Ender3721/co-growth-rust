import { detachDeletedAnnotations } from "./canvasAnnotationObjects";
import { envelopeBinding, objectMedia, objectOf } from "./canvasObjects";
import type { CanvasEdge, CanvasNode } from "./types";

/** Remove exactly the selected nodes. Surviving children become roots. */
export function deleteCanvasNodes(nodes: CanvasNode[], edges: CanvasEdge[], nodeIds: Iterable<string>) {
  const existingIds = new Set(nodes.map(node => node.id));
  const deletedIds = new Set([...nodeIds].filter(id => existingIds.has(id)));
  if (!deletedIds.size) return { nodes, edges, deletedIds };

  const remaining = detachDeletedAnnotations(nodes, [...deletedIds]).flatMap(node => {
    const object = objectOf(node), binding = envelopeBinding(object);
    if (!binding || !object || !binding.memberIds.some(id => deletedIds.has(id))) return [node];
    const memberIds = binding.memberIds.filter(id => !deletedIds.has(id));
    return memberIds.length ? [{ ...node, media: objectMedia(node, { ...object, envelope: { ...binding, memberIds } }) }] : [];
  });
  const kept = new Set(remaining.map(node => node.id));
  for (const node of nodes) if (!kept.has(node.id)) deletedIds.add(node.id);

  return {
    nodes: remaining.map(node =>
      node.parentNodeId && deletedIds.has(node.parentNodeId) ? { ...node, parentNodeId: undefined } : node),
    edges: edges.filter(edge => !deletedIds.has(edge.source) && !deletedIds.has(edge.target)),
    deletedIds
  };
}

export function deleteCanvasEdges(nodes: CanvasNode[], edges: CanvasEdge[], ids: Set<string>) {
  const parents = new Map(nodes.map(node => [node.id, node.parentNodeId]));
  const child = (edge: CanvasEdge) => parents.get(edge.target) === edge.source ? edge.target
    : parents.get(edge.source) === edge.target ? edge.source : undefined;
  const orphaned = new Set(edges.filter(edge => ids.has(edge.id)).map(child));
  orphaned.delete(undefined);
  const remaining = edges.filter(edge => !ids.has(edge.id));
  for (const edge of remaining) orphaned.delete(child(edge));
  return { nodes: orphaned.size ? nodes.map(node => orphaned.has(node.id) ? { ...node, parentNodeId: undefined } : node) : nodes, edges: remaining };
}
