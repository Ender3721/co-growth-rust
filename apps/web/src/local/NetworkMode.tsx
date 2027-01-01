import {useRef,type MouseEvent} from "react";
import {Check,Cloud,CloudOff} from "lucide-react";
import {t} from "../i18n";
import type {AccountControls} from "./useAccount";
import {OfflineLabel} from "../workbench-ui";

type Props={account:AccountControls;settings?:()=>void};
export function NetworkMode({account:a,settings}:Props){
  const ref=useRef<HTMLDialogElement>(null);
  function show(event:MouseEvent<HTMLButtonElement>){
    event.preventDefault();
    const panel=ref.current;
    if(!panel||panel.open||a.changingMode)return;
    const rect=event.currentTarget.getBoundingClientRect();
    panel.showModal();
    const left=event.type==="contextmenu"&&event.clientX?event.clientX:rect.left;
    const top=event.type==="contextmenu"&&event.clientY?event.clientY:rect.bottom+5;
    panel.style.left=Math.max(8,Math.min(left,innerWidth-panel.offsetWidth-8))+"px";
    panel.style.top=Math.max(8,Math.min(top,innerHeight-panel.offsetHeight-8))+"px";
    panel.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  }
  function select(offline:boolean){
    ref.current?.close();
    void a.setManualOffline(offline);
  }
  const status=a.offline&&a.syncing&&!a.manualOffline?<small>{t("正在连接…")}</small>:a.offline?<OfflineLabel/>:<small className="lc-online-tag">{t("在线")}</small>;
  return <>
    {settings?<button className="lc-device" data-offline={a.offline} title={(a.device?.name||"")+" · "+t("账号设置 · 右键切换在线状态")}
      onClick={settings} onContextMenu={show}><span>{a.device?.name}</span>{status}</button>:
      <button type="button" className="lc-status-choice" title={t("切换在线状态")} aria-haspopup="dialog"
        disabled={a.changingMode} onClick={show} onContextMenu={show}>{status}</button>}
    <dialog className="lc-mode-menu" aria-label={t("切换在线状态")} ref={ref}
      onClick={e=>{if(e.target===ref.current)ref.current.close();}}>
      <div role="menu" aria-label={t("在线状态")} onKeyDown={event=>{
        if(!["ArrowUp","ArrowDown","Home","End"].includes(event.key))return;
        event.preventDefault();
        const choices=event.currentTarget.querySelectorAll("button");
        choices[event.key==="Home"?0:event.key==="End"?1:document.activeElement===choices[0]?1:0].focus();
      }}>
        <button role="menuitemradio" aria-checked={!a.manualOffline} onClick={()=>select(false)}>
          <Cloud size={17}/>{t("在线")}{!a.manualOffline&&<Check size={15}/>}</button>
        <button role="menuitemradio" aria-checked={a.manualOffline} onClick={()=>select(true)}>
          <CloudOff size={17}/>{t("离线")}{a.manualOffline&&<Check size={15}/>}</button>
      </div>
    </dialog>
  </>;
}
