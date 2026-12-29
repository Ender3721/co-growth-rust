import {useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import {ArrowLeft,CloudUpload,Link2} from "lucide-react";
import {t} from "../i18n";
import {GraphEditor} from "../features/linked-editor";
import type {LinkedGraphNode} from "../features/linked-data";
import {CardMedia} from "../CardMedia";
import {MarkdownContent} from "../MarkdownContent";
import {failure,type ProjectDocument,type Repository} from "./repository";
import "../linkedGraph.css";
import "./reader.css";

type Props={
  searchFocus?:{node?:string;unplaced?:boolean};
  syncAvailable:boolean; id:string; kind:"graph"|"card"; repo:Repository;
  items:readonly {id:string;title:string}[]; select:(id:string)=>void;
  close:()=>void; details:(id:string)=>void;
};
function Graph({doc,node}:{doc:ProjectDocument;node?:string}){
  const focus=node&&doc.nodes.some(n=>n.id===node)?node:undefined;
  const [selected,select]=useState(focus??doc.nodes[0].id);
  const [error,report]=useState("");
  const nodes=useMemo<LinkedGraphNode[]>(()=>doc.nodes.map(n=>({
    ...n,summary:n.subtitle??"",tags:[],card_type:"knowledge"
  })),[doc]);
  const comment=doc.nodes.find(n=>n.id===selected)?.comment;
  return <>
    {error&&<p role="alert" className="form-error">{error}</p>}
    {node&&!focus&&<p role="status">{t("搜索结果中的节点已删除，请重新搜索。")}</p>}
    <GraphEditor reading disabled initialView={{selected:focus,detailsOpen:!!focus}} nodes={nodes} edges={doc.edges} selected={selected} onSelect={select}
      extraFields={comment&&<p className="lc-reader-comment">{comment}</p>}
      onError={report} onChange={()=>{}}/>
  </>;
}
function Card({doc,label}:{doc:ProjectDocument;label?:string}){
  const n=doc.nodes[0];
  return <article className="card-reader-document">
    <header className="card-reader-heading"><span className="card-reader-type">{doc.privacyLocked?t("卡片 · 隐私已锁"):t("卡片")}</span><h1>{doc.title&&doc.title!=="未命名卡片"?doc.title:label||doc.title}</h1>
      {n.subtitle&&<p>{n.subtitle}</p>}</header>
    {n.content?<MarkdownContent content={n.content} media={n.media}/>:!n.media?.length&&<p className="lc-muted">{t("这张卡片还没有正文。")}</p>}
    <CardMedia media={n.media} content={n.content} previewImages/>
    {n.comment&&<section className="card-reader-section"><h2>{t("个人理解")}</h2><MarkdownContent content={n.comment}/></section>}
    {n.sourceTerm&&<section className="card-reader-section"><h2>{t("来源词")}</h2>{n.sourceTerm}</section>}
  </article>;
}
function IncludeProject({doc,repo}:{doc:ProjectDocument;repo:Repository}){
  const [state,status]=useState<"busy"|"done">();
  const [error,report]=useState("");
  async function add(){
    const scope=doc.kind==="graph"?"联图及其全部节点内容":"卡片内容";
    if(state||!confirm("将「"+doc.title+"」的"+scope+"加入个人空间双向同步？这项内容此前仅在本机保存。"))return;
    status("busy");report("");
    try{
      await repo.send({action:"includeProject",object:doc.id,version:doc.version});
      status("done");
    }catch(e){status(undefined);report(failure(e));}
  }
  return <div className="lc-include">
    <button className="secondary-button inline" disabled={!!state} onClick={()=>void add()}><CloudUpload size={16}/>
      {state==="done"?t("已加入同步"):state==="busy"?"正在加入…":"加入个人空间同步"}</button>
    {error&&<span role="alert">{error}</span>}
  </div>;
}
export function ProjectReader({id,kind,repo,items,select,close,details,syncAvailable,searchFocus}:Props){
  const ref=useRef<HTMLDialogElement>(null);
  const [loaded,read]=useState<ProjectDocument>();
  const [problem,report]=useState("");
  const [retry,again]=useState(0);
  const current=items.find(item=>item.id===id);
  const doc=loaded?.id===id?loaded:undefined;
  const graph=kind==="graph";
  useLayoutEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    const overflow=document.body.style.overflow;
    document.body.style.overflow="hidden";
    return ()=>{dialog.close();document.body.style.overflow=overflow;};
  },[]);
  useEffect(()=>{
    const ctrl=new AbortController();
    report("");
    void repo.document(id,ctrl.signal).then(value=>{
      if(ctrl.signal.aborted)return;
      if(value.kind!==kind)throw Error("项目类型已变化，请重新打开。");
      read(value);
    }).catch(e=>{if(!ctrl.signal.aborted)report(failure(e));});
    return ()=>ctrl.abort();
  },[id,repo,kind,retry]);
  const back=<button autoFocus className="secondary-button inline linked-graph-exit" onClick={close}>
    <ArrowLeft size={16}/>{graph?t("退出全屏"):t("返回卡片库")}</button>;
  const actions=<>{doc?.canInclude&&syncAvailable&&<IncludeProject key={id} doc={doc} repo={repo}/>}
    <button className="secondary-button inline" title={t("位置、联动和历史版本")} onClick={()=>details(id)}>
    <Link2 size={16}/>{graph?t("联图详情"):t("卡片详情")}</button></>;
  const title=doc?.title??current?.title;
  const status=problem?<p role="alert" className="form-error">{problem} <button className="lc-text" onClick={()=>again(n=>n+1)}>{t("重新读取")}</button></p>:
    <p role="status" className="lc-reading-wait">{title}</p>;
  return <dialog className={"lc-reader "+(graph?"linked-graph-view is-viewing":"card-reader canvas-reading-dialog")}
    aria-label={graph?t("全屏联图"):t("全屏卡片")} ref={ref} onCancel={e=>{e.preventDefault();close();}}>
    {graph?<section className="linked-graph-workspace">
      <header className="canvas-fullscreen-head">{back}
        <div className="linked-graph-workspace-meta"><strong title={title}>{title}</strong>
          {doc&&<small>{doc.nodes.length} {t("个节点 ·")} {doc.edges.length} {t("条连线")}</small>}</div>
        <div className="linked-graph-workspace-actions">{actions}</div>
      </header>
      {doc?<Graph key={id} doc={doc} node={searchFocus?.node}/>:status}
    </section>:<>
      <header className="card-reader-toolbar">{back}{searchFocus?.unplaced&&<small className="lc-muted">{t("尚未放置")}</small>}{actions}</header>
      <div className="card-reader-layout">
        {current&&items.length>1&&<aside className="card-reader-sidebar">
          <div className="card-reader-list-heading"><strong>{t("本页卡片")}</strong><span>{items.length} {t("张")}</span></div>
          <nav className="card-reader-list" aria-label={t("卡片标题列表")}>{items.map(item=><button key={item.id}
            onClick={()=>select(item.id)} aria-current={id===item.id}>{item.title}</button>)}</nav>
        </aside>}
        <div className="card-reader-scroll" key={id}>{doc?<Card doc={doc} label={current?.title}/>:status}</div>
      </div>
    </>}
  </dialog>;
}
