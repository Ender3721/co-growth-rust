import {branchPositions} from "./review";
import {CANVAS_EDGE_LIMIT,CANVAS_NODE_LIMIT,type CanvasDetail,type CanvasDraft,type CanvasNode,type CanvasEdge} from "../types";
export type Piece={title:string;content:string};
export type Relation={from:number;to:number};
export type Proposal={items:Piece[];links:Relation[];source?:string;explanation?:boolean};
export type Commit=(proposal:Proposal)=>void;
export function assemble(current:CanvasDetail,p:Proposal):{draft:CanvasDraft;focus:string}{
  if(!p.items.length||p.items.length+current.nodes.length>CANVAS_NODE_LIMIT||
    p.links.length+current.edges.length+Number(!!p.source)>CANVAS_EDGE_LIMIT)throw Error("画布容量不足，请缩小范围。");
  const parent=current.nodes.find(n=>n.id===p.source);
  if(p.source&&!parent)throw Error("原卡片已移除，请重新选择。");
  const left=current.nodes.reduce((x,n)=>Math.max(x,n.x+(n.width||340)+96),0);
  const y=parent?.y??current.nodes.reduce((y,n)=>Math.min(y,n.y),0);
  const star=p.links.length>1&&p.links.every(e=>e.from===0);
  const branch=branchPositions(p.items.length,p.links);
  const nodes=p.items.map(({title,content},i):CanvasNode=>({
    id:crypto.randomUUID(),type:p.explanation?"explanation":"note",title:title.trim().slice(0,120),content,
    x:left+404*(branch?.[i].col??(star?Number(i>0):i%5)),
    y:y+300*(branch?.[i].row??(star?Math.max(i-1,0):Math.floor(i/5))),
    width:328,height:232
  }));
  const edge=(source:string,target:string):CanvasEdge=>({id:crypto.randomUUID(),source,target,directed:true,role:"structure",label:""});
  const links=p.links.map(e=>edge(nodes[e.from].id,nodes[e.to].id));
  if(parent)links.push(edge(parent.id,nodes[0].id));
  return {focus:nodes[0].id,draft:{title:current.canvas.title,nodes:[...current.nodes,...nodes],edges:[...current.edges,...links]}};
}
