import {t} from "../i18n";
import {ArrowLeft,ChevronDown,Menu} from "lucide-react";
import {Brand} from "./Brand";
import {WorkspaceActions,type HeaderProps} from "./WorkspaceActions";
export function Header(props:HeaderProps){
  return <header className="canvas-fullscreen-head lc-header">
    <div className="lc-left">
      <button className="lc-brand" aria-label={t("返回工作台")} title={t("返回工作台")} onClick={props.home}>
        <Brand size={32}/><ArrowLeft size={16}/><span>{t("返回工作台")}</span>
      </button>
      <button aria-label={t("我的画布")} title={props.space} onClick={()=>props.open("canvases")}>
        <Menu size={16}/><span className="lc-switch-space">{props.space}</span><ChevronDown className="lc-switch-space" size={14}/>
      </button>
    </div>
    {props.children}
    <WorkspaceActions {...props}/>
  </header>;
}
