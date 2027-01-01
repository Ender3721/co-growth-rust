import {t} from "../../i18n";
import {useEffect,useRef} from "react";
import {ExternalLink,RefreshCw} from "lucide-react";
import type {AccountControls} from "../useAccount";

export function Consent({account:a,compact=false}:{account:AccountControls;compact?:boolean}){
  const probe=useRef(a.checkOnline);
  probe.current=a.checkOnline;
  useEffect(()=>{
    if(a.offline||!a.device)return;
    if(!a.onlineAccess&&!a.reviewUrl)void probe.current();
    const focus=()=>void probe.current();
    window.addEventListener("focus",focus);
    return ()=>window.removeEventListener("focus",focus);
  },[a.device?.id,a.offline,a.onlineAccess,a.reviewUrl]);
  if(a.offline||!a.device)return null;
  if(a.onlineAccess&&compact)return <p className="lc-muted">{t("在线功能已授权")}
    {a.device.personal&&a.reviewUrl&&<> · <a href={a.reviewUrl} target="_blank" rel="noreferrer noopener">{a.workspaceAccess?t("管理个人空间操作权限"):t("授权个人空间操作")}</a></>}
  </p>;
  return <section className="lc-online-consent">
    <h3>{t("开启在线功能")}</h3>
    <p>{t("请在官网确认设备尾号 {0}。确认后回到这里即可使用好友、知我问答、痕迹广场和回收空间。",a.device.id.slice(-6).toUpperCase())}</p>
    <div>
      {a.reviewUrl&&<a href={a.reviewUrl} className="primary-button inline" target="_blank" rel="noreferrer noopener">{t("前往官网确认")} <ExternalLink size={14}/></a>}
      <button className="secondary-button inline" disabled={a.checkingOnline} onClick={()=>void a.checkOnline()}>
        <RefreshCw size={14}/>{a.checkingOnline?t("核对中…"):t("刷新授权")}</button>
    </div>
  </section>;
}
