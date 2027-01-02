import { LoadingTransition } from "./features/presentation";
import { LibraryCategorySelect, LibrarySortSelect, libraryCategoryOptions } from "./LibraryListControls";
import { sortLibraryCards, type CardOrder } from "./cardSort";
import { CardTimes } from "./CardTimes";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Bookmark, Footprints, Network, Plus, Search, X, LayoutDashboard } from "lucide-react";
import { api } from "./api";
import { traceRequest } from "./local/online/traceRequest";
import { reportGuideAction } from "./guidedTourEvents";
import { t, useUiLanguage } from "./i18n";
import { MarkdownContent, SharedSnapshotOnly } from "./MarkdownContent";
import { CardMedia } from "./CardMedia";
import { GraphEditor } from "./LinkedGraphEditor";
import type { LinkedGraphNode, LinkedGraphEdge } from "./linkedGraph";
import { KnowledgeCanvas } from "./KnowledgeCanvas";
import type { CanvasDetail } from "./types";
import "./linkedGraph.css";
import "./traceSquare.css";
import { TraceBundles } from "./TraceBundles";

type Source = { id: string; kind: "card" | "graph" | "canvas"; title: string; category: string; collected_at: string; updated_at: string; content: string; ai_answer: string };
export type Snapshot = { kind: "card" | "graph"; title: string; nodes: LinkedGraphNode[]; edges: LinkedGraphEdge[] } | ({kind:"canvas";title:string} & CanvasDetail);
export const sourceLabel = (kind:Source["kind"]) => t(kind==="canvas"?"画布":kind==="graph"?"联图":"卡片");
const sourceIcon = (kind:Source["kind"]) => kind==="canvas"?<LayoutDashboard size={18}/>:kind==="graph"?<Network size={18}/>:<Bookmark size={18}/>;
type Preview = {snapshot:Snapshot;hash:string;post_version?:number;post_status?:string;introduction?:string;privacy?:{removed_nodes:number;removed_edges:number}};
type Post = { id: string; kind: Source["kind"]; title: string; introduction: string; excerpt: string; author: string; version: number; saved: boolean; save_count: number; mine: boolean; available: boolean; status: string; created_at: string; updated_at: string; owner_source_id?:string; review_reason?:string|null };
const errors: Record<string,string> = {
  workspace_required:"请先允许本机操作个人空间。",
  trace_source_unavailable:"原内容已删除、上锁或不属于你的个人空间。", trace_card_type_unavailable:"请选择知识卡、工程卡或经历卡。",
  trace_attachment_unavailable:"部分附件无法读取，请在原内容中检查后重试。",trace_post_too_large:"内容及附件超过16 MB，请精简后分享。",
  trace_canvas_too_large:"画布内容及附件超过60 MB，请精简后分享。",
  trace_no_public_content:"清理隐私内容后没有可发布的卡片，请调整原画布后重试。",
  trace_publish_limit:"已达到广场发布额度，请撤回部分分享后重试。",trace_preview_changed:"原内容已变化，请重新预览后发布。",
  trace_post_exists:"这份分享已变化，请重新预览后提交。",trace_unavailable:"这条分享已撤回或暂不可用。",
  trace_reviewer_required:"此账号没有痕迹审核权限。",trace_review_changed:"这条分享已更新、撤回或被其他审核员处理，请刷新队列。",
  trace_core_required:"仅核心账号可管理人员。",trace_core_protected:"核心账号的权限已固定。",trace_account_missing:"没有找到匹配的已注册账号。",
  email_unavailable:"该邮箱已被使用。可在人员管理中查找现有账号。",managed_request_changed:"创建请求已变更，请在人员管理中核对账号。",
  trace_import_changed:"分享已更新，请刷新广场后重新保存。",trace_import_deleted:"你保存的副本已删除，请到个人空间检查回收站。",
  storage_quota_exceeded:"个人空间存储额度不足，未保存副本。",canvas_limit_exceeded:"个人画布数量已达上限，未保存副本。",
  monthly_linked_graphs_limit_exceeded:"本月联图创建额度已用完，未保存副本。",monthly_cards_limit_exceeded:"本月卡片创建额度已用完，未保存副本。",
  trace_withdraw_conflict:"分享状态已变化，请刷新后重试。"
};
export function errorText(error: unknown) { return t(errors[error instanceof Error?error.message:""] || "操作失败，请重试。"); }
export function TraceDialog({ title,children,footer,onClose,busy=false,compact=false }: { title:string;children:ReactNode;footer?:ReactNode;onClose:()=>void;busy?:boolean;compact?:boolean }) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current!,opener=document.activeElement as HTMLElement|null,overflow=document.body.style.overflow;
    // Keep the originating row in place even if a resize reflows the grid.
    const row=opener?.closest("article.trace-post, .lc-trace-list > article");
    const top=row?.getBoundingClientRect().top;
    let scroll=row?.parentElement;
    while(scroll&&!/auto|scroll/.test(getComputedStyle(scroll).overflowY))scroll=scroll.parentElement;
    const container=scroll||document.scrollingElement;
    dialog.showModal();
    document.body.style.overflow="hidden";
    return()=>{
      dialog.close();
      document.body.style.overflow=overflow;
      if(opener?.isConnected)opener.focus({preventScroll:true});
      if(row?.isConnected&&container&&top!==undefined)container.scrollTop+=row.getBoundingClientRect().top-top;
    };
  },[]);
  return <dialog ref={ref} className={compact ? "trace-dialog trace-dialog-compact" : "trace-dialog"} aria-label={title} onCancel={event=>{event.preventDefault();if(!busy)onClose();}}><header><h2>{title}</h2><button className="icon-button" disabled={busy} aria-label={t("关闭")} onClick={onClose}><X size={21}/></button></header><div className="trace-dialog-body">{children}</div>{footer&&<footer>{footer}</footer>}</dialog>;
}
export function TraceContent({snapshot}:{snapshot:Snapshot}) {
  const display=useMemo<Snapshot>(()=>{
    const embedded=(item:{url:string;canvasObject?:unknown})=>item.canvasObject || /^data:/i.test(item.url);
    if(snapshot.kind==="canvas")return {...snapshot, nodes:snapshot.nodes.map(node=>
      node.media?.some(item=>!embedded(item))?{...node,media:node.media.filter(embedded)}:node)};
    return {...snapshot,nodes:snapshot.nodes.map(node=>
      node.media?.some(item=>!embedded(item))?{...node,media:node.media.filter(embedded)}:node)};
  },[snapshot]);
  return <SharedSnapshotOnly.Provider value><ReadOnlyTrace snapshot={display}/></SharedSnapshotOnly.Provider>;
}
function ReadOnlyTrace({snapshot}:{snapshot:Snapshot}) {
  const [selected,setSelected]=useState(snapshot.nodes[0]?.id||"");
  if(snapshot.kind==="canvas")return <div className="trace-canvas"><KnowledgeCanvas key={snapshot.canvas.id+":"+snapshot.canvas.version} detail={snapshot} readOnly canvasOnly initialOverview sharePermission="view"/></div>;
  return snapshot.kind==="graph"?<div className="trace-graph"><GraphEditor nodes={snapshot.nodes} edges={snapshot.edges} selected={selected} onSelect={setSelected} onChange={()=>{}} onError={()=>{}} disabled/></div>:<div className="trace-card-content"><h3>{snapshot.nodes[0]?.title}</h3>{snapshot.nodes[0]?.summary&&snapshot.nodes[0].summary!==snapshot.nodes[0].content&&<details><summary>{t("摘要")}</summary><MarkdownContent content={snapshot.nodes[0].summary} media={snapshot.nodes[0].media}/></details>}<MarkdownContent content={snapshot.nodes[0]?.content||snapshot.nodes[0]?.summary||""} media={snapshot.nodes[0]?.media}/><CardMedia media={snapshot.nodes[0]?.media} content={snapshot.nodes[0]?.content} previewImages/>{!!snapshot.nodes[0]?.tags?.length&&<p className="trace-tags">{snapshot.nodes[0].tags.map(tag=><span key={tag}>{tag}</span>)}</p>}</div>;
}
export function PublishTrace({onClose,onPublished,initialSource}:{onClose:()=>void;onPublished:()=>void;initialSource?:Pick<Source,"id"|"kind"|"title">}) {
  const [sources,setSources]=useState<Source[]>([]),[q,setQ]=useState(""),[source,setSource]=useState<Source|null>(null);
  const [preview,setPreview]=useState<Preview|null>(null),[intro,setIntro]=useState(""),[consent,setConsent]=useState(false);
  const [confirmOpen,setConfirmOpen]=useState(false);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const [kind,setKind]=useState<Source["kind"]>("canvas"),[category,setCategory]=useState("all"),[order,setOrder]=useState<CardOrder>("updated-desc"),[limit,setLimit]=useState(24),[retry,setRetry]=useState(0);
  const family=kind==="canvas"?"canvas":kind==="graph"?"linked":"cards";
  const needBody=kind==="card"&&order.startsWith("length");
  const filtered=useMemo(()=>sortLibraryCards(sources.filter(item=>category==="all"||item.category===category),order),[sources,category,order]);
  const categories=libraryCategoryOptions(family);
  function changeKind(value:Source["kind"]) {if(value===kind)return;setKind(value);setCategory("all");setQ("");setSources([]);setLoading(true);setLimit(24);if(order.startsWith("length"))setOrder("updated-desc");}
  const toolbar=useRef<HTMLDivElement>(null);
  useEffect(()=>{setLimit(24);toolbar.current?.parentElement?.scrollTo({top:0});},[kind,q,category,order]);
  const serial=useRef(0),previewRequest=useRef<AbortController|null>(null);
  const [submitting,setSubmitting]=useState(false);
  useEffect(()=>{
    if(initialSource){setLoading(false);return;}
    let live=true;const controller=new AbortController();setLoading(true);setError("");setSources([]);
    const timer=setTimeout(()=>{void traceRequest<{sources:Source[]}>({action:"traceSources",query:{kind,q,body:needBody?"1":"0"}},controller.signal)
      .then(data=>{if(live)setSources(data.sources.map(item=>({...item,title:item.title||"",content:item.content||"",ai_answer:""})));})
      .catch(e=>{if(live)setError(errorText(e));}).finally(()=>{if(live)setLoading(false);});},200);
    return()=>{live=false;clearTimeout(timer);controller.abort();};
  },[kind,q,needBody,retry,initialSource?.id]);
  useEffect(()=>()=>{serial.current++;previewRequest.current?.abort();},[]);
  useEffect(()=>{if(initialSource)void choose({...initialSource,category:"",collected_at:"",updated_at:"",content:"",ai_answer:""});},[initialSource?.id]);
  async function choose(item:Source,keepIntroduction=false) {
    const current=++serial.current;previewRequest.current?.abort();const controller=new AbortController();previewRequest.current=controller;
    const timeout=setTimeout(()=>controller.abort(),20000);
    setSource(item);setPreview(null);setConsent(false);setConfirmOpen(false);setBusy(true);setError("");
    try{const data=await traceRequest<Preview>({action:"previewTrace",body:{kind:item.kind,id:item.id}},controller.signal);if(current===serial.current){setPreview(data);if(!keepIntroduction)setIntro(data.introduction||"");}}
    catch(e){if(current===serial.current)setError(controller.signal.aborted?t("预览读取超时，请重试；也可以关闭后重新选择画布。"):errorText(e));}
    finally{clearTimeout(timeout);if(current===serial.current){setBusy(false);previewRequest.current=null;}}
  }
  async function publish() {
    if(!source||!preview||busy)return;
    if(!consent){setConfirmOpen(true);return;}
    setConfirmOpen(false);setBusy(true);setSubmitting(true);setError("");
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),45000);
    try{await traceRequest({action:"shareTrace",confirmed:true,body:{source:{kind:source.kind,id:source.id},hash:preview.hash,introduction:intro,confirmed:true,expected_version:preview.post_version}},controller.signal);reportGuideAction({type:"trace-submitted"});onPublished();}
    catch(e){setError(controller.signal.aborted?t("提交结果暂未确认，请刷新我的发布后再重试。"):errorText(e));if(e instanceof Error&&["trace_preview_changed","trace_post_exists"].includes(e.message)){setPreview(null);setConsent(false);}}
    finally{clearTimeout(timeout);setBusy(false);setSubmitting(false);}
  }
  const consentText=t("我同意审核通过后，所有登录用户均可查看以上正文和附件并保存副本。撤回分享后，他人已保存的副本仍会保留。");
  return <><TraceDialog title={t("分享到痕迹广场")} onClose={onClose} busy={submitting} footer={<>
    {preview?<label className="trace-consent trace-consent-fixed"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/><span>{consentText}</span></label>:<span>{t("仅发布你确认的内容，个人资料不会自动公开。")}</span>}
    <button className="primary-button" disabled={!preview||busy} onClick={()=>void publish()}>{busy?t("处理中…"):t(preview?.post_version?"重新提交审核":"提交审核")}</button></>}>
    {error&&<p className="form-error" role="alert">{error}</p>}
    {!preview?initialSource?<><p role="status">{busy?t("正在准备发布预览…"):initialSource.title}</p>{!busy&&source&&<button className="secondary-button inline" onClick={()=>void choose(source,true)}>{t("重新预览")}</button>}</>:<>
      <div ref={toolbar} className="trace-source-toolbar"><div className="trace-source-tabs" role="group" aria-label={t("分享内容类型")}>{(["canvas","graph","card"] as const).map(value=><button type="button" key={value} aria-pressed={kind===value} disabled={busy} onClick={()=>changeKind(value)}>{sourceIcon(value)}{sourceLabel(value)}</button>)}</div>
      <div className="trace-source-controls"><label className="trace-search"><Search size={18}/><input aria-label={t("搜索可分享内容")} maxLength={120} disabled={busy} value={q} onChange={e=>setQ(e.target.value)} placeholder={t("搜索标题")}/></label>
        <LibraryCategorySelect family={family} value={category} onChange={setCategory} includeAll disabled={busy}/>
        <LibrarySortSelect value={order} onChange={setOrder} label="分享内容排序" includeLength={kind==="card"} disabled={busy}/>
      </div>
      </div>
      {loading?<p role="status">{t("加载中…")}</p>:<p className="trace-source-count">{t("共 {0} 项",filtered.length)}</p>}
      {error&&!loading&&<button className="secondary-button inline" onClick={()=>setRetry(value=>value+1)}>{t("重试")}</button>}
      <div className="trace-source-list">{filtered.slice(0,limit).map(item=><button key={item.kind+item.id} disabled={busy||loading} onClick={()=>void choose(item)}>
        <span>{sourceIcon(item.kind)}</span><div className="trace-source-summary"><strong>{item.title||t("未命名卡片")}</strong><small>{categories.find(option=>option.value===item.category)?.label||sourceLabel(item.kind)}</small><CardTimes card={item}/></div>
      </button>)}</div>
      {!loading&&!error&&!filtered.length&&<p>{t("没有匹配的内容，试试其他分类或搜索词。")}</p>}
      {!loading&&filtered.length>limit&&<button className="secondary-button trace-source-more" disabled={busy} onClick={()=>setLimit(value=>value+24)}>{t("加载更多")}</button>}
    </>:<><div className="trace-preview-heading"><strong>{t("发布预览")}</strong><button className="secondary-button inline" disabled={busy} onClick={()=>{if(initialSource&&source)void choose(source,true);else{setPreview(null);setSource(null);setConsent(false);}}}>{t(initialSource?"重新预览":"重新选择")}</button></div>
      {preview.snapshot.kind==="canvas"&&<p className="trace-privacy-summary" role="status">{preview.privacy?.removed_nodes?t("已从公开副本移除 {0} 张隐私或关联卡片、{1} 条连线；原画布保持不变。",preview.privacy.removed_nodes,preview.privacy.removed_edges):t("以下是将公开的画布副本，请检查正文、附件和分享说明。")}</p>}
      {preview.post_status==="published"&&<p className="trace-hint">{t("提交更新后，这份分享将暂时移出广场，直到新版本通过审核。")}</p>}
      <TraceContent key={source?.id} snapshot={preview.snapshot}/><label className="trace-intro">{t("分享说明（选填）")}<textarea aria-label={t("分享说明（选填）")} rows={3} maxLength={600} disabled={busy} value={intro} onChange={e=>setIntro(e.target.value)} placeholder={t("说说它对你有什么帮助")}/></label></>}
  </TraceDialog>
  {confirmOpen&&preview&&<TraceDialog title={t("请确认公开内容")} onClose={()=>{setConfirmOpen(false);setConsent(false);}} footer={<><button className="secondary-button" onClick={()=>{setConfirmOpen(false);setConsent(false);}}>{t("返回检查")}</button><button className="primary-button" disabled={!consent||busy} onClick={()=>void publish()}>{t("确认提交审核")}</button></>}>
    <p>{t("请先检查分享预览，勾选后即可提交审核。")}</p><label className="trace-consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>{consentText}</span></label>
  </TraceDialog>}</>;

}
export type TraceImportResult = {kind:"canvas"|"graph"|"card";id:string;category:string;team_id:string;already_created:boolean};
type OpenImport = (result:TraceImportResult)=>Promise<void>;
function ImportTraceButton({post,onOpen}:{post:Post;onOpen:OpenImport}) {
  const [result,setResult]=useState<TraceImportResult|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const live=useRef(true);useEffect(()=>()=>{live.current=false;},[]);
  async function save() {if(busy)return;setBusy(true);setError("");try {
    if(result)await onOpen(result);else {const value=await api<TraceImportResult>(`/traces/${post.id}/import`,{method:"POST",body:JSON.stringify({version:post.version})});if(live.current)setResult(value);}
  }catch(error){if(live.current)setError(errorText(error));}finally{if(live.current)setBusy(false);}}
  return <span className="trace-import-action"><button disabled={busy} onClick={()=>void save()}>{busy?t("处理中…"):result?t("打开我的副本"):t("保存到我的空间")}</button>{result&&<small role="status">{t("已保存独立副本，可自行编辑。")}</small>}{error&&<small role="alert">{error}</small>}</span>;
}
function ReadTrace({post,onClose,onOpen}:{post:Post;onClose:()=>void;onOpen:OpenImport}) {
  const [data,setData]=useState<{snapshot:Snapshot;introduction:string;author:string}|null>(null),[error,setError]=useState(""),[retry,setRetry]=useState(0);
  useEffect(()=>{let live=true;const controller=new AbortController();setError("");setData(null);void api<{snapshot:Snapshot;introduction:string;author:string}>(`/traces/${post.id}`,{signal:controller.signal}).then(value=>{if(live)setData(value);}).catch(e=>{if(live)setError(errorText(e));});return()=>{live=false;controller.abort();};},[post.id,retry]);
  return <TraceDialog title={post.title} onClose={onClose} footer={data?<><span>{t("保存为自己的内容，后续修改互不影响。")}</span><ImportTraceButton post={post} onOpen={onOpen}/></>:undefined}>{error?<p role="alert">{error}<button className="secondary-button inline" onClick={()=>setRetry(v=>v+1)}>{t("重试")}</button></p>:data?<><p className="trace-byline">{data.author||t("用户")} · {t("分享内容")}</p>{data.introduction&&<p className="trace-detail-intro">{data.introduction}</p>}<TraceContent snapshot={data.snapshot}/></>:<p role="status">{t("加载中…")}</p>}</TraceDialog>;
}
export function TraceSquare({onOpenImport}:{onOpenImport:OpenImport}) {
  useUiLanguage();
  const [bundlesOpen,setBundlesOpen]=useState(false);
  const [resubmit,setResubmit]=useState<Pick<Source,"id"|"kind"|"title">>();
  const [tab,setTab]=useState<"all"|"saved"|"mine">("all"),[kind,setKind]=useState("all"),[q,setQ]=useState(""),[posts,setPosts]=useState<Post[]>([]),[next,setNext]=useState<string|null>(null);
  const [loading,setLoading]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[revision,setRevision]=useState(0),[busy,setBusy]=useState("");
  const [publishing,setPublishing]=useState(false),[reading,setReading]=useState<Post|null>(null),[withdraw,setWithdraw]=useState<Post|null>(null);
  const serial=useRef(0);
  const parameters=new URLSearchParams({tab,kind,q}).toString();
  useEffect(()=>{let live=true;const controller=new AbortController();const current=++serial.current;setPosts([]);setNext(null);setLoading(true);setError("");const timer=setTimeout(()=>{void api<{posts:Post[];next:string|null}>("/traces?"+parameters,{signal:controller.signal}).then(data=>{if(live&&current===serial.current){setPosts(data.posts);setNext(data.next);}}).catch(e=>{if(live)setError(errorText(e));}).finally(()=>{if(live)setLoading(false);});},200);return()=>{live=false;clearTimeout(timer);controller.abort();};},[parameters,revision]);
  useEffect(()=>()=>{serial.current++;},[]);
  async function more() {if(!next||loading)return;const current=++serial.current;setLoading(true);try{const data=await api<{posts:Post[];next:string|null}>(`/traces?${parameters}&before=${next}`);if(current===serial.current){setPosts(old=>[...old,...data.posts.filter(p=>!old.some(x=>x.id===p.id))]);setNext(data.next);}}catch(e){if(current===serial.current)setError(errorText(e));}finally{if(current===serial.current)setLoading(false);}}
  async function bookmark(post:Post) {if(busy)return;setBusy(post.id);setError("");try{await api(`/traces/${post.id}/bookmark`,{method:"PUT",body:JSON.stringify({saved:!post.saved})});setPosts(old=>old.map(p=>p.id===post.id?{...p,saved:!post.saved,save_count:Math.max(0,p.save_count+(post.saved?-1:1))}:p).filter(p=>tab!=="saved"||p.saved));}catch(e){setError(errorText(e));}finally{setBusy("");}}
  async function remove() {if(!withdraw||busy)return;setBusy(withdraw.id);setError("");try{await api(`/traces/${withdraw.id}`,{method:"DELETE",body:JSON.stringify({version:withdraw.version,...(withdraw.status==="withdrawn"?{permanent:true}:{})})});setWithdraw(null);setNotice(t(withdraw.status==="withdrawn"?"分享记录已删除，原画布和已保存副本保留。":"已撤回，广场及收藏入口不再展示这条内容。"));setRevision(v=>v+1);}catch(e){setError(errorText(e));}finally{setBusy("");}}
  return <section className="trace-square"><header className="trace-square-heading"><div><span><Footprints size={18}/> TRACE SQUARE</span><h1>{t("痕迹广场")}</h1><p>{t("分享卡片、联图或完整画布，让自己的探索也帮到别人。")}</p></div><div className="trace-heading-actions"><button className="secondary-button" onClick={()=>setBundlesOpen(true)}>{t("知识包")}</button><button data-tour="share-trace" className="primary-button" onClick={()=>setPublishing(true)}><Plus size={18}/>{t("分享我的痕迹")}</button></div></header>
    {bundlesOpen&&<TraceBundles onClose={()=>setBundlesOpen(false)} onOpenImport={onOpenImport} renderSnapshot={snapshot=><TraceContent snapshot={snapshot as Snapshot}/>}/>}
    <div className="trace-controls"><div className="trace-tabs" role="group" aria-label={t("分享范围")}>{([["all","大家的分享"],["saved","我的收藏"],["mine","我的发布"]] as const).map(([value,label])=><button key={value} data-tour={value==="mine"?"my-traces":undefined} aria-pressed={tab===value} onClick={()=>setTab(value)}>{t(label)}</button>)}</div><label className="trace-search"><Search size={18}/><input aria-label={t("搜索广场")} placeholder={t("搜索分享内容")} value={q} onChange={e=>setQ(e.target.value)}/></label><select aria-label={t("分享类型")} value={kind} onChange={e=>setKind(e.target.value)}><option value="all">{t("全部类型")}</option><option value="card">{t("卡片")}</option><option value="graph">{t("联图")}</option><option value="canvas">{t("画布")}</option></select></div>
    <p className="trace-hint">{tab==="saved"?t("收藏是广场内的查看入口，作者撤回后不再提供内容。"):tab==="mine"?t("在这里查看审核结果。重新提交后，审核员会检查最新版本。"):t("最新分享 · 已通过审核")}</p>
    {notice&&<p role="status" className="trace-notice">{notice}<button className="icon-button" aria-label={t("关闭提示")} onClick={()=>setNotice("")}><X size={16}/></button></p>}{error&&<p role="alert" className="form-error">{error}<button className="secondary-button inline" onClick={()=>setRevision(v=>v+1)}>{t("刷新")}</button></p>}
    <div className="trace-grid">{posts.map(post=><article key={post.id} className="trace-post"><div className="trace-post-meta"><span>{sourceIcon(post.kind)} {sourceLabel(post.kind)}</span><time dateTime={post.created_at}>{new Date(post.created_at).toLocaleDateString()}</time></div><button className="trace-post-open" disabled={!post.available} onClick={()=>setReading(post)}><h2>{post.title}</h2><p>{post.introduction||post.excerpt||t("打开查看分享内容")}</p></button>
      {post.status==="rejected"&&post.review_reason&&<p className="trace-review-reason"><strong>{t("退回原因")}</strong> {post.review_reason}</p>}
      <footer><span>{post.author||t("用户")}</span>{post.available?<button className={post.saved?"trace-saved":""} disabled={!!busy} onClick={()=>void bookmark(post)} aria-label={t(post.saved?"取消收藏 {0}":"收藏 {0}",post.title)}><Bookmark size={16}/>{post.saved?t("已收藏"):t("收藏")} {post.save_count||""}</button>:<small>{t(post.status==="withdrawn"?"已撤回":post.status==="pending"?"待审核":post.status==="rejected"?"已退回":"原内容不可用")}</small>}{post.available&&<ImportTraceButton key={post.id+":"+post.version} post={post} onOpen={onOpenImport}/>}{post.mine&&post.available&&<small>{t("已通过")}</small>}
      {post.mine&&post.status==="rejected"&&post.owner_source_id&&<button onClick={()=>{setResubmit({id:post.owner_source_id!,kind:post.kind,title:post.title});setPublishing(true);}}>{t("重新提交审核")}</button>}
      {post.mine&&post.status!=="withdrawn"&&<button disabled={!!busy} onClick={()=>setWithdraw(post)}>{t("撤回")}</button>}{post.mine&&post.status==="withdrawn"&&<><button onClick={()=>setPublishing(true)}>{t("重新发布")}</button><button disabled={!!busy} onClick={()=>setWithdraw(post)}>{t("删除")}</button></>}</footer></article>)}</div>
    {loading&&<LoadingTransition />}{!loading&&!posts.length&&!error&&<div className="trace-empty"><Footprints size={38}/><h2>{tab==="saved"?t("还没有收藏"):tab==="mine"?t("还没有发布痕迹"):t("第一份分享，从你开始")}</h2><p>{t("把值得留下的内容分享出来，也发现他人的思考。")}</p><button className="secondary-button inline" onClick={()=>setPublishing(true)}>{t("分享我的痕迹")}</button></div>}{next&&<button className="secondary-button trace-more" disabled={loading} onClick={()=>void more()}>{t("加载更多")}</button>}
    {publishing&&<PublishTrace initialSource={resubmit} onClose={()=>{setPublishing(false);setResubmit(undefined);}} onPublished={()=>{setPublishing(false);setResubmit(undefined);setNotice(t("已提交审核。审核通过后将在痕迹广场展示。"));setTab("mine");setRevision(v=>v+1);}}/>}{reading&&<ReadTrace post={reading} onClose={()=>setReading(null)} onOpen={onOpenImport}/>}{withdraw&&<TraceDialog title={t(withdraw.status==="withdrawn"?"删除这条分享记录？":"撤回这条分享？")} busy={!!busy} onClose={()=>setWithdraw(null)} footer={<><button className="secondary-button inline" disabled={!!busy} onClick={()=>setWithdraw(null)}>{t("取消")}</button><button className="primary-button" disabled={!!busy} onClick={()=>void remove()}>{t(withdraw.status==="withdrawn"?"确认删除":"确认撤回")}</button></>}><p>{t(withdraw.status==="withdrawn"?"仅删除已撤回的分享记录，原画布和他人已保存的独立副本保留。":"撤回后，其他用户不能再从广场或收藏入口打开；你的原内容和他人已保存的独立副本保留。")}</p>{error&&<p role="alert" className="form-error">{error}</p>}</TraceDialog>}
  </section>;
}
