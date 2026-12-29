import {ExternalLink,Orbit} from "lucide-react";
import {t,useUiLanguage} from "../i18n";

/** This is a fixed web destination. Never include device credentials or local card IDs. */
export function UniverseLink({offline,hideOffline,compact=false}:{offline:boolean;hideOffline:boolean;compact?:boolean}){
  useUiLanguage();
  if(offline&&hideOffline)return null;
  const detail=offline?t("联网后可打开网页版语义宇宙，查看网页账号的个人知识卡。"):t("在浏览器查看个人知识卡的 2D / 3D 聚类。仅使用网页版账号的资料。");
  const label=t("语义宇宙");
  const destination=offline?t("离线"):t("网页版");
  return <a href={offline?undefined:"https://co-growth.cn/#information"} target="_blank" rel="noopener noreferrer"
    className={compact?"secondary-button inline lc-universe-link":undefined} aria-disabled={offline}
    aria-label={label+" · "+destination} title={detail}>
    <Orbit size={compact?16:24}/>
    <span>{label} <em>{destination}{!offline&&<> <ExternalLink size={12}/></>}</em></span>
    {!compact&&<small>{t("玩信息")} · {detail}</small>}
  </a>;
}
