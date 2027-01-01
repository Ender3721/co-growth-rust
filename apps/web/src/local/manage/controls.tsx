import {useEffect,useRef,type ReactNode} from "react";
import {ChevronRight,LoaderCircle,RefreshCw} from "lucide-react";
import {t} from "../../i18n";
import {useManager,type Page,type Location} from "./service";

export function ManageButton({to,children,disabled=false,className="",label,title}:{
  to:Page|Location;children:ReactNode;disabled?:boolean;className?:string;label?:string;title?:string;
}){
  const {open,account}=useManager();
  const publicPage=to==="contact";
  const stopped=disabled||(!publicPage&&(!account.device||account.offline));
  return <button type="button" className={className||"lc-site-action"} aria-label={label} title={title||(!publicPage&&!account.device?t("登录后可用"):account.offline?t("离线"):undefined)}
    disabled={stopped} onClick={()=>open(to)}>
    {children}{!className&&<ChevronRight size={15} aria-hidden="true"/>}
  </button>;
}
export function Status({error,message,busy,data,reload}:{error?:string;message?:string;busy?:boolean;data?:unknown;reload?:()=>void}){
  if(error)return <div className="mg-error" role="alert">{error} {reload&&<button type="button" onClick={reload} disabled={busy}><RefreshCw size={14}/>{t("重试")}</button>}</div>;
  if(busy&&!data)return <p className="mg-progress" role="status"><LoaderCircle aria-hidden="true" size={16}/>{t(reload?"正在读取…":"正在提交…")}</p>;
  if(message)return <p role="status" className="mg-ok">{message}</p>;
  return null;
}
export function Tabs<T extends string>({labels,value,change,disabled=false}:{labels:Record<T,string>;value:T;change:(v:T)=>void;disabled?:boolean}){
  return <nav className="mg-tabs">{(Object.keys(labels)as T[]).map(id=>
    <button key={id} type="button" disabled={disabled} aria-pressed={value===id} onClick={()=>change(id)}>{t(labels[id])}</button>)}</nav>;
}
export function useDraft(changed:boolean){
  const {dirty}=useManager();
  useEffect(()=>{dirty(changed);return()=>dirty(false);},[changed,dirty]);
}
export function Confirm({title,children,confirm,close,disabled,action="确认"}:{
  title:string;children:ReactNode;confirm:()=>void;close:()=>void;disabled?:boolean;action?:string;
}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const d=dialog.current!;d.showModal();return()=>d.close();},[]);
  return <dialog ref={dialog} aria-label={title} className="mg-confirm" onCancel={e=>{e.preventDefault();if(!disabled)close();}}>
    <h3>{title}</h3>{children}
    <div className="mg-row mg-end">
      <button type="button" disabled={disabled} onClick={close}>{t("取消")}</button>
      <button type="button" className="mg-danger" disabled={disabled} onClick={confirm}>{t(action)}</button>
    </div>
  </dialog>;
}
