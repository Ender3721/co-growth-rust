import {graphThumbnail} from "@co-growth/information-core";
import {useEffect,useMemo,useState} from "react";
import {useGraphFiles} from "./cgraph";
import {t,useUiLanguage} from "../i18n";
import {Blocks,Compass,FolderOpen,Library,Network} from "lucide-react";
import type {ProjectSummary} from "@co-growth/contracts/graph";
import {QuickColumn,StartPreview,type QuickSection} from "../DashboardQuickStart";
import {validDrawing,type CanvasObject} from "../canvasObjects";
import {CanvasProjectPreview} from "../CanvasProjectPreview";
import type {CanvasDetail,CanvasSummary} from "../types";
import type {AccountOverview,Filter,Repository,View} from "./repository";
import type {Panel} from "./WorkHome";

type Props={
  repo:Repository;
  views:View[];
  overview?:AccountOverview|null;
  personal:boolean;
  detail?:CanvasDetail;
  enabled:(key:string)=>boolean;
  connected:(slot:string)=>boolean;
  page:(panel?:Panel,kind?:Filter,id?:string)=>void;
  createCanvas:()=>void;
  open:(id:string,feature?:"guide"|"engineering"|"card")=>void;
  build:()=>void;
  busy:boolean;
};

function preview(view:View,detail?:CanvasDetail,item?:ProjectSummary):CanvasSummary|undefined {
  const base={id:view.id,title:view.title,canvas_type:"knowledge_discovery" as const,
    updated_at:new Date(view.updated||0).toISOString()};
  if(detail?.canvas.id===view.id)return {...base,...graphThumbnail(detail.nodes,detail.edges)};
  if(!item)return;
  return {...base,node_count:item.count??0,preview_edges:item.preview_edges??[],
    preview_nodes:(item.preview_nodes??[]).map(n=>({...n,type:"note",drawing:validDrawing(n.drawing as CanvasObject)}))};
}

export function QuickStart({repo,views,overview,personal,detail,enabled,connected,page,createCanvas,open,build,busy}:Props){
  useUiLanguage();
  const files=useGraphFiles();
  const [expanded,expand]=useState<Partial<Record<QuickSection,boolean>>>({});
  const [stars,load]=useState<{id:string;title:string}[]>();
  const [thumbs,store]=useState<{source:View[];items:ProjectSummary[]}>();
  const recent=useMemo(()=>overview
    ? overview.recentCanvases.flatMap(id=>views.find(view=>view.id===id)??[])
    : personal?[]:[...views].sort((a,b)=>b.updated-a.updated).slice(0,6),[overview,personal,views]);
  const [error,report]=useState(false);
  const reveal=(section:QuickSection)=>()=>expand(old=>({...old,[section]:true}));
  const canRead=connected("startObjects");
  const showStars=canRead&&(personal||connected("startStars"));
  const current=detail?.canvas.id;
  const edit=enabled("canvas.workspace");
  useEffect(()=>{
    if(!expanded.canvases||!canRead||!recent.length)return;
    const ctrl=new AbortController();
    void repo.projects("canvas","all",0,ctrl.signal,recent.map(view=>view.object))
      .then(data=>{if(!ctrl.signal.aborted)store({source:recent,items:data.items});})
      .catch(()=>{ /* Titles stay usable when a preview is unavailable. */ });
    return ()=>ctrl.abort();
  },[expanded.canvases,canRead,repo,recent]);
  useEffect(()=>{
    if(!expanded.cards||!showStars)return;
    const ctrl=new AbortController();
    report(false);
    const ids=overview?.recentCards??[];
    const read=personal ? ids.length
      ? repo.projects("card","all",0,ctrl.signal,ids).then(data=>ids.flatMap(id=>
          data.items.find(item=>item.id===id&&!item.privacyLocked&&!item.viewProtected)??[]))
      : Promise.resolve([])
      : repo.recentStars(ctrl.signal);
    void read.then(items=>{if(!ctrl.signal.aborted)load(items);})
      .catch(()=>{if(!ctrl.signal.aborted)report(true);});
    return ()=>ctrl.abort();
  },[expanded.cards,showStars,repo,views,overview,personal]);
  return <section className="dashboard-quick" aria-labelledby="dashboard-quick-title">
    <div className="lc-quick-heading">
      <h2 id="dashboard-quick-title">{t("快速开始")}</h2>
      <div>
        {enabled("file.cgraph")&&<button onClick={files.open} title={t("打开或置入 .cgraph 和 .cgraphx")}><FolderOpen size={16}/>{t("打开图文档")}</button>}
        <button onClick={build} disabled={busy}><Blocks size={16}/>{t("构建空间")}</button>
      </div>
    </div>
    <div className="dashboard-quick-columns">
      <QuickColumn label={t("新的探索与构建")} icon={<Compass/>} open={!!expanded.start} reveal={reveal("start")}>
        <button className="text-button dashboard-all" onClick={()=>page("library","canvas")}>{t("我的画布")}</button>
        <div className="dashboard-start-icons">
          {edit&&<button onClick={createCanvas}><StartPreview mode="question"/><strong>{t("新建画布")}</strong></button>}
          {current&&edit&&enabled("guide.tasks")&&<button onClick={()=>open(current,"guide")}><StartPreview mode="guide"/><strong>{t("引领规划")}</strong></button>}
          {current&&edit&&enabled("canvas.engineering")&&<button onClick={()=>open(current,"engineering")}><StartPreview mode="engineering"/><strong>{t("工程模式")}</strong></button>}
          {current&&edit&&<button onClick={()=>open(current,"card")}><StartPreview mode="note"/><strong>{t("随心小记")}</strong></button>}
          {canRead&&<button onClick={()=>page("library","graph")}><StartPreview mode="gem"/><strong>{t("查看联图")}</strong></button>}
          {canRead&&<button onClick={()=>page("library","card")}><StartPreview mode="review"/><strong>{t("回顾卡片")}</strong></button>}
        </div>
      </QuickColumn>
      <QuickColumn label={t("最近编辑的画布")} icon={<Network/>} open={!!expanded.canvases} reveal={reveal("canvases")}>
        <button className="text-button dashboard-all" onClick={()=>page("library","canvas")}>{t("查看全部画布")}</button>
        <div className="dashboard-recent-list">{recent.map(item=>{
          const thumb=preview(item,detail,thumbs?.source===recent?thumbs.items.find(v=>v.id===item.object):undefined);
          return <article className="canvas-project-card" key={item.id}>
            <button className="canvas-project-open" aria-label={item.title} title={item.title}
              onClick={()=>edit?open(item.id):canRead?page("library","canvas",item.object):page("settings")}>
              {thumb?<CanvasProjectPreview canvas={thumb}/>:<div className="canvas-project-preview">
                <div className="canvas-preview-empty"><Network size={23}/><span>{item.count} {t("张卡片")}</span></div>
              </div>}
              <div className="canvas-project-copy"><h3>{item.title}</h3></div>
            </button>
          </article>;
        })}</div>
        {!recent.length&&<small>{personal&&!overview?t("同步后显示账号内容"):t("还没有画布")}</small>}
      </QuickColumn>
      <QuickColumn label={t("最近收藏的卡片")} icon={<Library/>} open={!!expanded.cards} reveal={reveal("cards")}>
        {canRead&&<button className="text-button dashboard-all" onClick={()=>page("library","card")}>{t("查看全部卡片")}</button>}
        {personal&&!overview?<small>{t("同步后显示账号内容")}</small>:!showStars?<small>{t("收藏入口已暂停")}</small>:error?<small>{t("读取收藏失败")}</small>:!stars?<small>{t("加载中…")}</small>:
          stars.length?<div className="dashboard-recent-list cards">{stars.map(item=>
            <article className="knowledge-card" key={item.id}><div className="knowledge-card-head"><h3>
              <button title={item.title} onClick={()=>page("library","card",item.id)}>{item.title}</button>
            </h3></div></article>)}</div>:<small>{t("还没有收藏卡片")}</small>}
      </QuickColumn>
    </div>
  </section>;
}
