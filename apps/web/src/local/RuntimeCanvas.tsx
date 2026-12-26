import {useEffect,useMemo,useRef,useState} from "react";
import {Controls,Handle,MarkerType,Position,ReactFlowProvider,useReactFlow,useStore,useNodesInitialized,type Node,type NodeProps,type Edge} from "@xyflow/react";
import {ArrowLeftRight,Cable,ChevronRight,Maximize2,RotateCcw} from "lucide-react";
import {CanvasSurface,CanvasEnvelope,type Positions} from "../features/canvas-surface";
import {useCanvasSelection} from "../features/canvas-selection";
import {compatible,layers,phase,type Apply,type Runtime,type Slot} from "./runtime";

export type Reference={from:string;to:string;file:string;line:number};
type Props={runtime:Runtime;focus:string;choose:(key:string)=>void;edit:Apply;code:boolean;references:Reference[];locate:number};
type Tile=Node<{runtime:Runtime;code:boolean;focus:boolean;dim:boolean;pick:(id:string)=>void;output?:string;
  attach:(target:string)=>void},"module">;
const width=254,height=146;
const positions:Record<string,[number,number]>={"内核":[1,1],"信息对象":[1,0],"数据":[0,0],"交互":[2,0],"界面":[2,1],"画布扩展":[1,2],"内容扩展":[0,2],"解词":[0,1],"学习":[2,2]};
const colors:Record<string,string>={core:"#425566",base:"#087768",extension:"#8c5c26"};
function ModuleTile({id,data:d}:NodeProps<Tile>){
  const r=d.runtime,mod=r.catalog.modules[id];
  const inputs=Object.values(r.catalog.slots).filter(s=>s.consumer===id);
  const source=d.output?r.catalog.modules[d.output]:undefined;
  const state=phase(r,id);
  return <article className={"run-node"+(d.focus?" focused":"")+(d.dim?" dim":"")} data-module={id} data-layer={mod.layer}
    style={{width,height,borderTopColor:colors[mod.layer]}}>
    {d.code?<Handle type="target" position={Position.Top} isConnectable={false}/>:inputs.map((s,i)=>
      <Handle type="target" id={s.id} position={Position.Top} key={s.id}
        style={{left:(i+1)/(inputs.length+1)*100+"%"}} title={s.name+(s.min?" · 必需":" · 可选")}
        className={(s.min?"must":"may")+(source&&compatible(source,s)?" ready":"")}/>
    )}
    <header><strong>{mod.name}</strong><small>{layers[mod.layer]}</small></header>
    <p>{d.code?mod.entry:mod.task}</p>
    {d.code?<span>查看直接引用</span>:<>
      <div className="run-sockets nodrag nowheel" onClick={e=>e.stopPropagation()}>
        {inputs.map(s=><button key={s.id} data-input={s.id} aria-label={"选择输入 "+s.name}
          className={source&&compatible(source,s)?"ready":""} title={(s.min?"必需 · ":"可选 · ")+s.protocol.capability+" v"+s.protocol.version}
          onClick={()=>d.attach(s.id)}>{s.min?"●":"○"} {s.name}</button>)}
      </div>
      <footer><small>{state}</small><button className="nodrag" aria-pressed={d.output===id}
        onClick={e=>{e.stopPropagation();d.pick(id);}} disabled={!r.device.installed[id]}><Cable/>输出</button></footer>
    </>}
    <Handle type="source" position={Position.Bottom} isConnectable={!d.code&&!!r.device.installed[id]} title={mod.offers[0]?.capability}/>
  </article>;
}
const nodeTypes={module:ModuleTile};
function Diagram({runtime:r,focus,choose,edit,code,references,locate}:Props){
  const {slots,modules}=r.catalog;
  const groups=useMemo(()=>Object.keys(positions).map(scope=>({scope,items:Object.values(modules).filter(m=>m.scope===scope)})),[modules]);
  const key="cg.module."+String(code);
  const [moved,move]=useState<Positions>(()=>{
    try{return JSON.parse(localStorage.getItem(key+".layout")||"{}")||{};}catch{return {};}
  });
  const [last,save]=useState<Positions>();
  const [folded,fold]=useState<string[]>([]);
  const [output,pick]=useState<string>();
  const [notice,say]=useState("");
  const flow=useReactFlow();
  const overview=useStore(state=>state.transform[2]<.56);
  const selection=useCanvasSelection({scopeKey:key,expandGroup:ids=>ids});
  const current=useRef(focus);current.current=focus;
  const initialized=useNodesInitialized();
  const located=useRef<number|undefined>(undefined);
  const first=useRef(focus);
  const viewKey=key+".view."+first.current;
  useEffect(()=>{
    if(!initialized||!flow.viewportInitialized||located.current===locate)return;
    const id=current.current;
    if(folded.includes(modules[id].scope)){
      fold(old=>old.filter(s=>s!==modules[id].scope));
      return;
    }
    const frame=requestAnimationFrame(()=>{
      const n=flow.getNode(id);
      if(!n)return;
      located.current=locate;
      const rect=document.querySelector(".lc-builder .run-board")?.getBoundingClientRect();
      const vp=flow.getViewport();
      const x=vp.x+n.position.x*vp.zoom,y=vp.y+n.position.y*vp.zoom;
      const visible=rect&&x>=0&&y>=0&&x+width*vp.zoom<=rect.width&&y+height*vp.zoom<=rect.height;
      if(!locate&&visible&&(id==="canvas.workspace"||sessionStorage.getItem(viewKey)))return;
      void flow.setCenter(n.position.x+width/2,n.position.y+height/2,{zoom:Math.min(1,(rect?.width??600)/420),duration:locate?180:0});
    });
    return ()=>cancelAnimationFrame(frame);
  },[locate,initialized,flow,viewKey,folded,modules]);
  useEffect(()=>{const timer=setTimeout(()=>{try{localStorage.setItem(key+".layout",JSON.stringify(moved));}catch{}},140);return ()=>clearTimeout(timer);},[key,moved]);
  const bounds=groups.map(g=>{
    const [column,row]=positions[g.scope];
    return {scope:g.scope,items:g.items.map((m,i)=>{
      const pos=moved[m.id];
      const at=pos&&Number.isFinite(pos.x)&&Number.isFinite(pos.y)?pos:{x:column*910+i%3*292,y:row*520+Math.floor(i/3)*211};
      return {id:m.id,width,height,...at};
    })};
  });
  const visible=new Set(bounds.filter(g=>!folded.includes(g.scope)).flatMap(g=>g.items.map(m=>m.id)));
  const edges:Edge[]=[];
  function add(from:string,to:string,id:string,label:string,ok:boolean,slot?:Slot){
    if(!visible.has(from)||!visible.has(to))return;
    const stroke=ok?"#318c7d":"#b7883f";
    const focused=from===focus||to===focus;
    edges.push({id,source:from,target:to,targetHandle:slot?.id,label:!overview&&focused?label:undefined,
      style:{stroke,strokeWidth:overview?(focused?6:3):1.8,strokeDasharray:ok?"":"6 5",opacity:focused?.95:.22},
      markerEnd:{type:MarkerType.ArrowClosed,color:stroke},labelStyle:{fontSize:11,fill:"#214a42"},
      labelBgStyle:{fill:"#fbfdfc",fillOpacity:.94},selectable:false});
  }
  if(code){
    for(const ref of references){
      const known=Object.values(slots).some(s=>s.consumer===ref.from&&compatible(modules[ref.to],s));
      add(ref.from,ref.to,ref.from+"-"+ref.to,known?"源码引用":"未声明引用",known);
    }
  }else for(const s of Object.values(slots))for(const id of r.device.links[s.id]||[]){
    const ok=r.report.bound[s.id]?.includes(id)&&r.report.active.includes(s.consumer);
    add(id,s.consumer,id+"-"+s.id,s.name+" · "+(s.min?"必需":"可选")+(ok?"":" · 暂停"),ok,s);
  }
  const near=new Set([focus,...edges.flatMap(e=>e.source===focus?[e.target]:e.target===focus?[e.source]:[])]);
  const attach=(id:string|undefined,slotId:string)=>{
    const s=slots[slotId];
    if(!s||code)return;
    if(!id){const bound=r.device.links[slotId]?.[0];if(bound)choose(bound);else say("请先点击输出端。");return;}
    if(!compatible(modules[id],s)){say("接口不兼容，原接线已保留。");return;}
    if(r.device.links[slotId]?.includes(id)){say("这两个端口已连接。");return;}
    pick(undefined);say("");edit({op:"connect",id,slot:slotId});
  };
  const change=(p:Positions)=>move(prev=>({...prev,...p}));
  const nodes:Tile[]=bounds.flatMap(g=>g.items.filter(n=>visible.has(n.id)).map(n=>({
    id:n.id,type:"module" as const,position:{x:n.x,y:n.y},width,height,selected:selection.ids.includes(n.id),
    data:{runtime:r,focus:n.id===focus,dim:!!focus&&!near.has(n.id),code,output,
      pick:(id:string)=>{pick(prev=>prev===id?undefined:id);say("");},attach:(slot:string)=>attach(output,slot)}
  })));
  return <div className="run-board" data-overview={overview}>
    <CanvasSurface<Tile> nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{padding:.09}}
      viewKey={viewKey} nodesConnectable={!code} edgesReconnectable={false} minZoom={.15} nodesFocusable={false}
      onNodesChange={changes=>{
        selection.applyChanges(changes);
        const delta=changes.flatMap(c=>c.type==="position"&&c.position?[[c.id,c.position]]:[]);
        if(delta.length)change(Object.fromEntries(delta));
      }}
      onNodeDragStart={()=>save(moved)} onNodeClick={(_,n)=>{choose(n.id);if(overview)void flow.fitView({nodes:[n],maxZoom:1,padding:.5,duration:200});}}
      onPaneClick={()=>{pick(undefined);say("");selection.clear();}}
      onEdgeClick={(_,e)=>{if(!code&&e.targetHandle)edit({op:"disconnect",id:e.source,slot:e.targetHandle});else choose(e.source);}}
      onConnect={c=>{if(c.targetHandle)attach(c.source,c.targetHandle);}}>
      {bounds.map(g=><CanvasEnvelope key={g.scope} title={g.scope} members={g.items}
        onSelect={ids=>{save(moved);selection.selectGroup(ids);}} folded={folded.includes(g.scope)}
        onMove={change} onPreview={change} onFold={on=>fold(old=>on?[...old,g.scope]:old.filter(s=>s!==g.scope))}/>)}
      <Controls showInteractive={false}/>
    </CanvasSurface>
    <div className="run-legend"><span>{code?"代码引用 · 使用方 → 依赖方 · 只读":"运行接线 · 提供方 → 使用方"}</span>
      <button aria-label="撤回排版" disabled={!last} onClick={()=>{if(last)move(last);save(undefined);}}><RotateCcw/></button>
      <button aria-label="适应全图" onClick={()=>{fold([]);requestAnimationFrame(()=>void flow.fitView({padding:.1}));}}><Maximize2/></button>
    </div>
    <div className="run-tip"><ArrowLeftRight/>{notice||(output?"已选 "+modules[output].name+"，请点击输入端":code?"橙色虚线显示未声明的源码引用":"拖线或依次点输出、输入。点线可断开。Shift 框选。")}<ChevronRight/></div>
  </div>;
}
export function RuntimeCanvas(props:Props){
  return <ReactFlowProvider><Diagram {...props}/></ReactFlowProvider>;
}
