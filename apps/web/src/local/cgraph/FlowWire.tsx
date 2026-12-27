import {useLayoutEffect,useRef} from "react";
import type {FlowRequest} from "@co-growth/contracts/graph";
import type {WireGeometry} from "../../features/canvas-workspace";
import {portName} from "./flowLabels";

const departure=.06;
export const arrival=.82,midpoint=(arrival+departure)/2;
export class Progress{
  started=false;
  value=0;
  listeners=new Set<(value:number)=>void>();
  paint(value:number){
    this.started=true;
    this.value=value;
    this.listeners.forEach(paint=>paint(value));
  }
}
type Props=WireGeometry&{
  line:FlowRequest["edges"][number];
  packet?:{text:string;remaining:number};
  clock:Progress;preview?:boolean;
};

function brief(text:string,length:number){
  const chars=Array.from(text);
  return chars.length<=length?text:chars.slice(0,Math.max(1,length-1)).join("")+"…";
}

// Sample the canvas' exact SVG, including parallel lanes, self loops and
// reversed text anchors. Only active SVG groups move on animation frames.
export function FlowWire({line,path,source,packet,clock,preview}:Props){
  const wire=useRef<SVGPathElement>(null),pulse=useRef<SVGPathElement>(null);
  const head=useRef<SVGGElement>(null),tail=useRef<SVGGElement>(null),chip=useRef<SVGGElement>(null);
  const text=useRef<SVGTextElement>(null),box=useRef<SVGRectElement>(null);
  useLayoutEffect(()=>{
    const track=wire.current!;
    const len=track.getTotalLength();
    if(!len)return;
    const point=(n:number)=>track.getPointAtLength(source===line.source?n:len-n);
    const move=(g:SVGGElement,n:number)=>{
      const {x,y}=point(n);
      g.setAttribute("transform","translate("+x+" "+y+")");
    };
    const inset=Math.min(len*.12,5);
    move(tail.current!,inset);move(head.current!,len-inset);
    const a=point(len-inset),b=point(Math.max(0,len-inset-4));
    head.current!.setAttribute("transform","translate("+a.x+" "+a.y+") rotate("+Math.atan2(a.y-b.y,a.x-b.x)*180/Math.PI+")");
    if(!packet)return;
    const tag=chip.current!,front=pulse.current!;
    const before=point(len*.45),after=point(len*.55);
    // On upright lanes there is no space between neighbouring paths to
    // offset a second label. The moving value occupies its place briefly.
    tag.setAttribute("data-upright",String(Math.abs(after.y-before.y)>Math.abs(after.x-before.x)));
    tag.setAttribute("data-roomy",String(Math.abs(point(len).x-point(0).x)>170));
    const label=text.current!,rect=box.current!;
    const limit=Math.min(148,len-22);
    const compact=limit<38;
    const more=packet.remaining?" +"+packet.remaining:"";
    const n=Math.min(12,Math.max(1,Math.floor((limit-16-more.length*7)/14)));
    label.textContent=compact?"":brief(packet.text,n)+more;
    const width=compact?10:Math.min(limit,Math.max(28,label.getComputedTextLength()+16));
    rect.setAttribute("width",String(width));rect.setAttribute("x",String(-width/2));
    // A short wire still shows a travelling pulse. Exact values stay in the
    // node and the trace, even when there isn't room for a readable label.
    if(!compact&&label.getComputedTextLength()>width-6)label.textContent="…";
    const pad=Math.min(len*.4,width/2+7);
    const paint=(v:number)=>{
      const t=Math.max(0,Math.min(1,(v-departure)/(arrival-departure)));
      const d=pad+(len-2*pad)*(t*t*(3-2*t));
      move(tag,d);
      front.style.strokeDasharray=d+" "+(len+1);
      front.style.strokeDashoffset=source===line.source?"0":String(d-len);
    };
    paint(clock.value);
    clock.listeners.add(paint);
    return ()=>{clock.listeners.delete(paint);};
  },[path,packet,clock,source,line.source]);
  return <g className={preview?"cg-route":"cg-wire"} data-wire={line.id} data-channel={line.port} data-transit={!!packet}
    aria-hidden="true" pointerEvents="none">
    <path ref={wire} d={path} className="cg-wire-line" vectorEffect="non-scaling-stroke"/>
    {packet&&<path ref={pulse} d={path} className="cg-wire-pulse" vectorEffect="non-scaling-stroke"/>}
    <g ref={tail}><circle r="5.8" className="cg-socket cg-sender"/></g>
    <g ref={head}><circle r="5.8" className="cg-socket"/><path d="M-17 -4 -10 0 -17 4Z" fill="var(--signal)"/></g>
    {packet&&<g ref={chip} className="cg-packet">
      <title>{portName(line.port)+" · "+packet.text}</title>
      <rect ref={box} y="-13" height="26" rx="8"/>
      <text ref={text} y=".34em" textAnchor="middle"/>
    </g>}
  </g>;
}
