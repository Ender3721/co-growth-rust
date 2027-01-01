import {useEffect,useState} from "react";
import {t} from "../i18n";
import {nativePlatform} from "../nativeFiles";
import {ConstructionHeader} from "./ConstructionHeader";
import {ChevronRight,History,RotateCcw,Search,X} from "lucide-react";
import {ModuleMap,EvidencePanel} from "../features/module-map";
import {Inspector,useModuleChanges} from "./RuntimeInspector";
import {layers,locationLabel,phase,type Runtime} from "./runtime";
import "./runtime.css";

type Props={data:Runtime;initial:string;signedIn?:boolean;apply:(data:Runtime)=>void;back:(module?:string)=>void};
export function Builder({data:r,initial,signedIn,apply,back}:Props){
  const [chosen,set]=useState<string|undefined>(initial||undefined);
  const [query,search]=useState("");
  const mobile=nativePlatform==="Android"||nativePlatform==="iOS";
  const [listing,showList]=useState(()=>mobile&&matchMedia("(max-width:720px)").matches);
  const {busy,edit,error,retry,review}=useModuleChanges(r,apply);
  const [locate,focus]=useState(0);
  const canDraw=r.enabled.includes("canvas.interaction");
  const list=listing||!canDraw;
  const {modules}=r.catalog;
  const choose=(id?:string)=>{set(id);focus(n=>n+1);};
  const items=Object.values(modules).filter(m=>[m.id,m.name,m.task,m.scope,t(m.name),t(m.task),t(m.scope),locationLabel(r,m)]
    .join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  useEffect(()=>{
    if(!mobile||review)return;
    const dismiss=(event:Event)=>{
      if(event.defaultPrevented)return;
      event.preventDefault();
      if(busy)return;
      if(chosen)set(undefined);
      else if(query)search("");
      else back();
    };
    window.addEventListener("cg-native-back",dismiss,true);
    return ()=>window.removeEventListener("cg-native-back",dismiss,true);
  },[mobile,busy,review,chosen,query,back]);
  return <main className="run-app" data-mobile={mobile||undefined} aria-label={t("构建空间")}>
    <ConstructionHeader nodes={r.diagram.nodes} list={list} showList={showList} canDraw={canDraw}
      chosen={chosen} choose={choose} busy={busy} back={()=>back()}>
      <div className="run-actions">
        <button disabled={!r.undo||busy} onClick={()=>edit({undo:"device"})}><History/>{t("恢复上次接线")}</button>
        <button disabled={busy} onClick={()=>edit({op:"defaults"})}><RotateCcw/>{t("恢复默认")}</button>
      </div>
    </ConstructionHeader>
    {!canDraw&&<p className="run-recovery" role="status">{t("基础设置 · 模块恢复　画布交互不可用，可从列表恢复，或撤回上次接线。")}</p>}
    {error&&<p className="run-alert" role="alert">{t(error)}<button onClick={retry}>{t("重新载入配置")}</button></p>}
    <div className={"run-columns"+(list?" is-list":"")+(chosen?" inspecting":"")}>
      {list?<nav><label className="run-search"><Search/><input type="search" value={query} onChange={e=>search(e.target.value)} aria-label={t("搜索模块")} placeholder={t("搜索模块")}/></label>
        {mobile&&<p className="run-access">{!signedIn?t("本机模式。登录授权后可使用云端模块。"):
          r.offline?t("离线模式。联网后可使用已授权的云端模块。"):t("本机和已授权的云端模块。")}</p>}
        {!items.length&&<p role="status">{t("没有匹配的模块")}</p>}
        {items.map(m=><div className="run-list-module" key={m.id}>
          <button data-id={m.id} className="run-item" aria-current={chosen===m.id}
          onClick={()=>choose(m.id)}><i data-layer={m.layer}/><span>{t(m.name)}
            <small>{mobile?locationLabel(r,m):t(layers[m.layer])} · {phase(r,m.id)}</small></span>{list&&<span>{t(m.task)}</span>}<ChevronRight/></button>
          {m.layer==="extension"&&(r.device.installed[m.id]===undefined?
            <button className="run-install" type="button" disabled={busy} aria-label={t("加入{0}",t(m.name))}
              onClick={()=>edit({op:"install",id:m.id})}>{t("加入")}</button>:
            <button role="switch" className="run-toggle" type="button" aria-label={t(m.name)}
              aria-checked={!!r.device.installed[m.id]} disabled={busy}
              onClick={()=>edit({op:r.device.installed[m.id]?"disable":"enable",id:m.id})}/>)}
        </div>)}
      </nav>:<ModuleMap overview={!initial} diagram={r.diagram} storage="local.v2" focus={chosen} locate={locate}
        select={set} edit={edit} status={m=>m.layer==="core"?t("常驻"):phase(r,m.id)}/>}
      {chosen&&modules[chosen]&&<aside key={chosen}>
        <button className="run-close" title={t("关闭详情")} aria-label={t("关闭详情")} onClick={()=>set(undefined)}><X/></button>
        {mobile&&list?<details className="run-technical"><summary>{t("直接关系与源码")}</summary>
          <EvidencePanel diagram={r.diagram} focus={chosen} select={choose}/>
        </details>:<EvidencePanel diagram={r.diagram} focus={chosen} select={choose}/>}
        <Inspector data={r} focus={chosen} choose={choose} edit={edit} open={back}/>
      </aside>}
    </div>
    {review}
  </main>;
}
