import {lazy,Suspense,useContext,useEffect,useState} from "react";
import {Plus,Bookmark,ChevronLeft,ChevronRight,FileText,Footprints,Network,RefreshCw,Search,Workflow} from "lucide-react";
import {Geometry,SharedSnapshot,type Snapshot,type Preview} from "./SharedSnapshot";
import {snippet} from "../snippet";
import {t} from "../../i18n";
import {api} from "../../api";
import {Connection,useAction,useRead,date} from "./service";
import {Status} from "./Status";
import {ManageButton} from "../manage/controls";
import {useSubmit} from "../manage/service";
import "./traces.css";

const TraceDialog=lazy(()=>import("../../TraceSquare").then(module=>({default:module.TraceDialog})));
const PublishTrace=lazy(()=>import("../../TraceSquare").then(module=>({default:module.PublishTrace})));
const TraceBundles=lazy(()=>import("../../TraceBundles").then(module=>({default:module.TraceBundles})));


const tabs={all:"全部痕迹",saved:"我的保存",mine:"我的发布"};
const kinds={all:"全部类型",canvas:"画布",graph:"联图",card:"卡片"};
type Post={id:string;title:string;introduction:string;excerpt:string;kind:"canvas"|"graph"|"card";author:string;created_at:string;preview?:Preview;
  version:number;mine:boolean;owner_source_id?:string;saved:boolean;saved_version?:number|null;available:boolean;status:string;review_reason?:string};
export type CopyTarget={kind:Post["kind"];id:string};
type Copy=CopyTarget&{already_created:boolean};
type Page={posts:Post[];next:string|null};
function description(post:Post){
  const intro=snippet(post.introduction||"");
  const saved=snippet(post.excerpt||"");
  return intro.body||saved.body||intro.image||saved.image||
    (post.preview?t("{0} 个节点 · 查看完整{1}",post.preview.count,t(kinds[post.kind])):"打开查看分享内容");
}

function Article({id}:{id:string}){
  const result=useRead<Snapshot>({action:"trace",id});
  const {data}=result;
  return <article className="lc-trace-article">
    <Status {...result}/>
    {data&&<>
      <p className="trace-byline">{data.author||t("用户")}</p>
      {data.introduction&&<p className="trace-detail-intro">{snippet(data.introduction).body}</p>}
      <SharedSnapshot title={data.title} snapshot={data.snapshot}/>
    </>}
  </article>;
}

function binding(copy:Copy,signal:AbortSignal) {
  const query=new URLSearchParams({kind:copy.kind,id:copy.id});
  return api<{target:CopyTarget|null}>("/session/sync/target?"+query,{signal}).then(v=>v.target);
}

export function Traces({openCopy,canSync}:{openCopy:(target:CopyTarget)=>void;canSync:boolean}){
  const account=useContext(Connection)!;
  const [copies,remember]=useState<Record<string,Copy>>({});
  const [notice,tell]=useState<{id:string;message:string}>();
  const [tab,select]=useState("all"),[kind,filter]=useState("all");
  const [term,type]=useState(""),[q,search]=useState("");
  const [pages,move]=useState<string[]>([]);
  const [chosen,open]=useState<Post>();
  const [publish,showPublish]=useState<boolean|Post>(false),[bundles,showBundles]=useState(false);
  const [withdraw,setWithdraw]=useState<Post>();
  const remove=useSubmit();
  const canEdit=account.workspaceAccess;
  const [lifetime]=useState(()=>({controller:new AbortController()}));
  useEffect(()=>{
    const current=lifetime.controller=new AbortController();
    return ()=>current.abort();
  },[lifetime]);
  const list=useRead<Page>({action:"traces",tab,kind,q,before:pages[pages.length-1]});
  const action=useAction();
  const clear=()=>{tell(undefined);action.clear();};
  const next=list.data?.next;
  async function openBundleCopy(copy:Copy){
    const {signal}=lifetime.controller;
    if(!copy?.id||copy.kind!=="canvas")throw Error("bundle_changed");
    let target=await binding(copy,signal);
    if(!target){
      await account.sync("download");
      signal.throwIfAborted();
      target=await binding(copy,signal);
    }
    signal.throwIfAborted();
    if(!target)throw Error("copy_pending");
    showBundles(false);
    openCopy(target);
  }
  function confirmWithdraw(post:Post){
    void remove.run(async (send,signal)=>{
      const permanent=post.status==="withdrawn";
      await send({action:"withdrawTrace",id:post.id,confirmed:true,body:{version:post.version,...(permanent?{permanent:true}:{})}});
      signal.throwIfAborted();
      setWithdraw(undefined);
      list.reload();
      tell({id:post.id,message:t(permanent?"分享记录已删除，原画布和已保存副本保留。":"已撤回，广场不再展示这条内容。已保存的副本不受影响。")});
    });
  }
  function saveOrOpen(post:Post){
    const key=post.id+":"+post.version;
    const opening=!!copies[key]||post.saved_version===post.version;
    tell(undefined);
    void action.run(async (send,signal)=>{
      const copy=copies[key]??await send<Copy>({action:"saveTrace",id:post.id,version:post.version});
      if(!copy?.id||copy.kind!==post.kind)throw Error(t("无法核对副本，请刷新广场。"));
      remember(old=>({...old,[key]:copy}));
      const saved=t("已保存到个人空间的{0}库。",t(kinds[copy.kind]));
      let target=opening?await binding(copy,signal):null;
      if(!target) {
        tell({id:post.id,message:saved+t("正在同步到本机…")});
        // Pull only. A failed or busy sync must never submit another save or upload drafts.
        await account.sync("download");
        signal.throwIfAborted();
        target=await binding(copy,signal).catch(()=>null);
      }
      signal.throwIfAborted();
      if(!target){tell({id:post.id,message:saved+t("本机尚未同步，稍后点“打开我的副本”重试。")});return;}
      if(opening){tell(undefined);open(undefined);openCopy(target);}
      else tell({id:post.id,message:saved+t("已同步到本机。")});
    });
  }
  function save(p:Post){
    const saved=!!copies[p.id+":"+p.version]||p.saved_version===p.version;
    const label=saved?"打开我的副本":p.saved_version?"保存新版到个人空间":"保存到个人空间";
    return p.available&&<button className="lc-text lc-trace-save" onClick={()=>saveOrOpen(p)}
      disabled={!canSync||action.busy||list.busy||!p.version}>
      <Bookmark size={16} fill={saved?"currentColor":"none"}/>{t(label)}
    </button>;
  }
  const status=notice&&(!chosen||chosen.id===notice.id)?<p className="lc-net-note" role="status">{notice.message}</p>:!canSync?<p className="lc-net-note">
    {!account.device?.personal?t("要保存副本，请在本地版退出并重新登录，勾选同步个人空间。"):
      t("请先在构建空间恢复个人空间同步。")}</p>:
    null;
  return <>
    <header className="section-title lc-traces-heading">
      <div><span className="eyebrow">TRACES</span><h2>{t("痕迹广场")}</h2></div>
      <div>
        <button type="button" className="secondary-button inline" onClick={()=>showBundles(true)}>{t("知识包")}</button>
        {canEdit?<button type="button" className="primary-button inline" onClick={()=>showPublish(true)}>
          <Plus size={16}/>{t("分享我的痕迹")}</button>:<ManageButton to="access" className="primary-button inline">
          <Plus size={16}/>{t("分享我的痕迹")}</ManageButton>}
      </div>
    </header>
    <Suspense fallback={<p role="status">{t("正在读取…")}</p>}>
      {bundles&&<TraceBundles canEdit={canEdit} canSave={canEdit&&canSync} onClose={()=>showBundles(false)}
        onOpenImport={openBundleCopy} renderSnapshot={snapshot=><SharedSnapshot title={(snapshot as Snapshot["snapshot"]).title} snapshot={snapshot as Snapshot["snapshot"]}/>}/>}
      {canEdit&&publish&&<PublishTrace initialSource={typeof publish!=="boolean"&&publish.owner_source_id?
        {id:publish.owner_source_id,kind:publish.kind,title:publish.title}:undefined} onClose={()=>showPublish(false)}
        onPublished={()=>{
          showPublish(false);select("mine");filter("all");move([]);type("");search("");list.reload();
          tell({id:"",message:t("已提交审核。审核通过后将在痕迹广场展示。")});
        }}/>}
      {chosen&&<TraceDialog title={chosen.title} onClose={()=>{clear();open(undefined);}} footer={<>
        <span><Status {...action}/>{status}</span>{save(chosen)}
      </>}><Article id={chosen.id}/></TraceDialog>}
      {withdraw&&canEdit&&<TraceDialog compact title={t(withdraw.status==="withdrawn"?"删除这条分享记录？":"撤回这条分享？")}
        busy={remove.busy} onClose={()=>setWithdraw(undefined)}
        footer={<><button type="button" className="secondary-button inline" disabled={remove.busy} onClick={()=>setWithdraw(undefined)}>{t("取消")}</button>
          <button type="button" className="primary-button inline" disabled={remove.busy} onClick={()=>confirmWithdraw(withdraw)}>{t(withdraw.status==="withdrawn"?"确认删除":"确认撤回")}</button></>}>
        <strong>{withdraw.title}</strong>
        <p>{t(withdraw.status==="withdrawn"?"仅删除已撤回的分享记录，原画布和他人已保存的独立副本保留。":"撤回后，广场将不再展示这条内容。你的原内容和他人已保存的副本都会保留。")}</p>
        <Status {...remove}/>
      </TraceDialog>}
    </Suspense>
    <div className="lc-net-bar lc-net-filters">
      <nav aria-label={t("痕迹范围")}>{Object.entries(tabs).map(([key,label])=><button key={key} aria-pressed={tab===key}
        onClick={()=>{clear();move([]);select(key);}}>{t(label)}</button>)}</nav>
      <form onSubmit={e=>{e.preventDefault();clear();move([]);search(term.trim());}}>
        <select aria-label={t("痕迹类型")} value={kind} onChange={e=>{clear();filter(e.target.value);move([]);}}>
          {Object.entries(kinds).map(([id,name])=><option key={id} value={id}>{t(name)}</option>)}
        </select>
        <input type="search" value={term} onChange={e=>type(e.target.value)} placeholder={t("搜索痕迹")} aria-label={t("搜索痕迹")} maxLength={120}/>
        <button className="primary-button inline"><Search size={15}/>{t("搜索")}</button>
        <button className="lc-icon" type="button" onClick={list.reload} disabled={list.busy} aria-label={t("刷新痕迹")}><RefreshCw size={15}/></button>
      </form>
    </div>
    <Status {...list}/>{!chosen&&<><Status {...action}/>{status}</>}
    {tab==="saved"&&list.data?.posts.some(p=>p.saved&&!p.saved_version&&!copies[p.id+":"+p.version])&&<p className="lc-net-note">{t("以前只收藏过的内容，在这里点保存即可存入个人空间。")}</p>}
    {list.data&&!list.data.posts.length&&<div className="lc-net-empty lc-net-pane"><Footprints size={30}/>
      {t(tab==="saved"?"还没有保存的痕迹":tab==="mine"?"还没有发布的痕迹":"没有找到匹配的痕迹")}</div>}
    <div className="lc-trace-list">{list.data?.posts.map(p=><article key={p.id} className="lc-net-pane">
      <div className="lc-trace-meta">
        <span>{p.kind==="canvas"?<Workflow size={16}/>:p.kind==="graph"?<Network size={16}/>:<FileText size={16}/>}{t(kinds[p.kind])}</span>
        <time dateTime={p.created_at}>{date(p.created_at)}</time>
      </div>
      <button className="lc-trace-open" aria-label={t("查看痕迹 {0}",p.title)} disabled={!p.available} onClick={()=>{clear();open(p);}}>
        <div className="lc-trace-face">{p.available&&p.preview?.nodes.length&&p.kind!=="card"
          ?<Geometry title={p.title} kind={p.kind} preview={p.preview}/>
          :<span>{snippet(p.excerpt||"").body||description(p)}</span>}</div>
        <strong>{p.title}</strong><span className="lc-trace-excerpt">{p.preview?.nodes.length?description(p):p.excerpt?snippet(p.introduction||"").body:""}</span>
      </button>
      <footer>
      {p.mine&&canEdit&&<div className="lc-trace-owner">
        {p.status==="rejected"&&p.owner_source_id&&<button className="lc-text" onClick={()=>showPublish(p)}>{t("重新提交审核")}</button>}
        {p.status==="withdrawn"&&<button className="lc-text" onClick={()=>showPublish(p)}>{t("重新发布")}</button>}
        <button className="lc-text" onClick={()=>{remove.clear();setWithdraw(p);}}>{t(p.status==="withdrawn"?"删除":"撤回")}</button>
      </div>}
      <div className="lc-net-bar lc-trace-actions">
        <span className="lc-trace-author" title={p.author}>{p.author||t("用户")}</span>
        {p.available?<button className="lc-text" onClick={()=>{clear();open(p);}}>{t("查看详情")}<ChevronRight size={14}/></button>:
          <small>{p.status==="pending"?t("审核中"):p.status==="withdrawn"?t("已撤回"):p.review_reason||t("暂不可查看")}</small>}
        {save(p)}
      </div></footer>
    </article>)}</div>
    {(pages.length>0||next)&&<div className="lc-net-bar">
      <button className="lc-text" disabled={!pages.length} onClick={()=>move(p=>p.slice(0,-1))}><ChevronLeft size={14}/>{t("上一页")}</button>
      <button className="lc-text" disabled={!next} onClick={()=>next&&move(p=>[...p,next])}>{t("下一页")}<ChevronRight size={14}/></button>
    </div>}
  </>;
}
