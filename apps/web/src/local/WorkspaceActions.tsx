import type {ReactNode} from "react";
import {OfflineLabel} from "../workbench-ui";
import {Library,PanelLeft,Plus,Settings2,Shapes} from "lucide-react";
export type HeaderProps={
  files?:ReactNode;space:string;offline:boolean;editing:boolean;canRead:boolean;more:boolean;mobile:boolean;
  open:(page:"settings"|"canvases"|"library"|"tools")=>void;
  home:()=>void;create:()=>void;toggle:()=>void;children?:ReactNode;
};
export function WorkspaceActions({files,editing,canRead,more,mobile,open,create,toggle,offline}:HeaderProps){
  return <div className="lc-right">
    <button className="lc-mobile" aria-label="画布工具" aria-pressed={mobile} onClick={toggle}><PanelLeft size={16}/></button>
    {files}
    {editing&&<button aria-label="新建卡片" title="新建卡片" onClick={create}><Plus size={16}/><span>新卡片</span></button>}
    {canRead&&<button aria-label="对象库" title="对象库" onClick={()=>open("library")}><Library size={16}/><span>对象库</span></button>}
    {more&&<button aria-label="更多功能" title="更多功能" onClick={()=>open("tools")}><Shapes size={17}/><span>更多</span></button>}
    <button aria-label="设置" title="基础设置" onClick={()=>open("settings")}><Settings2 size={17}/>{offline&&<OfflineLabel/>}</button>
  </div>;
}
