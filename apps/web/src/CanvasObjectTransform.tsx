import { useEffect, useRef, type PointerEvent } from "react";
import { useReactFlow, useStore, ViewportPortal } from "@xyflow/react";
import { RotateCw } from "lucide-react";
import { t } from "./i18n";
import type { CanvasNode } from "./types";
import { objectOf } from "./canvasObjects";
import { objectBounds, rotateObjects, resizeObjectGroup } from "./canvasObjectTransforms";

/** Preview only touches rendered geometry; one release becomes one document operation. */
export function CanvasObjectTransform({nodes, onCommit}: {nodes: CanvasNode[]; onCommit:(nodes:CanvasNode[])=>void}) {
  const flow = useReactFlow(), zoom = useStore(s => s.transform[2]);
  const cancel = useRef<(()=>void)|null>(null);
  const latest = useRef({nodes,onCommit}); latest.current={nodes,onCommit};
  const key=nodes.map(n=>n.id).join(":");
  useEffect(()=>()=>cancel.current?.(),[key]);
  if (!nodes.length || nodes.some(n=>!objectOf(n)||n.locked||n.generation)) return null;
  const group = nodes.length > 1;
  if (group && (!objectOf(nodes[0])?.groupId || nodes.some(n=>objectOf(n)?.groupId!==objectOf(nodes[0])?.groupId))) return null;
  const box=objectBounds(nodes);
  function start(event:PointerEvent<HTMLButtonElement>, corner?:string) {
    if(event.button!==0)return;event.preventDefault();event.stopPropagation();cancel.current?.();
    const origin=structuredClone(latest.current.nodes), bounds=objectBounds(origin), button=event.currentTarget;
    const begin=flow.screenToFlowPosition({x:event.clientX,y:event.clientY}), center={x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2};
    const firstAngle=Math.atan2(begin.y-center.y,begin.x-center.x);
    const surfaces=origin.map(n=>{const element=button.closest('.react-flow')?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(n.id)}"]`);const content=element?.querySelector<HTMLElement>('.free-object');return {id:n.id,element,content,style:element?.getAttribute('style'),contentStyle:content?.getAttribute('style')};});
    let result=origin,moved=false;
    const restore=()=>surfaces.forEach(({element,content,style,contentStyle})=>{if(element)element.setAttribute('style',style||'');if(content)content.setAttribute('style',contentStyle||'');});
    const move=(e:globalThis.PointerEvent)=>{
      if(e.pointerId!==event.pointerId)return;
      const point=flow.screenToFlowPosition({x:e.clientX,y:e.clientY});
      moved ||= Math.hypot(point.x-begin.x,point.y-begin.y)>1/zoom;
      if(corner){
        const west=corner.includes('w'),north=corner.includes('n'),dx=point.x-begin.x,dy=point.y-begin.y;
        const minWidth=Math.max(...origin.map(n=>24/(n.width||24)*bounds.width)),minHeight=Math.max(...origin.map(n=>24/(n.height||24)*bounds.height));
        const width=Math.min(5000,Math.max(minWidth,bounds.width+(west?-dx:dx))),height=Math.min(5000,Math.max(minHeight,bounds.height+(north?-dy:dy)));
        result=resizeObjectGroup(origin,{x:west?bounds.x+bounds.width-width:bounds.x,y:north?bounds.y+bounds.height-height:bounds.y,width,height});
      }else{
        let degrees=(Math.atan2(point.y-center.y,point.x-center.x)-firstAngle)*180/Math.PI;
        if(e.shiftKey)degrees=Math.round(degrees/15)*15;
        result=rotateObjects(origin,degrees);
      }
      for(const n of result){const s=surfaces.find(s=>s.id===n.id);if(!s?.element||!s.content)continue;s.element.style.transform=`translate(${n.x}px, ${n.y}px)`;s.element.style.width=`${n.width}px`;s.element.style.height=`${n.height}px`;s.content.style.transform=`rotate(${objectOf(n)?.rotation||0}deg)`;}
    };
    const cleanup=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',end);window.removeEventListener('pointercancel',abort);window.removeEventListener('keydown',keyDown,true);window.removeEventListener('blur',abort);restore();cancel.current=null;};
    const abort=()=>cleanup();
    const end=(e:globalThis.PointerEvent)=>{if(e.pointerId!==event.pointerId)return;move(e);cleanup();if(moved)latest.current.onCommit(result);};
    const keyDown=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();abort();}};
    cancel.current=abort;
    window.addEventListener('pointermove',move);window.addEventListener('pointerup',end);window.addEventListener('pointercancel',abort);window.addEventListener('keydown',keyDown,true);window.addEventListener('blur',abort);
  }
  return <ViewportPortal><div className={`canvas-object-transform${group?' is-group':''}`} style={{left:box.x,top:box.y,width:box.width,height:box.height}}>
    <button type="button" className="canvas-rotate-handle nodrag nopan" aria-label={t(group?'旋转整个组':'旋转对象')} title={t('拖动旋转；Shift 按15°吸附')} style={{transform:`translate(-50%,-100%) scale(${1/zoom})`}} onPointerDown={e=>start(e)}><RotateCw size={16}/></button>
    {group&&['nw','ne','sw','se'].map(corner=><button key={corner} type="button" className={`canvas-group-resize ${corner} nodrag nopan`} aria-label={t("缩放整个组 {0}",corner)} style={{transform:`translate(-50%,-50%) scale(${1/zoom})`}} onPointerDown={e=>start(e,corner)}/>)}
  </div></ViewportPortal>;
}
