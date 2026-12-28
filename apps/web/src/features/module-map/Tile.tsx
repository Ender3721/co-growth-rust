import {memo} from "react";
import {Handle,Position,type Node,type NodeProps} from "@xyflow/react";
import {AppWindow,Blocks,BookOpen,Boxes,Cable,Database,FileCode,KeyRound,Layers3,LockKeyhole,
  MousePointer2,Network,PanelTop,PanelsTopLeft,PlugZap,Workflow,Waypoints} from "lucide-react";
import {dimensions,layers,type Item,type Pin,type Socket} from "./model";

type Payload={item:Item;status:string;pins:Pin[];ports:Socket[];neighbors:boolean;chosen:boolean;
  output?:string;pick:(id:string)=>void;attach:(id:string)=>void;choose:()=>void;inspect:()=>void};
export type Tile=Node<Payload,"capability">;
const sides={top:Position.Top,bottom:Position.Bottom,left:Position.Left,right:Position.Right};
// Controlled nodes are replaced on every drag tick. Supply the handles in
// that same snapshot so edges never wait for a later DOM measurement.
export function tileHandles(pins:Pin[],width:number,height:number):Tile["handles"]{
  return pins.map(({id,side,type,at,fixed})=>{
    const size=fixed?7:12;
    const x=side==="left"?0:side==="right"?width:width*at/100;
    const y=side==="top"?0:side==="bottom"?height:height*at/100;
    return {id,type,position:sides[side],x:x-size/2,y:y-size/2,width:size,height:size};
  });
}
function icon(m:Item) {
  if(m.layer==="core")return m.role==="身份"||m.role==="权限"?KeyRound:Boxes;
  if(m.role==="信息对象")return m.name.includes("画布")?PanelsTopLeft:m.name.includes("联图")?Network:BookOpen;
  return ({"UI":AppWindow,"界面":PanelTop,"交互":MousePointer2,"行为":Workflow,"存储":Database,
    "数据":Layers3,"协议":FileCode,"Rust 包":Blocks,"服务":PlugZap} as Record<string,typeof AppWindow>)[m.role]??Waypoints;
}
export const Capability=memo(function Capability({data:d,id,width=dimensions.width,height=dimensions.height,selected}:NodeProps<Tile>){
  const m=d.item,Icon=icon(m);
  const missing=d.ports.filter(p=>p.needed>0);
  const outputs=d.pins.filter(p=>!p.fixed&&p.type==="source");
  const compact=width<190||height<98;
  const state=d.chosen||selected?"selected":d.neighbors?"":"dim";
  const drawing=d.output&&d.ports.some(p=>p.connectable.includes(d.output!));
  return <article data-module={id} data-provider={m.managed?id:undefined} data-item={id} data-layer={m.layer}
    data-role={m.role} data-small={compact} data-powered={!!(m.enabled||!m.managed)} data-match={!!drawing}
    className={"mm-tile "+state} style={{width,height}}>
    <div className="mm-label"><span>{m.role}</span><span>{layers[m.layer]}</span></div>
    <div className="mm-summary"><button className="mm-icon" onClick={e=>{e.stopPropagation();d.inspect();}} title={"查看"+m.name+"的入口与依赖"}>
      <Icon/>{m.actions.length>0&&<small>{m.actions.length} 按钮</small>}</button>
      <div><button className="mm-name" title={m.name} onClick={e=>{e.stopPropagation();d.choose();}}>{m.name}</button>
      <code title={id}>{id}</code></div>
      <span className="mm-state" title={d.status} data-warning={!!missing.length||m.managed&&!m.active}>
        {m.layer==="core"?<LockKeyhole size={12}/>:<i/>}{d.status}</span>
    </div>
    <div className="mm-ports nowheel" onClick={e=>e.stopPropagation()}>
      {!d.ports.length&&<span>{m.layer==="core"?"常驻规则":m.managed?"无需输入":"固定实现"}</span>}
      {d.ports.map(p=><button className="nodrag" key={p.id} data-socket={p.id} data-match={!!d.output&&p.connectable.includes(d.output)}
        aria-label={"选择输入 · "+p.name} title={(p.required?"此功能必需":"可选")+" · "+p.name} onClick={()=>d.attach(p.id)}>
        {p.required?"●":"○"} {p.name}</button>)}
      {!!outputs.length&&<button className="nodrag" title="选择输出" aria-pressed={d.output===id} onClick={()=>d.pick(id)}
        disabled={!m.enabled} data-out={id}><Cable size={13}/>输出</button>}
    </div>
    {d.pins.map(p=>{
      const socket=d.ports.find(s=>s.id===p.input),match=!!(d.output&&socket?.connectable.includes(d.output));
      const cls="mm-pin"+(p.fixed?" fixed":p.optional?" optional":"")+(p.live?"":" inactive")+(match?" match":"");
      return <Handle type={p.type} id={p.id} className={cls} key={p.id} position={sides[p.side]}
       isConnectable={!p.fixed&&(p.type==="target"||m.enabled)} isConnectableStart={p.type==="source"&&!p.fixed&&m.enabled}
       data-input={p.input} data-side={p.side} data-direction={p.type==="target"?"input":"output"}
       title={(p.fixed?"固定":p.type==="source"?"提供":p.optional?"可选输入":"必需输入")+" · "+p.name}
       style={p.side==="top"||p.side==="bottom"?{left:p.at+"%"}:{top:p.at+"%"}}/>;
    })}
  </article>;
});
