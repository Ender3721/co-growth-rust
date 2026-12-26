import { useRef, type PointerEvent } from "react";
import { useStore, ViewportPortal } from "@xyflow/react";
import { RotateCw } from "lucide-react";
import { t } from "./i18n";
import type { CanvasNode } from "./types";
import { envelopeBinding, objectOf } from "./canvasObjects";
import { objectBounds, rotateObjects } from "./canvasObjectTransforms";

import { GroupResizeHandles, useGroupGesture, type Corner } from "./features/canvas-surface";

/** Preview only touches rendered geometry; one release becomes one document operation. */
export function CanvasObjectTransform({nodes, onCommit}: {nodes: CanvasNode[]; onCommit:(nodes:CanvasNode[])=>void}) {
  const zoom = useStore(s => s.transform[2]);
  const latest = useRef({nodes,onCommit}); latest.current={nodes,onCommit};
  const key=nodes.map(n=>n.id).join(":");
  const transform=useGroupGesture(key);
  if (!nodes.length || nodes.some(n=>!objectOf(n)||envelopeBinding(objectOf(n))||n.locked||n.generation)) return null;
  const group = nodes.length > 1;
  if (group && (!objectOf(nodes[0])?.groupId || nodes.some(n=>objectOf(n)?.groupId!==objectOf(nodes[0])?.groupId))) return null;
  const box=objectBounds(nodes);
  function start(event:PointerEvent<HTMLButtonElement>, corner?:Corner) {
    const origin=latest.current.nodes,button=event.currentTarget;
    const surfaces=origin.map(n=>{const element=button.closest('.react-flow')?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(n.id)}"]`);const content=element?.querySelector<HTMLElement>('.free-object');return {id:n.id,element,content,style:element?.getAttribute('style'),contentStyle:content?.getAttribute('style')};});
    const restore=()=>surfaces.forEach(({element,content,style,contentStyle})=>{if(element)element.setAttribute('style',style||'');if(content)content.setAttribute('style',contentStyle||'');});
    transform(event,corner??"rotate",{
      nodes:origin,rotate:rotateObjects,finish:restore,commit:next=>latest.current.onCommit(next),
      preview(result){
      for(const n of result){const s=surfaces.find(s=>s.id===n.id);if(!s?.element||!s.content)continue;s.element.style.transform=`translate(${n.x}px, ${n.y}px)`;s.element.style.width=`${n.width}px`;s.element.style.height=`${n.height}px`;s.content.style.transform=`rotate(${objectOf(n)?.rotation||0}deg)`;}
      }
    });
  }
  return <ViewportPortal><div className={`canvas-object-transform${group?' is-group':''}`} style={{left:box.x,top:box.y,width:box.width,height:box.height}}>
    <button type="button" className="canvas-rotate-handle nodrag nopan" aria-label={t(group?'旋转整个组':'旋转对象')} title={t('拖动旋转；Shift 按15°吸附')} style={{transform:`translate(-50%,-100%) scale(${1/zoom})`}} onPointerDown={e=>start(e)}><RotateCw size={16}/></button>
    {group&&<GroupResizeHandles start={start} label={corner=>t("缩放整个组 {0}",corner)}/>}
  </div></ViewportPortal>;
}
