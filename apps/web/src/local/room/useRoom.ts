import {useCallback,useEffect,useRef,useState} from "react";
import {api,post} from "../../api";
import type {CanvasDetail} from "../../types";
import {failure,type Repository} from "../repository";

export type Grant={binding_id:string;workspace:string;view:string;space:string;write:boolean;dedicated:boolean};
type Request={key:string;workspace:string;binding_id:string;expires:number};
type Status={current:Grant|null;revision:number;pending:Request[]};
export type Message={seq:number;node:string;sender:string;to?:string;kind:string;reply_to?:string;sent:number;text:string;truncated:boolean};
type Apply=(detail:CanvasDetail,acknowledged?:boolean)=>boolean;
type Input={enabled:boolean;space:string;view?:string;version?:number;repo:Repository;accept:(detail:CanvasDetail,apply:Apply)=>boolean};
export type MessagePage={messages:Message[];version:number;earlier:boolean};
type Feed=MessagePage&{binding:string;revision:number};

export function useRoom({enabled,space,view,version,repo,accept}:Input){
  const [status,change]=useState<Status>();
  const [error,report]=useState("");
  const [feed,show]=useState<Feed>();
  const delivered=useRef<Feed|undefined>(undefined);
  const [retry,restart]=useState(0);
  const current=enabled?status?.current:null;
  const active=!!current&&current.view===view&&current.space===space;
  const apply=useRef<Apply|null>(null);
  const acceptRef=useRef(accept);acceptRef.current=accept;
  const register=useCallback((handler:Apply|null)=>{apply.current=handler;},[]);
  const update=useCallback((next:Status)=>{
    change(old=>old&&old.revision>next.revision?old:next);
    report("");
  },[]);
  const refresh=useCallback(async()=>{
    try{update(await api<Status>("/room?requests=true"));}catch(e){report(failure(e));}
  },[update]);
  const control=async(body:Record<string,unknown>)=>{
    const next=await post<Status>("/room",body);
    update(next);
  };
  // One local wait per connected desktop. No library polling in idle mode.
  useEffect(()=>{
    if(!enabled){change(undefined);report("");return;}
    const controller=new AbortController();
    const {signal}=controller;
    let timer=0;
    const watch=async()=>{
      let revision:number|undefined;
      do {
        try{
          const next:Status=await api<Status>(revision===undefined?"/room":"/room?wait=24&since="+revision,{signal});
          if(signal.aborted)return;
          update(next);
          revision=next.revision;
          if(!next.current)return;
        }catch(e){
          if(signal.aborted)return;
          report(failure(e));
          timer=window.setTimeout(()=>restart(n=>n+1),4000);
          return;
        }
      }while(!signal.aborted);
    };
    void watch();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[enabled,current?.binding_id,update,retry]);

  useEffect(()=>{
    if(!enabled||!active||!view||!current||!status){
      delivered.current=undefined;show(undefined);return;
    }
    // A local save can change or remove an existing message. Refresh the
    // stream in that case, but don't download an already merged canvas again.
    const receipt=delivered.current;
    if(receipt?.binding===current.binding_id&&receipt.revision===status.revision&&receipt.version===version)return;
    const controller=new AbortController();
    let timer=0;
    const {signal}=controller;
    // The canvas may be temporarily busy with a drag, composition or save.
    // Retry the in-memory merge only. Never replace a mounted editor or force a reload.
    const merge=(incoming:CanvasDetail)=>{
      if(signal.aborted)return;
      if(!apply.current||!acceptRef.current(incoming,apply.current)){
        timer=window.setTimeout(()=>merge(incoming),160);
      }
    };
    void post<MessagePage>("/room",{action:"read",binding_id:current.binding_id},{signal})
      .then(async result=>{
        if(signal.aborted)return;
        const next={...result,binding:current.binding_id,revision:status.revision};
        show(next);
        if(version===result.version){delivered.current=next;return;}
        const incoming=await repo.read(view);
        if(signal.aborted)return;
        delivered.current=next;
        merge({...incoming,canvas:{...incoming.canvas,agent_bound:true}});
      }).catch(e=>{
        if(signal.aborted)return;
        report(failure(e));
        timer=window.setTimeout(()=>restart(n=>n+1),4000);
      });
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[enabled,active,view,version,current?.binding_id,status?.revision,repo,retry]);

  const matches=active&&feed&&feed.binding===current?.binding_id;
  return {current,active,ready:!!matches&&feed.version===version,items:matches?feed.messages:[],
    earlier:matches&&feed.earlier,version:matches?feed.version:undefined,requests:status?.pending??[],
    enabled,error,register,refresh,control};
}

export type Room=ReturnType<typeof useRoom>;
