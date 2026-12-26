import {useEffect,useMemo,useRef,useState} from "react";
import {MarkerType,ReactFlowProvider,ViewportPortal,useReactFlow,useViewport,type Edge} from "@xyflow/react";
import {Boxes,ChevronRight,Group as GroupIcon,Layers,Maximize2,Minus,MousePointer2,Plus,Redo2,RotateCcw,
  Scan,Undo2,Ungroup,X} from "lucide-react";
import {CanvasSurface,CanvasEnvelope,edgeGestures,openEdgeWithKey,layoutDiagramPorts,useCanvasArrangement,readView} from "../canvas-surface";
import {useCanvasSelection} from "../canvas-selection";
import {Capability,type Tile} from "./Tile";
import {layers,descriptions,description,range,dimensions,isUI,isObjects,primary,keyOf,
  type BoardProps,type Route,type Layer,type Command} from "./model";
import {wireActions,wireError} from "./wiring";
import "./map.css";

type Wire=Edge<{route:Route}>;
const nodeTypes={capability:Capability};
const layerIds=Object.keys(layers) as Layer[];
function Board({diagram:d,storage,focus,locate=0,include,select,edit,inspect,status,overview=false}:BoardProps){
  const index=useMemo(()=>new Map(d.nodes.map(m=>[m.id,m])),[d]);
  const defaults=useMemo(()=>{
    const members=d.nodes.filter(m=>m.role==="信息对象").map(m=>m.id);
    return {nodes:d.nodes,groups:members.length>=2?[{id:"objects",name:"信息对象",members}]:[]};
  },[d]);
  const layout=useCanvasArrangement(defaults,storage,dimensions,range);
  const [layer,show]=useState<Layer>();
  const [ui,toggleUI]=useState(true);
  const [all,toggleAll]=useState(false);
  const [focusOnly,toggleFocus]=useState(false);
  const [pick,picking]=useState<string>();
  const [inspected,examine]=useState<string>();
  const [message,notice]=useState("");
  const [marquee,setTool]=useState(false);
  const selection=useCanvasSelection({scopeKey:storage,expandGroup:ids=>ids});
  const board=useRef<HTMLDivElement>(null);
  const flow=useReactFlow();
  const {zoom}=useViewport();
  const chosen=focus&&index.get(focus)||undefined;
  const related=(r:Route)=>r.provider===focus||r.consumer===focus;
  const around=new Set([focus,...d.links.filter(related).flatMap(e=>[e.provider,e.consumer])]);
  if(pick)for(const p of d.ports)if(p.connectable.includes(pick))around.add(p.consumer);
  const uiLink=(r:Route)=>isUI(index.get(r.provider))||isUI(index.get(r.consumer));
  const links=d.links.filter(r=>(ui||!uiLink(r))&&(all||primary(r)||related(r)||isUI(index.get(r.provider))));
  const filter=(id:string)=> (!include||include.has(id))&&(!layer||index.get(id)?.layer===layer)
    &&(!focusOnly||!focus||around.has(id));
  const folded=new Set(layout.groups.filter(g=>g.folded).flatMap(g=>g.members));
  const boxes=new Map([...layout.boxes].filter(([id])=>!folded.has(id)&&filter(id)));
  const {pins,paths}=layoutDiagramPorts(d.ports,boxes,links);
  const current=paths.find(p=>p.key===inspected)?.route;
  const actions=current?wireActions(d,current):[];
  const details=useRef<HTMLDivElement>(null);
  const kernel=d.nodes.filter(n=>n.layer==="core");
  const middle=kernel.length?kernel[0].y:0;
  const bands=layerIds.flatMap(layer=>[true,false].flatMap(above=>{
    const rows=d.nodes.filter(n=>n.layer===layer&&filter(n.id)&&(n.y<middle)===above);
    return rows.length?[{layer,y:Math.min(...rows.map(n=>n.y))}]:[];
  }));
  useEffect(()=>{if(inspected)details.current?.focus({preventScroll:true});},[inspected]);
  const activeGroup=layout.groups.find(g=>g.members.length===selection.ids.length&&g.members.every(id=>selection.ids.includes(id)));
  const viewKey="cg.module-map.view."+storage;
  const [initial]=useState(()=>readView(viewKey));
  const lastLocate=useRef<number|undefined>(undefined);
  const located=useRef<string|undefined>(undefined);
  function frame(ids?:string[],full=false){
    const rect=board.current?.getBoundingClientRect();
    if(!rect||!rect.width)return;
    const subset=[...layout.boxes.values()].filter(b=>ids?ids.includes(b.id):filter(b.id));
    if(!subset.length)return;
    const x=Math.min(...subset.map(n=>n.x))-32,y=Math.min(...subset.map(n=>n.y))-66;
    const w=Math.max(...subset.map(n=>n.x+n.width))+32-x,h=Math.max(...subset.map(n=>n.y+n.height))+40-y;
    const z=Math.max(.16,Math.min(ids?.length===1?1.08:1,(rect.width-32)/w,full?(rect.height-56)/h:1));
    const centered=!full&&(!ids||ids.length===d.nodes.length)&&kernel.length&&h*z>rect.height;
    const center=(layout.boxes.get(kernel[0]?.id)?.y??middle)+dimensions.height/2;
    const start=centered?Math.min(20-y*z,Math.max(rect.height-48-(y+h)*z,rect.height*.56-center*z)):20-y*z;
    void flow.setViewport({x:(rect.width-w*z)/2-x*z,y:full?(rect.height-h*z)/2-y*z:start,zoom:z});
  }
  useEffect(()=>{
    const direct=lastLocate.current!==undefined;
    if(direct&&lastLocate.current===locate)return;
    lastLocate.current=locate;
    const id=focus&&index.has(focus)?focus:undefined;
    if(id)layout.show(id);
    if(id&&layer!==index.get(id)?.layer)show(undefined);
    if(!direct&&initial&&!id&&!overview)return;
    const t=requestAnimationFrame(()=>{if(id){located.current=id;frame([id],true);}else frame(undefined,true);});
    return ()=>cancelAnimationFrame(t);
  },[locate]);
  useEffect(()=>{
    if(focus&&focus!==located.current){
      layout.show(focus);
      if(layer&&index.get(focus)?.layer!==layer)show(undefined);
      const b=layout.boxes.get(focus),r=board.current?.getBoundingClientRect();
      const v=flow.getViewport();
      if(b&&r&&(b.x*v.zoom+v.x<0||b.y*v.zoom+v.y<0||(b.x+b.width)*v.zoom+v.x>r.width||
        (b.y+b.height)*v.zoom+v.y>r.height))frame([focus],true);
    }
    located.current=focus;
    examine(undefined);
  },[focus]);
  function arrange(){
    board.current?.focus({preventScroll:true});
    if(activeGroup)layout.ungroup(activeGroup.id);
    else if(selection.ids.length>=2)layout.group(selection.ids);
  }
  useEffect(()=>{
    function key(e:KeyboardEvent){
      const modal="dialog[open],[aria-modal=true]";
      const host=board.current?.closest(modal);
      const target=e.target instanceof Element?e.target:null;
      if(e.defaultPrevented||target?.closest(modal)!==host||host?.querySelector(modal)||
        (!host&&document.querySelector(modal))||target?.closest("input,textarea,select,[contenteditable=true]"))return;
      if(e.key==="Escape"){
        if(current||pick){e.preventDefault();e.stopPropagation();board.current?.focus({preventScroll:true});}
        examine(undefined);picking(undefined);notice("");return;
      }
      if(current&&target&&board.current?.contains(target)&&
        (target===board.current||details.current?.contains(target))&&
        !e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&["Delete","Backspace"].includes(e.key)){
        e.preventDefault();
        if(current.port)disconnect(current);else notice("固定关系由源码决定。");
        return;
      }
      if(!e.ctrlKey&&!e.metaKey)return;
      if(e.key.toLowerCase()==="g"&&selection.ids.length>1){e.preventDefault();arrange();}
      if(e.key.toLowerCase()==="z"){e.preventDefault();if(e.shiftKey)layout.redo();else layout.undo();}
    }
    window.addEventListener("keydown",key,true);return ()=>window.removeEventListener("keydown",key,true);
  });
  function issue(command:Command){
    const error=wireError(d,command);
    if(error){notice(error);return;}
    picking(undefined);notice("");examine(undefined);
    board.current?.focus({preventScroll:true});edit(command);
  }
  function inspectWire(id:string){picking(undefined);notice("");examine(id);}
  function disconnect(r:Route){
    if(r.port)issue({op:"disconnect",slot:r.port,id:r.provider});
  }
  function connect(id:string|undefined,slot:string){
    if(id){issue({op:"connect",id,slot});return;}
    const wire=d.links.find(r=>r.port===slot);
    if(wire&&paths.some(p=>p.key===keyOf(wire)))inspectWire(keyOf(wire));
    else if(wire)select(wire.provider);
    else notice("先选一个模块的输出，再点这个输入。");
  }
  function choose(id:string){examine(undefined);notice("");select(id);}
  const nodes:Tile[]=[...boxes.values()].map(b=>{
    const item=index.get(b.id)!;
    const fixed=item.layer==="core"?"常驻":!item.managed?"固定":!item.enabled?"已关闭":item.active?"已启用":"已暂停";
    return {id:b.id,type:"capability",position:{x:b.x,y:b.y},width:b.width,height:b.height,
      selected:selection.ids.includes(b.id),
      data:{item,status:status?.(item)??fixed,pins:pins.get(b.id)??[],ports:d.ports.filter(p=>p.consumer===b.id),
        chosen:b.id===focus,neighbors:!focus||around.has(b.id),choose:()=>choose(b.id),output:pick,
        pick:id=>{examine(undefined);picking(p=>p===id?undefined:id);notice("");},attach:slot=>connect(pick,slot),
        inspect:()=>{choose(b.id);inspect?.(item);}}};
  });
  const edges:Wire[]=paths.map(({key,route:r,from,to})=>{
    const on=related(r)||key===inspected,object=isObjects(r);
    const color=object?"#126a78":r.port?!r.active?"#85959b":!r.required?"#7754bd":"#098779":
      r.evidence[0]?.kind==="build"?"#a36d36":"#627f9c";
    return {id:key,source:r.provider,target:r.consumer,type:"smoothstep",sourceHandle:from.id,targetHandle:to.id,
      selectable:false,focusable:true,interactionWidth:16,domAttributes:openEdgeWithKey(key,inspectWire),
      reconnectable:key===inspected&&d.ports.some(p=>p.id===r.port&&p.max===1)?"source":false,
      ariaLabel:index.get(r.provider)?.name+" → "+index.get(r.consumer)?.name+" · "+r.label,
      style:{stroke:color,strokeWidth:on?2.8:object?2.2:1.65,opacity:on?1:focus ? .13 : object ? .95 : r.port ? .78 : .45,
        strokeDasharray:object?undefined:r.port&&!r.active?"7 4":!r.port?"4 5":undefined},
      markerEnd:{type:MarkerType.ArrowClosed,color,width:12,height:12},data:{route:r},
      label:on&&zoom>.58?r.label:undefined,labelStyle:{fill:"#25463e",fontSize:11},labelBgStyle:{fill:"#fbfdfc",fillOpacity:.97}
    };
  });
  const uiCount=d.links.filter(uiLink).length;
  const gaps=d.ports.filter(p=>!p.connected.length);
  const jump=(l?:Layer)=>{
    show(l);toggleFocus(false);select(undefined);selection.clear();examine(undefined);
    const ids=d.nodes.filter(n=>(!l||n.layer===l)&&(!include||include.has(n.id))).map(n=>n.id);
    requestAnimationFrame(()=>frame(ids,true));
  };
  return <div className="mm-root">
    <div className="mm-tools">
      <strong><Boxes/>模块关系架构图</strong>
      <div className="mm-levels">
        <button aria-pressed={!layer} onClick={()=>jump()}>全部 {d.nodes.length}</button>
        {layerIds.map(l=><button key={l} title={descriptions[l]} aria-pressed={l===layer} onClick={()=>jump(l===layer?undefined:l)}
          data-tier={l}><i/>{layers[l]} <b>{d.nodes.filter(m=>m.layer===l).length}</b></button>)}
      </div>
      <span data-wires={d.links.filter(r=>r.port).length} className="mm-stat">{d.links.filter(r=>r.port).length} 条接线 · {gaps.length} 个空输入</span>
      <button onClick={()=>toggleUI(!ui)} aria-pressed={ui}>界面连线 {uiCount}</button>
      <button onClick={()=>toggleAll(!all)} aria-pressed={all}>全部依赖</button>
      {chosen&&<button aria-pressed={focusOnly} onClick={()=>{toggleFocus(!focusOnly);if(!focusOnly)frame([...around].filter(Boolean) as string[],true);else frame();}}>
        {focusOnly?"显示全部":"只看关联"}</button>}
    </div>
    <div className="mm-board" tabIndex={-1} ref={board} data-compact={zoom<.56} data-map={storage}>
      <CanvasSurface<Tile,Wire> grid={{gap:22,size:1.2,color:"#cadeda"}} nodes={nodes} edges={edges} nodeTypes={nodeTypes}
        defaultViewport={initial??{x:10,y:8,zoom:.85}} viewKey={viewKey} minZoom={.12} maxZoom={2.1}
        reconnectRadius={Math.max(9,8/zoom)} selectionOnDrag={marquee} panOnDrag={marquee?[1]:[0,1]} nodesFocusable={false}
        onNodesChange={changes=>{
          selection.applyChanges(changes);
          const moved=changes.flatMap(c=>c.type==="position"&&c.position?[[c.id,c.position]]:[]);
          if(moved.length)layout.shift(Object.fromEntries(moved));
        }} onNodeDragStart={layout.begin} onNodeDragStop={layout.drop}
        onNodeClick={(e,n)=>{if(!e.shiftKey&&!e.ctrlKey&&!e.metaKey)choose(n.id);}}
        onNodeDoubleClick={(_,n)=>frame([n.id],true)}
        onPaneClick={()=>{examine(undefined);picking(undefined);notice("");selection.clear();select(undefined);toggleFocus(false);}}
        {...edgeGestures<Wire>({inspect:inspectWire,detach:e=>disconnect(e.data!.route),
          replace:(e,source)=>{const port=e.data!.route.port;if(port)connect(source,port);}})}
        onConnect={c=>{if(c.targetHandle?.startsWith("in-"))connect(c.source,c.targetHandle.slice(3));}}>
        <ViewportPortal>
          {bands.map(({layer:l,y})=>
            <div className="mm-band" key={l+y} data-tier={l} style={{top:y-72,left:26}}>
              <i/><b>{layers[l]}</b><span>{descriptions[l]}</span>
            </div>)}
        </ViewportPortal>
        {layout.groups.map(g=>{
          const members=g.members.filter(filter).map(id=>layout.boxes.get(id)!).filter(Boolean);
          return members.length===g.members.length&&<CanvasEnvelope key={g.id} title={g.name} range={range}
            members={members} active={activeGroup?.id===g.id} folded={g.folded}
            onSelect={ids=>selection.selectGroup(ids)} onPreview={layout.draw} onCancel={()=>layout.draw(undefined)}
            onMove={layout.move} onFold={value=>{layout.fold(g.id,value);selection.clear();}}/>;
        })}
      </CanvasSurface>
      {current&&<div className="mm-edge" ref={details} tabIndex={-1} role="dialog" aria-label="连线详情">
        <button className="mm-close" title="关闭连线详情" onClick={()=>examine(undefined)}><X/></button>
        <strong>{current.label}</strong><small>{description(current)}</small>
        <div><button onClick={()=>choose(current.provider)}>{index.get(current.provider)?.name}</button>
          <ChevronRight/><button onClick={()=>choose(current.consumer)}>{index.get(current.consumer)?.name}</button></div>
        {!!actions.length&&<div className="mm-options">{actions.map(a=>
          <button key={a.command.id} aria-keyshortcuts={a.shortcut} onClick={()=>issue(a.command)}>{a.title}
            {a.shortcut&&<kbd>{a.shortcut}</kbd>}</button>)}</div>}
        {current.port&&d.ports.some(p=>p.id===current.port&&p.max===1)&&
          <small>拖动输出端可换线，拖到空白处可预览断开。</small>}
        {current.evidence.map((r,i)=><code key={i}>{r.file}{r.line?":"+r.line:""}</code>)}
      </div>}
      <div className="mm-controls">
        <button title={marquee?"改为平移":"框选模块"} aria-pressed={marquee} onClick={()=>setTool(!marquee)}>{marquee?<Scan/>:<MousePointer2/>}</button>
        <button disabled={selection.ids.length<2} title={activeGroup?"取消编组":"组合选中模块"} onClick={arrange}>
          {activeGroup?<Ungroup/>:<GroupIcon/>}</button>
        <button disabled={!layout.canUndo} title="撤回排版" onClick={layout.undo}><Undo2/></button>
        <button disabled={!layout.canRedo} title="重做排版" onClick={layout.redo}><Redo2/></button>
        <button title="缩小" onClick={()=>void flow.zoomOut()}><Minus/></button>
        <button title="按宽度显示" onClick={()=>frame()}>{Math.round(zoom*100)}%</button>
        <button title="放大" onClick={()=>void flow.zoomIn()}><Plus/></button>
        <button title="适应全图" onClick={()=>frame(undefined,true)}><Maximize2/></button>
        <button title="重置排版" onClick={()=>{layout.reset();selection.clear();show(undefined);requestAnimationFrame(()=>frame(undefined,true));}}><RotateCcw/></button>
      </div>
    </div>
    <footer className="mm-footer" role="status">
      <span>{message||(pick?"已选 "+index.get(pick)?.name+" 的输出，点击接收模块的输入":"右击连线查看操作。Shift 框选，Ctrl + G 编组。拖边线移动整组，拉角点缩放。")}</span>
      <div><Layers/>提供方 → 使用方　<i/>必需　<i className="may"/>可选　<i className="static"/>固定引用</div>
    </footer>
  </div>;
}
export function ModuleMap(props:BoardProps){return <ReactFlowProvider><Board {...props}/></ReactFlowProvider>;}
