import {Component,lazy,Suspense,useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import {ChevronLeft,X} from "lucide-react";
import {t,useUiLanguage} from "../../i18n";
import type {AccountControls} from "../useAccount";
import {Management,titles,useManager,useRemote,type Page,type Location} from "./service";
import {accountModuleSchema} from "@co-growth/contracts/settings";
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

// Grant the selected role before the browser can import any panel code.
function RoleLoader({route}:{route:Location}){
  const response=useRemote<unknown>(route.page==="developer"?"developerModule":"managementModule");
  const reload=response.reload;
  useEffect(()=>{
    const check=()=>{if(!document.hidden)reload();};
    document.addEventListener("visibilitychange",check);
    return()=>document.removeEventListener("visibilitychange",check);
  },[reload]);
  if(response.error||response.busy)return <Status error={response.error} busy={response.busy} reload={reload}/>;
  const result=accountModuleSchema.safeParse(response.data);
  if(!result.success||result.data.role!==route.page)return <p role="alert">{t("当前账号无权执行这项操作。")}</p>;
  return <Roles module={result.data} reload={reload}/>;
}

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
    case "developer":case "management":return <RoleLoader route={route}/>;
  }
}
class Boundary extends Component<{children:ReactNode},{failed:boolean}>{
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){return this.state.failed?<p role="alert">{t("暂时无法显示这项内容，请关闭后重试。")}</p>:this.props.children;}
}
function Panel({route,back}:{route:Location;back?:()=>void}){
  const {close,account}=useManager();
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
  useEffect(()=>{body.current?.scrollTo(0,0);},[route]);
  const id=route.page+"-"+(route.id??route.item?.accountCard??"");
  const offline=!publicPage&&account.offline;
  const needsPersonal=["background","privacy","read","share","universe","reverse","delivery"].includes(route.page)||route.mode==="claim";
  const needsGrant=route.page!=="access"&&!publicPage&&(!account.onlineAccess||needsPersonal&&!account.workspaceAccess);
  return <dialog ref={modal} className="mg-dialog" aria-labelledby="mg-title" data-page={route.page}
    data-small={["key","password","deletion","access","identity","privacy","read"].includes(route.page)}
    onCancel={e=>{e.preventDefault();close();}}>
    <header>
      {back&&<button type="button" aria-label={t("返回")} onClick={back}><ChevronLeft size={18}/></button>}
      <h2 id="mg-title">{t(titles[route.page])}</h2>
      <button type="button" aria-label={t("关闭")} onClick={close}><X size={18}/></button>
    </header>
    <div className="mg-body" ref={body}>
      {offline&&<p role="status" className="mg-note">{t("已离线，联网后可以继续。")}</p>}
      {(publicPage||account.device)&&
        <Boundary key={id}><Suspense fallback={<Status busy reload={()=>{}}/>}>{!offline&&needsGrant?<><p className="mg-note">
          {t(needsPersonal?"这项操作需要个人空间权限。保存授权后会继续。":"这项操作需要联网权限。保存授权后会继续。")}</p>
          <Account route={{page:"access"}}/></>:<PageContent route={route}/>}</Suspense></Boundary>}
    </div>
  </dialog>;
}

export function ManagementProvider({account,children}:{account:AccountControls;children:ReactNode}){
  useUiLanguage();
  const [stack,setStack]=useState<Location[]>([]);
  const [revision,bump]=useState(0);
  const changed=useRef(false);
  const dirty=useCallback((value:boolean)=>{changed.current=value;},[]);
  const proceed=()=>!changed.current||confirm(t("还有未保存的修改。放弃修改并离开吗？"));
  const close=()=>{if(proceed())setStack([]);};
  const open=(v:Page|Location)=>{
    if(!proceed())return;
    const next=typeof v==="string"?{page:v}:v;
    setStack(prev=>[...prev,next]);
  };
  const identity=account.device?.id;
  useEffect(()=>{setStack([]);changed.current=false;},[identity]);
  const refresh=useCallback(()=>bump(n=>n+1),[]);
  const route=stack[stack.length-1];
  return <Management.Provider value={{account,open,close,unlocked:Boolean(account.device&&!account.offline&&account.onlineAccess),dirty,refresh,revision}}>
    {children}
    {route&&<Panel route={route} back={stack.length>1?()=>{if(proceed())setStack(s=>s.slice(0,-1));}:undefined}/>}
  </Management.Provider>;
}
