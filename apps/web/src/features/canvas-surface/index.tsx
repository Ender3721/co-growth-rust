import {useEffect,useRef,useState,type Ref,type PointerEvent as Gesture} from "react";
import {Background,ReactFlow,SelectionMode,ViewportPortal,useViewport,
  type ReactFlowProps,type Node,type Edge,type XYPosition,type Viewport} from "@xyflow/react";
import {ChevronDown,ChevronRight,GripHorizontal} from "lucide-react";
import "./surface.css";

export type Positions=Record<string,XYPosition>;
export type Box=XYPosition & {id:string;width:number;height:number};
type Props<N extends Node,E extends Edge>=ReactFlowProps<N,E>&{
  ref?:Ref<HTMLDivElement>;
  grid?:{color:string;gap:number;size:number};
  viewKey?:string;
};
const keys=["Shift","Control","Meta"];
const model={gap:24,size:1,color:"var(--canvas-dot-color, #d8dfdc)"};
export function readView(key?:string):Viewport|undefined {
  if(!key)return;
  try{
    const v=JSON.parse(sessionStorage.getItem(key)||"null");
    if(v&&[v.x,v.y,v.zoom].every(Number.isFinite)&&v.zoom>=.05&&v.zoom<=4)return v;
  }catch{ /* A transient view works without browser storage. */ }
}

/** Business objects and module diagrams use the same viewport and interaction
 * defaults. The caller supplies node renderers, connections and edit operations. */
export function CanvasSurface<N extends Node=Node,E extends Edge=Edge>({
  children,grid=model,viewKey,defaultViewport,fitView,onMoveEnd,ref,...props
}:Props<N,E>){
  const [remembered]=useState(()=>readView(viewKey));
  return <ReactFlow<N,E> ref={ref} selectionMode={SelectionMode.Partial} selectionKeyCode="Shift"
    multiSelectionKeyCode={keys} panOnDrag={[0,1]} zoomOnDoubleClick={false} deleteKeyCode={null}
    autoPanOnSelection autoPanOnNodeDrag minZoom={.08} maxZoom={1.8}
    defaultViewport={remembered??defaultViewport} fitView={remembered?false:fitView}
    onMoveEnd={(event,viewport)=>{
      if(viewKey)try{sessionStorage.setItem(viewKey,JSON.stringify(viewport));}catch{ /* Optional preference. */ }
      onMoveEnd?.(event,viewport);
    }} {...props}>
    <Background {...grid}/>{children}
  </ReactFlow>;
}

export function bounds(boxes:readonly Box[]){
  let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity;
  for(const box of boxes){
    x=Math.min(x,box.x);y=Math.min(y,box.y);
    right=Math.max(right,box.x+box.width);bottom=Math.max(bottom,box.y+box.height);
  }
  return {left:x-18,top:y-42,width:right-x+36,height:bottom-y+58};
}
export function translated(boxes:readonly Box[],dx:number,dy:number):Positions{
  return Object.fromEntries(boxes.map(box=>[box.id,{x:box.x+dx,y:box.y+dy}]));
}
export type EnvelopeProps={
  title:string;members:readonly Box[];folded?:boolean;className?:string;
  onSelect?:(ids:string[])=>void;
  onPreview?:(positions:Positions)=>void;
  onMove?:(positions:Positions)=>void;
  onFold?:(folded:boolean)=>void;
};

/** Envelopes project the host's membership. They never create structural
 * edges or persist results. Movement is measured from one immutable baseline. */
export function CanvasEnvelope({title,members,folded,className="",onSelect,onPreview,onMove,onFold}:EnvelopeProps) {
  const {zoom}=useViewport();
  const cleanup=useRef<(()=>void)|null>(null);
  useEffect(()=>()=>cleanup.current?.(),[]);
  if(!members.length)return null;
  const rect=bounds(members);
  function start(e:Gesture<HTMLButtonElement>){
    if(e.button!==0)return;
    e.stopPropagation();
    const owner=e.currentTarget;
    const {clientX:x,clientY:y,pointerId}=e;
    const initial=members.map(m=>({...m}));
    onSelect?.(members.map(m=>m.id));
    if(!onMove)return;
    owner.setPointerCapture(pointerId);
    const reset=()=>{
      owner.onpointermove=null;owner.onpointerup=null;
      owner.onlostpointercapture=null;owner.onpointercancel=null;
      cleanup.current=null;
    };
    cleanup.current=reset;
    let dragged=false;
    const update=(p:PointerEvent,finish:boolean)=>{
      if(p.pointerId!==pointerId)return;
      const dx=p.clientX-x,dy=p.clientY-y;
      if(!dragged&&Math.hypot(dx,dy)<3)return;
      dragged=true;
      (finish?onMove:onPreview)?.(translated(initial,dx/zoom,dy/zoom));
    };
    owner.onpointermove=event=>update(event,false);
    owner.onpointerup=event=>{update(event,true);reset();};
    owner.onpointercancel=owner.onlostpointercapture=()=>{if(dragged)onPreview?.(translated(initial,0,0));reset();};
  }
  return <ViewportPortal>
    <div className={"cg-envelope "+className} data-folded={!!folded} style={{...rect,...(folded?{width:270,height:43}:{})}}>
      <button className="cg-grip nodrag nopan" type="button" title={"拖动包络 · "+title} onPointerDown={start}
        onDoubleClick={()=>onFold?.(!folded)} onClick={e=>{if(e.detail===0)onSelect?.(members.map(m=>m.id));}}>
        <GripHorizontal size={15}/><span>{title}</span><small>{members.length}</small>
      </button>
      {onFold&&<button type="button" className="cg-fold nodrag nopan" title={(folded?"展开":"折叠")+"包络 · "+title}
        aria-expanded={!folded} onClick={()=>onFold(!folded)}>{folded?<ChevronRight size={16}/>:<ChevronDown size={16}/>}</button>}
    </div>
  </ViewportPortal>;
}
