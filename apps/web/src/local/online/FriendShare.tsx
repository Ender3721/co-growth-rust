import {ManageButton} from "../manage/controls";
import {t} from "../../i18n";
import {useContext,useEffect,useRef,useState} from "react";
import {FileText,Network,X} from "lucide-react";
import {Connection,useRead,type FriendSource} from "./service";
import {SharedSnapshot,type Snapshot} from "./SharedSnapshot";
import {Status} from "./Status";

type Kind=FriendSource["kind"];
const labels={card:"卡片",graph:"联图"};
function SourceList({kind,choose}:{kind:Kind;choose:(value:FriendSource)=>void}){
  const [search,write]=useState(""),[q,lookup]=useState("");
  useEffect(()=>{const timer=setTimeout(()=>lookup(search.trim()),220);return ()=>clearTimeout(timer);},[search]);
  const page=useRead<{sources:FriendSource[]}>({action:"friendSources",kind,q});
  const [limit,show]=useState(30);
  useEffect(()=>show(30),[q]);
  return <div className="lc-share-list">
    <input type="search" autoFocus aria-label={t("搜索{0}",t(labels[kind]))} placeholder={t("搜索个人空间的{0}",t(labels[kind]))} value={search}
      maxLength={120} onChange={e=>write(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")e.preventDefault();}}/>
    <Status {...page}/>
    {q===search.trim()&&page.data&&<div className="lc-net-list">
      {page.data.sources.slice(0,limit).map(item=><button type="button" key={item.id} onClick={()=>choose(item)}>
        {item.title||t("未命名{0}",t(labels[kind]))}
      </button>)}
      {!page.data.sources.length&&<small>{t("没有符合条件的可分享内容")}</small>}
      {page.data.sources.length>limit&&<button type="button" onClick={()=>show(limit+30)}>{t("更多")}</button>}
    </div>}
  </div>;
}
export function FriendShare({source,change,busy}:{source?:FriendSource;change:(s?:FriendSource)=>void;busy:boolean}){
  const account=useContext(Connection)!;
  const [kind,pick]=useState<Kind>();
  if(!account.workspaceAccess)return account.device?.personal&&account.accessChecked?
    <ManageButton to="access" className="lc-text">{t("授权后可发送卡片和联图")}</ManageButton>:null;
  return <div className="lc-friend-share">
    <div>
      {(["card","graph"] as const).map(k=><button type="button" className="lc-text" key={k} aria-expanded={kind===k}
        disabled={busy} onClick={()=>pick(kind===k?undefined:k)}>{k==="card"?<FileText size={16}/>:<Network size={16}/>}{t(labels[k])}</button>)}
      {source&&<button type="button" className="lc-text lc-share-chip" disabled={busy} onClick={()=>change()} title={t("移除分享内容")}>
        <span>{t(labels[source.kind])} · {source.title}</span><X size={14}/></button>}
    </div>
    {kind&&!busy&&<SourceList key={kind} kind={kind} choose={item=>{change(item);pick(undefined);}}/>}
    {source&&<small>{t("将发送当前内容的副本，后续修改不会改变它。")}</small>}
  </div>;
}

export function ReceivedItem({id,message,title,kind,index,size}:{id:string;message:string;title:string;kind:string;index:number;size?:number|null}){
  const account=useContext(Connection)!;
  const [open,show]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const supported=!index&&account.workspaceAccess&&(kind==="card"||kind==="graph");
  const result=useRead<Pick<Snapshot,"snapshot">>(open&&supported?{action:"friendSnapshot",id,message}:null);
  useEffect(()=>{if(open)dialog.current?.showModal();},[open]);
  if(!account.workspaceAccess)return <div><p>{title}</p><ManageButton to="access" className="lc-text">{t("授权后在本机查看分享")}</ManageButton></div>;
  if(kind==="file"||kind==="canvas")return <ManageButton className="lc-received" to={{page:"delivery",id,mode:kind,delivery:{title,message,index,size}}}>
    {kind==="file"?<FileText size={17}/>:<Network size={17}/>}{title||t("打开分享内容")}</ManageButton>;
  if(!supported)return <p>{title} · {t("无法识别分享内容")}</p>;
  return <>
    <button className="lc-received" onClick={()=>show(true)}>
      {kind==="card"?<FileText size={17}/>:<Network size={17}/>} {title||t("打开分享内容")}
    </button>
    {open&&<dialog ref={dialog} className="lc-friend-detail" aria-label={title} onClose={()=>show(false)}>
      <div className="lc-net-bar"><h2>{title}</h2><button className="lc-icon" aria-label={t("关闭")} onClick={()=>dialog.current?.close()}><X size={18}/></button></div>
      <Status {...result}/>
      {result.data&&<div className="lc-trace-article"><SharedSnapshot title={title} snapshot={result.data.snapshot}/></div>}
    </dialog>}
  </>;
}
