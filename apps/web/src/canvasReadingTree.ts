import type { CanvasNode } from "./types";

/** Ordinary relationship lines do not imply a hierarchy. Broken legacy parent chains stay navigable. */
export function readingTree(nodes: CanvasNode[]) {
  const byId = new Map(nodes.map(node => [node.id,node]));
  const parents = new Map<string,string>(), resolved = new Set<string>();
  for (const node of nodes) if (node.parentNodeId && byId.has(node.parentNodeId)) parents.set(node.id,node.parentNodeId);
  for (const node of nodes) {
    const path = new Set<string>();
    let id: string | undefined = node.id;
    while (id && !resolved.has(id)) {
      if (path.has(id)) { parents.delete(id); break; }
      path.add(id); id = parents.get(id);
    }
    for (const seen of path) resolved.add(seen);
  }
  const children = new Map<string | undefined,CanvasNode[]>();
  for (const node of nodes) {
    const parent = parents.get(node.id);
    if (!children.has(parent)) children.set(parent,[]);
    children.get(parent)!.push(node);
  }
  const ordered: {node:CanvasNode; depth:number}[] = [];
  const stack = (children.get(undefined) || []).map(node=>({node,depth:0})).reverse();
  while (stack.length) {
    const entry = stack.pop()!;
    ordered.push(entry);
    const descend = children.get(entry.node.id) || [];
    for (let index=descend.length-1; index>=0; index--) stack.push({node:descend[index],depth:entry.depth+1});
  }
  return {ordered,parents,children};
}
