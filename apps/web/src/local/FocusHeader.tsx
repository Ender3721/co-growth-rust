import {t} from "../i18n";
import {Brand} from "./Brand";
import {PanelsTopLeft} from "lucide-react";
import {WorkspaceActions,type HeaderProps} from "./WorkspaceActions";
export function FocusHeader(props:HeaderProps){
  return <header className="canvas-fullscreen-head lc-header lc-focus">
    <div className="lc-left"><button className="lc-brand" aria-label={t("返回工作台")} onClick={props.home}><Brand size={26}/></button><button aria-label={t("我的画布")} title={props.space} onClick={()=>props.open("canvases")}>
      <PanelsTopLeft size={17}/><span>{props.space}</span></button></div>
    {props.children}
    <WorkspaceActions {...props}/>
  </header>;
}
