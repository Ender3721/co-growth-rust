import {useEffect,useRef,useState} from "react";
import {ArrowLeftRight,FolderOpen,HardDrive,Plus,RefreshCw,Workflow,X} from "lucide-react";
import {FilePreview} from "./FilePreview";
import {intlLocale,t,useUiLanguage} from "../../i18n";
import {LanguageButton} from "./Preferences";
import {failure} from "../repository";
import {forget,recent,type Entry} from "./space";
import {Prompt,useGraphFiles} from "./index";

export function LocalSpace({query,canRun}:{query:string;canRun:boolean}){
  useUiLanguage();
  const files=useGraphFiles();
  const [filter,setFilter]=useState("all");
  const [samples,choose]=useState(false);
  const [items,show]=useState<Entry[]>(),[error,tell]=useState("");
  const [revision,refresh]=useState(0);
  const [building,build]=useState(false);
  const running=useRef<AbortController|null>(null);
  useEffect(()=>()=>running.current?.abort(),[]);
  useEffect(()=>{
    const controller=new AbortController();
    tell("");
    void recent(controller.signal).then(rows=>{if(!controller.signal.aborted)show(rows);})
      .catch(e=>{if(!controller.signal.aborted)tell(t(failure(e)));});
    return ()=>controller.abort();
  },[revision]);
  const term=query.trim().toLowerCase();
  const visible=items?.filter(f=>(filter==="all" || (filter==="linked")===!!f.link) && (!term||(f.title+" "+f.name).toLowerCase().includes(term)||
    f.previewTitles?.some(title=>title.toLowerCase().includes(term))));
  const missing=items?.filter(f=>f.nodes>0&&(!f.previewTitles||f.previewCurrent===false));
  async function updatePreviews(){
    if(building||!missing?.length)return;
    const controller=new AbortController();
    running.current=controller;
    build(true);tell("");
    const failed:string[]=[];
    for(const file of missing){
      if(controller.signal.aborted)return;
      try{
        const saved=await files.refreshPreview(file.id);
        if(controller.signal.aborted)return;
        show(current=>current?.map(entry=>entry.id===saved.id?saved:entry));
      }catch(e){failed.push(file.name+" · "+t(failure(e)));}
    }
    if(controller.signal.aborted)return;
    build(false);
    if(failed.length)tell(t("有 {0} 个文件无法更新缩略图。",failed.length)+" "+failed[0]);
  }
  async function remove(item:Entry){
    if(!confirm(t("从本地空间移除「{0}」的记录？",item.name)+(item.link?t("同时停止同步。"):"")+t("原文件和已复制的画布都会保留。")))return;
    try{await forget(item.id);refresh(n=>n+1);}catch(e){tell(t(failure(e)));}
  }
  return <section className="canvas-library lc-projects cg-local-space" aria-labelledby="local-space-title">
    <div className="canvas-library-head">
      <div><span>LOCAL FILES</span><h2 id="local-space-title">{t("本地空间")}</h2>
        <p>{t("文件保存在这台设备上。打开文件后，可复制或同步到其他空间。")}</p></div>
      <div className="library-header-controls">
        <label className="card-view-selector"><span>{t("分类")}</span>
          <select aria-label={t("文件同步状态")} value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="all">{t("全部")}</option><option value="offline">{t("仅本地文件")}</option>
            <option value="linked">{t("已关联空间")}</option>
          </select>
        </label>
        {!!missing?.length&&<button className="secondary-button inline" disabled={building} onClick={()=>void updatePreviews()}
          title={t("读取最近打开的图文档，在本机补齐节点标题，不修改文件。")}><RefreshCw size={16}/>{building?t("正在更新缩略图…"):t("补齐缩略图")}</button>}
        <LanguageButton className="secondary-button inline"/>
        <button className="secondary-button inline" disabled={building} onClick={files.open}><FolderOpen size={17}/>{t("打开图文档")}</button>
        {canRun&&<button className="secondary-button inline" aria-haspopup="dialog" disabled={building} onClick={()=>choose(true)}><Workflow size={17}/>{t("新建活图示例")}</button>}
        <button className="secondary-button inline" disabled={building} onClick={files.createX}><Plus size={17}/>{t("新建 .cgraphx")}</button>
        <button className="primary-button inline" disabled={building} onClick={files.create}><Plus size={17}/>{t("新建 .cgraph")}</button>
      </div>
    </div>
    {samples&&<Prompt title={t("新建活图示例")} cancel={()=>choose(false)}>
      <div className="cg-flow-samples">
        <button aria-label={t("周会复盘")} onClick={()=>{choose(false);files.example("weekly");}}>
          <strong>{t("周会复盘")}</strong><small>{t("分别整理待办、给反馈排优先级。点线查看每一步传了什么。")}</small>
        </button>
        <button aria-label={t("整理报名名单")} onClick={()=>{choose(false);files.example("roster");}}>
          <strong>{t("整理报名名单")}</strong><small>{t("合并两份报名记录，去重后生成签到名单和座位数。")}</small>
        </button>
        <button aria-label={t("从标签提取主题")} onClick={()=>{choose(false);files.example("example");}}>
          <strong>{t("从标签提取主题")}</strong><small>{t("用两条线传名称和次数，每轮选出一个新词。")}</small>
        </button>
        <button aria-label={t("推演文稿流程")} onClick={()=>{choose(false);files.example("signals");}}>
          <strong>{t("推演文稿流程")}</strong><small>{t("把消息分给两条支线，条件都满足后再触发下一步。")}</small>
        </button>
      </div>
    </Prompt>}
    {error&&<p role="alert">{error} <button className="lc-text" onClick={()=>items&&missing?.length?void updatePreviews():refresh(n=>n+1)}>{t("重试")}</button></p>}
    {!items&&!error&&<p role="status">{t("正在读取本机文件记录…")}</p>}
    {!!visible?.length&&<div className="canvas-project-grid cg-recent">
      {visible.map(f=><article className="canvas-project-card" key={f.id}>
        <button className="canvas-project-open cg-reopen" disabled={building} onClick={()=>files.reopen(f.id,term)} aria-label={t("打开 {0}",f.name)}>
          <FilePreview file={f}/>
          <div className="canvas-project-copy cg-file-info">
            <span title={f.name}>{t("本地")} · {f.name}</span>
            <h3 title={f.title||f.name}>{f.title||f.name}</h3>
            <p>{t("{0} 个节点",f.nodes)} · <time title={new Date(f.opened).toLocaleString(intlLocale())}>
              {t("上次打开 {0}",new Date(f.opened).toLocaleDateString(intlLocale(),{month:"long",day:"numeric"}))}
            </time></p>
          </div>
          <span className="canvas-open-hint">
            {f.link?<><RefreshCw size={15}/>{f.link.modified?t("空间有更新"):f.link.current?t("已同步到空间"):t("待同步")}</>:
              <><HardDrive size={15}/>{t("打开图文档")}</>}
          </span>
        </button>
        <button className="cg-link-file" disabled={building} onClick={()=>files.reopen(f.id,undefined,true)}
          aria-label={t("复制或同步 {0}",f.name)} title={f.link?.title||t("复制或同步到其他空间")}>
          <ArrowLeftRight size={15}/><span>{f.link?t("同步到 {0}",f.link.title||f.title):t("复制或同步")}</span>
        </button>
        <button className="canvas-project-action cg-forget" title={t("移除记录，保留原文件")} aria-label={t("移除记录 {0}",f.name)} disabled={building} onClick={()=>void remove(f)}><X size={16}/></button>
      </article>)}
    </div>}
    {visible?.length===0&&<p className="lc-project-empty">{items?.length?t("没有匹配的本地文件"):t("打开过的 .cgraph 和 .cgraphx 文件会显示在这里。")}</p>}
  </section>;
}
