import {useContext,useEffect,useMemo,useRef,useState,useSyncExternalStore} from "react";
import {
  ArrowUp,Check,ChevronLeft,ChevronRight,CircleAlert,Ellipsis,File,Folder,FolderOpen,
  FolderPlus,HardDrive,Link2,Link2Off,LoaderCircle,Pause,Play,Plus,RefreshCw,Search,Unplug,X
} from "lucide-react";
import type {DirectoryEntry,DirectoryLink} from "@co-growth/contracts/graph";
import {formatStructureSize} from "../../canvasFiles";
import {t} from "../../i18n";
import {DirectoryContext,type DirectoryBrowser,useSource} from "./browser";
import "./directory.css";

function stateLabel(status:DirectoryLink["state"]){
  return t({current:"已关联",moved:"已移动",changed:"已修改",replaced:"已替换",missing:"已移除",unavailable:"不可访问"}[status]);
}
const accessible=(state:DirectoryLink["state"])=>["current","moved","changed"].includes(state);
export function DirectoryBadge({node}:{node:string}){
  const source=useSource(node);
  if(!source)return null;
  const {link,browser}=source;
  const Icon=accessible(link.state)?Link2:CircleAlert;
  const title=t("本机来源 · {0} · {1}",stateLabel(link.state),link.path||t("根目录"));
  return <button type="button" className="nodrag nopan directory-badge" data-state={link.state}
    title={title} aria-label={title} onPointerDown={e=>e.stopPropagation()}
    onDoubleClick={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();browser.locate(node)}}>
    <Icon size={12}/>{link.state!=="current"&&<span>{stateLabel(link.state)}</span>}
  </button>;
}

export function DirectoryTabs({browse,select}:{browse:boolean;select:(value:boolean)=>void}){
  const browser=useContext(DirectoryContext);
  return browser?<div className="directory-tabs">
    <button type="button" aria-pressed={browse} onClick={()=>select(true)}><HardDrive size={14}/>{t("本机目录")}</button>
    <button type="button" aria-pressed={!browse} onClick={()=>select(false)}><FolderPlus size={14}/>{t("导入与定位")}</button>
  </div>:null;
}
function Item({entry,browser,allowed}:{entry:DirectoryEntry;browser:DirectoryBrowser;allowed:boolean}){
  const {id,folder,name,size}=entry;
  const Icon=folder?Folder:File;
  const metadata=entry.where?entry.where:folder?"":formatStructureSize(size);
  const replacing=browser.read().replacement;
  const label=replacing?t("重新关联到“{0}”",name):t("将“{0}”加入画布",name);
  return <div className="directory-item" draggable={allowed&&!replacing}
      onDragStart={e=>browser.startDrag(e.dataTransfer,id)} onDragEnd={browser.endDrag}>
    <button type="button" className="directory-name" onClick={()=>browser.open(folder?id:entry.parent)}
      aria-label={folder?t("打开“{0}”",name):t("查看“{0}”所在目录",name)}
      title={entry.where?entry.where+"/"+name:folder?name:t("查看“{0}”所在目录",name)}>
      <Icon size={15} className={folder?"is-folder":undefined}/>
      <span><bdi>{name}</bdi>{entry.where&&<small>{entry.where}</small>}</span>
      {!entry.where&&metadata&&<small>{metadata}</small>}
    </button>
    <button type="button" className="directory-add" title={label} aria-label={label}
      disabled={!allowed||!!replacing&&replacing.folder!==folder} onClick={()=>void browser.pin(id)}>
      {replacing?<Link2 size={15}/>:<Plus size={15}/>}</button>
  </div>;
}

export function DirectoryPanel({browser,allowed,nodes,locate}:{browser:DirectoryBrowser;allowed:boolean;
  nodes:ReadonlyArray<{id:string;title:string}>;locate:(node:string)=>void}){
  const {data,error,query,back,busy,focus,replacement}=useSyncExternalStore(browser.subscribe,browser.read);
  const [options,setOptions]=useState(false);
  const list=useRef<HTMLDivElement>(null);
  const needNames=options||!!replacement||data?.connected&&!data.online;
  const names=useMemo(()=>new Map(needNames?nodes.map(n=>[n.id,n.title] as const):[]),[nodes,needNames]);
  useEffect(()=>browser.panel(),[browser]);
  useEffect(()=>setOptions(false),[focus]);
  const page=data?.connected?data.page:null;
  useEffect(()=>{if(list.current)list.current.scrollTop=0},[page?.folder,page?.after,query]);
  const notice=error&&<div className="directory-error" role="alert">
    <CircleAlert size={14}/><span>{error}</span><button type="button" onClick={browser.retryNow}>{t("重试")}</button>
  </div>;
  if(!data?.connected)return <div className="directory-start">
    <div className="directory-emblem"><FolderOpen size={24}/></div>
    <strong>{t("浏览本机文件")}</strong>
    <p>{t("连接文件夹或本地磁盘，展开时读取这一级的名称和大小。文件变化会自动显示。")}</p>
    <button type="button" className="directory-connect" disabled={busy||!data} onClick={()=>void browser.action("connect")}>
      {busy?<LoaderCircle size={15} className="spin"/>:<Plus size={15}/>}{busy?t("请在系统窗口中选择目录"):t("连接本机目录")}</button>
    <small>{t("只读访问。缓存留在本机，不读取文件正文。")}</small>
    {notice}
  </div>;

  const {mode,online,watching,working,label,links}=data;
  const title=page?.path?label+" / "+page.path.split("/").join(" / "):label;
  const status=!online?t("目录离线"):!watching?t("手动刷新"):t("实时更新");
  const editable=allowed&&online&&!busy;
  const more=!!page?.more;
  const pin=page&&!replacement&&(page.folder>1||!label.endsWith(":"));
  return <div className="directory-pane">
    <div className="directory-head">
      <button type="button" title={t("回到根目录")} aria-label={t("回到根目录")} onClick={()=>browser.open(1)}>
        <HardDrive size={15}/><strong>{label}</strong></button>
      <small data-live={online&&watching}>{status}</small>
      <button type="button" disabled={busy} aria-label={t("刷新本机目录")} title={t("刷新本机目录")} onClick={()=>void browser.action("refresh")}><RefreshCw size={14}/></button>
      <button type="button" aria-label={t("目录设置")} title={t("目录设置")} aria-expanded={options} onClick={()=>setOptions(!options)}>
        {options?<X size={15}/>:<Ellipsis size={16}/>}</button>
    </div>
    {notice}
    {replacement&&<div className="directory-error"><Link2 size={14}/><span>
      {t("为“{0}”选择新的本机来源。",names.get(replacement.node)||replacement.path)}
    </span><button type="button" onClick={browser.cancelReplacement}>{t("取消")}</button></div>}
    {!online&&<p className="directory-offline">{t("请检查磁盘和原目录，再点刷新。画布卡片已保留。")}</p>}
    {(options||!online)?<div className="directory-settings">
      <strong>{t("文件名索引")}</strong>
      <p>{t("按需浏览只缓存打开的层级。开启索引后，后台会逐层读取所选目录，支持跨文件夹搜索。")}</p>
      <div className="directory-controls">
        {mode==="index"?<button type="button" disabled={busy} onClick={()=>void browser.action("pause")}><Pause size={13}/>{t("暂停索引")}</button>:
          <button type="button" disabled={!online||busy} onClick={()=>{setOptions(false);void browser.action("build")}}><Play size={13}/>{mode==="paused"?t("继续索引"):t("开启目录索引")}</button>}
        <button type="button" disabled={busy} onClick={()=>void browser.action("clear")}>{t("清除索引")}</button>
      </div>
      <p>{t("已缓存 {0} 项，跳过 {1} 项，无法读取 {2} 个目录。",data.count,data.skipped,data.denied)}</p>
      <strong>{t("画布关联 · {0}",links.length)}</strong>
      {links.map(link=><div key={link.node} className="directory-link">
        <button type="button" title={link.path} disabled={!names.has(link.node)} onClick={()=>locate(link.node)}>
          <span>{names.get(link.node)||link.path||label}</span><small>{online?stateLabel(link.state):status}</small>
        </button>
        <button type="button" title={t("解除关联")} aria-label={t("解除关联")} disabled={busy}
          onClick={()=>void browser.unlink(link.node)}><Link2Off size={14}/></button>
      </div>)}
      <button type="button" className="directory-disconnect" disabled={busy} onClick={()=>void browser.action("disconnect")}><Unplug size={14}/>{t("断开目录")}</button>
    </div>:<>
      <label className="directory-search"><Search size={14}/>
        <input type="search" value={query} maxLength={128} onChange={e=>browser.search(e.target.value)}
          aria-label={t("搜索本机文件名")} placeholder={mode==="browse"?t("搜索当前层级"):t("搜索已索引的名称")}/></label>
      <div className="directory-crumb">
        <button type="button" aria-label={t("上一级")} disabled={!page?.parent&&!query} onClick={()=>browser.open(query?page?.folder||1:page?.parent||1)}>
          <ArrowUp size={14}/></button>
        <span title={title} dir="auto">{query?t("搜索结果"):page?.path||t("根目录")}</span>
        {pin&&!query&&<button type="button" title={t("关联当前目录")} disabled={!editable} onClick={()=>void browser.pin(page.folder)}>
          <Link2 size={13}/>{t("关联目录")}</button>}
      </div>
      <div className="directory-list" ref={list}>
        {page?.rows.map(entry=><Item key={entry.id} entry={entry} browser={browser} allowed={editable}/>)}
        {!page?.rows.length&&<p>{!page||page.loading?t("正在读取目录…"):page.denied?t("没有权限读取此目录。"):
          query?t("没有找到匹配的名称。"):t("这个目录是空的。")}</p>}
      </div>
      <div className="directory-progress" role="status">
        {working?<LoaderCircle className="spin" size={12}/>:<Check size={12}/>}
        <span>{mode==="browse"?(working?t("正在读取目录…"):t("按需浏览")):
          mode==="paused"?t("索引已暂停"):working?t("索引中 · {0} 项",data.count):t("已索引 {0} 项",data.count)}</span>
        {(back||more)&&<>
          <button type="button" disabled={!back} aria-label={t("上一页")} onClick={()=>browser.turn()}><ChevronLeft size={14}/></button>
          <button type="button" disabled={!more} aria-label={t("下一页")} onClick={()=>browser.turn(page?.rows[page.rows.length-1]?.id)}><ChevronRight size={14}/></button>
        </>}
      </div>
      <small className="directory-privacy">{replacement?t("点击新来源旁的链接图标，确认后生效。"):allowed?t("拖入画布或点 +，名称、相对路径和大小会随画布保存和同步。"):t("只读画布，可浏览本机目录。")}</small>
    </>}
  </div>;
}
