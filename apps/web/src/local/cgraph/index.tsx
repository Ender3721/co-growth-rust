import {flushSync} from "react-dom";
import {Activity,createContext,useCallback,useContext,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {Check,ChevronDown,FileInput,FolderOpen,Paperclip,Save,SaveAll,X} from "lucide-react";
import {KnowledgeCanvas} from "../../KnowledgeCanvas";
import type {CanvasAccess,CanvasHost} from "../../features/canvas-workspace";
import type {CanvasDraft} from "../../types";
import {session} from "../../api";
import {WorkbenchFrame} from "../../workbench-ui";
import {defaultLayout} from "../../workbench-ui/layout";
import {useDesktopClose} from "../useDesktopClose";
import {loadFile,selectFile,saveFile,readCopy,closeFile,type FileRef} from "./device";
import {emptyDocument,encodeDocument,insertion,type DocumentData} from "./document";
import "./style.css";

const errorText=(e:unknown)=>e instanceof Error?e.message:"图文档操作失败。";
type Opened={doc:DocumentData;ref:FileRef;dirty?:boolean;viewport?:ReturnType<CanvasAccess["viewport"]>};
type Commands={open:()=>void;leave:{current:(()=>Promise<boolean>)|null}};
type Editor={file:Opened;pause:()=>boolean;beforeExit:()=>Promise<boolean>};
type Current={current:Editor|null};
const Context=createContext<Commands|null>(null);
export function useGraphFiles(){return useContext(Context)!;}
export function FileHost({children}:{children:ReactNode}){
  const [started,ready]=useState(!session.token),[files,setFiles]=useState<Opened[]>([]);
  const [active,activate]=useState<Opened>();
  const [error,tell]=useState(""),leave=useRef<(()=>Promise<boolean>)|null>(null);
  const editor=useRef<Editor|null>(null),exiting=useRef(false);
  const busy=useRef(false),pending=useRef(false);
  function focus(file:Opened){
    if(file===active||exiting.current||!editor.current?.pause())return;
    activate(file);tell("");
  }
  function close(file:Opened){
    if(exiting.current)return;
    const rest=files.filter(f=>f!==file);
    void closeFile(file.ref);
    setFiles(rest);activate(rest[Math.min(files.indexOf(file),rest.length-1)]);
  }
  async function choose(mode:"pick"|"pending"){
    if(!session.token||exiting.current)return;
    if(busy.current){if(mode==="pending")pending.current=true;return;}
    busy.current=true;
    let ref:FileRef|null=null;
    try{
      ref=await selectFile(mode);
      if(!ref)return;
      const {id}=ref;
      const existing=files.find(f=>f.ref.id===id);
      if(existing){focus(existing);return;}
      const next=await loadFile(ref);
      if(exiting.current||(editor.current?!editor.current.pause():leave.current&&!await leave.current())){
        await closeFile(ref);return;
      }
      setFiles(current=>[...current,next]);activate(next);tell("");
    }catch(e){if(ref)await closeFile(ref);tell(errorText(e));}
    finally{
      busy.current=false;ready(true);
      if(pending.current){pending.current=false;setTimeout(()=>window.dispatchEvent(new Event("cg-document-open")),0);}
    }
  }
  async function exit(){
    if(busy.current||exiting.current||!editor.current)return false;
    exiting.current=true;
    try{
      if(!await editor.current.beforeExit())return false;
      // Surface one dirty draft at a time. Cancel or a failed write keeps
      // all tabs alive, including drafts that have not been visited yet.
      for(const file of files){
        if(file===active||!file.dirty)continue;
        flushSync(()=>activate(file));
        if(editor.current?.file!==file||!await editor.current.beforeExit())return false;
      }
      return true;
    }finally{exiting.current=false;}
  }
  useEffect(()=>{
    const launch=()=>void choose("pending");
    window.addEventListener("cg-document-open",launch);
    if(!started)launch();
    return ()=>window.removeEventListener("cg-document-open",launch);
  });
  return <Context.Provider value={{open:()=>void choose("pick"),leave}}>
    {active?<FileWindows exit={exit}>
      {files.map(file=><Activity key={file.doc.detail.canvas.id} mode={file===active?"visible":"hidden"}>
        <DocumentEditor opened={file} editor={editor} close={()=>close(file)} files={files} focus={focus}/>
      </Activity>)}
    </FileWindows>:started?children:null}
    {error&&<div className="cg-file-error" role="alert">{error}<button aria-label="关闭提示" onClick={()=>tell("")}><X size={16}/></button></div>}
  </Context.Provider>;
}
function FileWindows({exit,children}:{exit:()=>Promise<boolean>;children:ReactNode}){
  useDesktopClose(exit);
  return <>{children}</>;
}
export function FileMenu({access}:{access:CanvasAccess|null}){
  const files=useGraphFiles(),menu=useRef<HTMLDetailsElement>(null),picker=useRef<HTMLInputElement>(null);
  const [note,tell]=useState(""),[placing,preview]=useState<{name:string;data:DocumentData;target:CanvasAccess}>();
  const [working,wait]=useState(false),[withFiles,include]=useState(false);
  const hide=()=>{if(menu.current)menu.current.open=false;};
  const place=async(file:File)=>{
    if(!access||working)return;
    hide();wait(true);tell("");
    try{include(false);preview({name:file.name,data:await readCopy(file),target:access});}
    catch(e){tell(errorText(e));}finally{wait(false);}
  };
  useEffect(()=>{
    const outside=(e:PointerEvent)=>{if(!menu.current?.contains(e.target as Node))hide();};
    const graphFile=(e:DragEvent)=>Array.from(e.dataTransfer?.files??[]).find(file=>/\.cgraph$/i.test(file.name));
    const drop=(e:DragEvent)=>{
      const file=graphFile(e);if(!file||!access)return;
      e.preventDefault();e.stopPropagation();void place(file);
    };
    const over=(e:DragEvent)=>{if(e.dataTransfer?.types.includes("Files"))e.preventDefault();};
    document.addEventListener("pointerdown",outside,true);
    window.addEventListener("dragover",over,true);window.addEventListener("drop",drop,true);
    return ()=>{document.removeEventListener("pointerdown",outside,true);
      window.removeEventListener("dragover",over,true);window.removeEventListener("drop",drop,true);};
  });
  async function exportCopy(){
    hide();if(!access?.document||working)return;
    wait(true);tell("");
    try{
      const {draft}=access.document();
      const {bytes}=await encodeDocument(emptyDocument(),draft,true);
      const saved=await saveFile(bytes);
      if(saved){await closeFile(saved);tell("已另存为 "+saved.name);}
    }catch(e){tell(errorText(e));}finally{wait(false);}
  }
  return <>
    <details ref={menu} className="cg-file-menu">
      <summary aria-label="图文档" title="打开或置入 .cgraph"><FolderOpen size={17}/>文件<ChevronDown size={13}/></summary>
      <section>
        <button onClick={()=>{hide();files.open();}}><FolderOpen/>打开 .cgraph</button>
        <button disabled={!access||working} onClick={()=>{hide();picker.current?.click();}}><FileInput/>置入当前画布</button>
        <button disabled={!access||working} onClick={()=>void exportCopy()}><SaveAll/>画布另存为 .cgraph</button>
      </section>
    </details>
    <input hidden type="file" ref={picker} aria-label="选择要置入的图文档" accept=".cgraph" onChange={e=>{
      const f=e.currentTarget.files?.[0];e.currentTarget.value="";if(f)void place(f);
    }}/>
    {placing&&<Prompt title="置入当前画布" cancel={()=>preview(undefined)}>
      <strong>{placing.name}</strong>
      <p>{placing.data.graph.nodes.size} 张卡片 · {placing.data.graph.edges.size} 条关系 · {placing.data.graph.groups.size} 个包络</p>
      <p>放入一份可编辑的独立副本，保存画布不会更改原文件。</p>
      {placing.data.attachments.length>0&&<label><input type="checkbox" checked={withFiles} onChange={e=>include(e.target.checked)}/> 同时将文档附件放入画布，每份原件放在一张卡片上</label>}
      <footer><button onClick={()=>preview(undefined)}>取消</button><button className="cg-primary" onClick={()=>{
        try{placing.target.insertDocument!(insertion(placing.data,withFiles));}
        catch(e){tell(errorText(e));}finally{preview(undefined);}
      }}>置入副本</button></footer>
    </Prompt>}
    {note&&<div className="cg-file-error" role="status">{note}<button onClick={()=>tell("")} aria-label="关闭提示"><X/></button></div>}
  </>;
}
function Prompt({title,children,cancel}:{title:string;children:ReactNode;cancel:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close();},[]);
  return <dialog className="cg-file-prompt" ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();cancel();}}
    onKeyDown={e=>e.stopPropagation()}><header>{title}<button aria-label="关闭" onClick={cancel}><X size={17}/></button></header>{children}</dialog>;
}
function DocumentEditor({opened,close,files,focus,editor}:{
  opened:Opened;close:()=>void;files:Opened[];focus:(file:Opened)=>void;editor:Current
}){
  const {doc}=opened;
  const {open}=useGraphFiles(),access=useRef<CanvasAccess|null>(null);
  const register=useCallback((next:CanvasAccess|null)=>{access.current=next;},[]);
  const [title,target]=useState<HTMLElement|null>(null),[name,rename]=useState(opened.ref.name);
  const [modified,dirty]=useState(false),[saving,writing]=useState(false),[notice,tell]=useState("");
  const [confirming,ask]=useState(false),[assets,inspect]=useState(false);
  const answer=useRef<((v:boolean)=>void)|null>(null);
  const asCopy=useRef(false),version=useRef(doc.detail.canvas.version);
  const status=useCallback((changed:boolean,active:boolean)=>{opened.dirty=changed;dirty(changed);writing(active);},[opened]);
  const host:CanvasHost={file:{status,viewport:opened.viewport},enabled:key=>["canvas.workspace","canvas.interaction","canvas.drawing","canvas.layout"].includes(key),
    explanation:"hidden",spaceObjects:false,register,collect:()=>tell("独立文件不会自动入库。请先在画布中置入副本。")};
  useEffect(()=>{document.title=(modified?"* ":"")+name+" · Co-Growth";},[modified,name]);
  async function save(draft:CanvasDraft){
    const copy=asCopy.current,previous=opened.ref;
    tell("");
    try{
      const encoded=await encodeDocument(doc,draft,copy);
      const saved=await saveFile(encoded.bytes,copy?undefined:previous);
      if(!saved)return;
      if(copy)await closeFile(previous);
      opened.ref=saved;rename(saved.name);
      doc.graph=encoded.graph;doc.envelopes=encoded.envelopes;doc.files=encoded.files;doc.attachments=encoded.attachments;
      return {...doc.detail,canvas:{...doc.detail.canvas,title:draft.title,version:++version.current},nodes:draft.nodes,edges:draft.edges};
    }catch(e){tell(errorText(e));return;}
  }
  async function persist(copy=false){
    if(saving||!access.current?.saveDocument)return false;
    asCopy.current=copy;
    try{return await access.current.saveDocument();}
    finally{asCopy.current=false;}
  }
  function finish(value:boolean){ask(false);answer.current?.(value);answer.current=null;}
  async function beforeExit(){
    if(answer.current||saving)return false;
    const state=access.current?.document?.();
    if(state?.saving)return false;
    if(!state?.dirty)return true;
    ask(true);return new Promise<boolean>(resolve=>{answer.current=resolve;});
  }
  useLayoutEffect(()=>{
    editor.current={file:opened,beforeExit,pause(){
      if(saving||assets||answer.current)return false;
      const state=access.current?.document?.();
      if(!state||state.saving)return false;
      opened.dirty=state.dirty;
      opened.viewport=access.current?.viewport();
      return true;
    }};
    return ()=>{if(editor.current?.file===opened)editor.current=null;};
  });
  const currentTab=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{currentTab.current?.scrollIntoView({block:"nearest",inline:"nearest"});},[files.length]);
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(!(e.ctrlKey||e.metaKey)||e.altKey||e.key.toLowerCase()!=="s")return;
      e.preventDefault();e.stopImmediatePropagation();if(!e.repeat&&!confirming&&!assets)void persist(e.shiftKey);
    };
    window.addEventListener("keydown",key,true);return ()=>window.removeEventListener("keydown",key,true);
  });
  return <WorkbenchFrame collapsed wide={false} width={260} layout={defaultLayout}>
    <section className="canvas-fullscreen lc-shell cg-file-editor">
      <header className="canvas-fullscreen-head lc-header">
        <div className="lc-left"><button aria-label="关闭图文档" title="关闭图文档" onClick={async()=>{if(await beforeExit())close();}}><X size={17}/></button>
          <button aria-label="打开图文档" title="打开其他图文档" onClick={open}><FolderOpen size={17}/></button>
          <div className="cg-file-name"><strong title={name}>{name}</strong><small>{saving?"正在保存":modified?"有未保存的修改":"独立文件 · 本机"}</small></div>
        </div>
        <div className="canvas-title-slot" ref={target}/>
        <div className="lc-right">
          {!!doc.attachments.length&&<button onClick={()=>inspect(true)}><Paperclip size={16}/>附件 {doc.attachments.length}</button>}
          <button disabled={saving} title="另存为 (Ctrl+Shift+S)" onClick={()=>void persist(true)}><SaveAll size={16}/>另存为</button>
          <button disabled={saving} className="cg-primary" title="保存文件 (Ctrl+S)" onClick={()=>void persist()}>{modified?<Save size={16}/>:<Check size={16}/>}保存</button>
        </div>
      </header>
      {files.length>1&&<nav className="cg-file-tabs" aria-label="已打开的图文档" role="tablist">
        {files.map(file=>{
          const selected=file===opened;
          const label=selected?name:file.ref.name;
          return <button key={file.doc.detail.canvas.id} role="tab" ref={selected?currentTab:undefined}
            aria-selected={selected} aria-label={label} title={label+" · "+file.doc.detail.canvas.title}
            onClick={()=>focus(file)}>
            <span>{label}</span>{(selected?modified:file.dirty)&&<i title="有未保存的修改"/>}
          </button>;
        })}
      </nav>}
      <div className="canvas-fullscreen-stage">
        <KnowledgeCanvas detail={doc.detail} host={host} titleTarget={title} onSave={save}/>
        {notice&&<div className="cg-file-error" role="alert">{notice}<button onClick={()=>tell("")} aria-label="关闭提示"><X/></button></div>}
      </div>
    </section>
    {confirming&&<Prompt title="保存对文件的修改？" cancel={()=>finish(false)}>
      <p>{name} 有未保存的修改。</p>
      <footer><button onClick={()=>finish(false)}>取消</button><button onClick={()=>finish(true)}>放弃修改</button>
        <button className="cg-primary" disabled={saving} onClick={async()=>finish(await persist()&&!access.current?.document?.().dirty)}>保存并关闭</button></footer>
    </Prompt>}
    {assets&&<Prompt title="文档附件" cancel={()=>inspect(false)}>
      {doc.attachments.map(a=><article key={a.id}><strong>{a.name}</strong><p>{a.description}</p>
        <button onClick={()=>{
          const url=URL.createObjectURL(new Blob([new Uint8Array(a.body)],{type:"application/octet-stream"}));
          const link=document.createElement("a");link.href=url;link.download=a.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
        }}>保存附件副本</button></article>)}
    </Prompt>}
  </WorkbenchFrame>;
}
