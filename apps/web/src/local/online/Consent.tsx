import {t} from "../../i18n";
import {useEffect,useRef} from "react";
import {ManageButton} from "../manage/controls";
import {RefreshCw} from "lucide-react";
import type {AccountControls} from "../useAccount";

export function Consent({account:a,compact=false}:{account:AccountControls;compact?:boolean}){
  const probe=useRef(a.checkOnline);
  probe.current=a.checkOnline;
  useEffect(()=>{
    if(a.offline||!a.device)return;
    if(!a.onlineAccess&&!a.accessChecked)void probe.current();
    const focus=()=>void probe.current();
    window.addEventListener("focus",focus);
    return ()=>window.removeEventListener("focus",focus);
  },[a.device?.id,a.offline,a.onlineAccess,a.accessChecked]);
  if(a.offline||!a.device)return null;
  if(a.onlineAccess&&compact)return <p className="lc-muted">{t("在线功能已授权")}
    {" · "}<ManageButton to="access" className="lc-text">{t(a.workspaceAccess?"管理本机权限":"本机联网权限")}</ManageButton>
  </p>;
  return <section className="lc-online-consent">
    <h3>{t("开启在线功能")}</h3>
    <p>{t("核对设备尾号 {0} 后，可在本机开启好友、知我问答、痕迹广场和回收空间。",a.device.id.slice(-6).toUpperCase())}</p>
    <div>
      <ManageButton to="access" className="primary-button inline">{t("在本机授权")}</ManageButton>
      <button className="secondary-button inline" disabled={a.checkingOnline} onClick={()=>void a.checkOnline()}>
        <RefreshCw size={14}/>{a.checkingOnline?t("核对中…"):t("刷新授权")}</button>
    </div>
  </section>;
}
