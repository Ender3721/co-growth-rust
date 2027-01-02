import {RoomMessages} from "../agentMarks";
import {useCallback,useEffect,useMemo,useRef,useState,useSyncExternalStore,type ReactNode} from "react";
import {Files,Layers,LockKeyhole,PanelLeft,Plus,Trash2,X} from "lucide-react";
import {KnowledgeCanvas} from "../KnowledgeCanvas";
import {rebaseCanvasDraft} from "../features/canvas-persistence";
import {RoomButton} from "./room/RoomButton";
import {useRoom} from "./room/useRoom";
import {t,useUiLanguage,useUiLanguagePreference} from "../i18n";
import {post,session} from "../api";
import {useSpaceFavorites,setObjectFavorite} from "../features/space-objects";
import type {CanvasAccess,CanvasHost} from "../features/canvas-workspace";
import type {ObjectReference} from "../features/object-relations";
import {WorkbenchFrame,moduleAvailability,OfflineLabel} from "../workbench-ui";
import {CanvasModes} from "./CanvasModes";
import {MoreTools} from "./MoreTools";
import {LocalSpace} from "./cgraph/LocalSpace";
import {LOCAL_FILES} from "./cgraph/space";
import {FileMenu,useGraphFiles} from "./cgraph";
import {useDesktopClose} from "./useDesktopClose";
import {defaultLayout} from "../workbench-ui/layout";
import type {CanvasDetail,CanvasDraft} from "../types";
import {parseObjectReference} from "@co-growth/information-core";
import {localLibrary,failure,safeDraft,type Catalog,type LocalCommand} from "./repository";
import {LibraryPanel} from "./LibraryPanel";
import {ProjectLibrary,projectNames,firstPage,type ProjectPosition} from "./ProjectLibrary";
import {GuideTasks} from "../features/guide-tasks";
import {runtimeRepo,tasks,type Runtime} from "./runtime";
import {Builder} from "./Builder";
import {usePanelDrafts,type Material} from "./panelDrafts";
import {Generate} from "./Generate";
import {Study} from "./Study";
import {Explain,type Snippet} from "./Explain";
import {assemble,type Proposal} from "./draft";
import type {AccountControls} from "./useAccount";
import {SyncProgress} from "./SyncProgress";
import {onlinePanel,onlineModules,names,panelFor} from "./online/features";
import {OnlineSection} from "./online";
import {Connection} from "./online/service";
import {LocalSettings} from "./LocalSettings";
import type {GuideTarget} from "./SettingsGuide";
import {precedingAnswers} from "./canvasQuestionOptions";
import {readCanvasMultiTurnEnabled} from "../canvasFollowUpPreference";
import {AccountSettings} from "./AccountSettings";
import {Header} from "./Header";
import {FocusHeader} from "./FocusHeader";
import {Blocks,BookOpen,Network,Sparkles} from "lucide-react";

import {WorkHome,localSidebarWidth,type Panel} from "./WorkHome";
import {Brand} from "./Brand";
import {clampSidebarWidth,SIDEBAR_COUNTS_WIDTH} from "../SidebarResizeHandle";
import type {Filter} from "./repository";
import {SpaceManager} from "./SpaceManager";
const labels={...names,library:"对象库",settings:"设置",spaces:"空间管理",canvases:"我的画布",tools:"其他功能",study:"交互学习",generate:"联图生成",explain:"AI 解词"};
const unavailableHere=new Set(["canvas.agents","guide.ai","canvas.fast","canvas.growth","canvas.generation","card.auto-title"]);
function Construction(props:Parameters<typeof Builder>[0]){
  const ref=useRef<HTMLDialogElement>(null);
  const [ready,show]=useState(false);
  useEffect(()=>{const el=ref.current!;el.showModal();show(true);return ()=>el.close();},[]);
  return <dialog className="lc-builder" ref={ref} onCancel={e=>e.preventDefault()} onKeyDown={e=>e.stopPropagation()}>
    {ready&&<Builder {...props}/>}
  </dialog>;
}
function Drawer({panel,close,children,inline,title}:{panel:Panel;title?:ReactNode;close:()=>void;children:ReactNode;inline:boolean}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    if(inline)return;
    const dialog=ref.current!;dialog.showModal();
    return ()=>dialog.close();
  },[inline]);
  const heading=inline&&panel==="settings"?null:inline&&panel==="tools"?
    <header className="lc-tools-heading">
      <div><h2>{t("其他功能")}</h2><p>{t("记录、阅读与卡片探索")}</p></div>
    </header>:
    <header><h2>{title??t(labels[panel])}</h2><button className="lc-icon" aria-label={t("关闭")} onClick={close}><X size={18}/></button></header>;
  if(inline)return <section className={"lc-panel lc-page page-enter lc-"+panel}>{heading}{children}</section>;
  return <dialog ref={ref} className={"lc-panel lc-"+panel} onCancel={e=>{e.preventDefault();close();}} onClick={e=>{
    if(e.target===ref.current){const r=ref.current.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right)close();}
  }}>
    {heading}
    {children}
  </dialog>;
}
function Lock({message}:{message:string}){
  return <main className="lc-lock"><section><Brand size={48}/><h1>Co-Growth</h1>
    <h2><LockKeyhole size={18}/> 本地工作台</h2>
    <p>{message||t("请重新打开 Co-Growth 本地版。")}</p></section></main>;
}
function observeNetwork(update:()=>void){
  window.addEventListener("online",update);
  window.addEventListener("offline",update);
  return ()=>{
    window.removeEventListener("online",update);
    window.removeEventListener("offline",update);
  };
}
const browserDisconnected=()=>!navigator.onLine;
export function Workbench({account}:{account:AccountControls}){
  const language=useUiLanguage(),languagePreference=useUiLanguagePreference();
  const files=useGraphFiles();
  const profile=account.device?.personal?"."+account.device.account:"";
  const screenKey="cg.local.screen"+profile;
  const [editor,switchEditor]=useState(()=>!files.landing&&sessionStorage.getItem(screenKey)==="editor");
  const landing=useRef(files.landing);
  const [local,showLocal]=useState(files.landing);
  const [localQuery,searchLocal]=useState("");
  const [collapsed,collapse]=useState(()=>localStorage.getItem("cg.local.collapsed")==="1");
  const [width,resize]=useState(()=>clampSidebarWidth(Number(localStorage.getItem("cg.local.width")??localSidebarWidth)));
  const [filter,filterBy]=useState<Filter>(files.landing?"canvas":"card");
  const [browse,move]=useState<ProjectPosition>(firstPage);
  const [projectRevision,refreshProjects]=useState(0);
  const projectKind=filter==="favorites"?"card":filter;
  const previous=useRef<{kind:typeof projectKind;position:ProjectPosition;space:string}|undefined>(undefined);
  const screen=(value:boolean)=>{
    if(value&&!editor)previous.current=panel==="library"?{kind:projectKind,space,position:{...browse,scroll:window.scrollY}}:undefined;
    sessionStorage.setItem(screenKey,value?"editor":"home");switchEditor(value);toggleTools(false);
  };
  const spaceKey="cg.local.space"+profile;
  const remember=(id:string)=>"cg.local.view."+id+profile;
  const [space,change]=useState(()=>localStorage.getItem(spaceKey)||"personal");
  const [catalog,list]=useState<Catalog>();
  const [runtime,configure]=useState<Runtime>();
  const [savingVisibility,saveVisibility]=useState(false);
  const [build,construct]=useState<string>();
  const [access,connect]=useState<CanvasAccess|null>(null);
  const [snippet,selectText]=useState<Snippet>({term:"",context:""});
  const [detail,setDetail]=useState<CanvasDetail>();
  const [panel,setPanel]=useState<Panel|undefined>(files.landing?"library":undefined);
  const [guideReturn,setGuideReturn]=useState<{step:number;target:GuideTarget}>();
  const [chosen,choose]=useState<string>();
  const [reading,readProject]=useState<string>();
  const [searchFocus,setSearchFocus]=useState<{id:string;node?:string;unplaced?:boolean}>();
  const [requested,locate]=useState<string>();
  const [stamp,mount]=useState(0);
  const [busy,wait]=useState(false);
  const [error,report]=useState("");
  const [locked,lock]=useState(!session.token);
  const [conflict,preserve]=useState<CanvasDraft>();
  const [titleElement,titleRef]=useState<HTMLElement|null>(null);
  const [mobileTools,toggleTools]=useState(false);
  const [guideOpen,showGuide]=useState(0);
  const [intent,launch]=useState<"guide"|"engineering"|"card"|"export">();
  const [name,rename]=useState("");
  const [addingSpace,chooseSpace]=useState(false);
  const action=useRef<CanvasAccess|null>(null);
  const flush=useRef<(()=>Promise<boolean>)|null>(null);
  const register=useCallback((access:CanvasAccess|null)=>{action.current=access;connect(access);},[]);
  const registerSave=useCallback((save:(()=>Promise<boolean>)|null)=>{flush.current=save;},[]);
  const revision=useRef(0);
  const live=useRef<CanvasDetail|undefined>(undefined);
  const serial=useRef(0);
  const pending=useRef<{payload:string;key:string}|null>(null);
  const repo=useMemo(()=>localLibrary(space),[space]);
  const current=catalog?.views.find(v=>v.id===detail?.canvas.id);
  const localDirectories=runtime?.localDirectories&&runtime.enabled.includes("canvas.engineering");
  const directory=useMemo<CanvasHost["directory"]>(()=>{
    if(!current?.id || !localDirectories)return;
    const path="/spaces/"+encodeURIComponent(space)+"/views/"+encodeURIComponent(current.id)+"/directory";
    return (request,signal)=>post(path,request,{signal,cache:"no-store"});
  },[space,current?.id,localDirectories]);
  const drafts=usePanelDrafts(space,current?.id);
  const [resetId,restart]=useState(0);
  const draftKey=JSON.stringify([space,current?.id,resetId]);
  function clearDraft(kind:"generate"|"explain"){
    drafts[kind].write(undefined);
    if(kind==="explain")selectText({term:"",context:""});
    restart(id=>id+1);
  }
  const loaded=useCallback((key:string)=>!!runtime?.enabled.includes(key),[runtime]);
  // Guest libraries have no account sync loop listening to connectivity changes.
  const disconnected=useSyncExternalStore(observeNetwork,browserDisconnected);
  const offline=account.offline||disconnected;
  const accessPolicy=useMemo(()=>moduleAvailability(loaded,runtime?.network??[],offline,!!runtime?.hideOffline),[loaded,runtime,offline]);
  const enabled=useCallback((key:string)=>!unavailableHere.has(key)&&(
    runtime?.catalog.modules[key]?accessPolicy.usable(key):true),[runtime,accessPolicy]);
  const explanation=accessPolicy.state("ai.explain");
  useEffect(()=>{
    files.leave.current=async()=>!busy&&!conflict&&drafts.leave()&&(!flush.current||await flush.current());
    return ()=>{files.leave.current=null;};
  });
  useDesktopClose(async()=>{
    if(busy){report("正在保存或切换内容，请稍后再关闭。");return false;}
    if(!drafts.leave())return false;
    if(conflict)return confirm("当前草稿尚未保存为副本，仍要退出吗？");
    return flush.current?flush.current():true;
  });
  const editing=enabled("canvas.workspace")&&!!current;
  const canRead=enabled("object.operations");
  const guide=useMemo(()=>tasks(space,current?.id??""),[space,current?.id]);
  const favorites=useSpaceFavorites(space,current?.id||"",enabled("favorites")&&!!current&&!locked);
  const spaceName=catalog?.spaces.find(s=>s.id===space)?.title||"个人空间";
  const closeDetail=()=>{choose(undefined);report("");refreshProjects(v=>v+1);};
  const close=()=>{setGuideReturn(undefined);setPanel(undefined);readProject(undefined);setSearchFocus(undefined);choose(undefined);rename("");chooseSpace(false);report("");};
  const accept=(value:CanvasDetail|undefined)=>{
    revision.current=value?.canvas.version??0;
    live.current=value;setDetail(value);
  };
  const room=useRoom({enabled:!!account.localRooms&&!locked&&editing&&editor,space,view:current?.id,version:detail?.canvas.version,repo,
    accept:(incoming,apply)=>{
      if(incoming.canvas.id!==live.current?.canvas.id||incoming.canvas.version<=revision.current)return true;
      if(busy||conflict||!apply(incoming))return false;
      accept(incoming);
      list(data=>data&&({...data,views:data.views.map(v=>v.id===incoming.canvas.id?
        {...v,version:incoming.canvas.version,count:incoming.nodes.length,title:incoming.canvas.title}:v)}));
      return true;
    }});
  const canvasDetail=useMemo(()=>detail&&({...detail,canvas:{...detail.canvas,agent_bound:room.active}}),[detail,room.active]);
  const load=useCallback(async(target:string,view?:string,node?:string,open?:string)=>{
    const token=++serial.current;
    const source=localLibrary(target);
    const [data,config]=await Promise.all([source.catalog(),runtimeRepo().read()]);
    const last=view||localStorage.getItem(remember(target));
    const found=data.views.find(v=>v.id===last)??(!view?data.views[0]:undefined);
    if(view&&!found)throw Error(t("画布已移除，请重新搜索。"));
    const next=found&&config.enabled.includes("canvas.library")?await source.read(found.id):undefined;
    const targetObject=open&&config.enabled.includes("object.operations")?await source.object(open).catch(e=>{
      if((e as {status?:number})?.status===404)return undefined;
      throw e;
    }):undefined;
    if(serial.current!==token)return;
    if(found)localStorage.setItem(remember(target),found.id);
    localStorage.setItem(spaceKey,target);
    change(target);configure(config);list(data);accept(next);locate(node);mount(prev=>prev+1);preserve(undefined);
    pending.current=null;selectText({term:"",context:""});showGuide(0);close();
    const returning=landing.current;
    if(returning){
      landing.current=false;
      screen(false);setPanel("library");filterBy("canvas");showLocal(true);files.done();
    }else showLocal(false);
    if(!returning&&open&&config.enabled.includes("object.operations")){filterBy(targetObject?.kind??"card");choose(targetObject?.id??open);setPanel("library");}
    else if(!returning&&!found&&!account.device?.personal&&config.enabled.includes("canvas.workspace")){filterBy("canvas");setPanel("library");}
    document.title=(returning?t("本地空间"):next?.canvas.title||"本地工作台")+" · Co-Growth";
  },[profile]);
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
    const entry=!target&&account.roomView;
    const chosenSpace=entry?"personal":target?.teamId||space;
    void perform(async()=>{
      try{await load(chosenSpace,entry||undefined,undefined,target?.id);if(entry)screen(true);}
      catch(e){if(chosenSpace!=="personal"&&(e as {status?:number}).status===404)await load("personal");else throw e;}
      if(target)history.replaceState(null,"",location.pathname);
    },false);
  },[locked,load]);
  // A background import may finish while the user edits. Only refresh the
  // browsing lists. Never remount the editor or replace an open draft.
  const displayed=useRef(0);
  useEffect(()=>{
    const rev=account.libraryRevision;
    if(!rev||rev<=displayed.current||!account.device?.personal||!catalog||space!=="personal"||locked||busy||editor||build)return;
    const token=serial.current;
    let stale=false;
    void repo.catalog().then(next=>{
      if(stale||token!==serial.current)return;
      displayed.current=rev;list(next);refreshProjects(n=>n+1);
      if(!live.current&&next.views.length&&enabled("canvas.library")){
        const first=next.views[0];
        void repo.read(first.id).then(value=>{
          if(!stale&&token===serial.current&&!live.current)accept(value);
        }).catch(e=>{if(!stale&&token===serial.current)handle(e);});
      }
      if(!account.syncing)account.loaded();
    }).catch(e=>{if(!stale&&token===serial.current)handle(e);});
    return ()=>{stale=true;};
  },[account.libraryRevision,account.device?.id,!!catalog,space,repo,editor,locked,busy,build]);
  const save=useCallback(async(draft:CanvasDraft)=>{
    const base=live.current;
    if(!base)return;
    const view=base.canvas.id;
    const command={action:"save",view,version:revision.current,draft} as const;
    const payload=JSON.stringify(command);
    if(pending.current?.payload!==payload)pending.current={payload,key:crypto.randomUUID()};
    try{
      const result=await repo.send(command,pending.current.key).catch(async error=>{
        if(!room.active||(error as {status?:number}).status!==409||live.current!==base)throw error;
        const latest=await repo.read(view);
        if(live.current!==base||latest.canvas.version<=base.canvas.version)throw error;
        // A message may arrive between the last notification and this save.
        // Reuse the canvas merger once; a second collision keeps the draft.
        const merged=rebaseCanvasDraft(base,draft,latest);
        const rebased={...command,version:latest.canvas.version,draft:merged};
        pending.current={payload:JSON.stringify(rebased),key:crypto.randomUUID()};
        return repo.send(rebased,pending.current.key);
      });
      const saved=await repo.read(view);
      if(live.current?.canvas.id!==view)return;
      if(result.version!==saved.canvas.version&&!room.active){preserve(draft);throw Error("此画布又有更新，草稿已保留。");}
      pending.current=null;accept(saved);preserve(undefined);
      document.title=saved.canvas.title+" · Co-Growth";
      list(data=>data&&({...data,views:data.views.map(v=>v.id===view?{...v,title:saved.canvas.title,version:saved.canvas.version,count:saved.nodes.length}:v)}));
      if(result.removed)report("共享结构移除了 "+result.removed+" 个位置，独立卡片仍保留在库里。");
      return saved;
    }catch(e){
      if((e as {status?:number}).status===409)preserve(draft);
      throw e;
    }
  },[repo,room.active]);
  const projectPage=!editor&&panel==="library";
  const localPage=projectPage&&projectKind==="canvas"&&local&&enabled("file.cgraph");
  useEffect(()=>{
    document.title=(build?"构建空间":localPage?t("本地空间"):projectPage?projectNames[projectKind]:panel?t(labels[panel]):editor?current?.title||"画布":"首页")+" · Co-Growth";
  },[build,panel,editor,current?.title,projectKind,projectPage,localPage,language,languagePreference]);
  const page=(next?:Panel,kind:Filter="card",key?:string)=>{
    if(busy)return;
    close();move(firstPage);filterBy(kind);searchLocal("");
    if(next==="library"&&(kind==="card"||kind==="graph"))readProject(key);
    else choose(key);
    setPanel(next);
    document.querySelector(".lc-desktop")?.scrollTo(0,0);
    window.scrollTo(0,0);
  };
  function home(){
    void perform(async()=>{
      list(await repo.catalog());close();screen(false);
      const from=previous.current;
      previous.current=undefined;
      if(from&&from.space===space&&canRead){
        filterBy(from.kind);move(from.position);setPanel("library");
      }
    });
  }
  useEffect(()=>{
    const saveOnPause=()=>{
      if(editor&&!busy&&!conflict)void flush.current?.().catch(handle);
    };
    const back=(event:Event)=>{
      if(event.defaultPrevented)return;
      const dialogs=document.querySelectorAll<HTMLDialogElement>("dialog[open]");
      const dialog=dialogs[dialogs.length-1];
      // The mobile builder steps back through details and search first.
      // Listeners on the window target may run in registration order.
      if(dialog?.matches(".lc-builder")&&dialog.querySelector(".run-app[data-mobile]"))return;
      if(dialog){
        event.preventDefault();
        if(dialog.dispatchEvent(new Event("cancel",{cancelable:true})))dialog.close();
      }else if(panel){
        event.preventDefault();close();
      }else if(mobileTools){
        event.preventDefault();toggleTools(false);
      }else if(editor){
        event.preventDefault();home();
      }
    };
    window.addEventListener("cg-native-save",saveOnPause);
    window.addEventListener("cg-native-back",back);
    return ()=>{
      window.removeEventListener("cg-native-save",saveOnPause);
      window.removeEventListener("cg-native-back",back);
    };
  });
  const run=(cmd:LocalCommand)=>void perform(async()=>{
    const result=await repo.send(cmd);
    if(cmd.action==="renameSpace"){list(await repo.catalog());return;}
    await load(result.space||space,result.view||current?.id,result.node,cmd.action==="restore"?result.object:undefined);
    if(cmd.action==="place"||cmd.action==="newCanvas")screen(true);
    else if(!editor&&cmd.action==="newSpace")setPanel("spaces");
    else if(!editor&&["link","archive"].includes(cmd.action)){setPanel("library");refreshProjects(v=>v+1);}
  });
  const createCanvas=()=>run({action:"newCanvas",title:t("画布")+" "+new Date().toLocaleDateString(language)});
  function open(next:Panel,key?:string,guideStep?:number){
    void perform(async()=>{
      if(next==="library"&&!canRead)throw Error("请在构建空间恢复对象操作。");
      if(next==="canvases"||next==="library")list(await repo.catalog());
      if(next==="library"&&!key)filterBy("card");
      if(guideStep!==undefined&&(next==="canvases"||next==="study"||next==="tools"))setGuideReturn({target:next,step:guideStep});
      else if(next!=="settings")setGuideReturn(undefined);
      choose(key);setPanel(next);
    });
  }
  function explain(id:string,term:string){
    void perform(async()=>{
      const node=live.current?.nodes.find(n=>n.id===id);
      const body=node?.content??"";
      const pos=body.indexOf(term);
      const start=Math.max(0,pos-400);
      const saved=drafts.explain.read();
      if(term&&saved&&(id!==saved.selection.source||term.slice(0,500)!==saved.selection.term)){
        if(!confirm(t("用新选词替换这幅画布里的问答草稿？取消可保留原草稿。")))return;
        clearDraft("explain");
      }
      const prior=readCanvasMultiTurnEnabled()?precedingAnswers(live.current,node):undefined;
      selectText({term:term.slice(0,500),context:body.slice(start,start+1300),source:node?.id,prior});
      setPanel("explain");
    });
  }
  function insert(proposal:Proposal,next?:Material){
    void perform(async()=>{
      const value=live.current;
      if(!value||!enabled("canvas.workspace"))throw Error("当前画布不可用，请先恢复画布编辑。");
      const {draft,focus}=assemble(value,proposal);
      const stored=await save(draft);
      if(stored){
        // Clear only the tool that committed, and only on confirmed save.
        if(panel==="generate")drafts.generate.write(next);
        if(panel==="explain")drafts.explain.write(undefined);
        mount(n=>n+1);locate(focus);close();screen(true);
      }
    });
  }
  async function chooseProvider(id:"ai.local"|"ai.hosted"|"ai.personal"){
    if(!runtime||busy)return;
    const operation={op:"connect" as const,slot:"model",id};
    const repo=runtimeRepo();
    const current=await repo.read();
    if(current.revision!==runtime.revision)configure(current);
    if(!current.device.installed[id]||current.report.bound.model?.[0]!==runtime.report.bound.model?.[0]){
      throw Error("解词接线已经改变，请核对最新设置后重试。");
    }
    const change=await repo.preview(current.revision,operation);
    if(change.stopIO||change.impact.gaps.length)throw Error("切换会影响其他功能，请在构建空间查看。");
    if(change.outbound&&!confirm(id==="ai.personal"?t("将解词服务切换为自己的 API？每次发送前都要核对接收方和内容。"):t("将本机的解词方式切换到 Co-Growth 云端？只有逐次确认并点击生成后，才会发送词句和你勾选的上下文或提示。")))return;
    configure(await repo.apply(current.revision,operation,change.token,false,change.outbound));
  }
  function enterBuilder(key:string){
    void perform(async()=>{
      configure(await runtimeRepo().read());construct(key);
    });
  }
  function leaveBuilder(key?:string){
    construct(undefined);
    const app=runtime?.catalog.modules[key??""];
    const targetPanel=key&&panelFor(key);
    if(targetPanel&&key&&loaded(key)){
      screen(false);page(targetPanel);return;
    }
    if(!key&&onlinePanel(panel))return;
    if(!editor&&!key){
      void perform(async()=>{
        if(!detail&&enabled("canvas.library")){
          await load(space);
          if(panel==="settings")setPanel("settings");
        }else list(await repo.catalog());
      },false);
      if(panel==="library"&&!canRead)close();
      return;
    }
    if((key==="file.cgraph"||key==="graph.run")&&enabled(key)){files.open();return;}
    if(key&&app?.scope==="首页"&&enabled(key)){
      void perform(async()=>{
        list(await repo.catalog());close();screen(false);
        const target=key.startsWith("plans.")?".personal-plans":key==="home.start"?".dashboard-quick":".personal-activity-card";
        requestAnimationFrame(()=>document.querySelector(target)?.scrollIntoView({block:"center"}));
      },false);
      return;
    }
    if(!enabled("canvas.workspace")&&panel!=="study"&&panel!=="library"&&panel!=="generate"&&panel!=="explain"){close();return;}
    if(!detail&&enabled("canvas.workspace")){
      void perform(()=>load(space),false);
      return;
    }
    if(!key){
      if(panel==="settings")close();
      return;
    }
    if(!app||!enabled(key)){close();report("当前模块未接入，请在构建空间恢复。");return;}
    if(app.scope==="学习"&&enabled("study.session"))setPanel("study");
    else if(app.scope==="内容扩展"&&enabled("graph.generate")&&editing)setPanel("generate");
    else if(app.scope==="解词"&&enabled("ai.explain")&&editing)setPanel("explain");
    else if(key==="projects.ui"||key==="projects.index"){
      void perform(async()=>{
        list(await repo.catalog());close();screen(false);
        filterBy("canvas");move(firstPage);setPanel("library");
      });
    }
    else if((app.scope==="信息对象"||app.scope==="数据")&&canRead){
      const kind=key==="canvas.library"?"canvas":key==="graph.structure"?"graph":"card";
      if(editor){filterBy(kind);setPanel("library");choose(undefined);}
      else page("library",kind);
    }
    else if(key==="ui.custom"||app.layer==="core"||app.scope==="账号")setPanel("settings");
    else {
      close();screen(true);
      if(key==="guide.tasks"){launch("guide");return;}
      if(key==="canvas.engineering"){launch("engineering");return;}
      if(key==="graph.export"){launch("export");return;}
      requestAnimationFrame(()=>{
        const control=document.querySelector<HTMLButtonElement>(key==="canvas.layout"?'[aria-label="紧凑布局"]':key==="canvas.drawing"?'.canvas-left-dock button[title*="画笔"]':'.lc-header button[aria-label="新建卡片"]');
        control?.focus();
      });
    }
  }
  useEffect(()=>{
    if(!intent||!editor||!access||access.canvasId!==current?.id||busy)return;
    const frame=requestAnimationFrame(()=>{
      if(intent==="guide")showGuide(v=>v+1);
      else if(intent==="export")access.openExport?.();
      else if(intent==="engineering"){toggleTools(true);access.openEngineering?.();}
      else access.create();
      launch(undefined);
    });
    return ()=>cancelAnimationFrame(frame);
  },[editor,access,current?.id,intent,busy]);
  function selectView(view:string,node?:string,feature?:"guide"|"engineering"|"card"){
    if(busy)return;
    if(current?.id===view&&editor){close();if(node)action.current?.locate([node]);return;}
    void perform(async()=>{await load(space,view,node);screen(true);launch(feature);});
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
    directory:enabled("canvas.engineering")?directory:undefined,
    initialReading:!!account.roomView&&account.roomView===current?.id,
    modes:(canvas,beforeOpen)=><CanvasModes canvas={canvas} beforeOpen={beforeOpen} quick={enabled("ai.local")} guide={enabled("guide.tasks")} tasks={()=>showGuide(v=>v+1)}/>,
    enabled,explanation,explain:explanation==="available"?explain:undefined,
    placementAccess:canRead&&enabled("linking")?{
      object:repo.object,preview:repo.preview,
      commit:async(cmd,view,node)=>{
        if(busy||live.current?.canvas.id!==view)throw Error(t("画布或账号已切换。"));
        const origin=serial.current;
        wait(true);
        try {
          await repo.send(cmd);
          if(serial.current===origin)await load(space,view,node);
        } finally { wait(false); }
      }
    }:undefined,
    register,compact:true,favorites:favorites.ids,collect:(kind,nodeId)=>void perform(async()=>{
      const target=live.current?.nodes.find(n=>n.id===nodeId)?.identity?.[kind];
      if(!target)throw Error("请先保存这个对象。");
      const original=await repo.object(target.id);
      await setObjectFavorite(space,original.id,!original.favorite);
    })
  };
  if(locked)return <Lock message={error}/>;
  if(!catalog||!runtime)return <Lock message={error||t("正在打开本地库…")}/>;
  const transfer=account.syncing&&account.device?.personal&&!account.offline&&panel!=="settings"&&<SyncProgress compact progress={account.progress}/>;
  const Chrome=runtime.report.bound.baseUI?.[0]==="ui.focus"?FocusHeader:Header;
  const projectSlot=(id:string)=>!!runtime.report.bound[id]?.length;
  const projectStars=enabled("favorites")&&projectSlot("projectStars");
  const projectEditor=enabled("canvas.workspace")&&projectSlot("projectCanvas");
  const tools=panel&&!onlinePanel(panel)&&(!projectPage||chosen)&&<Drawer key={panel+(chosen||"")} panel={panel}
      title={projectPage?projectNames[projectKind]+"详情":undefined} close={projectPage?closeDetail:close} inline={!editor&&!projectPage}>
      {error&&<p role="alert">{error}</p>}
      {guideReturn&&guideReturn.target===panel&&<button type="button" className="lc-back" onClick={()=>open("settings")}>{t("返回新手指引")}</button>}
      {panel==="tools"&&<MoreTools enabled={enabled} offline={offline} hideOffline={runtime.hideOffline} busy={busy}
        space={space==="personal"&&spaceName==="个人空间"?t("个人空间"):spaceName} build={()=>enterBuilder("all")} openFiles={files.open}
        create={draft=>run({action:"newCanvas",title:draft.title,draft})}
        note={(title,content)=>void perform(async()=>{
          const created=await repo.send({action:"newCard",title,content});
          await load(space,current?.id);screen(false);page("library","card",created.object);
        })}>
        {editing&&explanation!=="hidden"&&<button disabled={explanation==="offline"} onClick={()=>explain(action.current?.selection()[0]??"","")}><Sparkles/><span>{t("AI 解词")} {explanation==="offline"&&<OfflineLabel/>}</span><small>{explanation==="offline"?t("当前解词服务需联网，可在设置中切换为本机模型。"):drafts.explain.read()?t("继续本画布的问答草稿"):t("解释所选词句并预览草稿")}</small></button>}
        {editing&&enabled("graph.generate")&&<button onClick={()=>setPanel("generate")}><Network/>{t("联图生成")}<small>{drafts.generate.read()?t("继续本画布的联图草稿"):t("把文章或对话整理成卡片")}</small></button>}
        {enabled("study.session")&&<button onClick={()=>setPanel("study")}><BookOpen/>{t("交互学习")}<small>{t("回想、对照并记录学习进度")}</small></button>}
      </MoreTools>}
      {panel==="study"&&enabled("study.session")&&<Study key={space} cloud={space==="personal"&&account.workspaceAccess&&!offline&&enabled("device.sync")} space={space} repo={repo} practice={enabled("study.practice")} configure={()=>enterBuilder("study.session")}/>}
      {panel==="generate"&&<div hidden={!enabled("graph.generate")||!editing}>
        <Generate key={draftKey} slot={drafts.generate} reset={()=>clearDraft("generate")} runtime={runtime} busy={busy} commit={insert} configure={()=>enterBuilder("graph.generate")}/></div>}
      {panel==="explain"&&<div hidden={!loaded("ai.explain")||!editing}>
        <Explain key={draftKey} slot={drafts.explain} reset={()=>clearDraft("explain")} canUsePersonal={!!runtime.device.installed["ai.personal"]} canUseCloud={accessPolicy.usable("ai.hosted")} canUseLocal={!!runtime.device.installed["ai.local"]}
          switchProvider={chooseProvider} offline={offline} lost={account.lost} logged={!!account.device} space={space} provider={runtime.report.bound.model?.[0]} selection={snippet} busy={busy} commit={insert} configure={()=>enterBuilder("ai.explain")}/></div>}
      {(panel==="study"&&!enabled("study.session")||panel==="explain"&&(!loaded("ai.explain")||!editing)||panel==="generate"&&(!enabled("graph.generate")||!editing))&&<>
        <p>所需能力已暂停。</p><button onClick={()=>enterBuilder(panel==="study"?"study.session":panel==="explain"?"ai.explain":"graph.generate")}>恢复功能</button></>}
      {panel==="library"&&canRead&&<LibraryPanel back={projectPage?closeDetail:undefined} stars={projectPage?projectStars:enabled("favorites")} linking={enabled("linking")} canPlace={enabled("object.reuse")&&enabled("canvas.workspace")} canLocate={enabled("canvas.workspace")} versions={enabled("object.history")} key={chosen||"list"} initialFilter={filter} onFilter={filterBy} current={current} initial={chosen} busy={busy}
        repo={repo} run={run} space={space} spaceName={spaceName} locate={selectView}/>}
      {panel==="spaces"&&<SpaceManager key={space+JSON.stringify(catalog.spaces.map(s=>s.title))} spaces={catalog.spaces} account={account} counts={space==="personal"?catalog.overview?.counts??catalog.counts:null} current={local&&enabled("file.cgraph")?LOCAL_FILES:space}
        canCreate={enabled("canvas.library")} files={enabled("file.cgraph")} busy={busy} run={run}
        owner={account.device?.name} sync={!!account.device?.personal&&enabled("device.sync")} offline={offline}
        enter={id=>void perform(async()=>{
          if(id!==LOCAL_FILES)await load(id);
          else {close();screen(false);showLocal(true);searchLocal("");}
          move(firstPage);filterBy("canvas");setPanel(canRead||id===LOCAL_FILES?"library":"canvases");
        })}/>}
      {panel==="canvases"&&<>
        {enabled("file.cgraph")&&<button className="lc-row" onClick={()=>void perform(async()=>{
          close();screen(false);showLocal(true);filterBy("canvas");setPanel("library");searchLocal("");
        })}><Files size={16}/>{t("本地空间")}</button>}
        {editor&&<label className="lc-field">当前空间<select value={space} disabled={busy} onChange={e=>{const id=e.target.value;void perform(()=>load(id));}}>
          {catalog.spaces.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label>}
        {enabled("canvas.library")&&<><form className="lc-create" onSubmit={e=>{e.preventDefault();run({action:addingSpace?"newSpace":"newCanvas",title:name});}}>
          <input aria-label={addingSpace?"空间名称":"画布名称"} placeholder={addingSpace?"新空间名称":"新画布名称"} value={name} maxLength={120} onChange={e=>rename(e.target.value)}/>
          <button disabled={busy} className="lc-primary"><Plus size={16}/>新建{addingSpace?"空间":"画布"}</button>
        </form>
        <button className="lc-back" onClick={()=>{chooseSpace(v=>!v);rename("");}}>{addingSpace?"返回新建画布":"新建空间"}</button>
        </>}
        <h4>{spaceName} · {catalog.views.length} 幅画布</h4>
        {enabled("canvas.library")&&catalog.views.map((v,i)=><div className="lc-row" key={v.id}>
          <button className="lc-main" aria-current={current?.id===v.id} onClick={()=>selectView(v.id)}><Layers size={16}/><span>{v.title}
            <small>{v.count} 张卡片 · 位置 {i+1}</small></span></button>
          <button className="lc-icon" title="查看画布联动" aria-label={"查看联动 "+v.title} onClick={()=>open("library",v.object)}><Files size={15}/></button>
          <button className="lc-icon" title="移除位置" aria-label={"移除位置 "+v.title} onClick={()=>{
            if(confirm("移除「"+v.title+"」的这个位置？画布仍保留在对象库。"))run({action:"removeView",view:v.id,version:v.version});
          }}><Trash2 size={15}/></button></div>)}
      </>}
      {panel==="settings"&&<Connection.Provider value={account}><LocalSettings key={account.device?.id||"guest"} account={account} resume={guideReturn?.step} open={(target,step)=>open(target,undefined,step)} data={{...runtime,offline}} apply={configure} configure={enterBuilder}
        spaceName={spaceName}
        busy={busy||savingVisibility} visibility={hide=>{
          const before=runtime.hideOffline;
          configure(r=>r&&({...r,hideOffline:hide}));
          saveVisibility(true);
          void runtimeRepo().visibility(hide).then(saved=>{
            configure(r=>r&&({...r,hideOffline:saved.hideOffline}));
          }).catch(e=>{
            configure(r=>r&&({...r,hideOffline:before}));handle(e);
          }).finally(()=>saveVisibility(false));
        }}>
        {profile=><AccountSettings profile={profile} leave={drafts.leave} available={loaded} sync={accessPolicy.state("device.sync")} configure={enterBuilder} account={account} busy={busy} perform={perform} reload={async id=>{await load(id?"personal":space,id||current?.id);if(!id)setPanel("settings");}}/>}
      </LocalSettings></Connection.Provider>}
    </Drawer>;

  const wide=!collapsed&&width>=SIDEBAR_COUNTS_WIDTH;
  return <WorkbenchFrame collapsed={editor||collapsed} wide={!editor&&wide} width={width} layout={enabled("ui.custom")&&(!editor||runtime.report.bound.typography?.includes("ui.custom"))?undefined:defaultLayout}>
    {!editor?<WorkHome localPage={localPage} localQuery={localQuery} searchLocal={searchLocal} moduleState={accessPolicy.state} transfer={transfer} repo={repo} catalog={catalog} current={current} space={space} panel={panel} filter={filter} wide={wide}
      collapsed={collapsed} width={width} busy={busy} enabled={enabled} offline={offline} explainVisible={explanation!=="hidden"} connection={account}
      resize={value=>{resize(value);localStorage.setItem("cg.local.width",String(value));}}
      collapse={value=>{collapse(value);localStorage.setItem("cg.local.collapsed",value?"1":"0");}}
      createCanvas={createCanvas} selectSpace={id=>void perform(async()=>{
        if(id===LOCAL_FILES){close();screen(false);showLocal(true);filterBy("canvas");move(firstPage);setPanel("library");searchLocal("");return;}
        await load(id);
        if(projectPage){move(firstPage);filterBy(projectKind);setPanel("library");}
      })} selectView={(view,feature)=>selectView(view,undefined,feature)} page={page}
      locate={selectView} searchRead={(kind,id,node,unplaced)=>{
        if(busy)return;
        page("library",kind,id);
        setSearchFocus({id,node,unplaced});
      }}
      connected={slot=>!!runtime.report.bound[slot]?.length} detail={detail} build={()=>enterBuilder("all")}>
      {(!panel||projectPage&&!chosen)&&error&&<p className="form-error" role="alert">{error}</p>}
      {account.changed&&space!=="personal"&&<div className="lc-alert lc-remote" role="status">本机库有更新<button onClick={()=>void perform(async()=>{await load(space,current?.id);account.loaded();})}>载入</button><button aria-label="稍后载入" onClick={account.loaded}><X size={15}/></button></div>}
      {onlinePanel(panel)&&<OnlineSection key={panel} panel={panel} account={account}
        canSync={!!account.device?.personal&&accessPolicy.usable("device.sync")}
        openCopy={({kind,id})=>{
          if(kind==="canvas"?!projectEditor||!enabled("canvas.library"):!canRead||!enabled("projects.ui")){
            report(t("副本已保存。请在设置中开启对应的项目功能后查看。"));return;
          }
          void perform(async()=>{
            if(kind==="canvas"){
              await load("personal",id);screen(true);launch(undefined);
            }else{
              if(space!=="personal")await load("personal");
              screen(false);page("library",kind,id);
            }
          });
        }}
        enabled={loaded(onlineModules[panel])} configure={()=>enterBuilder(onlineModules[panel])}/>}
      {localPage&&<LocalSpace query={localQuery} canRun={enabled("graph.run")}/>}
      {projectPage&&!localPage&&!enabled("projects.ui")&&<section className="lc-project-empty">
        <p>项目列表已暂停，已保存的内容仍在本机。</p>
        <button className="lc-text" onClick={()=>enterBuilder("projects.ui")}>在构建空间查看</button>
      </section>}
      {projectPage&&!localPage&&enabled("projects.ui")&&canRead&&<ProjectLibrary account={account} friends={accessPolicy.usable(onlineModules.friends)} study={enabled("study.session")} cloudStudy={space==="personal"&&account.workspaceAccess&&!offline&&enabled("device.sync")} key={space+"-"+projectKind} kind={projectKind} space={space} repo={repo}
        offline={offline} hideOffline={runtime.hideOffline}
        refreshing={account.syncing} refreshLibrary={account.device?.personal&&accessPolicy.usable("device.sync")?()=>account.sync("library"):undefined}
        recycle={space==="personal"&&accessPolicy.state(onlineModules.recycle)!=="hidden"?()=>page("recycle"):undefined}
        reading={reading} read={key=>{setSearchFocus(undefined);readProject(key);}}
        searchFocus={searchFocus?.id===reading?searchFocus:undefined} syncAvailable={accessPolicy.usable("device.sync")} personal={!!account.device?.personal&&space==="personal"}
        stars={projectStars} canEdit={projectEditor}
        canCreate={projectKind==="canvas"?projectEditor:projectSlot(projectKind==="graph"?"projectGraphs":"projectCards")}
        busy={busy} revision={projectRevision+stamp} position={browse} move={move} inspect={choose}
        open={view=>selectView(view)} createCanvas={createCanvas} created={()=>void perform(async()=>list(await repo.catalog()),false)}/>}
      {tools}
    </WorkHome>:<section className="canvas-fullscreen lc-shell" data-compact={Chrome===FocusHeader} data-mobile-tools={mobileTools}>
      <Chrome files={<>
        {editing&&current&&account.localRooms&&<RoomButton room={room} space={space} view={current.id} title={current.title} access={access}
          go={node=>{const target=room.current;if(!target)return;
            if(target.space===space)selectView(target.view,node);
            else void perform(()=>load(target.space,target.view,node));}}/>}
        {enabled("file.cgraph")&&<FileMenu space={space} attachments={detail?.canvas.file_attachments} version={detail?.canvas.version} access={access} allowExport={enabled("graph.export")}/>}
      </>} home={home} space={spaceName} open={open} editing={editing} canRead={canRead}
        offline={offline} more={true}
        create={()=>action.current?.create()} mobile={mobileTools} toggle={()=>toggleTools(v=>!v)}>
        <div className="lc-canvas-heading">
          <div ref={titleRef} className="canvas-title-slot"/>
          {transfer&&!panel&&!error&&!conflict&&<div className="lc-canvas-transfer">{transfer}</div>}
        </div>
      </Chrome>
      <div className="canvas-fullscreen-stage">
        {editing&&detail&&!detail.nodes.length&&<div className="lc-welcome"><Brand size={34}/><strong>{t("从一张卡片开始")}</strong><span>{t("点下面的按钮写下想法")}</span><button onClick={()=>action.current?.create()}>{t("新建第一张卡片")}</button></div>}
        {editing&&canvasDetail&&<RoomMessages.Provider value={room.items}><KnowledgeCanvas key={stamp} host={host} detail={canvasDetail} titleTarget={titleElement} collectionWorkspaceId={space}
          initialOverview={account.roomView===current?.id} onRegisterRemoteUpdate={room.register}
          onSave={save} requestedNodeId={requested} onRequestedNodeHandled={()=>locate(undefined)} onRegisterExitSave={registerSave}/></RoomMessages.Provider>}
        {editing&&access&&access.canvasId===current?.id&&enabled("guide.tasks")&&<GuideTasks key={space+access.canvasId} canvas={access} store={guide} requestOpen={guideOpen}/>}
        {!enabled("canvas.workspace")&&<div className="lc-welcome"><Blocks size={26}/><strong>画布编辑已暂停</strong>
          <span>可从构建空间恢复，原有内容保留在本机。</span><button onClick={()=>open("settings")}>打开基础设置</button></div>}
        {!detail&&enabled("canvas.workspace")&&<button className="lc-start" onClick={()=>open("canvases")}><PanelLeft size={16}/>新建或打开画布</button>}
        {!panel&&!error&&!conflict&&account.changed&&<div className="lc-alert lc-remote" role="status">本机库有更新<button onClick={()=>void perform(async()=>{await load(space,current?.id);account.loaded();})}>载入</button><button aria-label="稍后载入" onClick={account.loaded}><X size={15}/></button></div>}
        {!panel&&error&&<div className="lc-alert" role="alert">{error}<button aria-label="关闭提示" onClick={()=>report("")}><X size={15}/></button></div>}
        {conflict&&<div className="lc-alert"><span>检测到不同版本，已保留当前草稿</span>
          <button onClick={()=>void perform(async()=>{
            const created=await repo.send({action:"newCanvas",title:conflict.title+" · 副本"});
            await repo.send({action:"save",view:created.view!,version:created.version!,draft:{...safeDraft(conflict),title:conflict.title+" · 副本"}});
            await load(space,created.view);
          },false)}>草稿另存为副本</button>
          <button onClick={()=>{if(confirm("放弃当前草稿并读取最新版本？"))void perform(()=>load(space,current?.id),false);}}>重新载入</button></div>}
      </div>
    </section>}
    {editor&&tools}
    {build&&<Construction data={{...runtime,offline}} signedIn={!!account.device} initial={build==="all"?"":build} apply={configure} back={leaveBuilder}/>}
  </WorkbenchFrame>;
}
