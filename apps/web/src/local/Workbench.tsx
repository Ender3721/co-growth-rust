import {useCallback,useEffect,useMemo,useRef,useState,type ReactNode} from "react";
import {Box,ChevronDown,Database,Files,Layers,Library,LockKeyhole,Menu,PanelLeft,Plus,Settings2,Sprout,Trash2,X} from "lucide-react";
import {KnowledgeCanvas} from "../KnowledgeCanvas";
import {session} from "../api";
import {useSpaceFavorites,setObjectFavorite} from "../features/space-objects";
import type {CanvasAccess,CanvasHost} from "../features/canvas-workspace";
import type {ObjectReference} from "../features/object-relations";
import {WorkbenchFrame} from "../workbench-ui";
import {defaultLayout,type Layout} from "../workbench-ui/layout";
import type {CanvasDetail,CanvasDraft} from "../types";
import {parseObjectReference} from "@co-growth/information-core";
import {localLibrary,failure,safeDraft,type Catalog,type LocalCommand} from "./repository";
import {LibraryPanel} from "./LibraryPanel";

type Panel="library"|"settings"|"canvases";
const labels={library:"对象库",settings:"基础设置",canvases:"我的画布"};
function Drawer({panel,close,children}:{panel:Panel;close:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current!;dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return <dialog ref={ref} className={"lc-panel lc-"+panel} onCancel={e=>{e.preventDefault();close();}} onClick={e=>{
    if(e.target===ref.current){const r=ref.current.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right)close();}
  }}>
    <header><h2>{labels[panel]}</h2><button className="lc-icon" aria-label="关闭" onClick={close}><X size={18}/></button></header>
    {children}
  </dialog>;
}
function Lock({message}:{message:string}){
  return <main className="lc-lock"><section><Sprout size={36}/><h1>Co-Growth</h1>
    <h2><LockKeyhole size={18}/> 本地工作台</h2>
    <p>{message||"请从本机终端打开这次启动生成的私人链接。"}</p></section></main>;
}
function loadLayout():Layout {
  const value=localStorage.getItem("cg.local.text-size");
  return {...defaultLayout,size:value==="large"?"large":"normal"};
}
const remember=(space:string)=>"cg.local.view."+space;

export function Workbench(){
  const [space,change]=useState(()=>localStorage.getItem("cg.local.space")||"personal");
  const [layout,style]=useState(loadLayout);
  const [catalog,list]=useState<Catalog>();
  const [detail,setDetail]=useState<CanvasDetail>();
  const [panel,setPanel]=useState<Panel>();
  const [chosen,choose]=useState<string>();
  const [requested,locate]=useState<string>();
  const [stamp,mount]=useState(0);
  const [busy,wait]=useState(false);
  const [error,report]=useState("");
  const [locked,lock]=useState(!session.token);
  const [conflict,preserve]=useState<CanvasDraft>();
  const [titleElement,titleRef]=useState<HTMLElement|null>(null);
  const [mobileTools,toggleTools]=useState(false);
  const [name,rename]=useState("");
  const [addingSpace,chooseSpace]=useState(false);
  const action=useRef<CanvasAccess|null>(null);
  const flush=useRef<(()=>Promise<boolean>)|null>(null);
  const register=useCallback((access:CanvasAccess|null)=>{action.current=access;},[]);
  const registerSave=useCallback((save:(()=>Promise<boolean>)|null)=>{flush.current=save;},[]);
  const revision=useRef(0);
  const live=useRef<CanvasDetail|undefined>(undefined);
  const serial=useRef(0);
  const pending=useRef<{payload:string;key:string}|null>(null);
  const repo=useMemo(()=>localLibrary(space),[space]);
  const current=catalog?.views.find(v=>v.id===detail?.canvas.id);
  const favorites=useSpaceFavorites(space,current?.id||"",!!current&&!locked);
  const spaceName=catalog?.spaces.find(s=>s.id===space)?.title||"个人空间";
  const close=()=>{setPanel(undefined);choose(undefined);rename("");chooseSpace(false);report("");};
  const accept=(value:CanvasDetail|undefined)=>{
    revision.current=value?.canvas.version??0;
    live.current=value;setDetail(value);
  };
  const load=useCallback(async(target:string,view?:string,node?:string,open?:string)=>{
    const token=++serial.current;
    const source=localLibrary(target);
    const data=await source.catalog();
    const last=view||localStorage.getItem(remember(target));
    const found=data.views.find(v=>v.id===last)??data.views[0];
    const next=found?await source.read(found.id):undefined;
    if(serial.current!==token)return;
    if(found)localStorage.setItem(remember(target),found.id);
    localStorage.setItem("cg.local.space",target);
    change(target);list(data);accept(next);locate(node);mount(prev=>prev+1);preserve(undefined);
    pending.current=null;close();
    if(open){choose(open);setPanel("library");}
    else if(!found)setPanel("canvases");
    document.title=(next?.canvas.title||"本地工作台")+" · Co-Growth";
  },[]);
  function handle(e:unknown){
    if((e as {status?:number})?.status===403){lock(true);session.clear();}
    report(failure(e));
  }
  async function perform(work:()=>Promise<void>,save=true) {
    if(busy)return;
    wait(true);report("");
    try{if(save&&flush.current&&!await flush.current())return;await work();}
    catch(e){handle(e);}finally{wait(false);}
  }
  useEffect(()=>{
    if(locked)return;
    const target=parseObjectReference(location.href,location.href);
    const chosenSpace=target?.teamId||space;
    void perform(async()=>{
      try{await load(chosenSpace,undefined,undefined,target?.id);}
      catch(e){if(chosenSpace!=="personal"&&(e as {status?:number}).status===404)await load("personal");else throw e;}
      if(target)history.replaceState(null,"",location.pathname);
    },false);
  },[locked,load]);
  const save=useCallback(async(draft:CanvasDraft)=>{
    const view=live.current?.canvas.id;
    if(!view)return;
    const command={action:"save",view,version:revision.current,draft} as const;
    const payload=JSON.stringify(command);
    if(pending.current?.payload!==payload)pending.current={payload,key:crypto.randomUUID()};
    try{
      const result=await repo.send(command,pending.current.key);
      const saved=await repo.read(view);
      if(live.current?.canvas.id!==view)return;
      if(result.version!==saved.canvas.version){preserve(draft);throw Error("此画布又有更新，草稿已保留。");}
      pending.current=null;accept(saved);preserve(undefined);
      document.title=saved.canvas.title+" · Co-Growth";
      list(data=>data&&({...data,views:data.views.map(v=>v.id===view?{...v,title:saved.canvas.title,version:saved.canvas.version,count:saved.nodes.length}:v)}));
      if(result.removed)report("共享结构移除了 "+result.removed+" 个位置，独立卡片仍保留在库里。");
      return saved;
    }catch(e){
      if((e as {status?:number}).status===409)preserve(draft);
      throw e;
    }
  },[repo]);
  const run=(cmd:LocalCommand)=>void perform(async()=>{
    const result=await repo.send(cmd);
    await load(result.space||space,result.view||current?.id,result.node,cmd.action==="restore"?result.object:undefined);
  });
  function open(next:Panel,key?:string){
    void perform(async()=>{list(await repo.catalog());choose(key);setPanel(next);});
  }
  function selectView(view:string,node?:string){
    if(current?.id===view){close();if(node)action.current?.locate([node]);return;}
    void perform(()=>load(space,view,node));
  }
  useEffect(()=>{
    const follow=(evt:Event)=>{
      const ref=(evt as CustomEvent<ObjectReference>).detail;
      if(!ref?.id)return;
      if(ref.teamId&&ref.teamId!==space){
        void perform(()=>load(ref.teamId!,undefined,undefined,ref.id));return;
      }
      if(ref.kind==="canvas"&&!ref.library&&catalog?.views.some(v=>v.id===ref.id))selectView(ref.id,ref.nodeId);
      else open("library",ref.id);
    };
    window.addEventListener("cg-memory-link",follow);
    return ()=>window.removeEventListener("cg-memory-link",follow);
  });
  const host:CanvasHost={
    enabled:key=>!["canvas.agents","guide.ai","canvas.fast","canvas.growth","canvas.generation","card.auto-title"].includes(key),
    register,compact:true,favorites:favorites.ids,collect:(kind,nodeId)=>void perform(async()=>{
      const target=live.current?.nodes.find(n=>n.id===nodeId)?.identity?.[kind];
      if(!target)throw Error("请先保存这个对象。");
      const original=await repo.object(target.id);
      await setObjectFavorite(space,original.id,!original.favorite);
    })
  };
  if(locked)return <Lock message={error}/>;
  if(!catalog)return <Lock message={error||"正在打开本地库…"}/>;
  return <WorkbenchFrame collapsed wide={false} width={236} layout={layout}>
    <section className="canvas-fullscreen lc-shell" data-mobile-tools={mobileTools}>
      <header className="canvas-fullscreen-head lc-header">
        <div className="lc-left">
          <button aria-label="我的画布" className="lc-brand" onClick={()=>open("canvases")}>
            <span className="lc-logo"><Sprout size={20}/></span><b>Co-Growth</b><Menu className="lc-mobile" size={17}/>
          </button>
          <button className="lc-switch-space" onClick={()=>open("canvases")}><span>{spaceName}</span><ChevronDown size={14}/></button>
        </div>
        <div ref={titleRef} className="canvas-title-slot"/>
        <div className="lc-right">
          <button className="lc-mobile" aria-label="画布工具" aria-pressed={mobileTools} onClick={()=>toggleTools(v=>!v)}><PanelLeft size={16}/></button>
          {current&&<button aria-label="新建卡片" title="新建卡片" onClick={()=>action.current?.create()}><Plus size={16}/><span>新卡片</span></button>}
          <button aria-label="对象库" onClick={()=>open("library")}><Library size={16}/><span>对象库</span></button>
          <button aria-label="设置" title="基础设置" onClick={()=>open("settings")}><Settings2 size={17}/></button>
        </div>
      </header>
      <div className="canvas-fullscreen-stage">
        {detail&&!detail.nodes.length&&<div className="lc-welcome"><Sprout size={27}/><strong>从一张卡片开始</strong><span>双击空白处写下想法，或拖入文件</span><button onClick={()=>action.current?.create()}>新建第一张卡片</button></div>}
        {detail&&<KnowledgeCanvas key={stamp} host={host} detail={detail} titleTarget={titleElement} collectionWorkspaceId={space}
          onSave={save} requestedNodeId={requested} onRequestedNodeHandled={()=>locate(undefined)} onRegisterExitSave={registerSave}/>}
        {!detail&&<button className="lc-start" onClick={()=>open("canvases")}><PanelLeft size={16}/>新建或打开画布</button>}
        {!panel&&error&&<div className="lc-alert" role="alert">{error}<button aria-label="关闭提示" onClick={()=>report("")}><X size={15}/></button></div>}
        {conflict&&<div className="lc-alert"><span>检测到不同版本，已保留当前草稿</span>
          <button onClick={()=>void perform(async()=>{
            const created=await repo.send({action:"newCanvas",title:conflict.title+" · 副本"});
            await repo.send({action:"save",view:created.view!,version:created.version!,draft:{...safeDraft(conflict),title:conflict.title+" · 副本"}});
            await load(space,created.view);
          },false)}>草稿另存为副本</button>
          <button onClick={()=>{if(confirm("放弃当前草稿并读取最新版本？"))void perform(()=>load(space,current?.id),false);}}>重新载入</button></div>}
      </div>
    </section>
    {panel&&<Drawer key={panel} panel={panel} close={close}>
      {error&&<p role="alert">{error}</p>}
      {panel==="library"&&<LibraryPanel key={chosen||"list"} current={current} initial={chosen} busy={busy}
        repo={repo} run={run} space={space} spaceName={spaceName} locate={selectView}/>}
      {panel==="canvases"&&<>
        <label className="lc-field">当前空间<select value={space} disabled={busy} onChange={e=>{const id=e.target.value;void perform(()=>load(id));}}>
          {catalog.spaces.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
        <form className="lc-create" onSubmit={e=>{e.preventDefault();run({action:addingSpace?"newSpace":"newCanvas",title:name});}}>
          <input aria-label={addingSpace?"空间名称":"画布名称"} placeholder={addingSpace?"新空间名称":"新画布名称"} value={name} maxLength={120} onChange={e=>rename(e.target.value)}/>
          <button disabled={busy} className="lc-primary"><Plus size={16}/>新建{addingSpace?"空间":"画布"}</button>
        </form>
        <button className="lc-back" onClick={()=>{chooseSpace(v=>!v);rename("");}}>{addingSpace?"返回新建画布":"新建空间"}</button>
        <h4>{spaceName} · {catalog.views.length} 幅画布</h4>
        {catalog.views.map((v,i)=><div className="lc-row" key={v.id}>
          <button className="lc-main" aria-current={current?.id===v.id} onClick={()=>selectView(v.id)}><Layers size={16}/><span>{v.title}
            <small>{v.count} 张卡片 · 位置 {i+1}</small></span></button>
          <button className="lc-icon" title="查看画布联动" aria-label={"查看联动 "+v.title} onClick={()=>open("library",v.object)}><Files size={15}/></button>
          <button className="lc-icon" title="移除位置" aria-label={"移除位置 "+v.title} onClick={()=>{
            if(confirm("移除「"+v.title+"」的这个位置？画布仍保留在对象库。"))run({action:"removeView",view:v.id,version:v.version});
          }}><Trash2 size={15}/></button></div>)}
      </>}
      {panel==="settings"&&<>
        <h3><Database size={18}/> 本机存储</h3><p>卡片、联图和画布保存在本机 SQLite 库。当前空间为「{spaceName}」。</p>
        <h4>文字大小</h4>
        <nav className="lc-switch">{(["normal","large"] as const).map((size,i)=><button key={size} aria-pressed={layout.size===size}
          onClick={()=>{localStorage.setItem("cg.local.text-size",size);style({...layout,size});}}>{["标准","大"][i]}</button>)}</nav>
        <p className="lc-muted">字体和字号在所有空间共用。</p>
        <div className="lc-row"><Box size={16}/>本地工作台 · Rust</div>
      </>}
    </Drawer>}
  </WorkbenchFrame>;
}
