import {createContext,useCallback,useContext,useEffect,useRef,useState} from "react";
import type {QuestionSelection} from "@co-growth/contracts/question-sources";
import type {ChatImage} from "../../chatImages";
import {intlLocale,t} from "../../i18n";
import {post} from "../../api";
import type {AccountControls} from "../useAccount";
import {failure} from "../repository";

// No browser credentials or cloud origin here. All operations go through the
// scoped local session. Only reads can be repeated on reconnect.
export const Connection=createContext<AccountControls|null>(null);
export type FriendSource={kind:"card"|"graph"|"canvas";id:string;title:string};
type Read=
  | {action:"friendSources";kind:FriendSource["kind"];q:string}
  | {action:"friendSnapshot";id:string;message:string}
  | {action:"friends";includeGem?:boolean}
  | {action:"recycle"|"teams"|"profile"|"platformUsage"}
  | {action:"history";cursor?:string}
  | {action:"questionModels"}
  | {action:"answer";id:string;images?:boolean}
  | {action:"trace";id:string}
  | {action:"messages";id:string;before?:string;after?:string}
  | {action:"traces";tab:string;kind:string;q:string;before?:string};
type Write=
  | {action:"requestFriend";code:string}
  | {action:"respond";id:string;decision:"accept"|"decline"|"cancel"|"remove"|"block"|"unblock";version:number}
  | {action:"read";id:string;through:string}
  | {action:"send";id:string;client:string;body:string;source?:Pick<FriendSource,"kind"|"id">;fileCard?:{name:string;bytes:string}}
  | {action:"ask";question:string;allowOutbound:true;use_saved_consent?:boolean;materials?:QuestionSelection;images?:ChatImage[];model_selected?:string}
  | {action:"saveTrace";id:string;version:number}
  | {action:"purge";id:string;confirmed:true}
  | {action:"restore";id:string};

function useRequest(){
  const account=useContext(Connection)!;
  const current=useRef(account);
  current.current=account;
  return useCallback(async<T,>(input:Read|Write,signal:AbortSignal)=>{
    const a=current.current;
    if(a.offline||!a.onlineAccess)throw Error(t("已离线，联网后可以继续。"));
    try{
      const result=await post<T>("/online",input,{signal});
      signal.throwIfAborted();
      return result;
    }catch(error){
      const status=(error as {status?:number}).status;
      if(!signal.aborted&&(!status||[401,403,412,503].includes(status)))a.onlineError(error);
      throw error;
    }
  },[]);
}

// Replace obsolete queries, keep the current page visible during a refresh.
export function useRead<T>(input:Read|null,interval=0){
  const request=useRequest();
  const offline=useContext(Connection)!.offline;
  const key=JSON.stringify(input);
  const [revision,bump]=useState(0);
  const [record,set]=useState<{key:string;data:T}>();
  const [error,report]=useState("");
  const [busy,wait]=useState(false);
  const reload=useCallback(()=>bump(n=>n+1),[]);
  useEffect(()=>{
    if(offline||key==="null"){wait(false);return;}
    const controller=new AbortController();
    let pending=false;
    const load=async(silent:boolean)=>{
      if(pending||silent&&document.hidden)return;
      pending=true;
      if(!silent){wait(true);report("");}
      try{
        const data=await request<T>(JSON.parse(key),controller.signal);
        if(!controller.signal.aborted){set({key,data});report("");}
      }catch(e){if(!controller.signal.aborted)report(failure(e));}
      finally{pending=false;if(!controller.signal.aborted)wait(false);}
    };
    void load(false);
    const refresh=()=>void load(true);
    const timer=interval?window.setInterval(refresh,interval):undefined;
    if(interval){window.addEventListener("focus",refresh);document.addEventListener("visibilitychange",refresh);}
    return ()=>{controller.abort();clearInterval(timer);
      window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);};
  },[key,revision,offline,interval,request]);
  const data=record?.key===key?record.data:undefined;
  return {data,busy,error,reload};
}

export function useAction(){
  const request=useRequest();
  const current=useRef<AbortController|undefined>(undefined);
  const [error,report]=useState("");
  const [busy,wait]=useState(false);
  useEffect(()=>()=>current.current?.abort(),[]);
  async function run(work:(send:<T>(input:Write|Read)=>Promise<T>,signal:AbortSignal)=>Promise<void>){
    if(current.current)return;
    const controller=current.current=new AbortController();
    wait(true);report("");
    try{await work(<T,>(input:Write|Read)=>request<T>(input,controller.signal),controller.signal);}
    catch(e){if(!controller.signal.aborted)report(failure(e));}
    finally{if(!controller.signal.aborted){current.current=undefined;wait(false);}}
  }
  return {busy,error,run,clear:()=>report("")};
}

export const date=(input:string)=>new Date(input).toLocaleString(intlLocale(),{year:"numeric",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
