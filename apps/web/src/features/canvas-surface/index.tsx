import {useState,type Ref,type PointerEvent as Gesture} from "react";
import {Background,ReactFlow,SelectionMode,ViewportPortal,useViewport,
  type ReactFlowProps,type Node,type Edge,type XYPosition,type Viewport} from "@xyflow/react";
import {ChevronDown,ChevronRight,GripHorizontal,Pencil} from "lucide-react";
import {GroupResizeHandles,useGroupGesture} from "./GroupTransform";
import {envelopeGeometry,type SizeRange,type Corner} from "./geometry";
import "./surface.css";
export {GroupResizeHandles,useGroupGesture};
export {useCanvasSelection,createCanvasSelectionBindings} from "../canvas-selection";
export type {SizeRange,Corner};

export type Placement=XYPosition & {width?:number;height?:number};
export type Positions=Record<string,Placement>;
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

function envelopeLayout(boxes:readonly Box[],outer:boolean,contour:boolean){
  const {points,...rect}=envelopeGeometry(boxes,contour?"contour":"rectangle",
    outer?{x:36,top:76,bottom:24}:{x:18,top:42,bottom:16});
  // Anchor controls on real horizontal segments, even if a corner of the
  // bounding rectangle is a long way outside the outline.
  const span=(y:number)=>{
    const xs=points.filter(p=>p[1]===y).map(p=>p[0]);
    return [{left:Math.min(...xs),top:y},{left:Math.max(...xs),top:y}];
  };
  const [nw,ne]=span(0),[sw,se]=span(rect.height);
  return {points,rect,anchors:{nw,ne,sw,se}};
}
export function mergePositions(old:Positions,changes:Positions):Positions{
  const next={...old};
  for(const [id,p]of Object.entries(changes))next[id]={...old[id],...p};
  return next;
}
export function readPlacement(p:Placement|undefined,defaults:Box,limits:SizeRange):Box{
  const sane=(n:number|undefined,base:number,min:number,max:number)=>Number.isFinite(n)?Math.min(max,Math.max(min,n!)):base;
  return {...defaults,x:sane(p?.x,defaults.x,-100000,100000),y:sane(p?.y,defaults.y,-100000,100000),
    width:sane(p?.width,defaults.width,limits.minWidth,limits.maxWidth??5000),
    height:sane(p?.height,defaults.height,limits.minHeight,limits.maxHeight??5000)};
}
export function translated(boxes:readonly Box[],dx:number,dy:number):Positions{
  return Object.fromEntries(boxes.map(box=>[box.id,{x:box.x+dx,y:box.y+dy}]));
}
export type EnvelopeProps={
  title:string;members:readonly Box[];folded?:boolean;className?:string;
  range?:SizeRange;active?:boolean;onCancel?:()=>void;outer?:boolean;contour?:boolean;
  onRename?:(title:string)=>void;
  onSelect?:(ids:string[])=>void;
  onPreview?:(positions:Positions)=>void;
  onMove?:(positions:Positions)=>void;
  onFold?:(folded:boolean)=>void;
};

/** Envelopes project the host's membership. They never create structural
 * edges or persist results. Movement is measured from one immutable baseline. */
export function CanvasEnvelope({title,members,folded,className="",onSelect,onPreview,onMove,onFold,onRename,
  range,active,onCancel,outer=false,contour=false}:EnvelopeProps) {
  const start=useGroupGesture(JSON.stringify([title,folded,members.map(m=>m.id)]));
  const [editing,edit]=useState(false);
  // Resize handles stay screen-sized while zooming. Keep both controls
  // outside their hit area even when fitting a large scene on a tiny screen.
  const {zoom}=useViewport();
  if(!members.length)return null;
  const {points,rect,anchors}=envelopeLayout(members,outer,contour);
  const bar=folded?undefined:{left:anchors.nw.left,width:anchors.ne.left-anchors.nw.left};
  const inset=range&&bar?Math.min(bar.width*.1,Math.max(10,11/zoom)):10;
  const preferred=onRename&&outer?Math.max(1,Math.min(2,.48/zoom)):1;
  const scale=bar&&onRename?Math.min(preferred,Math.max(.72,(bar.width-2*inset)/(outer?258:234))):preferred;
  const actions=(onRename?72:36)*scale;
  function begin(event:Gesture<HTMLButtonElement|SVGPolygonElement>,op:"move"|Corner="move"){
    if(event.button!==0)return;
    onSelect?.(members.map(m=>m.id));
    if(!onMove)return;
    const positions=(next:Box[]):Positions=>Object.fromEntries(next.map(({id,x,y,width,height})=>
      [id,range?{x,y,width,height}:{x,y}]));
    start(event,op,{
      nodes:members,range,
      preview:next=>onPreview?.(positions(next)),
      commit:next=>onMove(positions(next)),
      finish:aborted=>{if(aborted){if(onCancel)onCancel();else onPreview?.(positions([...members]));}}
    });
  }
  return <ViewportPortal>
    <div className={"cg-envelope "+className} data-group={title} data-active={!!active&&!folded}
      data-contour={contour&&!folded} data-folded={!!folded}
      style={folded?{left:rect.left+anchors.nw.left,top:rect.top,width:270*scale,height:43*scale}:rect}>
      {contour&&!folded&&<svg className="cg-outline" width={rect.width} height={rect.height}>
        <polygon points={points.join(" ")} style={{strokeWidth:Math.max(1,(active?1.6:outer?1.15:1)/zoom)}}/>
        <polygon className="cg-outline-hit nodrag nopan" points={points.join(" ")} style={{strokeWidth:Math.min(22,7/zoom)}}
          aria-label={"移动整组 · "+title} onPointerDown={e=>begin(e)}/>
      </svg>}
      {range&&!folded&&<GroupResizeHandles start={begin} anchors={anchors} label={corner=>"缩放整个组 · "+title+" "+corner}/>}
      <div className="cg-envelope-bar" style={bar}>
      {editing&&onRename?<input className="cg-rename-input nodrag nopan nokey" aria-label="包络名称"
        autoFocus maxLength={70} defaultValue={title} style={{left:inset,transform:`scale(${Math.max(1,1/zoom)})`}}
        onFocus={e=>e.currentTarget.select()} onBlur={e=>{edit(false);onRename(e.currentTarget.value);}}
        onKeyDown={e=>{
          e.stopPropagation();
          if(e.nativeEvent.isComposing)return;
          if(e.key==="Escape"){e.preventDefault();e.currentTarget.value=title;e.currentTarget.blur();}
          if(e.key==="Enter"){e.preventDefault();e.currentTarget.blur();}
        }}/>:
      <button className="cg-grip nodrag nopan" type="button" style={{left:inset,transformOrigin:"top left",transform:`scale(${scale})`,
        maxWidth:`calc((100% - ${2*inset+actions}px) / ${scale})`}} title={"拖动包络 · "+title} onPointerDown={e=>begin(e)}
        onDoubleClick={()=>onRename?edit(true):onFold?.(!folded)} onClick={e=>{if(e.detail===0)onSelect?.(members.map(m=>m.id));}}>
        <GripHorizontal size={15}/><span>{title}</span><small>{members.length}</small>
      </button>}
      {onRename&&!editing&&<button type="button" className="cg-rename nodrag nopan"
        style={{right:inset+34*scale,transformOrigin:"top right",transform:`scale(${scale})`}}
        title={"重命名包络 · "+title} onClick={()=>edit(true)}><Pencil size={15}/></button>}
      {onFold&&<button type="button" className="cg-fold nodrag nopan"
        style={{right:inset,transformOrigin:"top right",transform:`scale(${scale})`}} title={(folded?"展开":"折叠")+"包络 · "+title}
        aria-expanded={!folded} onClick={()=>onFold(!folded)}>{folded?<ChevronRight size={16}/>:<ChevronDown size={16}/>}</button>}
      </div>
    </div>
  </ViewportPortal>;
}

export {layoutDiagramPorts,canvasEdgePorts,canvasTextEdgePorts,type Pin,type PortPair} from "./edgePorts";
export {useCanvasArrangement,type Group} from "./arrangement";

export {edgeGestures,openEdgeWithKey} from "./edgeGestures";
