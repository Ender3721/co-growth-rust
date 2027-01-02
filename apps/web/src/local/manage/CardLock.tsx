import {useEffect,useRef} from "react";
import {LockKeyhole,LockKeyholeOpen,ShieldCheck} from "lucide-react";
import type {ProjectSummary} from "@co-growth/contracts/graph";
import {t} from "../../i18n";
import {useManager,useSubmit,type Send} from "./service";

// The server also checks links and sharing at the moment protection is requested.
export function canManageStrongLock(item:ProjectSummary){
  return !!item.viewProtected||(!item.image&&(!item.cardType||item.cardType==="knowledge"));
}

export async function togglePrivacy(call:Send,item:ProjectSummary){
  const locked=!!item.privacyLocked;
  const reply=await call<{card_id:string;privacy_locked:boolean}>({
    action:"privacy",id:item.accountCard,body:{locked:!locked,expected_locked:locked}
  });
  if(reply.card_id!==item.accountCard||reply.privacy_locked===locked)throw Error(t("请同步后核对卡片状态。"));
}

export function CardLock({item,disabled,report}:{item:ProjectSummary;disabled:boolean;report:(error:string)=>void}){
  const m=useManager(),submit=useSubmit();
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),held=useRef(false);
  const cancel=()=>{clearTimeout(timer.current);timer.current=undefined;};
  const stronger=canManageStrongLock(item);
  useEffect(()=>cancel,[item.id,item.version,disabled,submit.busy,stronger]);
  useEffect(()=>{if(submit.error)report(submit.error);},[submit.error,report]);
  const strong=()=>m.open({page:item.viewProtected?"read":"privacy",item,mode:"strong"});
  const text=t(item.viewProtected?"验证查看密钥":item.privacyLocked?"解除轻锁":"开启轻锁");
  const Icon=item.viewProtected?ShieldCheck:item.privacyLocked?LockKeyhole:LockKeyholeOpen;
  return <button className="canvas-project-action lc-project-lock" type="button"
    disabled={disabled||submit.busy||m.account.syncing} aria-label={text+" "+item.title}
    title={item.viewProtected||!stronger?text:text+" · "+t("长按或按 Shift + Enter 管理强锁")}
    aria-keyshortcuts={stronger?"Shift+Enter":undefined}
    aria-pressed={!!item.privacyLocked}
    onPointerDown={e=>{
      if(e.button!==0||!e.isPrimary)return;
      cancel();held.current=false;
      if(stronger)timer.current=setTimeout(()=>{held.current=true;strong();},650);
    }}
    onPointerCancel={cancel} onPointerUp={cancel} onPointerLeave={cancel} onBlur={cancel}
    onContextMenu={e=>e.preventDefault()}
    onKeyDown={e=>{if(e.key==="Enter"&&e.shiftKey){e.preventDefault();if(stronger&&!e.repeat)strong();}}}
    onClick={e=>{
      cancel();
      if(e.detail&&held.current){held.current=false;return;}
      if(item.viewProtected){strong();return;}
      if(!m.account.workspaceAccess){m.open({page:"privacy",item});return;}
      report("");
      void submit.run(async call=>{
        await togglePrivacy(call,item);
        if(!await m.account.sync("download"))report(t("账号已更新。请同步后核对本机卡片。"));
      });
    }}>
    <Icon size={16}/>
  </button>;
}
