import type { CanvasEdge, CanvasNode } from "./types";
import { objectOf, objectMedia } from "./canvasObjects";
import { moveBoundAnnotations, createAnnotationObject } from "./canvasAnnotationObjects";
import type { CanvasConnectedGroup } from "./canvasConnectedGroups";

export type ConciseCard = { active: boolean; sourceNodeId: string; summary: string; content: string; x: number; y: number; width: number; height: number };
export type ConciseCardPatch = Partial<Pick<ConciseCard,"summary"|"x"|"y"|"width"|"height">>;
export type CanvasPresentation = { version: 1; conversationMessage?: import("./conversationSpeakers").MessageAttribution; fastAnswer?: boolean; formattedTitle?: {text:string; markdown:string}; autoTitle?: import("./useCanvasAutoTitle").AutoTitle; layer?: number; sourceField?: "title" | "body"; imageTexts?: Record<string, import("./canvasImageText").CanvasImageText>; imageSource?: import("./canvasImageText").CanvasImageSelection; folded?: boolean; concise?: ConciseCard };
export const presentationOf = (node?: CanvasNode) => node?.media?.find(media => media.canvasPresentation?.version === 1)?.canvasPresentation;
export function withPresentation(node: CanvasNode, patch: Partial<CanvasPresentation>): CanvasNode {
  const previous = node.media?.find(media => media.canvasPresentation);
  const value = { ...presentationOf(node), ...patch, version: 1 as const };
  return { ...node, media: [...(node.media || []).filter(media => !media.canvasPresentation),
    { id: previous?.id || crypto.randomUUID(), kind: "file", title: "画布显示", url: "", slot: "bottom", canvasPresentation: value }] };
}
export function conciseOf(node?: CanvasNode) {
  const value = presentationOf(node)?.concise;
  return node && !objectOf(node) && value?.active && value.content === node.content && typeof value.summary === "string"
    && [value.x, value.y, value.width, value.height].every(Number.isFinite) && value.width > 0 && value.height > 0 ? value : undefined;
}
export const displayedNode = (node: CanvasNode) => {
  const concise = conciseOf(node);
  return concise ? { ...node, x: concise.x, y: concise.y, width: concise.width, height: concise.height, collapsed: false } : node;
};

export function updateConciseCard(node: CanvasNode, patch: ConciseCardPatch): CanvasNode {
  const current=conciseOf(node);if(!current)return node;
  const next={...current};
  if(typeof patch.summary==="string")next.summary=patch.summary;
  for(const key of ["x","y","width","height"] as const)if(Number.isFinite(patch[key]))next[key]=patch[key]!;
  next.width=Math.max(100,Math.min(3000,next.width));next.height=Math.max(40,Math.min(5000,next.height));
  return Object.keys(next).every(key=>next[key as keyof ConciseCard]===current[key as keyof ConciseCard])?node:withPresentation(node,{concise:next});
}

export function objectGroupSelection(nodes: CanvasNode[], ids: Iterable<string>, editingGroup?: string | null): string[] {
  const selected = new Set(ids);
  const groups = new Set(nodes.filter(node => selected.has(node.id)).flatMap(node => objectOf(node)?.groupId || []).filter(id=>id!==editingGroup));
  for (const node of nodes) if (groups.has(objectOf(node)?.groupId || "")) selected.add(node.id);
  return [...selected];
}
export function groupObjects(nodes: CanvasNode[], ids: string[], ungroup = false): CanvasNode[] {
  const selected = new Set(objectGroupSelection(nodes, ids));
  const members = nodes.filter(node => selected.has(node.id) && objectOf(node));
  if (members.some(node => node.locked) || (!ungroup && members.length < 2)) return nodes;
  const groupId = ungroup ? undefined : crypto.randomUUID();
  return nodes.map(node => members.includes(node) ? { ...node, media: objectMedia(node, { ...objectOf(node)!, groupId }) } : node);
}

/** Positions are flow coordinates, never screen pixels. Expand proxies once, even in mixed selections. */
export function moveCanvasSelection(nodes: CanvasNode[], positions: ReadonlyMap<string, {x:number;y:number}>, folded: ReadonlyMap<string, CanvasConnectedGroup>, editingGroup?: string | null): CanvasNode[] {
  const deltas = new Map<string, {x:number;y:number}>();
  const byId = new Map(nodes.map(node => [node.id,node]));
  for (const [id, position] of positions) {
    const node = byId.get(id); if (!node) continue;
    const shown = displayedNode(node), delta = {x:position.x-shown.x,y:position.y-shown.y};
    const ids = folded.get(id)?.nodeIds || objectGroupSelection(nodes, [id], editingGroup);
    if (!folded.has(id) && [...ids].some(member => {const item=byId.get(member);return item && objectOf(item) && item.locked;})) continue;
    for (const member of ids) if (!deltas.has(member)) deltas.set(member,delta);
  }
  // A concise child follows its source, unless explicitly moved with the selection.
  const followers=new Map<string,string[]>();
  for(const node of nodes){const concise=conciseOf(node);if(concise)followers.set(concise.sourceNodeId,[...(followers.get(concise.sourceNodeId)||[]),node.id]);}
  const pending=[...deltas.keys()];
  for(let i=0;i<pending.length;i++)for(const id of followers.get(pending[i])||[])if(!deltas.has(id)){deltas.set(id,deltas.get(pending[i])!);pending.push(id);}
  const next = nodes.map(node => {
    const delta=deltas.get(node.id); if(!delta || (!delta.x&&!delta.y))return node;
    let moved={...node,x:node.x+delta.x,y:node.y+delta.y};
    const concise=presentationOf(node)?.concise;
    if(concise)moved=withPresentation(moved,{concise:{...concise,x:concise.x+delta.x,y:concise.y+delta.y}});
    return moved;
  });
  return moveBoundAnnotations(nodes,next,deltas.keys());
}

export function conciseChildren(nodes: CanvasNode[], edges: CanvasEdge[], selected: Iterable<string>, targetsOnly = false) {
  const ids=new Set(selected), byId=new Map(nodes.filter(node=>!objectOf(node)).map(node=>[node.id,node]));
  return nodes.flatMap(node=>{
    if(!byId.has(node.id) || node.generation || !node.content.trim())return [];
    const parent=byId.get(node.parentNodeId||"") || byId.get(edges.find(edge=>edge.target===node.id && edge.source!==node.id)?.source||"");
    return parent && (ids.has(node.id) || !targetsOnly && ids.has(parent.id)) && parent.id!==node.id && !conciseOf(node) ? [{node,source:parent}] : [];
  });
}
export function placeConciseCard(nodes: CanvasNode[], id: string, sourceId: string, summary: string, sizes: ReadonlyMap<string,{width?:number;height?:number}> = new Map()): CanvasNode[] {
  const node=nodes.find(item=>item.id===id),source=nodes.find(item=>item.id===sourceId);
  if(!node||!source)return nodes;
  const cached=presentationOf(node)?.concise;
  if(cached?.content===node.content&&cached.summary===summary&&cached.sourceNodeId===sourceId){
    const restored=withPresentation(node,{concise:{...cached,active:true}});
    if(conciseOf(restored))return nodes.map(item=>item.id===id?restored:item);
  }
  const bounds=(item:CanvasNode)=>conciseOf(item)?displayedNode(item):{...item,width:sizes.get(item.id)?.width||item.width,height:sizes.get(item.id)?.height||item.height};
  const placed=createAnnotationObject(bounds(source),{id:"concise",text:node.sourceTerm||node.title,start:0,end:0,color:"",note:summary},nodes.filter(item=>item.id!==id).map(bounds));
  return nodes.map(item=>item.id===id?withPresentation(item,{concise:{active:true,sourceNodeId:sourceId,summary,content:item.content,x:placed.x,y:placed.y,width:placed.width!,height:placed.height!}}):item);
}
