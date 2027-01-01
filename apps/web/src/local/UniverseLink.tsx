import type {ReactNode} from "react";
import {Orbit} from "lucide-react";
import {t,useUiLanguage} from "../i18n";
import {useManager} from "./manage/service";

export function OnlineTool({page,icon,label,detail,offline}:{
  page:"reviews"|"reverse"|"universe";icon:ReactNode;label:string;detail:string;offline:boolean;
}){
  const manager=useManager();
  const unavailable=offline||!manager.account.device;
  return <button type="button" className="lc-online-tool" disabled={unavailable} aria-label={t(label)}
    onClick={()=>manager.open(page)}>
    {icon}<span>{t(label)} {unavailable&&<em>{t(offline?"离线":"登录后可用")}</em>}</span><small>{t(detail)}</small>
  </button>;
}
export function UniverseLink({offline,hideOffline}:{offline:boolean;hideOffline:boolean}){
  useUiLanguage();
  if(offline&&hideOffline)return null;
  return <OnlineTool page="universe" label="语义宇宙" icon={<Orbit size={24}/>} offline={offline}
    detail="用 2D 或 3D 查看个人知识卡之间的联系"/>;
}
