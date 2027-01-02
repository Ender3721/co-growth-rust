import {lazy,Suspense} from "react";
import {CanvasProjectPreview} from "../../CanvasProjectPreview";
import type {CanvasObject} from "../../canvasObjects";
import type {Snapshot as TraceSnapshot} from "../../TraceSquare";
import {snippet} from "../snippet";
import {t} from "../../i18n";
import {Reading} from "./Reading";

const TraceContent=lazy(()=>import("../../TraceSquare").then(module=>({default:module.TraceContent})));
type Kind="card"|"graph"|"canvas";
type Point={id:string;title:string;x:number;y:number;width?:number|null;height?:number|null;drawing?:CanvasObject};
export type Preview={count:number;nodes:Point[];edges:{source:string;target:string;directed?:boolean}[]};
export type Snapshot={id:string;title:string;introduction:string;author:string;snapshot:TraceSnapshot};

export function Geometry({title,kind,preview}:{title:string;kind:Kind;preview?:Preview}){
  if(!preview?.nodes.length||kind==="card")return null;
  const nodes=preview.nodes.filter(n=>Number.isFinite(n.x)&&Number.isFinite(n.y)).map(n=>({
    id:n.id,title:snippet(n.title||"").body.slice(0,96),type:"note" as const,
    x:n.x,y:n.y,width:n.width||240,height:n.height||130,drawing:n.drawing
  }));
  if(!nodes.length)return null;
  return <CanvasProjectPreview graph={kind==="graph"} canvas={{
    id:"public-preview",title,canvas_type:"knowledge_discovery",updated_at:"",
    node_count:preview.count,preview_nodes:nodes,preview_edges:preview.edges
  }}/>;
}

export function SharedSnapshot({snapshot,title}:{snapshot:TraceSnapshot;title:string}){
  if(snapshot.kind!=="card"){
    // Some early snapshots predate the canvas metadata. Preserve every node,
    // drawing, edge and coordinate and only supply the missing display header.
    const detail:TraceSnapshot=snapshot.kind==="canvas"&&!snapshot.canvas
      ?{...snapshot,canvas:{id:"shared-preview",title,canvas_type:"knowledge_discovery",version:1}}:snapshot;
    return <Suspense fallback={<p role="status">{t("正在读取…")}</p>}><TraceContent snapshot={detail}/></Suspense>;
  }
  return <>{snapshot.nodes.map(n=><section key={n.id}>
    {n.title!==title&&<h3>{n.title}</h3>}
    {n.summary&&n.content&&n.summary!==n.content&&<details><summary>{t("摘要")}</summary><Reading body={n.summary}/></details>}
    <Reading body={n.content||n.summary||""} media={n.media}/>
  </section>)}</>;
}
