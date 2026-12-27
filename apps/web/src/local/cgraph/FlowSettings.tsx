import {useState} from "react";
import {flowOpSchema,flowPortSchema,type FlowFailure,type FlowOp,type FlowPlan,type FlowPort} from "@co-growth/contracts/graph";
import {t} from "../../i18n";
import type {CanvasDraft} from "../../types";
import {opHelp,opName,portName} from "./flowLabels";

type Props={draft:CanvasDraft;plan:FlowPlan;change:(plan:FlowPlan)=>void;problem?:FlowFailure};
export function FlowSettings({draft,plan,change,problem}:Props){
  const [query,search]=useState("");
  const [onlyActive,limit]=useState(false);
  const nodes=new Map(draft.nodes.map(n=>[n.id,n.title||n.id]));
  const ops=new Map(plan.nodes.map(n=>[n.id,n.op]));
  const ports=new Map(plan.edges.map(e=>[e.id,e.port]));
  const needle=query.trim().toLowerCase();
  const visible=(s:string,active:boolean)=>(!onlyActive||active)&&s.toLowerCase().includes(needle);
  const setNode=(id:string,value:string)=>{
    if(value)ops.set(id,value as FlowOp);else ops.delete(id);
    change({...plan,nodes:[...ops].map(([id,op])=>({id,op}))});
  };
  const setEdge=(id:string,value:string)=>{
    if(value)ports.set(id,value as FlowPort);else ports.delete(id);
    change({...plan,edges:[...ports].map(([id,port])=>({id,port}))});
  };
  return <>
    <p className="cg-flow-guide">{draft.nodes.length?t("先选卡片的操作，再指定每条线传什么。普通卡片和关系不参与运行。"):
      t("先回到画布添加卡片，写入正文，再用箭头连接卡片。")}</p>
    {draft.nodes.length>6&&<div className="cg-flow-search">
      <input type="search" aria-label={t("查找节点或连线")} placeholder={t("查找节点或连线")} value={query} onChange={e=>search(e.target.value)}/>
      <label><input type="checkbox" checked={onlyActive} onChange={e=>limit(e.target.checked)}/>{t("只看参与运行的项")}</label>
    </div>}
    {!!draft.nodes.length&&<div className="cg-flow-setup">
      <section>
        <h3>{t("节点操作")}<small>{plan.nodes.length} / {draft.nodes.length}</small></h3>
        {draft.nodes.map((n,i)=>{
          const op=ops.get(n.id);
          if(!visible(n.title+" "+n.id,!!op))return null;
          return <label key={n.id} data-node={n.id} className="cg-flow-setting" aria-invalid={problem?.node===n.id}>
            <span title={n.id}>{i+1} · {nodes.get(n.id)}</span>
            <select aria-label={t("节点 {0} 的操作",nodes.get(n.id))} value={op||""} onChange={e=>setNode(n.id,e.target.value)}>
              <option value="">{t("普通卡片")}</option>
              {flowOpSchema.options.map(key=><option key={key} value={key}>{opName(key)}</option>)}
            </select>
            {op&&<small>{opHelp(op)}</small>}
          </label>;
        })}
      </section>
      <section>
        <h3>{t("连线传值")}<small>{plan.edges.length} / {draft.edges.length}</small></h3>
        {!draft.edges.length&&<p>{t("在画布上用箭头连接两张卡片后，可以在这里设置传值。")}</p>}
        {draft.edges.map((e,i)=>{
          const port=ports.get(e.id);
          const route=nodes.get(e.source)+(e.directed===false?" — ":" → ")+nodes.get(e.target);
          if(!visible(route+" "+e.label+" "+e.id+" "+(e.description??""),!!port))return null;
          return <label key={e.id} data-edge={e.id} className="cg-flow-setting" aria-invalid={problem?.edge===e.id}>
            <span title={e.id}>{i+1} · {e.label||t("连线")}</span>
            <select aria-label={t("连线 {0} 的传值方式",i+1)} value={port||""} onChange={ev=>setEdge(e.id,ev.target.value)}>
              <option value="">{t("仅作关系")}</option>
              {flowPortSchema.options.map(key=><option key={key} disabled={e.directed===false} value={key}>{portName(key)}</option>)}
            </select>
            <small>{route}</small>
            {e.description&&<small className="cg-flow-note" title={e.description}>{e.description}</small>}
            {e.directed===false&&<small>{t("无向关系不能传值。")}</small>}
          </label>;
        })}
      </section>
    </div>}
  </>;
}
