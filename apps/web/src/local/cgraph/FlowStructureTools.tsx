import {NodeToolbar,Position,useStore} from "@xyflow/react";
import {Focus,Play,RotateCcw,X} from "lucide-react";
import {t} from "../../i18n";
import {portName} from "./flowLabels";
import type {FlowStructure,FlowView} from "./flowStructures";
import type {Timeline} from "./timeline";
import {deliveries} from "./timeline";

type Tools={
  group:FlowStructure;active:boolean;saving:boolean;
  run:(id:string)=>void;locate:(ids:string[])=>void;highlight:(id?:string)=>void;
};

// A viewport toolbar keeps its hit target readable at every canvas zoom.
// It follows the input card, and never becomes part of the card's content.
export function StructureTools({group,active,saving,run,locate,highlight}:Tools){
  const {root,name,plan}=group;
  const small=useStore(state=>state.transform[2]<.34);
  const label=active?t("重跑"):t("运行");
  const fit=t("定位结构 {0}，共 {1} 个节点",name,plan.nodes.length);
  return <NodeToolbar nodeId={root} isVisible position={Position.Top} align="start" offset={small?3:10} data-small={small}
    className="cg-structure-tools nodrag nopan nokey" data-editor-obstacle="" data-flow-root={root} data-active={active}
    onPointerDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}
    onPointerEnter={()=>highlight(root)} onPointerLeave={()=>highlight()}
    onFocus={()=>highlight(root)} onBlur={()=>highlight()}
    onKeyDown={e=>{if(e.key!=="Escape")e.stopPropagation();}}>
    <button className="cg-run" disabled={saving} onClick={e=>{e.stopPropagation();run(root);}}
      title={label+" · "+name} aria-label={label+" "+name}>
      {active?<RotateCcw size={14}/>:<Play size={14}/>}{label}<span>{name}</span>
    </button>
    <button title={fit} aria-label={fit} onClick={e=>{e.stopPropagation();locate(plan.nodes.map(n=>n.id));}}>
      <Focus size={15}/>
    </button>
  </NodeToolbar>;
}

type Details={
  view:FlowView;id:string;select:(id?:string)=>void;
  play:Timeline|null;index:number;delivered:boolean;disabled:boolean;
};
export function FlowRelation({view,id,select,play,index,delivered,disabled}:Details){
  const edge=view.edges.get(id);
  if(!edge)return null;
  const port=view.ports.get(id);
  // A tightly zoomed pair can have several lanes in the same hit area.
  // Include reverse lanes and duplicate names, preserving document order.
  const peers=Array.from(view.edges.values()).filter(line=>
    line.source===edge.source&&line.target===edge.target||line.source===edge.target&&line.target===edge.source);
  const rows=play&&play.wires.has(id)?deliveries(play,id,index,delivered):undefined;
  return <aside className="cg-relation" data-editor-obstacle="" data-relation={id} data-channel={port} aria-label={t("关系描述")}
    onKeyDown={e=>{if(e.key!=="Escape")e.stopPropagation();}}>
    <header>
      {peers.length>1?<select aria-label={t("同一对节点的关系")} value={id} title={edge.label||t("关联")}
        onChange={e=>select(e.target.value)}>
        {peers.map((line,i)=><option key={line.id} value={line.id}>
          {i+1}/{peers.length} · {line.label||t("关联")} {line.directed===false?"—":line.source===peers[0].source?"→":"←"}
        </option>)}
      </select>:<strong>{edge.label||t("关联")}</strong>}
      <span>{port?portName(port):t("仅作关系")}</span>
      <button aria-label={t("关闭关系描述")} onClick={()=>select()}><X size={16}/></button>
    </header>
    <div className="cg-relation-body" key={id}>
      <div className="cg-relation-route">
        <span>{view.cards.get(edge.source)||edge.source}</span>
        <b>{edge.directed===false?"—":"→"}</b>
        <span>{view.cards.get(edge.target)||edge.target}</span>
      </div>
      <p>{edge.description?.trim()||t("这条关系还没有说明。")}</p>
      {disabled&&<small>{t("本次运行已关闭反馈。")}</small>}
      {rows&&<section>
        <b>{t("已传递的值")}</b>
        {!rows.length?<small>{t("还没有传值")}</small>:rows.map(row=>
          <div key={row.round} data-delivery={row.round}><small>{t("第 {0} 轮",row.round)}</small>
            <div>{row.values.join(" · ")}</div></div>)}
      </section>}
    </div>
  </aside>;
}
