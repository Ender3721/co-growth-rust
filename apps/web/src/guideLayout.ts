import type { CanvasNode, CanvasEdge } from "./types";
import type { CanvasConnectedGroup } from "./canvasConnectedGroups";
import { canvasCardWidth } from "./canvasCardLayout";
import { directoryVisibleIds, isDirectoryNode } from "./canvasDirectory";
import { objectOf } from "./canvasObjects";
import { conciseOf, displayedNode, moveCanvasSelection } from "./canvasPresentation";

export type GuideLayoutPlan={node_ids:string[];task:string;anchor_id?:string};
export type LayoutGeometry={id:string;x:number;y:number;width:number;height:number;collapsed?:boolean;hidden?:boolean;expanded?:boolean};
export type GuideLayoutResult={mode:"groups";arrangement:"grid"|"rows"|"columns";groups:{label:string;node_ids:string[]}[]}
  |{mode:"positions";positions:{id:string;x:number;y:number}[]};
export type GuideLayoutSnapshot={geometry:LayoutGeometry[];valid:()=>boolean};
type Rect={x:number;y:number;width:number;height:number};
const gap=40,sectionGap=100;
const overlaps=(a:Rect,b:Rect)=>a.x<b.x+b.width+gap&&a.x+a.width+gap>b.x&&a.y<b.y+b.height+gap&&a.y+a.height+gap>b.y;
function union(rects:Rect[]):Rect{
  const x=Math.min(...rects.map(r=>r.x)),y=Math.min(...rects.map(r=>r.y));
  return {x,y,width:Math.max(...rects.map(r=>r.x+r.width))-x,height:Math.max(...rects.map(r=>r.y+r.height))-y};
}
export function layoutGeometry(nodes:CanvasNode[],measured:ReadonlyMap<string,{width?:number;height?:number}>,visible:ReadonlySet<string>):LayoutGeometry[]{
  return nodes.map(node=>{const n=displayedNode(node),size=measured.get(n.id);return {id:n.id,x:n.x,y:n.y,
    width:Math.max(1,size?.width||canvasCardWidth(n)),height:Math.max(1,size?.height||(n.collapsed?46:n.height||240)),collapsed:Boolean(n.collapsed),hidden:!visible.has(n.id)};});
}

export function applyLayoutPlan(original:CanvasNode[],edges:CanvasEdge[],geometry:LayoutGeometry[],plan:GuideLayoutPlan,result:GuideLayoutResult,folded:ReadonlyMap<string,CanvasConnectedGroup>=new Map()){
  const targets=new Set(plan.node_ids),byId=new Map(original.map(n=>[n.id,n]));
  const ids=result.mode==='groups'?result.groups.flatMap(g=>g.node_ids):result.positions.map(p=>p.id);
  if(!targets.size||ids.length!==targets.size||new Set(ids).size!==ids.length||ids.some(id=>!targets.has(id)||!byId.has(id)||objectOf(byId.get(id))))throw new Error("布局目标不完整或已变化，请重试。");
  if(result.mode==='groups'&&(!['grid','rows','columns'].includes(result.arrangement)||result.groups.some(g=>!g.node_ids.length)))throw new Error("布局分组无效，请重试。");
  const parents=new Map(original.map(n=>[n.id,n.parentNodeId]));
  for(const e of edges)if(['包含','contains'].includes((e.label||'').toLowerCase())&&!parents.get(e.target))parents.set(e.target,e.source);
  const ancestors=new Set<string>();
  for(const id of targets){let p=parents.get(id);const seen=new Set([id]);while(p&&!seen.has(p)){seen.add(p);ancestors.add(p);p=parents.get(p);}}
  const nodes=original.map(n=>ancestors.has(n.id)&&n.type==='folder'&&n.directoryExpanded!==true?{...n,directoryExpanded:true}:n);
  const nextById=new Map(nodes.map(n=>[n.id,n]));
  const hiddenFolded=new Set([...folded.values()].flatMap(g=>[...g.nodeIds].filter(id=>id!==g.representative.id)));
  if([...targets].some(id=>hiddenFolded.has(id)))throw new Error("目标位于收起的连通图中，请先展开该连通图。");
  const sizes=new Map(geometry.map(n=>[n.id,n]));
  const visible=directoryVisibleIds(nodes,id=>nextById.get(id)?.directoryExpanded ?? sizes.get(id)?.expanded ?? true);
  const rect=(id:string):Rect=>{const n=displayedNode(nextById.get(id)!);return sizes.get(id)||{x:n.x,y:n.y,width:canvasCardWidth(n),height:n.collapsed?46:n.height||240};};
  const owner=new Map([...targets].map(id=>[id,id]));
  for(const id of targets)for(const child of folded.get(id)?.nodeIds||[])if(!owner.has(child))owner.set(child,id);
  for(const n of nodes)if(isDirectoryNode(n)&&!owner.has(n.id)){
    let p=parents.get(n.id);const seen=new Set([n.id]);
    while(p&&!seen.has(p)){if(targets.has(p)&&byId.get(p)?.type==='folder'){owner.set(n.id,p);break;}seen.add(p);p=parents.get(p);}
  }
  // Text annotations and concise explanations travel with their source.
  for(let changed=true;changed;){changed=false;for(const n of nodes){if(owner.has(n.id))continue;const source=objectOf(n)?.annotation?.sourceNodeId||conciseOf(n)?.sourceNodeId;const root=source&&owner.get(source);if(root){owner.set(n.id,root);changed=true;}}}
  const units=new Map([...targets].map(id=>[id,union(nodes.filter(n=>owner.get(n.id)===id&&visible.has(n.id)&&!hiddenFolded.has(n.id)).map(n=>rect(n.id)))]));
  for(const r of units.values())if(![r.x,r.y,r.width,r.height].every(Number.isFinite))throw new Error("未能读取目标尺寸，请展开目标后重试。");
  const destinations=new Map<string,{x:number;y:number}>();
  if(result.mode==='positions'){
    for(const p of result.positions){
      const source=rect(p.id),unit=units.get(p.id)!;
      const x=unit.x+(p.x-source.x), y=unit.y+(p.y-source.y);
      if(![x,y,x+unit.width,y+unit.height].every(Number.isFinite))throw new Error("指定位置超出有效坐标，本轮未移动。");
      destinations.set(p.id,{x:p.x,y:p.y});
    }
  }else{
    const occupied:Rect[]=nodes.filter(n=>!owner.has(n.id)&&visible.has(n.id)&&!hiddenFolded.has(n.id)).map(n=>rect(n.id));
    const anchor=plan.anchor_id&&nextById.has(plan.anchor_id)?rect(plan.anchor_id):null;
    const origin=anchor?{x:anchor.x+anchor.width+sectionGap,y:anchor.y}:{x:Math.min(...[...units.values()].map(r=>r.x)),y:Math.min(...[...units.values()].map(r=>r.y))};
    const groupColumns=result.arrangement==='rows'?1:result.arrangement==='columns'?result.groups.length:Math.ceil(Math.sqrt(result.groups.length));
    let x=origin.x,y=origin.y,rowBottom=y;
    for(let gi=0;gi<result.groups.length;gi++){
      const group=result.groups[gi],columns=Math.ceil(Math.sqrt(group.node_ids.length));
      const local=new Map<string,Rect>();let lx=0,ly=0,bottom=0,width=0;
      for(let i=0;i<group.node_ids.length;i++){
        if(i&&i%columns===0){lx=0;ly=bottom+gap;}
        const id=group.node_ids[i],unit=units.get(id)!;local.set(id,{...unit,x:lx,y:ly});lx+=unit.width+gap;width=Math.max(width,lx-gap);bottom=Math.max(bottom,ly+unit.height);
      }
      if(gi&&gi%groupColumns===0){x=origin.x;y=rowBottom+sectionGap;}
      const block={x,y,width,height:bottom};
      // Each collision raises the block beyond an existing rectangle, so this terminates.
      for(let collision=occupied.find(r=>overlaps(block,r));collision;collision=occupied.find(r=>overlaps(block,r)))block.y=collision.y+collision.height+sectionGap;
      occupied.push(block);
      for(const [id,position]of local){const unit=units.get(id)!,source=rect(id);destinations.set(id,{x:block.x+position.x+source.x-unit.x,y:block.y+position.y+source.y-unit.y});}
      x=block.x+block.width+sectionGap;rowBottom=Math.max(rowBottom,block.y+block.height);
    }
  }
  const positions=new Map<string,{x:number;y:number}>();
  for(const n of nodes){const root=owner.get(n.id),target=root&&destinations.get(root);if(!root||!target||objectOf(n))continue;const source=rect(root),shown=displayedNode(n);positions.set(n.id,{x:shown.x+target.x-source.x,y:shown.y+target.y-source.y});}
  const moved=moveCanvasSelection(nodes,positions,folded);
  const changed=moved.filter((n,i)=>n.x!==original[i].x||n.y!==original[i].y||JSON.stringify(conciseOf(n))!==JSON.stringify(conciseOf(original[i])));
  return {nodes:moved,moved:changed.length,targets:[...targets],groups:result.mode==='groups'?result.groups.map(g=>g.label):[],revealed:nodes.some((n,i)=>n!==original[i])};
}
