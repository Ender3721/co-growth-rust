import {ChevronDown,Menu,Sprout} from "lucide-react";
import {WorkspaceActions,type HeaderProps} from "./WorkspaceActions";
export function Header(props:HeaderProps){
  return <header className="canvas-fullscreen-head lc-header">
    <div className="lc-left">
      <button aria-label="我的画布" className="lc-brand" onClick={()=>props.open("canvases")}>
        <span className="lc-logo"><Sprout size={20}/></span><b>Co-Growth</b><Menu className="lc-mobile" size={17}/>
      </button>
      <button className="lc-switch-space" onClick={()=>props.open("canvases")}><span>{props.space}</span><ChevronDown size={14}/></button>
    </div>
    {props.children}
    <WorkspaceActions {...props}/>
  </header>;
}
