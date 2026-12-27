import {useId} from "react";
import {useChildToParentArrows} from "./graphArrowPreference";

type Geometry={
  nodes:[x:number,y:number,width:number,height:number][];
  edges:[source:number,target:number,directed:boolean][];
};
// All library surfaces use the same endpoint, direction, lane and loop rules.
export function GraphPreviewLinks({nodes,edges}:Geometry){
  const marker=useId(),reverse=useChildToParentArrows();
  const pair=(a:number,b:number)=>Math.min(a,b)*nodes.length+Math.max(a,b);
  const counts=new Map<number,number>(),next=new Map<number,number>();
  for(const [a,b] of edges){
    const key=pair(a,b);
    counts.set(key,(counts.get(key)??0)+1);
  }
  const order=(a:number,b:number)=>nodes[a][0]-nodes[b][0]||nodes[a][1]-nodes[b][1]||
    nodes[a][2]-nodes[b][2]||nodes[a][3]-nodes[b][3];
  const paths=edges.slice().sort((a,b)=>order(a[0],b[0])||order(a[1],b[1])||Number(b[2])-Number(a[2]));
  const boxes=nodes.map(([x,y,w,h])=>({x:x+w/2,y:y+h/2,w,h}));
  const left=Math.min(...nodes.map(n=>n[0])),top=Math.min(...nodes.map(n=>n[1]));
  const unit=Math.max(1,...nodes.map(([x,y,w,h])=>Math.max(x+w-left,y+h-top)))/260;
  return <>
    <defs><marker id={marker} markerUnits="userSpaceOnUse" markerWidth={6*unit} markerHeight={6*unit}
      viewBox="0 0 5 5" refX="4.9" refY="2.5" orient="auto">
      <path d="M0 0 5 2.5 0 5Z" fill="var(--muted)"/>
    </marker></defs>
    <g className="cg-structure-links" stroke="var(--muted)" fill="none">
      {paths.map(([from,to,directed],i)=>{
        const [source,target]=reverse&&directed?[to,from]:[from,to];
        const a=boxes[source],b=boxes[target],dx=b.x-a.x,dy=b.y-a.y;
        const markerEnd=directed&&nodes.length<=60?"url(#"+marker+")":undefined;
        const stroke={markerEnd,vectorEffect:"non-scaling-stroke",strokeWidth:nodes.length>60?.8:1.05};
        if(source===target){
          const d=directed?-1:1,x=Math.min(3*unit,a.w/3);
          return <path key={i} {...stroke}
            d={`M${a.x-x} ${a.y+d*a.h/2} c${-10*unit} ${d*12*unit} ${10*unit+2*x} ${d*12*unit} ${2*x} 0`}/>;
        }
        if(!dx&&!dy)return null;
        const key=pair(source,target),count=counts.get(key)!;
        if(count>1){
          const index=next.get(key)??0;
          next.set(key,index+1);
          // The pair's geometric order, not the storage order of IDs, picks the lane.
          const offset=(index-(count-1)/2)*Math.min(18,38/count)*(dx>0||dx===0&&dy>0?unit:-unit);
          const len=Math.hypot(dx,dy);
          const x=(a.x+b.x)/2-dy*offset/len,y=(a.y+b.y)/2+dx*offset/len;
          const end=Math.min(1,.5/Math.max(Math.abs(b.x-x)/b.w,Math.abs(b.y-y)/b.h));
          return <path key={i} {...stroke} d={`M${a.x} ${a.y} Q${x} ${y} ${b.x-end*(b.x-x)} ${b.y-end*(b.y-y)}`}/>;
        }
        const end=Math.min(1,.5/Math.max(Math.abs(dx)/b.w,Math.abs(dy)/b.h));
        return <line key={i} {...stroke} x1={a.x} y1={a.y} x2={b.x-end*dx} y2={b.y-end*dy}/>;
      })}
    </g>
  </>;
}
