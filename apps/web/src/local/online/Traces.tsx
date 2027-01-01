import {useContext,useState} from "react";
import {ArrowLeft,Bookmark,ChevronLeft,ChevronRight,FileText,Footprints,Network,RefreshCw,Search,Workflow} from "lucide-react";
import {Geometry,SharedSnapshot,type Snapshot,type Preview} from "./SharedSnapshot";
import {snippet} from "../snippet";
import {t} from "../../i18n";
import {api} from "../../api";
import {Connection,useAction,useRead,date} from "./service";
import {Status} from "./Status";


const tabs={all:"全部痕迹",saved:"我的保存",mine:"我的发布"};
const kinds={all:"全部类型",canvas:"画布",graph:"联图",card:"卡片"};
type Post={id:string;title:string;introduction:string;excerpt:string;kind:"canvas"|"graph"|"card";author:string;created_at:string;preview?:Preview;
  version:number;saved:boolean;saved_version?:number|null;available:boolean;status:string;review_reason?:string};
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
  return <article className="lc-net-pane lc-trace-article">
    <Status {...result}/>
    {data&&<>
      <div><small>{data.author}</small><h2>{data.title}</h2><p>{snippet(data.introduction||"").body}</p></div>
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
  const [chosen,open]=useState("");
  const list=useRead<Page>({action:"traces",tab,kind,q,before:pages[pages.length-1]});
  const action=useAction();
  const clear=()=>{tell(undefined);action.clear();};
  const next=list.data?.next;
  const current=list.data?.posts.find(p=>p.id===chosen);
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
      if(opening){tell(undefined);openCopy(target);}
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
  const status=!canSync?<p className="lc-net-note">
    {!account.device?.personal?t("要保存副本，请在本地版退出并重新登录，勾选同步个人空间。"):
      t("请先在构建空间恢复个人空间同步。")}</p>:
    notice&&(!chosen||chosen===notice.id)&&<p className="lc-net-note" role="status">{notice.message}</p>;
  if(chosen)return <>
    <div className="lc-net-bar">
      <button className="lc-text" onClick={()=>{clear();open("");}}><ArrowLeft size={16}/>{t("返回广场")}</button>
      {current&&save(current)}
    </div>
    <Status {...action}/>{status}<Article id={chosen}/>
  </>;
  return <>
    <div className="lc-net-bar lc-net-filters">
      <nav aria-label={t("痕迹范围")}>{Object.entries(tabs).map(([key,label])=><button key={key} aria-pressed={tab===key}
        onClick={()=>{clear();move([]);select(key);}}>{t(label)}</button>)}</nav>
      <form onSubmit={e=>{e.preventDefault();clear();move([]);search(term.trim());}}>
        <select aria-label={t("痕迹类型")} value={kind} onChange={e=>{clear();filter(e.target.value);move([]);}}>
          {Object.entries(kinds).map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </select>
        <input type="search" value={term} onChange={e=>type(e.target.value)} placeholder={t("搜索痕迹")} aria-label={t("搜索痕迹")} maxLength={120}/>
        <button className="primary-button inline"><Search size={15}/>{t("搜索")}</button>
        <button className="lc-icon" type="button" onClick={list.reload} disabled={list.busy} aria-label={t("刷新痕迹")}><RefreshCw size={15}/></button>
      </form>
    </div>
    <Status {...list}/><Status {...action}/>{status}
    {tab==="saved"&&list.data?.posts.some(p=>p.saved&&!p.saved_version&&!copies[p.id+":"+p.version])&&<p className="lc-net-note">{t("以前只收藏过的内容，在这里点保存即可存入个人空间。")}</p>}
    {list.data&&!list.data.posts.length&&<div className="lc-net-empty lc-net-pane"><Footprints size={30}/>
      {t(tab==="saved"?"还没有保存的痕迹":tab==="mine"?"还没有发布的痕迹":"没有找到匹配的痕迹")}</div>}
    <div className="lc-trace-list">{list.data?.posts.map(p=><article key={p.id} className="lc-net-pane">
      <div className="lc-trace-meta">
        <span>{p.kind==="canvas"?<Workflow size={16}/>:p.kind==="graph"?<Network size={16}/>:<FileText size={16}/>}{t(kinds[p.kind])}</span>
        <time dateTime={p.created_at}>{date(p.created_at)}</time>
      </div>
      <button className="lc-trace-open" aria-label={t("查看痕迹 {0}",p.title)} disabled={!p.available} onClick={()=>{clear();open(p.id);}}>
        {p.available&&<Geometry title={p.title} kind={p.kind} preview={p.preview}/>}
        <strong>{p.title}</strong><span className="lc-trace-excerpt">{description(p)}</span>
      </button>
      <div className="lc-net-bar lc-trace-actions">
        <span className="lc-trace-author" title={p.author}>{p.author||"用户"}</span>
        {p.available?<button className="lc-text" onClick={()=>{clear();open(p.id);}}>{t("查看详情")}<ChevronRight size={14}/></button>:
          <small>{p.status==="pending"?t("审核中"):p.review_reason||t("暂不可查看")}</small>}
        {save(p)}
      </div>
    </article>)}</div>
    {(pages.length>0||next)&&<div className="lc-net-bar">
      <button className="lc-text" disabled={!pages.length} onClick={()=>move(p=>p.slice(0,-1))}><ChevronLeft size={14}/>{t("上一页")}</button>
      <button className="lc-text" disabled={!next} onClick={()=>next&&move(p=>[...p,next])}>{t("下一页")}<ChevronRight size={14}/></button>
    </div>}
  </>;
}
