import {ManageButton} from "../manage/controls";
import {t} from "../../i18n";
import {useContext,useEffect,useRef,useState} from "react";
import {FileText,Network,PanelsTopLeft,Paperclip,X} from "lucide-react";
import {Connection,useRead,type FriendSource} from "./service";
import {SharedSnapshot,type Snapshot} from "./SharedSnapshot";
import {Status} from "./Status";

type Kind=FriendSource["kind"];
const labels={canvas:"画布",card:"卡片",graph:"联图"};
const tools={canvas:PanelsTopLeft,card:FileText,graph:Network};
const maxFileBytes=(16*1024*1024-4096)*3/4;

export function fileCard(file:File,signal:AbortSignal):Promise<{name:string;bytes:string}>{
  // Bytes leave this window only after Send. Keep the File in the draft so a
  // failed request can reuse the exact same client message and payload.
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    const abort=()=>reader.abort();
    reader.onloadend=()=>{
      signal.removeEventListener("abort",abort);
      if(typeof reader.result!=="string"||reader.error||signal.aborted){
        reject(Error(t("文件读取失败，请重新选择。")));return;
      }
      resolve({name:file.name,bytes:reader.result.slice(reader.result.indexOf(",")+1)});
    };
    signal.throwIfAborted();
    signal.addEventListener("abort",abort,{once:true});
    reader.readAsDataURL(file);
  });
}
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
export function FriendShare({source,file,change,busy}:{source?:FriendSource;file?:File;change:(s?:FriendSource,file?:File)=>void;busy:boolean}){
  const account=useContext(Connection)!;
  const [kind,pick]=useState<Kind>();
  const [error,report]=useState("");
  const upload=useRef<HTMLInputElement>(null);
  if(!account.workspaceAccess)return account.device?.personal&&account.accessChecked?
    <ManageButton to="access" className="lc-text">{t("管理个人空间的分享权限")}</ManageButton>:null;
  return <div className="lc-friend-share">
    <div role="group" aria-label={t("添加聊天附件")}>
      {(["canvas","card","graph"] as const).map(k=>{
        const Icon=tools[k];
        return <button type="button" className="lc-text" key={k} aria-expanded={kind===k}
          disabled={busy} onClick={()=>{report("");pick(kind===k?undefined:k);}}><Icon size={16}/>{t(labels[k])}</button>;
      })}
      <button type="button" className="lc-text" disabled={busy} onClick={()=>upload.current?.click()}>
        <Paperclip size={16}/>{t("文件")}</button>
      <input hidden type="file" aria-label={t("选择聊天文件")} ref={upload} disabled={busy} onChange={event=>{
        const chosen=event.target.files?.[0];event.target.value="";
        if(!chosen)return;
        if(!chosen.size||chosen.size>maxFileBytes||chosen.name.length>240){
          report(t("请选择非空文件，文件名不超过 240 字，大小小于 12 MB。"));return;
        }
        report("");pick(undefined);change(undefined,chosen);
      }}/>
    </div>
    {(source||file)&&<button type="button" className="lc-text lc-share-chip" disabled={busy}
      onClick={()=>{report("");change();}} title={t("移除分享内容")} aria-label={t("移除分享内容")}>
      <span>{source?t(labels[source.kind])+" · "+source.title:
        t("文件卡片")+" · "+file!.name+" · "+file!.size.toLocaleString()+" B"}</span><X size={14}/></button>}
    {error&&<small role="alert">{error}</small>}
    {kind&&!busy&&<SourceList key={kind} kind={kind} choose={item=>{change(item);pick(undefined);}}/>}
    {source&&<small>{t("将发送当前内容的副本，后续修改不会改变它。")}</small>}
    {file&&<small>{t("发送时会转为一张可下载的文件卡片，不加入个人卡片库。")}</small>}
  </div>;
}

export function ReceivedItem({id,message,title,kind,index,size}:{id:string;message:string;title:string;kind:string;index:number;size?:number|null}){
  const account=useContext(Connection)!;
  const [open,show]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const fileCard=kind==="card"&&size!=null;
  const supported=!fileCard&&!index&&account.workspaceAccess&&(kind==="card"||kind==="graph");
  const result=useRead<Pick<Snapshot,"snapshot">>(open&&supported?{action:"friendSnapshot",id,message}:null);
  useEffect(()=>{if(open)dialog.current?.showModal();},[open]);
  if(!account.workspaceAccess)return <div><p>{title}</p><ManageButton to="access" className="lc-text">{t("授权后在本机查看分享")}</ManageButton></div>;
  if(fileCard||kind==="file"||kind==="canvas")return <ManageButton className="lc-received" to={{page:"delivery",id,mode:fileCard?"fileCard":kind,delivery:{title,message,index,size}}}>
    {kind==="canvas"?<PanelsTopLeft size={17}/>:<FileText size={17}/>}<span>{title||t("打开分享内容")}
    <small>{fileCard?t("文件卡片"):kind==="canvas"?t("画布"):t("文件")}{size!=null&&" · "+size.toLocaleString()+" B"}</small></span></ManageButton>;
  if(!supported)return <p>{title} · {t("无法识别分享内容")}</p>;
  return <>
    <button className="lc-received" onClick={()=>show(true)}>
      {kind==="card"?<FileText size={17}/>:<Network size={17}/>} <span>{title||t("打开分享内容")}<small>{kind==="card"?t("卡片"):t("联图")}</small></span>
    </button>
    {open&&<dialog ref={dialog} className="lc-friend-detail" aria-label={title} onClose={()=>show(false)}>
      <div className="lc-net-bar"><h2>{title}</h2><button className="lc-icon" aria-label={t("关闭")} onClick={()=>dialog.current?.close()}><X size={18}/></button></div>
      <Status {...result}/>
      {result.data&&<div className="lc-trace-article"><SharedSnapshot title={title} snapshot={result.data.snapshot}/></div>}
    </dialog>}
  </>;
}
