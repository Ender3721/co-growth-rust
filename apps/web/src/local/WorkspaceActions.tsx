import {t} from "../i18n";
import type {ReactNode} from "react";
import {OfflineLabel} from "../workbench-ui";
import {Library,PanelRight,Plus,Settings2,Shapes} from "lucide-react";
export type HeaderProps={
  files?:ReactNode;space:string;offline:boolean;editing:boolean;canRead:boolean;more:boolean;mobile:boolean;
  open:(page:"settings"|"canvases"|"library"|"tools")=>void;
  home:()=>void;create:()=>void;toggle:()=>void;children?:ReactNode;
};
export function WorkspaceActions({files,editing,canRead,more,mobile,open,create,toggle,offline}:HeaderProps){
  return <div className="lc-right">
    <button className="lc-mobile" aria-label={t("画布查看工具")} title={t("画布查看工具")} aria-expanded={mobile} onClick={toggle}><PanelRight size={16}/></button>
    {files}
    {editing&&<button aria-label={t("新建卡片")} title={t("新建卡片")} onClick={create}><Plus size={16}/><span>{t("新卡片")}</span></button>}
    {canRead&&<button aria-label={t("对象库")} title={t("对象库")} onClick={()=>open("library")}><Library size={16}/><span>{t("对象库")}</span></button>}
    {more&&<button aria-label={t("其他功能")} title={t("其他功能")} onClick={()=>open("tools")}><Shapes size={17}/><span>{t("更多")}</span></button>}
    <button aria-label={t("设置")} title={t("基础设置")} onClick={()=>open("settings")}><Settings2 size={17}/>{offline&&<OfflineLabel/>}</button>
  </div>;
}
