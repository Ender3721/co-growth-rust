import {useEffect,useState} from "react";
import {useGraphFiles} from "./cgraph";
import {t,useUiLanguage} from "../i18n";
import {Blocks,Compass,FolderOpen,Library,Network} from "lucide-react";
import type {SpaceObject} from "@co-growth/contracts/graph";
import {QuickColumn,StartPreview,type QuickSection} from "../DashboardQuickStart";
import {CanvasProjectPreview} from "../CanvasProjectPreview";
import type {CanvasDetail,CanvasSummary} from "../types";
import type {Filter,Repository,View} from "./repository";
import type {Panel} from "./WorkHome";

type Props={
  repo:Repository;
  views:View[];
  detail?:CanvasDetail;
  enabled:(key:string)=>boolean;
  connected:(slot:string)=>boolean;
  page:(panel?:Panel,kind?:Filter,id?:string)=>void;
  createCanvas:()=>void;
  open:(id:string,feature?:"guide"|"engineering"|"card")=>void;
  build:()=>void;
  busy:boolean;
};

function preview(view:View,detail?:CanvasDetail):CanvasSummary|undefined {
  if(!detail||detail.canvas.id!==view.id)return;
  const nodes=detail.nodes.slice(0,150);
  const ids=new Set(nodes.map(n=>n.id));
  return {id:view.id,title:view.title,canvas_type:"knowledge_discovery",node_count:view.count,
    updated_at:new Date(view.updated||0).toISOString(),
    preview_nodes:nodes.map(n=>({id:n.id,type:n.type,title:n.title,x:n.x,y:n.y,width:n.width??240,height:n.height??120})),
    preview_edges:detail.edges.filter(e=>ids.has(e.source)&&ids.has(e.target)).slice(0,200)};
}

export function QuickStart({repo,views,detail,enabled,connected,page,createCanvas,open,build,busy}:Props){
  useUiLanguage();
  const files=useGraphFiles();
  const [expanded,expand]=useState<Partial<Record<QuickSection,boolean>>>({});
  const [stars,load]=useState<SpaceObject[]>();
  const [error,report]=useState(false);
  const reveal=(section:QuickSection)=>()=>expand(old=>({...old,[section]:true}));
  const canRead=connected("startObjects");
  const showStars=canRead&&connected("startStars");
  const current=detail?.canvas.id;
  const edit=enabled("canvas.workspace");
  useEffect(()=>{
    if(!expanded.cards||!showStars)return;
    const ctrl=new AbortController();
    report(false);
    void repo.recentStars(ctrl.signal).then(items=>{if(!ctrl.signal.aborted)load(items);})
      .catch(()=>{if(!ctrl.signal.aborted)report(true);});
    return ()=>ctrl.abort();
  },[expanded.cards,showStars,repo,views]);
  return <section className="dashboard-quick" aria-labelledby="dashboard-quick-title">
    <div className="lc-quick-heading">
      <h2 id="dashboard-quick-title">快速开始</h2>
      <div>
        {enabled("file.cgraph")&&<button onClick={files.open} title={t("打开或置入 .cgraph 和 .cgraphx")}><FolderOpen size={16}/>{t("打开图文档")}</button>}
        <button onClick={build} disabled={busy}><Blocks size={16}/>构建空间</button>
      </div>
    </div>
    <div className="dashboard-quick-columns">
      <QuickColumn label="新的探索与构建" icon={<Compass/>} open={!!expanded.start} reveal={reveal("start")}>
        <button className="text-button dashboard-all" onClick={()=>page("library","canvas")}>我的画布</button>
        <div className="dashboard-start-icons">
          {edit&&<button onClick={createCanvas}><StartPreview mode="question"/><strong>新建画布</strong></button>}
          {current&&edit&&enabled("guide.tasks")&&<button onClick={()=>open(current,"guide")}><StartPreview mode="guide"/><strong>引领规划</strong></button>}
          {current&&edit&&enabled("canvas.engineering")&&<button onClick={()=>open(current,"engineering")}><StartPreview mode="engineering"/><strong>工程模式</strong></button>}
          {current&&edit&&<button onClick={()=>open(current,"card")}><StartPreview mode="note"/><strong>随心小记</strong></button>}
          {canRead&&<button onClick={()=>page("library","graph")}><StartPreview mode="gem"/><strong>查看联图</strong></button>}
          {canRead&&<button onClick={()=>page("library","card")}><StartPreview mode="review"/><strong>回顾卡片</strong></button>}
        </div>
      </QuickColumn>
      <QuickColumn label="最近编辑的画布" icon={<Network/>} open={!!expanded.canvases} reveal={reveal("canvases")}>
        <button className="text-button dashboard-all" onClick={()=>page("library","canvas")}>查看全部画布</button>
        <div className="dashboard-recent-list">{[...views].sort((a,b)=>b.updated-a.updated).slice(0,6).map(item=>{
          const thumb=preview(item,detail);
          return <article className="canvas-project-card" key={item.id}>
            <button className="canvas-project-open" aria-label={item.title} title={item.title}
              onClick={()=>edit?open(item.id):canRead?page("library","canvas",item.object):page("settings")}>
              {thumb?<CanvasProjectPreview canvas={thumb}/>:<div className="canvas-project-preview">
                <div className="canvas-preview-empty"><Network size={23}/><span>{item.count} 张卡片</span></div>
              </div>}
              <div className="canvas-project-copy"><h3>{item.title}</h3></div>
            </button>
          </article>;
        })}</div>
        {!views.length&&<small>还没有画布</small>}
      </QuickColumn>
      <QuickColumn label="最近收藏的卡片" icon={<Library/>} open={!!expanded.cards} reveal={reveal("cards")}>
        {canRead&&<button className="text-button dashboard-all" onClick={()=>page("library","card")}>查看全部卡片</button>}
        {!showStars?<small>收藏入口已暂停</small>:error?<small>读取收藏失败</small>:!stars?<small>加载中…</small>:
          stars.length?<div className="dashboard-recent-list cards">{stars.map(item=>
            <article className="knowledge-card" key={item.id}><div className="knowledge-card-head"><h3>
              <button title={item.title} onClick={()=>page("library","card",item.id)}>{item.title}</button>
            </h3></div></article>)}</div>:<small>还没有收藏卡片</small>}
      </QuickColumn>
    </div>
  </section>;
}
