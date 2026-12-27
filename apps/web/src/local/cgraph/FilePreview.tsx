import {FileText,Network} from "lucide-react";
import {memo,useId} from "react";
import {useChildToParentArrows} from "../../graphArrowPreference";
import {t,useUiLanguage} from "../../i18n";
import type {Entry} from "./space";

export const FilePreview=memo(function FilePreview({file}:{file:Entry}){
  useUiLanguage();
  const marker=useId();
  const reverse=useChildToParentArrows();
  const preview=file.preview;
  if(!preview?.nodes.length)return <span className="canvas-project-preview cg-structure cg-placeholder">
    {file.nodes?<><FileText size={22}/>{t("打开后生成缩略图")}</>:<><Network size={22}/>{t("空白图文档")}</>}
  </span>;
  const {nodes,edges}=preview;
  const pair=(a:number,b:number)=>Math.min(a,b)*nodes.length+Math.max(a,b);
  const counts=new Map<number,number>(),next=new Map<number,number>();
  for(const [a,b] of edges){
    const key=pair(a,b);
    counts.set(key,(counts.get(key)??0)+1);
  }
  const width=Math.max(...nodes.map(([x,,w])=>x+w)),height=Math.max(...nodes.map(([,y,,h])=>y+h));
  const scale=Math.min(276/width,112/height);
  const boxes=nodes.map(([x,y,w,h])=>({
    x:160+(x+w/2-width/2)*scale,y:77+(y+h/2-height/2)*scale,
    w:Math.min(78,Math.max(4,w*scale*.88)),h:Math.min(52,Math.max(3,h*scale*.88))
  }));
  return <span className="canvas-project-preview cg-structure">
    <svg viewBox="0 0 320 154" role="img" aria-label={t("{0}图结构缩略图",file.title)}>
      <defs><marker id={marker} markerWidth="5" markerHeight="5" refX="4.5" refY="2.5" orient="auto">
        <path d="M0 0 5 2.5 0 5Z" fill="var(--muted)"/>
      </marker></defs>
      <g className="cg-structure-links" stroke="var(--muted)" strokeWidth={nodes.length>60 ? .8 : 1.4} fill="none">
        {edges.map(([from,to,directed],i)=>{
          const [source,target]=reverse&&directed?[to,from]:[from,to];
          const a=boxes[source],b=boxes[target],dx=b.x-a.x,dy=b.y-a.y;
          const arrow=directed&&nodes.length<=60?"url(#"+marker+")":undefined;
          if(source===target){
            const d=directed?-1:1;
            return <path key={i} markerEnd={arrow}
              d={`M${a.x-3} ${a.y+d*a.h/2} c-14 ${d*18} 20 ${d*18} 6 0`}/>;
          }
          if(!dx&&!dy)return null;
          const key=pair(source,target),count=counts.get(key)!;
          if(count>1){
            const index=next.get(key)??0;
            next.set(key,index+1);
            const offset=(index-(count-1)/2)*Math.min(22,92/count)*(source<target?1:-1);
            const len=Math.hypot(dx,dy);
            const x=(a.x+b.x)/2-dy*offset/len,y=(a.y+b.y)/2+dx*offset/len;
            const end=Math.min(1,.5/Math.max(Math.abs(b.x-x)/b.w,Math.abs(b.y-y)/b.h));
            return <path key={i} markerEnd={arrow} d={"M"+a.x+" "+a.y+" Q"+x+" "+y+" "+(b.x-end*(b.x-x))+" "+(b.y-end*(b.y-y))}/>;
          }
          const end=Math.min(1,0.5/Math.max(Math.abs(dx)/b.w,Math.abs(dy)/b.h));
          return <line key={i} x1={a.x} y1={a.y} x2={b.x-end*dx} y2={b.y-end*dy} markerEnd={arrow}/>;
        })}
      </g>
      <g className="cg-structure-nodes">
        {boxes.map(({x,y,w,h},i)=><g key={i} transform={`translate(${x-w/2} ${y-h/2})`}>
          <rect width={w} height={h} rx={Math.min(4,h/5)} fill="var(--paper)" stroke="var(--teal)" strokeWidth={h<8?1:1.5}/>
          {w>=24&&h>=13&&<path d={`M${w*.16} ${h*.37} h${w*.64} M${w*.16} ${h*.64} h${w*.4}`}
            stroke="var(--teal)" strokeLinecap="round" strokeWidth={Math.min(3,h/10)} opacity=".48"/>}
        </g>)}
      </g>
    </svg>
  </span>;
});
