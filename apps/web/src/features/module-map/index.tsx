import {type Diagram,description,layers,isObjects} from "./model";
export {ModuleMap} from "./Map";
export {layers};
export type {Diagram,BoardProps,Item,Route,Reference,Command,Layer} from "./model";

export function EvidencePanel({diagram,focus,select}:{diagram:Diagram;focus:string;select:(id:string)=>void}){
  const n=diagram.nodes.find(v=>v.id===focus);
  if(!n)return null;
  const links=diagram.links.filter(l=>l.provider===focus||l.consumer===focus);
  const info=links.filter(isObjects);
  return <section className="mm-facts">
    <div className="mm-fact-title" data-tier={n.layer}><i/>{layers[n.layer]}　{n.role}</div>
    {info.map(r=><div key={r.provider+r.consumer} className="mm-object">{r.evidence.find(e=>e.kind==="composition")?.label??r.label}</div>)}
    <details>
      <summary>直接关系与源码 · {links.length}</summary>
      <code>{n.entry}</code>
      {links.map(r=>{
        const upstream=r.consumer===focus;
        const other=diagram.nodes.find(m=>m.id===(upstream?r.provider:r.consumer));
        return <div className="mm-fact" key={JSON.stringify([r.port,r.provider,r.consumer])}>
          <button onClick={()=>other&&select(other.id)}>{upstream?"来自":"提供给"} · {other?.name}</button>
          <small>{r.label} · {description(r)}</small>
          {r.evidence.map((e,i)=><code key={i}>{e.test?"测试 · ":""}{e.file}{e.line?":"+e.line:""}</code>)}
        </div>;
      })}
    </details>
    {n.actions.length>0&&<details><summary>界面按钮 · {n.actions.length}</summary>
      {n.actions.map((a,i)=><code key={i}>{a}</code>)}</details>}
  </section>;
}
