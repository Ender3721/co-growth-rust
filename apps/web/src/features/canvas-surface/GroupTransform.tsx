import {useEffect,useRef,type PointerEvent as Gesture} from "react";
import {useReactFlow,useViewport} from "@xyflow/react";
import {resizeFromCorner,objectBounds,type Shape,type Corner,type SizeRange} from "./geometry";

type Op=Corner|"move"|"rotate";
type Options<T extends Shape>={
  nodes:readonly T[];range?:SizeRange;
  preview?:(next:T[])=>void;
  commit:(next:T[])=>void;
  finish?:(aborted:boolean)=>void;
  rotate?:(nodes:readonly T[],angle:number)=>T[];
};

// One pointer, one immutable starting frame, at most one commit. All hosts
// use the same viewport conversion, cancellation rules and corner geometry.
export function useGroupGesture(key:string) {
  const flow=useReactFlow();
  const cancel=useRef<(()=>void)|null>(null);
  useEffect(()=>()=>cancel.current?.(),[key]);
  return function start<T extends Shape>(event:Gesture<Element>,op:Op,options:Options<T>){
    if(event.button!==0 || !options.nodes.length)return;
    event.preventDefault();event.stopPropagation();cancel.current?.();
    const owner=event.currentTarget,{pointerId,clientX,clientY}=event;
    const origin=options.nodes.map(n=>({...n})),box=objectBounds(origin);
    const first=flow.screenToFlowPosition({x:clientX,y:clientY});
    const cx=box.x+box.width/2,cy=box.y+box.height/2;
    const angle=Math.atan2(first.y-cy,first.x-cx);
    let moved=false,done=false;
    function read(e:PointerEvent) {
      if(done||pointerId!==e.pointerId)return;
      moved ||= Math.hypot(e.clientX-clientX,e.clientY-clientY)>(op==="move"?2:1);
      if(!moved)return;
      const point=flow.screenToFlowPosition({x:e.clientX,y:e.clientY});
      const dx=point.x-first.x,dy=point.y-first.y;
      if(op==="move")return origin.map(n=>({...n,x:n.x+dx,y:n.y+dy}));
      if(op==="rotate"){
        const degrees=(Math.atan2(point.y-cy,point.x-cx)-angle)*180/Math.PI;
        return options.rotate?.(origin,e.shiftKey?Math.round(degrees/15)*15:degrees);
      }
      return resizeFromCorner(origin,op,dx,dy,options.range,e.shiftKey);
    }
    function move(e:PointerEvent){
      const next=read(e);if(next)options.preview?.(next);
    }
    function finish(aborted:boolean){
      if(done)return;
      done=true;
      window.removeEventListener("pointermove",move);
      window.removeEventListener("pointerup",end);
      window.removeEventListener("pointercancel",lost);
      window.removeEventListener("keydown",keyDown,true);
      window.removeEventListener("blur",abort);
      owner.removeEventListener("lostpointercapture",lost);
      if(owner.hasPointerCapture(pointerId))owner.releasePointerCapture(pointerId);
      cancel.current=null;
      options.finish?.(aborted);
    }
    function end(e:PointerEvent){
      if(e.pointerId!==pointerId||done)return;
      const next=read(e);finish(false);if(next)options.commit(next);
    }
    function lost(e:Event){if(e instanceof PointerEvent&&e.pointerId===pointerId)abort();}
    function abort(){finish(true);}
    function keyDown(e:KeyboardEvent){
      if(e.key==="Escape"){e.preventDefault();e.stopPropagation();abort();}
    }
    cancel.current=abort;
    window.addEventListener("pointermove",move);
    window.addEventListener("pointerup",end);
    window.addEventListener("pointercancel",lost);
    window.addEventListener("keydown",keyDown,true);
    window.addEventListener("blur",abort);
    owner.addEventListener("lostpointercapture",lost);
    if(owner.isConnected)owner.setPointerCapture(pointerId);
  };
}
export function GroupResizeHandles({start,label,anchors}:{
  start:(e:Gesture<HTMLButtonElement>,corner:Corner)=>void;label:(corner:Corner)=>string;
  anchors?:Record<Corner,{left:number;top:number}>;
}){
  const {zoom}=useViewport();
  return <>{(["nw","ne","sw","se"] as const).map(corner=>
    <button key={corner} type="button" className={`canvas-group-resize ${corner} nodrag nopan`} aria-label={label(corner)}
      title={label(corner)} style={{...anchors?.[corner],transform:`translate(-50%,-50%) scale(${1/zoom})`}} onPointerDown={e=>start(e,corner)}/>)}</>;
}
