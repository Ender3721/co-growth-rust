import {useEffect,useState} from "react";
import {FolderOpen,HardDrive,Plus,RefreshCw,X} from "lucide-react";
import {FilePreview} from "./FilePreview";
import {failure} from "../repository";
import {forget,recent,type Entry} from "./space";
import {useGraphFiles} from "./index";

export function LocalSpace({query}:{query:string}){
  const files=useGraphFiles();
  const [items,show]=useState<Entry[]>(),[error,tell]=useState("");
  const [revision,refresh]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    tell("");
    void recent(controller.signal).then(rows=>{if(!controller.signal.aborted)show(rows);})
      .catch(e=>{if(!controller.signal.aborted)tell(failure(e));});
    return ()=>controller.abort();
  },[revision]);
  const visible=items?.filter(f=>(f.title+" "+f.name).toLowerCase().includes(query.trim().toLowerCase()));
  async function remove(item:Entry){
    if(!confirm("从本地空间移除「"+item.name+"」的记录？"+(item.link?"同时停止同步。":"")+"原文件和已复制的画布都会保留。"))return;
    try{await forget(item.id);refresh(n=>n+1);}catch(e){tell(failure(e));}
  }
  return <section className="canvas-library lc-projects cg-local-space" aria-labelledby="local-space-title">
    <div className="canvas-library-head">
      <div><span>LOCAL FILES</span><h2 id="local-space-title">本地空间</h2>
        <p>文件保存在这台电脑上。打开文件后，可复制或同步到其他空间。</p></div>
      <div className="library-header-controls">
        <button className="secondary-button inline" onClick={files.open}><FolderOpen size={17}/>打开 .cgraph</button>
        <button className="primary-button inline" onClick={files.create}><Plus size={17}/>新建本地图文档</button>
      </div>
    </div>
    {error&&<p role="alert">{error} <button className="lc-text" onClick={()=>refresh(n=>n+1)}>重试</button></p>}
    {!items&&!error&&<p role="status">正在读取本机文件记录…</p>}
    {!!visible?.length&&<div className="cg-recent">
      {visible.map(f=><article key={f.id}>
        <button className="cg-reopen" onClick={()=>files.reopen(f.id)} aria-label={"打开 "+f.name}>
          <FilePreview file={f}/>
          <span className="cg-file-info">
          <strong title={f.name}>{f.name}</strong>
          <small>{f.title} · {f.nodes} 张卡片</small>
          <span className="cg-file-owner"><HardDrive size={14}/>本地</span>
          <small>{new Date(f.opened).toLocaleString("zh-CN")}</small>
          {f.link&&<span className="cg-bound"><RefreshCw size={13}/>{f.link.current?"已同步到空间":"待同步"}</span>}
          </span>
        </button>
        <button className="cg-forget" title="移除记录，保留原文件" aria-label={"移除记录 "+f.name} onClick={()=>void remove(f)}><X size={16}/></button>
      </article>)}
    </div>}
    {visible?.length===0&&<p className="lc-project-empty">{items?.length?"没有匹配的本地文件":"打开过的 .cgraph 文件会显示在这里。"}</p>}
  </section>;
}
