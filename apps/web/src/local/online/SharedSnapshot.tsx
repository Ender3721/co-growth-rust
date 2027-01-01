import {CanvasProjectPreview} from "../../CanvasProjectPreview";
import {snippet} from "../snippet";
import {t} from "../../i18n";
import {Reading} from "./Reading";

type Kind="card"|"graph"|"canvas";
type Point={id:string;title:string;x:number;y:number;width?:number|null;height?:number|null};
export type Preview={count:number;nodes:Point[];edges:{source:string;target:string}[]};
export type Snapshot={id:string;title:string;introduction:string;author:string;snapshot:{
  kind:Kind;nodes:(Point&{subtitle?:string;content:string;summary?:string;media?:{kind:string;id:string;url:string;title?:string}[]})[];
  edges:{id:string;source:string;target:string;label?:string}[]
}};

export function Geometry({title,kind,preview}:{title:string;kind:Kind;preview?:Preview}){
  if(!preview?.nodes.length||kind==="card")return null;
  const nodes=preview.nodes.slice(0,80).filter(n=>Number.isFinite(n.x)&&Number.isFinite(n.y)).map(n=>({
    id:n.id,title:snippet(n.title||"").body.slice(0,96),type:"note" as const,
    x:n.x,y:n.y,width:n.width||240,height:n.height||130
  }));
  if(!nodes.length)return null;
  return <CanvasProjectPreview graph={kind==="graph"} canvas={{
    id:"public-preview",title,canvas_type:"knowledge_discovery",updated_at:"",
    node_count:preview.count,preview_nodes:nodes,preview_edges:preview.edges.slice(0,160)
  }}/>;
}

export function SharedSnapshot({snapshot,title}:{snapshot:Snapshot["snapshot"];title:string}){
  const titles=new Map(snapshot.nodes.map(n=>[n.id,snippet(n.title).body||t("图形")]));
  return <>
      <Geometry title={title} kind={snapshot.kind} preview={{...snapshot,count:snapshot.nodes.length}}/>
      {snapshot.nodes.filter(n=>n.title!=="画布图形"||n.content||n.subtitle||n.summary).map(n=><section key={n.id}>
        {n.title!==title&&<h3>{n.title}</h3>}
        {n.subtitle&&<small>{n.subtitle}</small>}
        <Reading body={n.content||n.summary||""} media={n.media}/>
      </section>)}
      {snapshot.edges.length>0&&<details>
        <summary>{t("查看 {0} 条关系",snapshot.edges.length)}</summary>
        {snapshot.edges.map(e=><p key={e.id}>{titles.get(e.source)} → {titles.get(e.target)} {e.label&&" · "+e.label}</p>)}
      </details>}
  </>;
}
