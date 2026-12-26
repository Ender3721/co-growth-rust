import type { CanvasEdge, CanvasNode } from "./types";
import type { CanvasConnectedGroup } from "./canvasConnectedGroups";
import { objectOf } from "./canvasObjects";
import { layoutLinkedGraphTree } from "./linkedGraphTreeLayout";

export type CanvasGroupDirection = "down" | "right";
type Size = { width?: number; height?: number };

/** Reflow only this component; bound annotations retain their offset from the source card. */
export function layoutCanvasGroup(nodes: CanvasNode[], edges: CanvasEdge[], group: CanvasConnectedGroup, direction: CanvasGroupDirection, sizes: ReadonlyMap<string, Size> = new Map()): CanvasNode[] {
  const members = nodes.filter(node => group.nodeIds.has(node.id));
  const byId = new Map(members.map(node => [node.id, node]));
  const owner = (node: CanvasNode) => {
    const source = objectOf(node)?.annotation?.sourceNodeId;
    return source && byId.has(source) ? source : node.id;
  };
  const size = (node: CanvasNode) => ({ width: sizes.get(node.id)?.width || node.width || 330, height: node.collapsed ? 46 : sizes.get(node.id)?.height || node.height || 300 });
  const blocks = members.filter(node => owner(node) === node.id).map(node => {
    const attached = members.filter(item => owner(item) === node.id);
    const left = Math.min(...attached.map(item => item.x)), top = Math.min(...attached.map(item => item.y));
    const width = Math.max(...attached.map(item => item.x + size(item).width)) - left;
    const height = Math.max(...attached.map(item => item.y + size(item).height)) - top;
    return { id: node.id, x: direction === "down" ? node.x : node.y, y: 0, width: direction === "down" ? width : height, height: direction === "down" ? height : width, left, top };
  });
  const links = edges.filter(edge => byId.has(edge.source) && byId.has(edge.target)).map(edge => ({source:owner(byId.get(edge.source)!),target:owner(byId.get(edge.target)!)}));
  const arranged = layoutLinkedGraphTree(blocks, links, {horizontalGap:80,verticalGap:80});
  const positions = new Map(arranged.map(block => [block.id, direction === "down" ? {x:block.x,y:block.y} : {x:block.y,y:block.x}]));
  const bounds = new Map(blocks.map(block => [block.id,block]));
  const entry = byId.get(group.representative.id)!;
  const entryBlock = bounds.get(owner(entry))!, entryPosition = positions.get(owner(entry))!;
  let offsetX = entry.x - (entryPosition.x + entry.x - entryBlock.left);
  let offsetY = entry.y - (entryPosition.y + entry.y - entryBlock.top);
  const relative = members.map(node => {
    const block = bounds.get(owner(node))!, position = positions.get(owner(node))!;
    return {...node,x:position.x + node.x - block.left,y:position.y + node.y - block.top};
  });
  // A direction change must not cover a different group or an independent object.
  const outside = nodes.filter(node => !group.nodeIds.has(node.id));
  for (let pass=0;pass<outside.length;pass++) {
    const collisions = outside.filter(other => relative.some(node => {
      const a=size(node),b=size(other),x=node.x+offsetX,y=node.y+offsetY;
      return x < other.x+b.width+32 && x+a.width+32 > other.x && y < other.y+b.height+32 && y+a.height+32 > other.y;
    }));
    if (!collisions.length) break;
    if(direction === "down") offsetY = Math.max(...collisions.map(node=>node.y+size(node).height))+80-Math.min(...relative.map(node=>node.y));
    else offsetX = Math.max(...collisions.map(node=>node.x+size(node).width))+80-Math.min(...relative.map(node=>node.x));
  }
  const moved = new Map(relative.map(node => [node.id,{...node,x:node.x+offsetX,y:node.y+offsetY}]));
  return nodes.map(node=>moved.get(node.id) || node);
}
