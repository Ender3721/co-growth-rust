import {useState} from "react";
import {ConstructionHeader} from "./ConstructionHeader";
import {ChevronRight,History,RotateCcw,Search,X} from "lucide-react";
import {ModuleMap,EvidencePanel} from "../features/module-map";
import {Inspector,useModuleChanges} from "./RuntimeInspector";
import {layers,phase,type Runtime} from "./runtime";
import "./runtime.css";

type Props={data:Runtime;initial:string;apply:(data:Runtime)=>void;back:(module?:string)=>void};
export function Builder({data:r,initial,apply,back}:Props){
  const [chosen,set]=useState<string|undefined>(initial||undefined);
  const [query,search]=useState("");
  const [listing,showList]=useState(false);
  const {busy,edit,error,retry,review}=useModuleChanges(r,apply);
  const [locate,focus]=useState(0);
  const canDraw=r.enabled.includes("canvas.interaction");
  const list=listing||!canDraw;
  const {modules}=r.catalog;
  const choose=(id?:string)=>{set(id);focus(n=>n+1);};
  const items=Object.values(modules).filter(m=>[m.id,m.name,m.task,m.scope].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <main className="run-app" aria-label="构建空间">
    <ConstructionHeader nodes={r.diagram.nodes} list={list} showList={showList} canDraw={canDraw}
      chosen={chosen} choose={choose} busy={busy} back={()=>back()}>
      <div className="run-actions">
        <button disabled={!r.undo} onClick={()=>edit({undo:"device"})}><History/>恢复上次接线</button>
        <button onClick={()=>edit({op:"defaults"})}><RotateCcw/>恢复默认</button>
      </div>
    </ConstructionHeader>
    {!canDraw&&<p className="run-recovery" role="status">基础设置 · 模块恢复　画布交互不可用，可从列表恢复，或撤回上次接线。</p>}
    {error&&<p className="run-alert" role="alert">{error}<button onClick={retry}>重新载入配置</button></p>}
    <div className={"run-columns"+(list?" is-list":"")+(chosen?" inspecting":"")}>
      {list?<nav><label className="run-search"><Search/><input type="search" value={query} onChange={e=>search(e.target.value)} aria-label="搜索模块" placeholder="搜索模块"/></label>
        {items.map(m=><button data-id={m.id} className="run-item" key={m.id} aria-current={chosen===m.id}
          onClick={()=>choose(m.id)}><i data-layer={m.layer}/><span>{m.name}
            <small>{layers[m.layer]} · {phase(r,m.id)}</small></span>{list&&<span>{m.task}</span>}<ChevronRight/></button>)}
      </nav>:<ModuleMap overview={!initial} diagram={r.diagram} storage="local.v2" focus={chosen} locate={locate}
        select={set} edit={edit} status={m=>m.layer==="core"?"常驻":phase(r,m.id)}/>}
      {chosen&&modules[chosen]&&<aside key={chosen}>
        <button className="run-close" title="关闭详情" onClick={()=>set(undefined)}><X/></button>
        <EvidencePanel diagram={r.diagram} focus={chosen} select={choose}/>
        <Inspector data={r} focus={chosen} choose={choose} edit={edit} open={back}/>
      </aside>}
    </div>
    {review}
  </main>;
}
