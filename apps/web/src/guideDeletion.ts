import type { CanvasNode, CanvasEdge } from "./types";
import { annotationsOf, objectOf } from "./canvasObjects";
import { conciseOf } from "./canvasPresentation";

export type GuideDeletionPlan={node_ids:string[];scope_ids:string[];filter:"all"|"unannotated"};
/** Resolve against actual saved marks, not model prose. Never cross the supplied scope. */
export function guideDeletionTargets(nodes:CanvasNode[],edges:CanvasEdge[],plan:GuideDeletionPlan):string[]{
  const byId=new Map(nodes.map(n=>[n.id,n])),scope=new Set(plan.scope_ids);
  if(!["all","unannotated"].includes(plan.filter)||plan.node_ids.some(id=>!scope.has(id)||!byId.has(id)))throw new Error("删除目标已变化，请重新发送。");
  const marked=new Set(nodes.filter(n=>annotationsOf(n).length>0).map(n=>n.id));
  for(const node of nodes){const source=objectOf(node)?.annotation?.sourceNodeId||conciseOf(node)?.sourceNodeId;if(source)marked.add(source);}
  const children=new Map<string,string[]>();
  for(const node of nodes)if(node.parentNodeId)children.set(node.parentNodeId,[...(children.get(node.parentNodeId)||[]),node.id]);
  // Legacy imports may have containment edges without parent fields.
  for(const edge of edges)if(["包含","contains"].includes((edge.label||"").trim().toLowerCase())&&!byId.get(edge.target)?.parentNodeId)children.set(edge.source,[...(children.get(edge.source)||[]),edge.target]);
  const removed=new Set<string>();
  for(const id of plan.node_ids){
    if(removed.has(id))continue;
    const branch=new Set([id]),queue=[id];
    for(let i=0;i<queue.length;i++)for(const child of children.get(queue[i])||[])if(!branch.has(child)){branch.add(child);queue.push(child);}
    // Bound annotations are the only allowed implicit objects. Unknown/private
    // descendants must never disappear through an otherwise readable parent.
    const unsafe=[...branch].some(key=>{
      const n=byId.get(key);if(!n)return true;
      const binding=objectOf(n)?.annotation;
      return !scope.has(key)&&!(binding&&branch.has(binding.sourceNodeId));
    });
    if(unsafe){if(plan.filter==="all")throw new Error("目录内存在范围外或不可访问的卡片，本轮未删除。");continue;}
    if(plan.filter==="unannotated"&&[...branch].some(key=>marked.has(key)))continue;
    for(const key of branch)removed.add(key);
  }
  return [...removed];
}
