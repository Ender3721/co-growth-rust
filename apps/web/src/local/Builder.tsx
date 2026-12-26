import {useState} from "react";
import {ArrowLeft,Blocks,ChevronRight,History,LayoutList,Network,RotateCcw,Search,X} from "lucide-react";
import {ModuleMap,EvidencePanel} from "../features/module-map";
import {Inspector,Review} from "./RuntimeInspector";
import {layers,phase,runtimeRepo,type Impact,type Runtime,type Change} from "./runtime";
import {failure} from "./repository";
import "./runtime.css";

type Props={data:Runtime;scope:string;space:string;initial:string;apply:(data:Runtime)=>void;back:(module?:string)=>void};
export function Builder({data:r,scope,space,initial,apply,back}:Props){
  const [chosen,set]=useState<string|undefined>(initial||undefined);
  const [query,search]=useState("");
  const [listing,showList]=useState(false);
  const [pending,prompt]=useState<{change:Change;plan:Impact}>();
  const [busy,wait]=useState(false);
  const [error,report]=useState("");
  const [locate,focus]=useState(0);
  const canDraw=r.enabled.includes("canvas.interaction");
  const list=listing||!canDraw;
  const {modules}=r.catalog;
  const choose=(id?:string)=>{set(id);focus(n=>n+1);};
  const run=async(fn:()=>Promise<void>)=>{
    if(busy)return;
    wait(true);report("");
    try{await fn();}catch(e){report(failure(e));}
    finally{wait(false);}
  };
  function edit(change:Change){
    if(pending)return;
    void run(async()=>{
      const plan=await runtimeRepo(space).preview(r.revision,change);
      prompt({change,plan});
    });
  }
  function confirm(stop:boolean,outbound:boolean){
    if(!pending)return;
    void run(async()=>{
      try{
        const next=await runtimeRepo(space).apply(r.revision,pending.change,pending.plan.token,stop,outbound);
        apply(next);
      }finally{prompt(undefined);}
    });
  }
  const items=Object.values(modules).filter(m=>[m.id,m.name,m.task,m.scope].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <main className="run-app" aria-label="构建空间">
    <header className="run-header">
      <button onClick={()=>back()} disabled={busy}><ArrowLeft/>返回工作界面</button><h1><Blocks/>构建空间</h1>
      <div className="run-modes">
        <button disabled={!canDraw} aria-pressed={!list} onClick={()=>showList(false)}><Network/>关系图</button>
        <button aria-pressed={list} onClick={()=>showList(true)}><LayoutList/>模块列表</button>
      </div>
      {!list&&<select aria-label="定位模块" className="run-locate" value={chosen??""} onChange={e=>choose(e.target.value||undefined)}>
        <option value="">全部模块</option>
        {r.diagram.nodes.map(n=><option key={n.id} value={n.id}>{n.name} · {n.id}</option>)}
      </select>}
      <span>{scope} · 仅本机</span>
      <div className="run-actions">
        <button disabled={!r.undo} onClick={()=>edit({undo:"device"})}><History/>恢复上次接线</button>
        <button disabled={!r.undoSpace} onClick={()=>edit({undo:"space"})}>撤回空间开关</button>
        <button onClick={()=>edit({op:"defaults"})}><RotateCcw/>恢复默认</button>
      </div>
    </header>
    {!canDraw&&<p className="run-recovery" role="status">基础设置 · 模块恢复　画布交互不可用，可从列表恢复，或撤回上次接线。</p>}
    {error&&<p className="run-alert" role="alert">{error}<button onClick={()=>void run(async()=>{apply(await runtimeRepo(space).read());})}>重新载入配置</button></p>}
    <div className={"run-columns"+(list?" is-list":"")+(chosen?" inspecting":"")}>
      {list?<nav><label className="run-search"><Search/><input type="search" value={query} onChange={e=>search(e.target.value)} aria-label="搜索模块" placeholder="搜索模块"/></label>
        {items.map(m=><button data-id={m.id} className="run-item" key={m.id} aria-current={chosen===m.id}
          onClick={()=>choose(m.id)}><i data-layer={m.layer}/><span>{m.name}
            <small>{layers[m.layer]} · {phase(r,m.id)}</small></span>{list&&<span>{m.task}</span>}<ChevronRight/></button>)}
      </nav>:<ModuleMap diagram={r.diagram} storage="local.v2" focus={chosen} locate={locate}
        select={set} edit={edit} status={m=>m.layer==="core"?"常驻":phase(r,m.id)}/>}
      {chosen&&modules[chosen]&&<aside key={chosen}>
        <button className="run-close" title="关闭详情" onClick={()=>set(undefined)}><X/></button>
        <EvidencePanel diagram={r.diagram} focus={chosen} select={choose}/>
        <Inspector data={r} focus={chosen} choose={choose} edit={edit} open={back} scope={scope}/>
      </aside>}
    </div>
    {pending&&<Review data={r} operation={pending.change} preview={pending.plan} busy={busy} confirm={confirm} back={()=>prompt(undefined)}/>}
  </main>;
}
