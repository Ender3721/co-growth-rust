import type { CanvasNode } from "./types";
import type { LayoutGeometry } from "./guideLayout";
import { isDirectoryNode } from "./canvasDirectory";
import { objectOf } from "./canvasObjects";
import { conciseOf, displayedNode, moveCanvasSelection } from "./canvasPresentation";

type Rect = { x: number; y: number; width: number; height: number };
const horizontalGap = 28, verticalGap = 12;
const union = (boxes: Rect[]): Rect => {
  const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
  return { x, y, width: Math.max(...boxes.map(b => b.x + b.width)) - x, height: Math.max(...boxes.map(b => b.y + b.height)) - y };
};
const intersects = (a: Rect, b: Rect) => a.x < b.x + b.width + verticalGap && a.x + a.width + verticalGap > b.x && a.y < b.y + b.height + verticalGap && a.y + a.height + verticalGap > b.y;

/** Only coordinates change. Each directory branch reserves its actual card and annotation bounds. */
export function compactDirectorySpacing(nodes: CanvasNode[], rootId: string, geometry: LayoutGeometry[]): CanvasNode[] {
  const byId = new Map(nodes.map(n => [n.id, n])), sizes = new Map(geometry.map(n => [n.id, n]));
  if (byId.get(rootId)?.type !== "folder") return nodes;
  const children = new Map<string, CanvasNode[]>();
  for (const n of nodes) if (isDirectoryNode(n) && n.parentNodeId) children.set(n.parentNodeId, [...(children.get(n.parentNodeId) || []), n]);
  children.forEach(list => list.sort((a,b) => a.y-b.y || a.x-b.x));
  const targets = new Set<string>(), visiting = new Set<string>();
  const visit = (id: string) => {
    if (visiting.has(id)) throw new Error("目录关系存在循环，本次未调整间距。");
    visiting.add(id); targets.add(id); for (const child of children.get(id) || []) visit(child.id); visiting.delete(id);
  };
  visit(rootId); if (targets.size < 2) return nodes;
  const owner = new Map([...targets].map(id => [id,id]));
  for (let changed = true; changed;) {
    changed = false;
    for (const n of nodes) {
      if (owner.has(n.id)) continue;
      const source = objectOf(n)?.annotation?.sourceNodeId || conciseOf(n)?.sourceNodeId;
      if (source && owner.has(source)) { owner.set(n.id, owner.get(source)!); changed = true; }
    }
  }
  const rect = (n: CanvasNode): Rect => {
    const shown = displayedNode(n), measured = sizes.get(n.id);
    return { x: shown.x, y: shown.y, width: measured?.width || shown.width || 340, height: measured?.height || (shown.collapsed ? 46 : shown.height || 240) };
  };
  const units = new Map([...targets].map(id => [id, union(nodes.filter(n => owner.get(n.id) === id).map(rect))]));
  const occupied = nodes.filter(n => !owner.has(n.id) && !sizes.get(n.id)?.hidden).map(rect);
  const positions = new Map<string, {x:number;y:number}>();
  type Block = { bounds: Rect; positions: Map<string,{x:number;y:number}> };
  const build = (id: string): Block => {
    const unit = units.get(id)!, origin = rect(byId.get(id)!);
    const local = new Map([[id, {x: origin.x-unit.x, y: origin.y-unit.y}]]);
    let y=0, width=unit.width, height=unit.height;
    for (const child of children.get(id) || []) {
      const branch=build(child.id), x=unit.width+horizontalGap;
      for (const [key,p] of branch.positions) local.set(key,{x:x+p.x,y:y+p.y});
      width=Math.max(width,x+branch.bounds.width);height=Math.max(height,y+branch.bounds.height);y+=branch.bounds.height+verticalGap;
    }
    return {bounds:{x:0,y:0,width,height},positions:local};
  };
  // Keep the selected folder fixed. Independent content is never moved to make room.
  const root = units.get(rootId)!; occupied.push(root); let y=root.y;
  for (const child of children.get(rootId) || []) {
    const block=build(child.id), placed={...block.bounds,x:root.x+root.width+horizontalGap,y};
    for (let hit=occupied.find(r=>intersects(placed,r));hit;hit=occupied.find(r=>intersects(placed,r))) placed.y=hit.y+hit.height+verticalGap;
    occupied.push(placed);
    for (const [id,p] of block.positions) positions.set(id,{x:placed.x+p.x,y:placed.y+p.y});
    y=placed.y+placed.height+verticalGap;
  }
  if ([...positions].every(([id,p])=>{const n=displayedNode(byId.get(id)!);return n.x===p.x&&n.y===p.y;})) return nodes;
  return moveCanvasSelection(nodes,positions,new Map());
}
