import {keepEditorVisible} from "../keyboard";
import {compactDocument,TouchBar,useDocumentTools} from "./TouchTools";
import {closeMacLibrary,useMacCommands} from "./macCommands";
import {downloadFile,nativePlatform} from "../../nativeFiles";
import {CanvasModes} from "../CanvasModes";
import type {FlowPlan} from "@co-growth/contracts/graph";
import {currentPlan,readPlan,scope} from "./flow";
import {examples,isExample,type ExampleName} from "./flowExample";
import {flowView,type FlowStructure} from "./flowStructures";
import {FlowPanel} from "./FlowPanel";
import {FlowCanvas} from "./FlowCanvas";
import {useFlowRun,type Recording} from "./useFlowRun";
import {runtimeRepo} from "../runtime";
import {useAccount,type AccountControls} from "../useAccount";
import {localLibrary,failure,type Catalog} from "../repository";
import {fromSpace,toSpace} from "./exchange";
import {base64,joinDocument} from "./parts";
import {fileSyncChoice,recent,reopen,transferDraft,spaceSnapshot,visit,updateFile,type Entry} from "./space";
import {ArrowLeft,ArrowLeftRight,HardDrive,Settings2,Workflow,BookOpen} from "lucide-react";
import {flushSync} from "react-dom";
import {Activity,createContext,useCallback,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from "react";
import {Check,ChevronDown,Download,Ellipsis,FileInput,FolderOpen,Paperclip,Save,SaveAll,X} from "lucide-react";
import {KnowledgeCanvas} from "../../KnowledgeCanvas";
import type {CanvasAccess,CanvasHost} from "../../features/canvas-workspace";
import type {CanvasDraft} from "../../types";
import {session} from "../../api";
import {t,useUiLanguage,useUiLanguagePreference} from "../../i18n";
import {WorkbenchFrame} from "../../workbench-ui";
import {isGraphFile,loadFile,selectFile,saveFile,verifyFile,readCopy,closeFile,exportFile,type FileRef} from "./device";
import {emptyDocument,encodeDocument,insertion,type DocumentData} from "./document";
import {LanguageButton,newFileSyntax,SaveCopy,type CopyOptions} from "./Preferences";
import type {GraphFormat} from "./format";
import "./style.css";

const errorText=(e:unknown)=>e instanceof Error?e.message:t("图文档操作失败。");
type Opened={entry?:Entry;requestedTransfer?:boolean;requestedNode?:string;doc:DocumentData;ref:FileRef;dirty?:boolean;viewport?:ReturnType<CanvasAccess["viewport"]>};
type Commands={refreshPreview:(id:string)=>Promise<Entry>;account:AccountControls;landing:boolean;done:()=>void;reopen:(id:string,term?:string,transfer?:boolean)=>void;open:()=>void;create:()=>void;createX:()=>void;example:(mode:ExampleName)=>void;leave:{current:(()=>Promise<boolean>)|null}};
type Editor={
  file:Opened;ready:()=>boolean;pause:()=>boolean;beforeExit:()=>Promise<boolean>;
  save:(copy?:boolean)=>Promise<boolean>;exportCopy:()=>Promise<boolean>;
};
type Current={current:Editor|null};

// Finder can open two different originals with the same display name. Show
// their positions in the tab strip and save prompt, never rename either file.
function documentLabel(file:Opened,files:Opened[],name=file.ref.name){
  return nativePlatform==="macOS"&&files.some(other=>other!==file&&other.ref.name===name)
    ? (files.indexOf(file)+1)+" · "+name:name;
}
const Context=createContext<Commands|null>(null);
export function useGraphFiles(){return useContext(Context)!;}
export function FileHost({children}:{children:ReactNode}){
  useEffect(keepEditorVisible,[]);
  useUiLanguage();
  const account=useAccount();
  const [landing,land]=useState(false);
  const [active,activate]=useState<Opened>();
  useEffect(()=>{
    if(!active&&!landing)return;
    if(account.page==="welcome")account.guest();
    if(account.page==="initial")account.skip();
  },[account.page,active,landing]);
  const [started,ready]=useState(!session.token),[files,setFiles]=useState<Opened[]>([]);
  const [error,tell]=useState(""),leave=useRef<(()=>Promise<boolean>)|null>(null);
  const copyNotice=t("已打开本地副本。编辑不会改动原文件，可使用「导出副本」保存到其他位置。");
  useEffect(()=>{
    if(error!==copyNotice)return;
    const timeout=setTimeout(()=>tell(""),4800);
    return ()=>clearTimeout(timeout);
  },[error,copyNotice]);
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
    if(!rest.length)land(true);
    setFiles(rest);activate(rest[Math.min(files.indexOf(file),rest.length-1)]);
  }
  async function blank(format:GraphFormat){
    const doc=emptyDocument(newFileSyntax(),format);
    const {bytes}=await encodeDocument(doc,insertion(doc,false));
    return saveFile(bytes,format);
  }
  async function choose(mode:"pick"|"pending"|"recent"|"cgraph"|"cgraphx"|ExampleName,idToOpen?:string,term?:string,transfer=false){
    if(!session.token||exiting.current)return;
    if(busy.current){if(mode==="pending")pending.current=true;return;}
    busy.current=true;
    let ref:FileRef|null=null;
    try{
      ref=isExample(mode)?await saveFile(await examples[mode](newFileSyntax()),"cgraphx"):
        mode==="cgraph"||mode==="cgraphx"?await blank(mode):mode==="recent"?await reopen(idToOpen!):await selectFile(mode);
      if(!ref)return;
      const {id}=ref;
      const existing=files.find(f=>f.ref.id===id);
      if(existing){focus(existing);return;}
      const next:Opened=await loadFile(ref);
      if(term){
        const matches=next.doc.detail.nodes.filter(n=>next.doc.graph.nodes.has(n.id)&&n.title.toLowerCase().includes(term));
        const exact=matches.filter(n=>n.title.trim().toLowerCase()===term);
        if(matches.length===1||exact.length===1)next.requestedNode=(exact[0]??matches[0]).id;
      }
      if(exiting.current||(editor.current?!editor.current.pause():leave.current&&!await leave.current())){
        await closeFile(ref);return;
      }
      tell(nativePlatform&&(mode==="pick"||mode==="pending")&&!compactDocument()?copyNotice:"");
      try {
        next.entry=await visit(next.ref,next.doc);
        next.requestedTransfer=transfer;
        // Opening or re-saving an existing file must never opt it into upload.
        const device=account.device;
        if((mode==="cgraph"||mode==="cgraphx")&&device?.personal&&!next.entry.link) {
          try {
            const token=session.token;
            if(await fileSyncChoice(device.account)){
              const payload=await transferDraft(next.doc);
              if(token!==session.token)throw Error("当前账号已变化。");
              next.entry=await updateFile(next.ref,{action:"link",space:"personal",...payload});
              tell(t("已关联个人空间，可在「复制或同步」中停止。"));
            }
          } catch(e) { tell(t("文件已保存在本地，未能自动关联。{0}",t(failure(e)))); }
        }
      }
      catch(e){tell(t("文件已打开，本地空间记录未更新。{0}",t(failure(e))));}
      const show=()=>{setFiles(current=>[...current,next]);activate(next);};
      if(nativePlatform==="macOS")flushSync(show);else show();
    }catch(e){if(ref)await closeFile(ref);tell(errorText(e));}
    finally{
      busy.current=false;ready(true);
      if(pending.current){pending.current=false;setTimeout(()=>window.dispatchEvent(new Event("cg-document-open")),0);}
    }
  }
  async function refreshPreview(id:string){
    if(!session.token||busy.current||exiting.current||active)throw Error(t("请稍后重试。"));
    busy.current=true;
    let ref:FileRef|undefined;
    try{
      ref=await reopen(id);
      const saved=await loadFile(ref);
      return await visit(saved.ref,saved.doc,id);
    }finally{
      if(ref)await closeFile(ref);
      busy.current=false;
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
      for(const file of files)void closeFile(file.ref);
      const finish=()=>{setFiles([]);land(true);activate(undefined);};
      if(nativePlatform==="macOS")flushSync(finish);else finish();
      return true;
    }catch(e){tell(errorText(e));return false;}
    finally{exiting.current=false;}
  }
  useEffect(()=>{
    const launch=()=>void choose("pending");
    window.addEventListener("cg-document-open",launch);
    if(!started)launch();
    return ()=>window.removeEventListener("cg-document-open",launch);
  });
  const menuReady=()=>active?editor.current?.file===active&&editor.current.ready():!landing;
  useMacCommands(menuReady,async action=>{
    if(busy.current||exiting.current)return false;
    const dialogs=document.querySelectorAll<HTMLDialogElement>("dialog[open]");
    const dialog=dialogs[dialogs.length-1];
    if(dialog){
      if(action==="close"){
        window.dispatchEvent(new Event("cg-native-back",{cancelable:true}));
        return true;
      }
      if(!dialog.matches(".canvas-reading-dialog")||!["save","closeWindow"].includes(action))return false;
    }
    if(action==="closeWindow")return active?exit():closeMacLibrary();
    const current=editor.current;
    if(!session.token||(active&&!current))return false;
    if(action==="close"){
      if(!active||!current||!await current.beforeExit())return false;
      flushSync(()=>close(active));
      return true;
    }
    if(action==="save"&&!active){
      window.dispatchEvent(new Event("cg-native-save"));
      return true;
    }
    if(current&&!current.pause())return false;
    switch(action){
      case "canOpen":return true;
      case "new":case "newExtended":case "pending":
        await choose(action==="new"?"cgraph":action==="newExtended"?"cgraphx":"pending");
        return true;
      case "save":case "duplicate":return current?current.save(action==="duplicate"):false;
      case "export":return current?current.exportCopy():false;
      case "next":case "previous":{
        if(!active||files.length<2)return false;
        // The next native command must not target the tab we just left.
        const target=files[(files.indexOf(active)+files.length+(action==="next"?1:-1))%files.length];
        flushSync(()=>focus(target));
        return true;
      }
      default:return false;
    }
  });
  return <Context.Provider value={{refreshPreview,account,landing,done:()=>land(false),open:()=>void choose("pick"),create:()=>void choose("cgraph"),createX:()=>void choose("cgraphx"),example:mode=>void choose(mode),reopen:(id,term,transfer)=>void choose("recent",id,term,transfer),leave}}>
    {active?<FileWindows exit={exit}>
      {files.map(file=><Activity key={file.doc.detail.canvas.id} mode={file===active?"visible":"hidden"}>
        <DocumentEditor reload={next=>{
          setFiles(all=>all.map(f=>f===file?next:f));activate(next);
        }} opened={file} editor={editor} close={()=>close(file)} files={files} focus={focus}/>
      </Activity>)}
    </FileWindows>:started?children:null}
    {error&&<div className="cg-file-error" role="alert">{error}<button aria-label={t("关闭提示")} onClick={()=>tell("")}><X size={16}/></button></div>}
  </Context.Provider>;
}
function FileWindows({exit,children}:{exit:()=>Promise<boolean>;children:ReactNode}){
  // An OS close while editing closes the file view. Keep the native window
  // alive while the user decides what to do with each unsaved draft.
  useEffect(()=>{
    const onClose=()=>{void exit();return "cancel" as const;};
    window.__coGrowthClose=onClose;
    return ()=>{if(window.__coGrowthClose===onClose)delete window.__coGrowthClose;};
  },[exit]);
  return <>{children}</>;
}
export function FileMenu({access,allowExport,space,version,attachments}:{space:string;attachments?:boolean;version?:number;access:CanvasAccess|null;allowExport:boolean}){
  useUiLanguage();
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
    const graphFile=(e:DragEvent)=>Array.from(e.dataTransfer?.files??[]).find(file=>isGraphFile(file.name));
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
  const [originals,inspect]=useState<DocumentData["attachments"]>();
  async function openAttachments(){
    hide();
    if(!access||working)return;
    wait(true);tell("");
    try{
      const target=await spaceSnapshot(space,access.canvasId);
      if(!target.document||target.version!==version)throw Error(t("画布已有更新，请载入后再导出。"));
      inspect((await joinDocument(target.document)).doc.attachments);
    }catch(e){tell(errorText(e));}finally{wait(false);}
  }
  async function exportCopy(format:GraphFormat){
    hide();if(!access?.document||working)return;
    wait(true);tell("");
    try{
      const snapshot=access.document();
      const stored=await spaceSnapshot(space,access.canvasId);
      if(stored.version!==version)throw Error(t("画布已有更新，请载入后再导出。"));
      const {bytes}=await fromSpace(snapshot.dirty?snapshot.draft:stored.draft,stored.document,format,
        stored.document?undefined:newFileSyntax(),snapshot.dirty?undefined:stored.dates);
      const saved=await saveFile(bytes,format);
      if(saved){
        try{await visit(saved,(await loadFile(saved)).doc);tell(t("已另存为 {0}",saved.name));}
        catch(e){tell(t("已另存为 {0}，本地空间记录未更新。{1}",saved.name,t(failure(e))));}
        finally{await closeFile(saved);}
      }
    }catch(e){tell(errorText(e));}finally{wait(false);}
  }
  return <>
    <details ref={menu} className="cg-file-menu">
      <summary aria-label={t("图文档")} title={t("打开或置入 .cgraph 和 .cgraphx")}><FolderOpen size={17}/>{t("文件")}<ChevronDown size={13}/></summary>
      <section>
        <button onClick={()=>{hide();files.open();}}><FolderOpen/>{t("打开图文档")}</button>
        <button disabled={!access||working} onClick={()=>{hide();picker.current?.click();}}><FileInput/>{t("置入当前画布")}</button>
        {attachments&&<button disabled={!access||working} onClick={()=>void openAttachments()}><Paperclip/>{t("文档附件")}</button>}
        <button disabled={!access||working} onClick={()=>void exportCopy("cgraphx")}><SaveAll/>{t("画布另存为 .cgraphx")}</button>
        <button disabled={!access||working} onClick={()=>void exportCopy("cgraph")}><SaveAll/>{t("画布另存为 .cgraph")}</button>
        {allowExport&&<button disabled={!access?.openExport||working} onClick={()=>{hide();access?.openExport?.();}}><Download/>{t("导出为其他格式")}</button>}
        <LanguageButton onOpenChange={hide}/>
      </section>
    </details>
    <input hidden type="file" ref={picker} aria-label={t("选择要置入的图文档")} accept=".cgraph,.cgraphx" onChange={e=>{
      const f=e.currentTarget.files?.[0];e.currentTarget.value="";if(f)void place(f);
    }}/>
    {originals&&<AttachmentList attachments={originals} close={()=>inspect(undefined)}/>}
    {placing&&<Prompt title={t("置入当前画布")} cancel={()=>preview(undefined)}>
      <strong>{placing.name}</strong>
      <p>{t("{0} 张卡片 · {1} 条关系 · {2} 个包络",placing.data.graph.nodes.size,placing.data.graph.edges.size,placing.data.graph.groups.size)}</p>
      <p>{t("放入一份可编辑的独立副本，保存画布不会更改原文件。")}</p>
      {placing.data.attachments.length>0&&<label><input type="checkbox" checked={withFiles} onChange={e=>include(e.target.checked)}/> {t("同时将文档附件放入画布，每份原件放在一张卡片上")}</label>}
      <footer><button onClick={()=>preview(undefined)}>{t("取消")}</button><button className="cg-primary" onClick={()=>{
        try{placing.target.insertDocument!(insertion(placing.data,withFiles));}
        catch(e){tell(errorText(e));}finally{preview(undefined);}
      }}>{t("置入副本")}</button></footer>
    </Prompt>}
    {note&&<div className="cg-file-error" role="status">{note}<button onClick={()=>tell("")} aria-label={t("关闭提示")}><X/></button></div>}
  </>;
}
export function Prompt({title,children,cancel}:{title:string;children:ReactNode;cancel:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close();},[]);
  return <dialog className="cg-file-prompt" ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();cancel();}}
    onKeyDown={e=>e.stopPropagation()}><header>{title}<button aria-label={t("关闭面板")} onClick={cancel}><X size={17}/></button></header>{children}</dialog>;
}
function DocumentEditor({opened,close,files,focus,editor,reload}:{
  reload:(next:Opened)=>void;
  opened:Opened;close:()=>void;files:Opened[];focus:(file:Opened)=>void;editor:Current
}){
  const {doc}=opened;
  const tools=useDocumentTools();
  const [requested,locate]=useState(opened.requestedNode);
  const language=useUiLanguage(),choice=useUiLanguagePreference();
  const [exporting,setExporting]=useState(false);
  const [preferences,configure]=useState(false);
  const {open,account}=useGraphFiles(),access=useRef<CanvasAccess|null>(null);
  const register=useCallback((next:CanvasAccess|null)=>{access.current=next;},[]);
  const [title,target]=useState<HTMLElement|null>(null),[name,rename]=useState(opened.ref.name);
  const [canvasChanged,dirty]=useState(false),[saving,writing]=useState(false),[notice,tell]=useState("");
  const [flow,showFlow]=useState<{draft:CanvasDraft;recording?:Recording;round?:number}>();
  const [modules,setModules]=useState<string[]>([]);
  const extended=doc.graph.format==="cgraphx";
  const runnable=extended&&modules.includes("graph.run");
  const [mode,changeMode]=useState<"live"|"study">(()=>readPlan(doc.graph)?.nodes.length?"live":"study");
  const viewing=extended&&mode==="live";
  const runner=useFlowRun(opened.ref,viewing&&runnable);
  const [relation,showRelation]=useState<string>();
  const [snapshot,setSnapshot]=useState(()=>scope({title:doc.detail.canvas.title,nodes:doc.detail.nodes,edges:doc.detail.edges}));
  const onDraft=useCallback((next:CanvasDraft)=>{
    const draft=scope(next);
    runner.onDraft?.(draft);
    // The presentation layer only needs captions and routes. Don't rebuild
    // the partition while a card moves or the user edits an input.
    setSnapshot(old=>old.edges.length===draft.edges.length&&old.edges.every((e,i)=>e===draft.edges[i])&&
      old.nodes.length===draft.nodes.length&&old.nodes.every((n,i)=>n.id===draft.nodes[i].id&&n.title===draft.nodes[i].title)?old:draft);
  },[runner.onDraft]);
  function switchMode(next:"live"|"study"){
    if(next==="study")runner.stop();
    showRelation(undefined);
    changeMode(next);
  }
  const pendingPlan=useRef<FlowPlan|null>(null);
  const [planDraft,setPlanDraft]=useState<FlowPlan|null>(null);
  const modified=canvasChanged||!!planDraft;
  const view=useMemo(()=>viewing?flowView(snapshot,runnable?planDraft??readPlan(doc.graph):undefined):undefined,
    [viewing,runnable,snapshot,planDraft,doc.graph]);
  function applyPlan(next:FlowPlan,draft:CanvasDraft,restarting=false){
    const original=readPlan(doc.graph);
    const changed=!original||JSON.stringify(currentPlan(original,draft))!==JSON.stringify(next);
    if(!restarting)runner.stop();
    pendingPlan.current=changed?next:null;
    opened.dirty=changed||canvasChanged;
    setPlanDraft(pendingPlan.current);
  }
  function openFlow(round?:number){
    const state=access.current?.document?.();
    if(!state||state.saving||writingFile.current)return;
    tell("");showRelation(undefined);
    showFlow({draft:scope(state.draft),round,recording:round===undefined?undefined:runner.live?.recording});
  }
  function start(draft:CanvasDraft,group:FlowStructure,feedback=true){
    tell("");showFlow(undefined);switchMode("live");
    runner.start(draft,group,feedback);
  }
  function runStructure(root:string){
    const state=access.current?.document?.();
    if(!state||!runnable||!viewing||state.saving||writingFile.current)return;
    const draft=scope(state.draft);
    const group=flowView(draft,pendingPlan.current??readPlan(doc.graph)).roots.get(root);
    if(group)start(draft,group,runner.live?.attempt.root===root?runner.live.attempt.feedback:true);
  }
  function quickRun(choice?:{id:string;op:"highest"|"lowest"}){
    const state=access.current?.document?.(),live=runner.live;
    if(!live||!state||state.saving||writingFile.current)return;
    const settings=pendingPlan.current??readPlan(doc.graph);
    if(!settings)return;
    // Write back the whole document plan, but send only this structure.
    const draft=scope(state.draft),plan=currentPlan(settings,draft);
    if(choice){
      plan.nodes=plan.nodes.map(n=>n.id===choice.id?choice:n);
      applyPlan(plan,draft,true);
    }
    const group=flowView(draft,plan).roots.get(live.attempt.root);
    if(group)start(draft,group,choice?live.attempt.feedback:!live.attempt.feedback);
  }
  const [confirming,ask]=useState(false),[assets,inspect]=useState(false);
  const [entry,record]=useState(opened.entry);
  const [transfer,showTransfer]=useState(!!opened.requestedTransfer),[working,workingOn]=useState(false);
  const [spaces,setSpaces]=useState<Catalog["spaces"]>([]),[destination,select]=useState("");
  const [result,report]=useState("");
  const linked=entry?.link;
  function spaceLabel(space:string){
    const name=spaces.find(s=>s.id===space)?.title;
    return space==="personal"?(account.device?.personal?t("{0}的个人空间",account.device.name):t("个人空间 · 仅本机")):(name||t("本机空间"));
  }
  useEffect(()=>{
    if(!transfer)return;
    let live=true;
    void localLibrary("personal").catalog().then(c=>{
      if(!live)return;
      setSpaces(c.spaces);select(c.spaces[0]?.id??"");
    }).catch(e=>{if(live)report(t(failure(e)));});
    return ()=>{live=false;};
  },[transfer]);
  const remember=(next:Entry)=>{opened.entry=next;record(next);};
  async function send(action:"copy"|"link"|"unlink"|"push"){
    if(working||saving||!entry)return;
    const snapshot=access.current?.document?.();
    if(!snapshot||snapshot.saving)return;
    if((snapshot.dirty||pendingPlan.current)&&action!=="unlink"){report(t("请先保存本地文件，再复制或设置同步。"));return;}
    workingOn(true);report("");
    try{
      if(action==="unlink"){
        if(!linked)return;
        remember(await updateFile(opened.ref,{action,view:linked.view}));
        report(t("已停止同步，目标空间中的画布已保留。"));return;
      }
      const payload=await transferDraft(doc,action==="push"?linked:null);
      if(action==="push"){
        if(!linked)return;
        remember(await updateFile(opened.ref,{action,...payload,view:linked.view,version:linked.version}));
        report(t("已更新目标画布。"));return;
      }
      if(!destination)return;
      remember(await updateFile(opened.ref,{action,...payload,space:destination}));
      report(action==="copy"?t("已复制到{0}。",spaceLabel(destination)):t("已开始同步到{0}。",spaceLabel(destination)));
    }catch(e){report(t(failure(e)));}finally{workingOn(false);}
  }
  async function receive(copy:boolean){
    if(!linked||working||saving||modified)return;
    const snapshot=access.current?.document?.();
    if(!snapshot||snapshot.saving||snapshot.dirty)return;
    workingOn(true);report("");
    try{
      const target=await spaceSnapshot(linked.space,linked.view);
      if(!copy&&(!linked.current||target.version===linked.version))return;
      const source=target.document??(await toSpace(doc,null,target.draft)).document;
      const {bytes}=await fromSpace(target.draft,source,doc.graph.format,doc.graph.syntax,target.dates);
      if(copy){
        const saved=await saveFile(bytes,doc.graph.format);
        if(saved){
          try{await visit(saved,(await loadFile(saved)).doc);report(t("已另存为 {0}",saved.name));}
          finally{await closeFile(saved);}
        }
        return;
      }
      const current=access.current?.document?.();
      if(!current||current.dirty||current.saving||pendingPlan.current)throw Error(t("请先保存本地修改。"));
      const result=await updateFile(opened.ref,{action:"pull",view:linked.view,version:target.version,data:base64(bytes)});
      const next=await loadFile(opened.ref);
      // Saving a file recenters its layout. Fit the new scene so the old
      // viewport cannot leave the updated cards off screen.
      reload({...next,entry:await visit(next.ref,next.doc).catch(()=>result)});
    }catch(e){report(t(failure(e)));}finally{workingOn(false);}
  }
  useEffect(()=>{
    if(!transfer||!linked)return;
    const controller=new AbortController();
    const {signal}=controller;
    void recent(signal).then(rows=>{
      if(signal.aborted||opened.entry!==entry)return;
      const latest=rows.find(r=>r.id===entry?.id);
      if(latest&&latest.link?.view===linked.view&&
        (latest.link.modified!==linked.modified||latest.link.current!==linked.current||latest.link.version!==linked.version)){
        opened.entry=latest;record(latest);
      }
    }).catch(e=>{if(!signal.aborted)report(t(failure(e)));});
    return ()=>controller.abort();
  },[transfer,opened,entry,linked]);
  const answer=useRef<((v:boolean)=>void)|null>(null);
  const asCopy=useRef<boolean|CopyOptions>(false),version=useRef(doc.detail.canvas.version);
  const writingFile=useRef(false),saveAgain=useRef(false);
  const status=useCallback((changed:boolean,active:boolean)=>{opened.dirty=changed||!!pendingPlan.current;dirty(changed);writing(active);},[opened]);
  useEffect(()=>{
    let live=true;
    void runtimeRepo().read().then(r=>{if(live)setModules(r.enabled);}).catch(()=>{});
    return ()=>{live=false;};
  },[account.device?.id]);
  const host:CanvasHost={file:{status,onDraft:viewing?onDraft:undefined,inspectRelation:viewing?showRelation:undefined,
    touchBar:tools.compact?actions=><TouchBar tools={tools} actions={actions}/>:undefined,
    viewport:opened.viewport,relationKind:id=>doc.graph.edges.get(id)?.kind,exportOpen:setExporting},
    modes:(canvas,beforeOpen)=><CanvasModes canvas={canvas} beforeOpen={beforeOpen} quick={modules.includes("ai.local")} guide={modules.includes("guide.tasks")}/>,
    enabled:key=>["canvas.workspace","canvas.interaction"].includes(key)||
      ["canvas.drawing","canvas.layout","canvas.engineering","graph.export"].includes(key)&&modules.includes(key),
    explanation:"hidden",spaceObjects:false,register,collect:()=>tell(t("本地文件不会自动入库。可通过「复制或同步」加入其他空间。"))};
  const tabName=documentLabel(opened,files,name);
  useEffect(()=>{document.title=(modified?"* ":"")+tabName+" · Co-Growth";},[modified,tabName,language,choice]);
  async function save(draft:CanvasDraft){
    const copy=asCopy.current,previous=opened.ref;
    tell("");
    try{
      // Only an explicit Save As selection may change an existing file's syntax.
      const options=typeof copy==="object"?copy:undefined;
      const plan=pendingPlan.current;
      // The persistence controller has flushed pending edits. A repeated
      // Ctrl+S still checks the file handle, without re-dating the document.
      const unchanged=!copy&&!plan&&doc.files.has("graph.txt")&&access.current?.document?.().dirty===false;
      if(unchanged){
        await verifyFile(previous);
        return doc.detail;
      }
      const encoded=await encodeDocument(doc,draft,!!copy,options?.syntax,options?.format,plan??undefined);
      const saved=await saveFile(encoded.bytes,encoded.graph.format,copy?undefined:previous,draft.title);
      if(!saved)return;
      if(copy){runner.stop();await closeFile(previous);}
      opened.ref=saved;rename(saved.name);
      doc.graph=encoded.graph;doc.layout=encoded.editorLayout;doc.envelopes=encoded.envelopes;doc.files=encoded.files;doc.attachments=encoded.attachments;
      if(pendingPlan.current===plan){pendingPlan.current=null;setPlanDraft(null);}
      const detail={...doc.detail,canvas:{...doc.detail.canvas,title:draft.title,version:++version.current},nodes:draft.nodes,edges:draft.edges};
      doc.detail=detail;
      try{
        const next=await visit(saved,doc);
        remember(next);
        // Never acquire an old binding on Save As, a different account or a replaced file.
        if(!copy&&linked?.current&&!next.link?.modified&&next.link?.view===linked.view&&next.link.version===linked.version){
          remember(await updateFile(saved,{action:"push",...await transferDraft(doc,linked),view:linked.view,version:linked.version}));
        }else if(next.link&&!next.link.current)tell(t("文件已保存在本地。请在「复制或同步」中核对目标后再同步。"));
      }catch(e){tell(t("文件已保存在本地，空间未更新。{0}",t(failure(e))));}
      return detail;
    }catch(e){tell(errorText(e));return;}
  }
  async function persist(copy:boolean|CopyOptions=false){
    // The file dialog may be closed while its new handle is still being registered.
    // Keep a second Ctrl+S for that handle, never for a cancelled or failed copy.
    if(writingFile.current){
      if(!copy)saveAgain.current=true;
      return false;
    }
    if(saving||!access.current?.saveDocument)return false;
    writingFile.current=true;
    asCopy.current=copy;
    try{
      do{
        saveAgain.current=false;
        if(!await access.current?.saveDocument?.())return false;
        asCopy.current=false;
      }while(saveAgain.current);
      return true;
    }finally{writingFile.current=false;asCopy.current=false;}
  }
  async function exportCopy(){
    try{
      if((modified||access.current?.document?.().dirty)&&!await persist())return false;
      return await exportFile(opened.ref);
    }catch(e){tell(errorText(e));return false;}
  }
  function finish(value:boolean){ask(false);answer.current?.(value);answer.current=null;}
  async function beforeExit(){
    if(answer.current||saving||transfer||working||assets||preferences||exporting||flow)return false;
    const state=access.current?.document?.();
    if(state?.saving)return false;
    if(!state?.dirty&&!pendingPlan.current)return true;
    ask(true);return new Promise<boolean>(resolve=>{answer.current=resolve;});
  }
  useLayoutEffect(()=>{
    editor.current={file:opened,beforeExit,save:persist,exportCopy,ready:()=>!!access.current,pause(){
      if(saving||assets||transfer||working||answer.current||preferences||exporting||flow)return false;
      const state=access.current?.document?.();
      if(!state||state.saving)return false;
      opened.dirty=state.dirty||!!pendingPlan.current;
      opened.viewport=access.current?.viewport();
      return true;
    }};
    return ()=>{if(editor.current?.file===opened)editor.current=null;};
  });
  const currentTab=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{currentTab.current?.scrollIntoView({block:"nearest",inline:"nearest"});},[files.length]);
  useEffect(()=>{
    if(!nativePlatform)return;
    const back=(event:Event)=>{
      if(event.defaultPrevented)return;
      event.preventDefault();
      const dialogs=document.querySelectorAll<HTMLDialogElement>("dialog[open]");
      const dialog=dialogs[dialogs.length-1];
      if(dialog){
        if(dialog.dispatchEvent(new Event("cancel",{cancelable:true})))dialog.close();
        return;
      }
      if(tools.dismiss())return;
      void beforeExit().then(ok=>{if(ok)close();});
    };
    // On native hosts only the app-private copy can be written. A system
    // picker, app switch or screen lock must never write back to the source.
    const saveOnPause=()=>{
      if(!working&&!saving&&!confirming&&!preferences&&!transfer&&!exporting&&
         (modified||access.current?.document?.().dirty))void persist();
    };
    window.addEventListener("cg-native-save",saveOnPause);
    window.addEventListener("cg-native-back",back);
    return ()=>{
      window.removeEventListener("cg-native-save",saveOnPause);
      window.removeEventListener("cg-native-back",back);
    };
  });
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(!(e.ctrlKey||e.metaKey)||e.altKey)return;
      if(!e.shiftKey&&e.key.toLowerCase()==="w"){
        e.preventDefault();e.stopImmediatePropagation();
        if(!e.repeat)void beforeExit().then(canClose=>{if(canClose)close();});
        return;
      }
      if(e.key.toLowerCase()!=="s")return;
      if(flow)return;
      e.preventDefault();e.stopImmediatePropagation();if(!e.repeat&&!confirming&&!assets&&!transfer&&!preferences&&!exporting)void persist(e.shiftKey);
    };
    window.addEventListener("keydown",key,true);return ()=>window.removeEventListener("keydown",key,true);
  });
  const storage=nativePlatform?t("本地副本"):t("本地空间");
  const fileState=saving?t("正在保存"):modified?t("未保存"):linked?linked.modified?t("空间有更新"):linked.current?t("已同步"):t("待同步"):undefined;
  const statusText=tools.compact?(fileState||storage):[storage,fileState].filter(Boolean).join(" · ");
  return <WorkbenchFrame collapsed wide={false} width={260}>
    <section ref={tools.root} className="canvas-fullscreen lc-shell cg-file-editor" data-flow-view={viewing?"live":"study"}
      data-touch-file={tools.compact||undefined} data-file-panel={tools.panel}>
      <header className="canvas-fullscreen-head lc-header">
        <div className="lc-left"><button aria-label={t("关闭图文档")} title={files.length===1?t("关闭并返回本地空间"):t("关闭图文档")} onClick={async()=>{if(await beforeExit())close();}}>{files.length===1?<><ArrowLeft size={17}/><span>{t("返回工作台")}</span></>:<X size={17}/>}</button>
          {!tools.compact&&<button aria-label={t("打开图文档")} title={t("打开其他图文档")} onClick={open}><FolderOpen size={17}/></button>}
          <div className="cg-file-name"><strong title={name}>{name}</strong><small role="status"><HardDrive size={12}/>{statusText}</small></div>
        </div>
        <div className="canvas-title-slot" ref={target}/>
        <div className="lc-right">
          {tools.compact&&<button className="cg-file-more" aria-label={t("文件操作")} aria-expanded={tools.panel==="file"}
            onClick={e=>tools.toggle("file",e)}><Ellipsis size={19}/></button>}
          <div className="cg-file-actions" onClick={e=>{
            if(tools.compact&&e.currentTarget.contains(e.target as Node)&&(e.target as Element).closest("button"))tools.show(undefined);
          }}>
          {tools.compact&&<div className="cg-action-title"><strong>{name}</strong>
            {nativePlatform&&<small>{t("已打开本地副本。编辑不会改动原文件，可使用「导出副本」保存到其他位置。")}</small>}
          </div>}
          {tools.compact&&<button onClick={open}><FolderOpen size={16}/>{t("打开图文档")}</button>}
          {extended&&<div className="cg-run-tools">
            <div className="cg-view-switch" role="group" aria-label={t("图文档视图")}>
              <button aria-pressed={!viewing} title={t("梳理时可单击或拖动剪线")} onClick={()=>switchMode("study")}><BookOpen size={15}/>{t("梳理")}</button>
              <button aria-pressed={viewing} title={t("按结构运行，点线查看关系")} onClick={()=>switchMode("live")}><Workflow size={15}/>{t("活图")}</button>
            </div>
            {runnable&&<button className="cg-run-setup" disabled={saving} aria-label={t("节点与连线")} title={t("节点与连线")} onClick={()=>openFlow()} aria-haspopup="dialog"><Settings2 size={16}/></button>}
          </div>}
          <button disabled={saving||!entry} onClick={()=>{report("");showTransfer(true);}} aria-label={t("复制或同步")} title={t("复制或同步到其他空间")}><ArrowLeftRight size={16}/><span>{t("复制或同步")}</span></button>
          {!!doc.attachments.length&&<button onClick={()=>inspect(true)} aria-label={t("附件 {0}",doc.attachments.length)}><Paperclip size={16}/><span>{t("附件")}</span> {doc.attachments.length}</button>}
          <LanguageButton source={doc.graph.syntax} format={doc.graph.format} disabled={saving} onOpenChange={configure} saveAs={options=>void persist(options)}/>
          <SaveCopy source={doc.graph.syntax} format={doc.graph.format} disabled={saving} onOpenChange={configure} saveAs={options=>void persist(options)}/>
          {nativePlatform&&<button disabled={saving||working} aria-label={t("导出副本")} title={t("导出副本")} onClick={()=>void exportCopy()}><Download size={16}/><span>{t("导出副本")}</span></button>}
          </div>
          <button disabled={saving} className="cg-primary" title={nativePlatform==="macOS"?t("保存文件 (⌘S)"):t("保存文件 (Ctrl+S)")} onClick={()=>void persist()}>{modified?<Save size={16}/>:<Check size={16}/>}{t("保存")}</button>
        </div>
      </header>
      {files.length>1&&<nav className="cg-file-tabs" aria-label={t("已打开的图文档")} role="tablist">
        {files.map(file=>{
          const selected=file===opened;
          const label=selected?tabName:documentLabel(file,files);
          return <button key={file.doc.detail.canvas.id} role="tab" ref={selected?currentTab:undefined}
            aria-selected={selected} aria-label={label} title={label+" · "+file.doc.detail.canvas.title}
            onClick={()=>focus(file)}>
            <span>{label}</span>{(selected?modified:file.dirty)&&<i title={t("有未保存的修改")}/>}
          </button>;
        })}
      </nav>}
      <div className="canvas-fullscreen-stage" onPointerDownCapture={e=>{
        if(relation&&(e.target as Element).closest(".react-flow__pane"))showRelation(undefined);
      }}>
        <FlowCanvas view={view} run={runStructure} seen={runner.seen} relation={relation} selectRelation={showRelation} live={runner.live} blocked={!!(flow||assets||confirming||transfer||preferences||exporting)}
          saving={saving} close={runner.stop} inspect={openFlow} settings={()=>openFlow()}
          choose={(id,op)=>quickRun({id,op})} toggle={()=>quickRun()} locate={ids=>access.current?.frame?.(ids)}>
          <KnowledgeCanvas detail={doc.detail} host={host} titleTarget={tools.compact?null:title} onSave={save}
            requestedNodeId={requested} onRequestedNodeHandled={()=>locate(undefined)}/>
        </FlowCanvas>
        {notice&&<div className="cg-file-error" role="alert">{notice}<button onClick={()=>tell("")} aria-label={t("关闭提示")}><X/></button></div>}
      </div>
    </section>
    {flow&&<FlowPanel draft={flow.draft} initial={planDraft??readPlan(doc.graph)} issue={runner.live}
      recording={flow.recording} round={flow.round}
      apply={plan=>applyPlan(plan,flow.draft)} close={()=>showFlow(undefined)}
      activeRoot={runner.live?.attempt.root} run={group=>start(flow.draft,group)}
      save={()=>persist()} modified={modified} saving={saving}/>}
    {transfer&&<Prompt title={t("复制或同步")} cancel={()=>{if(!working)showTransfer(false);}}>
      <strong>{name}</strong><p>{t("原文件保留在本地。只有选择“从空间更新文件”才会写回。")}</p>
      {!!readPlan(doc.graph)?.nodes.length&&<p>{t("运行设置随图保存，运行记录只保留在本次会话。")}</p>}
      {linked&&<section className="cg-linked"><b>{t("同步到 {0}",spaceLabel(linked.space))}</b>
        <p>{t("关联画布")} · {linked.title||linked.view} · {linked.modified?t("空间有更新"):linked.current?t("已同步到空间"):t("待同步")}</p>
        <p>{linked.modified?linked.current?t("空间有更新，可将新版本写回当前文件。"):
          t("文件和空间都已修改。请另存空间副本，原件和画布都会保留。"):
          t("保存本地文件时更新同一幅画布。目标有其他修改时会暂停。")}</p>
        <div><button disabled={working} onClick={()=>void send("unlink")}>{t("停止同步")}</button>
          {linked.modified&&linked.current&&<button className="cg-primary" disabled={working||modified||saving}
            onClick={()=>void receive(false)}>{t("从空间更新文件")}</button>}
          {linked.modified&&<button disabled={working||modified||saving} onClick={()=>void receive(true)}>{t("另存空间副本")}</button>}
          {!linked.current&&!linked.modified&&<button disabled={working||modified} onClick={()=>void send("push")}>{t("现在同步")}</button>}</div></section>}
      <label className="lc-field">{t("目标空间")}<select disabled={working} value={destination} onChange={e=>{select(e.target.value);report("");}}>
        {spaces.map(s=><option key={s.id} value={s.id}>{spaceLabel(s.id)}</option>)}
      </select></label>
      <p><strong>{t("复制到空间")}</strong> · {t("新建独立副本，之后各自保存。")}</p>
      {!linked&&<p><strong>{t("设置同步")}</strong> · {t("新建关联画布，每次保存文件时更新同一幅画布。")}</p>}
      <p>
        {doc.attachments.length>0&&t("包含 {0} 份附件。",doc.attachments.length)}
        {destination==="personal"&&account.device?.personal&&t("个人空间将按账号设置同步到云端。")}</p>
      {modified&&<p>{t("请先保存本地修改。")} <button disabled={saving||working} onClick={async()=>{
        report("");if(!await persist())report(t("未能写入原文件。请关闭此面板后检查提示，或将文件另存为。"));
      }}>{saving?t("正在保存…"):t("保存本地文件")}</button></p>}
      {result&&<p role="status">{result}</p>}
      <footer><button disabled={working} onClick={()=>showTransfer(false)}>{t("关闭")}</button>
        <button disabled={working||saving||modified||!destination} onClick={()=>void send("copy")}>{t("复制到空间")}</button>
        {!linked&&<button className="cg-primary" disabled={working||saving||modified||!destination} onClick={()=>void send("link")}>{t("设置同步")}</button>}</footer>
    </Prompt>}
    {confirming&&<Prompt title={t("保存对文件的修改？")} cancel={()=>finish(false)}>
      <p>{t("{0} 有未保存的修改。",tabName)}</p>
      <footer><button onClick={()=>finish(false)}>{t("取消")}</button><button onClick={()=>finish(true)}>{t("放弃修改")}</button>
        <button className="cg-primary" disabled={saving} onClick={async()=>finish(await persist()&&!access.current?.document?.().dirty)}>{t("保存并关闭")}</button></footer>
    </Prompt>}
    {assets&&<AttachmentList attachments={doc.attachments} close={()=>inspect(false)}/>}
  </WorkbenchFrame>;
}

function AttachmentList({attachments,close}:{attachments:DocumentData["attachments"];close:()=>void}){
  return <Prompt title={t("文档附件")} cancel={close}>
      {attachments.map(a=><article key={a.id}><strong>{a.name}</strong><p>{a.description}</p>
        <button onClick={async()=>{
          try{await downloadFile(new Blob([new Uint8Array(a.body)],{type:"application/octet-stream"}),a.name);}
          catch(e){alert(errorText(e));}
        }}>{t("保存附件副本")}</button></article>)}
    </Prompt>;
}
