import {Component,lazy,Suspense,useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import {ChevronLeft,KeyRound,Lock,ShieldCheck,X} from "lucide-react";
import {api,post} from "../../api";
import {t,useUiLanguage} from "../../i18n";
import type {AccountControls} from "../useAccount";
import {failure} from "../repository";
import {Management,titles,useManager,type Page,type Location} from "./service";
import {Status} from "./controls";
import "./manage.css";

const Account=lazy(()=>import("./Account"));
const Profile=lazy(()=>import("./Profile"));
const Feedback=lazy(()=>import("./Feedback"));
const Information=lazy(()=>import("./Information"));
const Preferences=lazy(()=>import("./Preferences"));
const Sources=lazy(()=>import("./Sources"));
const Connections=lazy(()=>import("./Connections"));
const Delivery=lazy(()=>import("./Delivery"));
const Teams=lazy(()=>import("./Teams"));
const Cards=lazy(()=>import("./Cards"));
const Tools=lazy(()=>import("./Tools"));
const Roles=lazy(()=>import("./Roles"));

function PageContent({route}:{route:Location}){
  switch(route.page){
    case "identity":case "access":case "devices":case "password":case "deletion":case "key":return <Account route={route}/>;
    case "gem":case "background":return <Profile route={route}/>;
    case "delivery":return <Delivery route={route}/>;
    case "feedback":return <Feedback/>;
    case "contact":case "usage":return <Information route={route}/>;
    case "preferences":case "schedule":return <Preferences route={route}/>;
    case "sources":return <Sources/>;
    case "providers":case "agents":case "keys":return <Connections route={route}/>;
    case "personal":case "teams":case "team":return <Teams route={route}/>;
    case "privacy":case "read":case "share":return <Cards route={route}/>;
    case "reviews":case "reverse":case "universe":return <Tools route={route}/>;
    case "developer":case "management":return <Roles route={route}/>;
  }
}
class Boundary extends Component<{children:ReactNode},{failed:boolean}>{
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){return this.state.failed?<p role="alert">{t("暂时无法显示这项内容，请关闭后重试。")}</p>:this.props.children;}
}
function Gate({ready}:{ready:(seconds:number)=>void}){
  const {account}=useManager();
  const [busy,wait]=useState(true),[error,report]=useState("");
  const guard=useRef<AbortController|null>(null);
  useEffect(()=>{
    const task=guard.current=new AbortController();
    void api<{seconds:number}>("/online/owner",{signal:task.signal,cache:"no-store"})
      .then(state=>{if(!task.signal.aborted&&state.seconds>0)ready(state.seconds);})
      .catch(e=>{if(!task.signal.aborted)report(failure(e));})
      .finally(()=>{if(!task.signal.aborted){wait(false);guard.current=null;}});
    return()=>guard.current?.abort();
  },[ready]);
  return <form className="mg-card mg-verify" onSubmit={async e=>{
    e.preventDefault();
    if(guard.current||account.offline)return;
    const field=e.currentTarget.elements.namedItem("password")as HTMLInputElement;
    if(!field.value)return;
    const controller=guard.current=new AbortController();
    wait(true);report("");
    try{
      const pending=post<{seconds:number}>("/online/owner",{password:field.value},{signal:controller.signal});
      field.value="";
      const state=await pending;
      if(!controller.signal.aborted&&state.seconds>0)ready(state.seconds);
    }catch(e){
      if(!controller.signal.aborted){
        if((e as {status?:number}).status===401)account.onlineError(e);
        report(failure(e));
      }
    }finally{if(!controller.signal.aborted){wait(false);guard.current=null;}}
  }}>
    <h3><ShieldCheck size={20}/>{t("确认当前账号")}</h3>
    <p>{account.device?.name} · {t("设备尾号 {0}",account.device?.id.slice(-6).toUpperCase())}</p>
    <label>{t("账号密码")}<input type="password" name="password" spellCheck={false} maxLength={128} autoComplete="current-password" required disabled={busy}/></label>
    <small>{t("仅本次运行有效，最多 30 分钟。可随时锁定。卡片查看密钥仍需单独输入。")}</small>
    <Status error={error}/>
    <div className="mg-row"><button type="submit" className="mg-primary" disabled={busy}><KeyRound size={15}/>{t(busy?"核对中…":"确认并继续")}</button></div>
  </form>;
}

function Panel({route,back,ready}:{route:Location;back?:()=>void;ready:(n:number)=>void}){
  const {close,account,unlocked,lock}=useManager();
  const modal=useRef<HTMLDialogElement>(null);
  const body=useRef<HTMLDivElement>(null);
  const publicPage=route.page==="contact";
  useEffect(()=>{
    const dialog=modal.current!,focus=document.activeElement;
    dialog.showModal();
    const prevent=(e:KeyboardEvent)=>{
      if(e.key==="Escape"&&dialog.open&&!dialog.querySelector("dialog[open]"))e.stopPropagation();
    };
    dialog.addEventListener("keydown",prevent);
    return()=>{dialog.removeEventListener("keydown",prevent);dialog.close();if(focus instanceof HTMLElement&&focus.isConnected)focus.focus({preventScroll:true});};
  },[]);
  useEffect(()=>{body.current?.scrollTo(0,0);},[route,unlocked]);
  const id=route.page+"-"+(route.id??route.item?.accountCard??"");
  const blocked=!publicPage&&(!account.device||account.offline);
  const needsPersonal=["background","privacy","read","share","universe","reverse","delivery"].includes(route.page)||route.mode==="claim";
  const needsGrant=route.page!=="access"&&!publicPage&&(!account.onlineAccess||needsPersonal&&!account.workspaceAccess);
  return <dialog ref={modal} className="mg-dialog" aria-labelledby="mg-title" data-page={route.page}
    data-small={!unlocked&&!publicPage||["key","password","deletion","access","identity","privacy","read"].includes(route.page)}
    onCancel={e=>{e.preventDefault();close();}}>
    <header>
      {back&&<button type="button" aria-label={t("返回")} onClick={back}><ChevronLeft size={18}/></button>}
      <h2 id="mg-title">{t(titles[route.page])}</h2>
      {unlocked&&!publicPage&&<button type="button" onClick={lock} title={t("立即锁定账号管理")} aria-label={t("立即锁定账号管理")}><Lock size={15}/><span>{t("锁定")}</span></button>}
      <button type="button" aria-label={t("关闭")} onClick={close}><X size={18}/></button>
    </header>
    <div className="mg-body" ref={body}>
      {blocked?<p>{t("已离线，联网后可以继续。")}</p>:publicPage||unlocked?
        <Boundary key={id}><Suspense fallback={<Status busy reload={()=>{}}/>}>{needsGrant?<><p className="mg-note">
          {t(needsPersonal?"这项操作需要个人空间权限。保存授权后会继续。":"这项操作需要联网权限。保存授权后会继续。")}</p>
          <Account route={{page:"access"}}/></>:<PageContent route={route}/>}</Suspense></Boundary>
        :<Gate ready={ready}/>}
    </div>
  </dialog>;
}

export function ManagementProvider({account,children}:{account:AccountControls;children:ReactNode}){
  useUiLanguage();
  const [stack,setStack]=useState<Location[]>([]),[until,setUntil]=useState(0);
  const [revision,bump]=useState(0);
  const changed=useRef(false);
  const resume=useRef<AbortController|null>(null);
  const dirty=useCallback((value:boolean)=>{changed.current=value;},[]);
  const proceed=()=>!changed.current||confirm(t("还有未保存的修改。放弃修改并离开吗？"));
  const close=()=>{if(proceed())setStack([]);};
  const open=(v:Page|Location)=>{
    if(!proceed())return;
    const next=typeof v==="string"?{page:v}:v;
    setStack(prev=>[...prev,next]);
  };
  const ready=useCallback((seconds:number)=>setUntil(Date.now()+seconds*1000),[]);
  const expired=useCallback(()=>{resume.current?.abort();setUntil(0);},[]);
  const lock=()=>{
    if(!proceed())return;
    expired();setStack([]);
    void api("/online/owner",{method:"DELETE"}).catch(()=>{});
  };
  useEffect(()=>{
    if(!until)return;
    const timeout=setTimeout(expired,Math.max(0,until-Date.now()));
    return()=>clearTimeout(timeout);
  },[until,expired]);
  useEffect(()=>{
    expired();
    if(account.offline||!account.device)return;
    // Resume a short grant from native sign-in. This is a local status read.
    const task=resume.current=new AbortController();
    void api<{seconds:number}>("/online/owner",{signal:task.signal,cache:"no-store"})
      .then(state=>{if(!task.signal.aborted&&state.seconds>0)ready(state.seconds);})
      .catch(()=>{});
    return()=>{task.abort();resume.current=null;};
  },[account.offline,account.device?.id,expired,ready]);
  const refresh=useCallback(()=>bump(n=>n+1),[]);
  const route=stack[stack.length-1];
  return <Management.Provider value={{account,open,close,lock,unlocked:Boolean(account.device&&!account.offline&&until>Date.now()),expired,dirty,refresh,revision}}>
    {children}
    {route&&<Panel route={route} ready={ready} back={stack.length>1?()=>{if(proceed())setStack(s=>s.slice(0,-1));}:undefined}/>}
  </Management.Provider>;
}
