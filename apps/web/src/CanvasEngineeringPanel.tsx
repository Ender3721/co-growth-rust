import { useContext, useEffect, useState, useSyncExternalStore } from "react";
import {DirectoryContext,DirectoryPanel,DirectoryTabs} from "./features/local-directory";
import { ChevronDown, ChevronUp, File, Folder, FolderTree, Upload } from "lucide-react";
import type { CanvasNode } from "./types";
import "./canvasEngineeringPanel.css";

export function CanvasEngineeringPanel({ nodes, allowed, busy, depth, uploadBodies, onDepth, onUploadBodies,
  onFolder, onFiles, onLocate }: {
  nodes: CanvasNode[]; allowed: boolean; busy: boolean; depth: 2 | 3; uploadBodies: boolean;
  onDepth: (depth: 2 | 3) => void; onUploadBodies: (enabled: boolean) => void;
  onFolder: () => void; onFiles: () => void;
  onLocate: (id: string) => void; onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const directory=useContext(DirectoryContext);
  const [browse,choose]=useState(true);
  const focus=useSyncExternalStore(directory?.subscribe??(()=>()=>{}),()=>directory?.read().focus??0);
  useEffect(()=>{if(focus){choose(true);setCollapsed(false)}},[focus]);
  const files = collapsed||directory&&browse?[]:nodes.filter(node => node.type === "folder" || node.type === "file");
  const found = files.filter(node => `${node.title}\n${node.sourceTerm || ""}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <aside className={`canvas-learning-guide canvas-engineering-panel nodrag nopan nowheel${collapsed ? " is-collapsed" : ""}`} aria-label="工程模式"
    onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); setCollapsed(true); } }}>
    {!collapsed&&<DirectoryTabs browse={browse} select={choose}/>}
    {!collapsed&&directory&&browse&&<DirectoryPanel browser={directory} allowed={allowed&&!busy} nodes={nodes} locate={onLocate}/>}
    {!collapsed && (!directory||!browse)&&<div className="canvas-engineering-content">
      <p>在当前画布组织目录与资料，继续使用常规编辑和引领。</p>
      <div className="canvas-engineering-import">
        <label>目录导入层级<select aria-label="目录导入层级" value={depth} disabled={!allowed || busy} onChange={event => onDepth(Number(event.target.value) as 2 | 3)}>
          <option value={2}>二级</option><option value={3}>三级</option></select></label>
        <label><input type="checkbox" checked={uploadBodies} disabled={!allowed || busy} onChange={event => onUploadBodies(event.target.checked)}/>上传文件本体</label>
        <small>{uploadBodies ? "文件将保存到内容卡片，并计入存储用量。" : "仅导入所选层级；根目录算第一级，之后可从目录卡继续导入下级。"}</small>
        <button type="button" className="canvas-engineering-picker" aria-label="导入工程文件夹" disabled={!allowed || busy} onClick={onFolder}>
          <FolderTree size={15}/>{busy ? "导入中" : "导入文件夹"}</button>
        <button type="button" disabled={!allowed || busy} onClick={onFiles}><Upload size={15}/>添加文件卡片</button>
        {!allowed && <small>当前画布只读，可浏览和定位已有目录。</small>}
      </div>
      <div className="canvas-engineering-files"><strong>目录与文件 · {files.length}</strong>
        <input aria-label="搜索工程文件" placeholder="搜索名称或路径" value={query} onChange={event => setQuery(event.target.value)}/>
        {found.slice(0, 100).map(node => <button type="button" key={node.id} onClick={() => onLocate(node.id)} title={node.sourceTerm || node.title}>
          {node.type === "folder" ? <Folder size={14}/> : <File size={14}/>}<span>{node.title || "未命名"}<small>{node.sourceTerm}</small></span></button>)}
        {!found.length && <small>{query ? "没有匹配的目录或文件。" : "导入文件夹后，可在这里定位目录和文件。"}</small>}
        {found.length > 100 && <small>显示前100项，搜索可缩小范围。</small>}
      </div>
    </div>}
    <button className="canvas-guide-collapse" type="button" aria-expanded={!collapsed} onClick={() => setCollapsed(value => !value)}>
      {collapsed ? <ChevronUp size={15}/> : <ChevronDown size={15}/>} {collapsed ? "展开工程" : "收起工程"}</button>
  </aside>;
}
