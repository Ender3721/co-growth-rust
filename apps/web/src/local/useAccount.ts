import {useCallback,useEffect,useRef,useState} from "react";
import {api,post,session} from "../api";
import {t} from "../i18n";
import {failure} from "./repository";
import {restoreDeviceSkin} from "./deviceSkin";

export type Direction="both"|"upload"|"download"|"library";
export type Device={spaceName?:string;manualOffline?:boolean;id:string;account:string;name:string;personal:boolean;online?:boolean;until:number;resumable:boolean};
type Identity={session?:string;device:Device|null;revoked?:boolean;localRooms?:boolean};
type Pair={url:string;code:string;expires:number;interval:number};
export type TransferProgress={stage:"checking"|"upload"|"comparing"|"download"|"favorites"|"finishing";
  completed:number;total:number;downloaded:number;uploaded:number;skipped:number;online:boolean|null};
type Verification={total:number;matched:number;cards:number;graphs:number;canvases:number;stored:number;lockedCards?:number|null;favoriteDifferences:number;pinnedCards?:number|null;pinDifferences?:number|null};
type Report={spaceName?:string;accountName?:string;direction?:Direction;protectedGraphs?:number;pinChanges?:number;activityChanged?:boolean;privacyChanged?:boolean;libraryChanged?:boolean;verification?:Verification|null;
  issues?:{kind:string;title?:string|null;reason:string;direction:"upload"|"download";key:string}[];online:boolean;uploaded:number;downloaded:number;pending:number;favorites:number;skipped:number;
  conflicts:string[];copies:{id:string;title:string}[];lastSync:number};
const direct="cg.local.guest";
type Page="opening"|"welcome"|"authorizing"|"initial"|"work"|"locked";
const time=(n:number)=>new Date(n).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit",second:"2-digit"});
function describe(report:Report){
  const v=report.verification;
  const changed=v&&(v.matched!==v.total||v.favoriteDifferences>0||!!v.pinDifferences);
  const label=report.skipped?t("部分项目需处理"):report.pending?t("有本机修改待上传"):
    report.direction==="upload"?t("已检查上传"):report.direction==="download"?t("已检查下载"):
    changed?t("两端仍有差异"):report.protectedGraphs?t("部分联图不可用"):
    report.conflicts.length?t("已保留冲突副本"):v?t("同步成功"):t("已完成同步检查");
  return [label,time(report.lastSync),v&&t("版本一致 {0}/{1} 项",v.matched,v.total),
    report.direction!=="download"&&t("上传 {0}",report.uploaded),report.direction!=="upload"&&t("下载 {0}",report.downloaded),
    report.pending>0&&t("待上传 {0}",report.pending),report.skipped>0&&t("暂未同步 {0}",report.skipped),
    !!v?.favoriteDifferences&&t("收藏差异 {0}",v.favoriteDifferences),
    !!v?.pinDifferences&&t("置顶差异 {0}",v.pinDifferences),
    !!report.pinChanges&&t("置顶变更 {0}",report.pinChanges)].filter(Boolean).join(" · ");
}
export function useAccount(){
  const [page,show]=useState<Page>("opening");
  const [localRooms,enableRooms]=useState(false);
  const [roomView,startRoom]=useState<string>();
  const [device,setDevice]=useState<Device|null>(null);
  const [pair,setPair]=useState<Pair>();
  const [busy,wait]=useState(false);
  const [notice,tell]=useState("");
  const [report,record]=useState<Report>();
  const [changed,mark]=useState(false);
  const [offline,setOffline]=useState(false);
  const disconnected=useRef(!navigator.onLine);
  const manual=useRef(false);
  // A slow cloud request must never hold the local mode selector. Ignore
  // late reports from a cancelled transfer after switching online again.
  const modeRevision=useRef(0),reconnectQueued=useRef(false);
  const [changingMode,changeMode]=useState(false);
  function lost(){
    if(manual.current)return;
    setOffline(true);
    tell(t("暂时连不上云端。内容保存在本机，联网后会重试。"));
  }
  const [syncing,setSyncing]=useState(false);
  const [progress,observe]=useState<TransferProgress>();
  const [libraryRevision,refreshLibrary]=useState(0);
  const [onlineAccess,allowOnline]=useState(false);
  const [workspaceAccess,allowWorkspace]=useState(false);
  const early=useRef(false);
  // An owner may change the online grant while a long first download is in progress.
  const grantVersion=useRef(0),syncGrant=useRef(0);
  const probe=useRef<AbortController|undefined>(undefined);
  const [checkingOnline,checking]=useState(false);
  const [accessChecked,markAccessChecked]=useState(false);
  useEffect(()=>()=>probe.current?.abort(),[]);
  // Poll the loopback process only during this account's personal sync.
  // A new identity, completion or cancellation invalidates pending reads.
  useEffect(()=>{
    if(!device?.personal||!syncing)return;
    const controller=new AbortController();
    let last=0,timer=0;
    const poll=async()=>{
      try{
        const value=await api<TransferProgress|null>("/session/sync/progress",{signal:controller.signal,cache:"no-store"});
        if(controller.signal.aborted||manual.current||!value)return;
        observe(value);
        if(value.online!=null){
          if(syncGrant.current===grantVersion.current)allowOnline(value.online);
          if(!disconnected.current)setOffline(false);
        }
        if(value.downloaded>last){last=value.downloaded;refreshLibrary(n=>n+1);}
      }catch{/* The authoritative transfer reports any failure. */}
      finally{if(!controller.signal.aborted)timer=window.setTimeout(poll,650);}
    };
    void poll();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[device?.id,device?.personal,syncing]);
  const paused=useRef(false);
  const flight=useRef(false),repeat=useRef(false),polling=useRef(false);
  const guest=()=>{sessionStorage.setItem(direct,"1");tell("");show("work");};
  function apply(value:Identity){
    startRoom(undefined);
    if(value.session)session.token=value.session;
    early.current=false;probe.current?.abort();grantVersion.current++;
    markAccessChecked(false);checking(false);allowWorkspace(false);
    observe(undefined);refreshLibrary(0);allowOnline(!!value.device?.online);
    setDevice(value.device);
    reconnectQueued.current=false;
    manual.current=!!value.device?.manualOffline;
    setOffline(manual.current||Boolean(value.device)&&!navigator.onLine);
    disconnected.current=!navigator.onLine;
    repeat.current=false;paused.current=false;
    setPair(undefined);
    record(undefined);
    mark(false);
    sessionStorage.removeItem(direct);
    tell("");
  }
  function locked(){
    show("locked");
    tell("此页面的本机访问已结束。请从本地版重新打开。");
  }
  async function refresh(initial=false,requested=false,direction:Direction="both"){
    if(manual.current&&device&&Date.now()<device.until)return false;
    if(!requested&&disconnected.current&&(!device||Date.now()<device.until)){
      lost();if(initial)show("work");return false;
    }
    if(flight.current){repeat.current=true;return false;}
    const revision=modeRevision.current;
    flight.current=true;paused.current=false;
    repeat.current=false;
    syncGrant.current=grantVersion.current;
    observe(undefined);setSyncing(true);tell("");
    try{
      const value=await post<Report|Identity>("/session/sync"+(direction==="both"?"":"?direction="+direction));
      if("device" in value){
        apply(value);show("welcome");
        tell(t("设备授权已到期或被撤销。账号内容仍保存在这台设备上，重新登录可继续。"));
        return false;
      }
      if(manual.current||revision!==modeRevision.current)return false;
      if(requested)disconnected.current=false;
      if(disconnected.current){lost();return false;}
      setOffline(false);
      if(direction!=="library")record(value);
      if(value.spaceName||value.accountName)setDevice(d=>{
        if(!d)return d;
        const name=value.accountName||d.name,spaceName=value.spaceName||d.spaceName;
        return name===d.name&&spaceName===d.spaceName?d:{...d,name,spaceName};
      });
      if(syncGrant.current===grantVersion.current)allowOnline(!!value.online);
      if((!initial||early.current)&&(value.downloaded||value.conflicts.length||value.favorites||value.uploaded||value.activityChanged||value.privacyChanged||value.libraryChanged||value.pinChanges||requested)){
        if(value.downloaded||value.conflicts.length)mark(true);
        refreshLibrary(n=>n+1);
      }
      return true;
    }catch(error){
      if(device?.personal&&(!initial||early.current))refreshLibrary(n=>n+1);
      if(revision!==modeRevision.current)return false;
      const status=(error as {status?:number}).status;
      if(status===423){
        manual.current=true;setOffline(true);tell("");
        setDevice(d=>d?{...d,manualOffline:true}:d);return false;
      }
      if(manual.current)return false;
      if(status===409)paused.current=true;
      if(status===403){locked();return false;}
      if(status===503||status===502||status===504||!status)lost();
      else {if(status===409||status===429)setOffline(false);tell(failure(error));}
      return false;
    }finally{
      flight.current=false;
      setSyncing(false);observe(undefined);
      if(initial)show(page=>page==="initial"?"work":page);
      if(reconnectQueued.current){
        reconnectQueued.current=false;
        if(!manual.current)void refresh(false,true);
      }
    }
  }
  async function enter(value:Identity){
    apply(value);
    if(!value.device){show("welcome");return;}
    if(value.device.manualOffline){show("work");return;}
    show("initial");
    await refresh(true);
  }
  useEffect(()=>{
    let current=true;
    if(!session.token){locked();return;}
    void api<Identity>("/session").then(async value=>{
      if(!current)return;
      // The session check can rotate the local token when a grant has expired.
      if(value.session)session.token=value.session;
      await restoreDeviceSkin();
      if(!current)return;
      enableRooms(!!value.localRooms);
      if(value.localRooms&&!value.device&&!value.session){
        const state=await api<{current?:{dedicated:boolean;view:string}}>("/room").catch(()=>undefined);
        if(!current)return;
        if(state?.current?.dedicated){startRoom(state.current.view);guest();return;}
      }
      if(!value.device&&!value.session&&sessionStorage.getItem(direct))guest();
      else void enter(value);
    },()=>{if(current)locked();});
    return ()=>{current=false;};
  },[]);
  async function login(){
    if(busy)return;
    wait(true);tell("");
    try{
      const next=await post<Pair>("/session/login");
      setPair(next);show("authorizing");
    }catch(e){
      tell((e as {status?:number}).status===503?t("暂时无法登录，请检查网络。你可以先使用本机库。"):t(failure(e)));
    }finally{wait(false);}
  }
  async function cancel(){
    if(busy||polling.current)return;
    wait(true);
    try{await post("/session/cancel");setPair(undefined);tell("");show(sessionStorage.getItem(direct)?"work":"welcome");}
    catch(e){tell(failure(e));}finally{wait(false);}
  }
  useEffect(()=>{
    if(page!=="authorizing"||!pair)return;
    let active=true;
    let timer=0,due=0;
    const later=(seconds:number)=>{
      const delay=Math.max(1,seconds)*1000;
      due=Date.now()+delay;
      clearTimeout(timer);
      timer=window.setTimeout(check,delay);
    };
    const resume=()=>{
      if(!active||polling.current||Date.now()<due)return;
      clearTimeout(timer);
      void check();
    };
    async function check(){
      if(!active||!pair)return;
      if(Date.now()>=pair.expires){
        setPair(undefined);show("welcome");tell(t("确认已过期，请重新登录。"));return;
      }
      if(polling.current){later(1);return;}
      polling.current=true;wait(true);
      try{
        const next=await post<Identity|{pending:true;interval:number}>("/session/poll");
        if(!active)return;
        if("pending" in next){tell("");later(next.interval);}
        else void enter(next);
      }catch(e){
        if(!active)return;
        if((e as {status?:number}).status===503){
          tell(t("正在等待联网，确认码在有效期内可以继续使用。"));later(5);
        }else{setPair(undefined);show("welcome");tell(failure(e));}
      }finally{polling.current=false;wait(false);}
    }
    later(pair.interval);
    window.addEventListener("cg-native-resume",resume);
    return ()=>{active=false;clearTimeout(timer);window.removeEventListener("cg-native-resume",resume);};
  },[page,pair]);
  useEffect(()=>{
    if(!device||page!=="work")return;
    let timer=0;
    const queue=()=>{
      if(manual.current||disconnected.current||offline)return;
      clearTimeout(timer);
      timer=window.setTimeout(()=>{if(flight.current)repeat.current=true;else void refresh();},4000);
    };
    const wake=()=>{if(!busy&&(!manual.current||Date.now()>=device.until))void refresh();};
    const down=()=>{disconnected.current=true;clearTimeout(timer);lost();};
    const up=()=>{disconnected.current=false;if(!manual.current)wake();};
    const stale=()=>!document.hidden&&!paused.current&&Date.now()-(report?.lastSync||0)>120000;
    const visible=()=>{if(stale()&&!flight.current)wake();};
    // Online events only trigger a probe. A successful authenticated response clears the offline state.
    if(device.personal)window.addEventListener("cg-local-write",queue);
    window.addEventListener("online",up);
    window.addEventListener("offline",down);
    document.addEventListener("visibilitychange",visible);
    const retry=window.setInterval(()=>{
      if(!flight.current&&(Date.now()>=device.until||!disconnected.current&&(repeat.current||notice&&!paused.current||stale())))wake();
    },30000);
    if(!syncing&&repeat.current)queue();
    return ()=>{
      window.removeEventListener("cg-local-write",queue);
      window.removeEventListener("online",up);
      window.removeEventListener("offline",down);
      document.removeEventListener("visibilitychange",visible);
      clearInterval(retry);clearTimeout(timer);
    };
  },[device,page,notice,report,syncing,offline,busy]);
  useEffect(()=>{
    if(!device?.personal || !onlineAccess) {allowWorkspace(false);return;}
    if(page!=="work"||offline)return;
    const probeAccess=()=>{if(!document.hidden)void checkOnline();};
    if(!accessChecked)probeAccess();
    window.addEventListener("focus",probeAccess);
    return ()=>window.removeEventListener("focus",probeAccess);
  },[device?.id,device?.personal,onlineAccess,page,offline,accessChecked,busy]);
  async function checkOnline(fresh=false){
    if(!device||manual.current||disconnected.current||(!fresh&&(checkingOnline||busy)))return;
    probe.current?.abort();
    const controller=new AbortController();
    probe.current=controller;
    checking(true);
    try{
      const value=await api<{online:boolean;workspace?:boolean}>("/session/online",{signal:controller.signal});
      if(controller.signal.aborted)return;
      grantVersion.current++;
      allowOnline(value.online);allowWorkspace(!!value.workspace);markAccessChecked(true);setOffline(false);
      if(offline)tell("");
    }catch(error){
      if(controller.signal.aborted)return;
      onlineError(error);
    }finally{if(!controller.signal.aborted)checking(false);}
  }
  function onlineError(error:unknown){
    if(manual.current)return;
    const status=(error as {status?:number}).status;
    if(status===412){grantVersion.current++;allowOnline(false);}
    else if(status===401)void refresh(false,true);
    else if(status===403)locked();
    else if(status===503||!status)lost();
    else tell(failure(error));
  }
  async function setManualOffline(offline:boolean){
    if(!device||busy||changingMode)return;
    if(offline===manual.current){
      if(!offline)await refresh(false,true);
      return;
    }
    changeMode(true);
    probe.current?.abort();checking(false);
    try{
      const result=await post<Identity>("/session/network",{offline});
      if(result.device?.id!==device.id||!!result.device.manualOffline!==offline)throw Error("账号状态已变化，请重新打开本地版。");
      modeRevision.current++;
      manual.current=offline;
      reconnectQueued.current=!offline&&flight.current;
      setDevice(result.device);tell("");observe(undefined);repeat.current=false;
      disconnected.current=!navigator.onLine;
      setOffline(true);
      // Only the local switch is serialized. The network transfer remains
      // interruptible from settings or from the workbench's device menu.
      if(!offline&&!reconnectQueued.current)void refresh(false,true);
    }catch(e){
      const status=(e as {status?:number}).status;
      if(status===403)locked();
      else if(status===401)await refresh(false,true);
      else tell(failure(e));
    }finally{changeMode(false);}
  }
  async function endSession(){
    // Password changes and account deletion have already ended the login.
    // Finish in the same profile even when a background sync was in flight.
    const previous=session.token;
    modeRevision.current++;
    try{
      const value=await post<Identity>("/session/logout");
      if(session.token!==previous)return;
      apply(value);show("welcome");tell(t("账号登录已结束。本机文件仍保留。"));
    }catch{if(session.token===previous)locked();}
  }
  async function logout(){
    if(busy||flight.current)return;
    wait(true);
    try{
      const value=await post<Identity>("/session/logout");
      apply(value);
      show("welcome");
      tell(t(value.revoked?"已退出。账号数据保留在本机，免登录使用独立的本机库。":"本机已退出。联网后请在「已授权设备」撤销这台设备。"));
    }finally{wait(false);}
  }
  const manualOffline=!!device?.manualOffline;
  const summary=notice||(manualOffline?"已设为离线，改动保存在本机。切回在线后继续同步。":
    syncing?(device?.personal?"正在同步个人空间…":"正在核对登录…"):report&&device?.personal?describe(report):"");
  const updateName=useCallback((id:string,name:string)=>setDevice(d=>d?.account===id&&name&&name!==d.name?{...d,name}:d),[]);
  return {page,device,updateName,pair,notice,summary,progress,libraryRevision,onlineAccess,workspaceAccess:onlineAccess&&workspaceAccess,checkingOnline,checkOnline,onlineError,accessChecked,busy,syncing,report,changed,offline:!!device&&offline,lost,loaded:()=>mark(false),localRooms,roomView,
    guest,login,cancel,logout,endSession,manualOffline,changingMode,setManualOffline,
    sync:(direction:Direction="both")=>refresh(false,true,direction),skip:()=>{early.current=true;show("work");}};
}
export type AccountControls=ReturnType<typeof useAccount>;
