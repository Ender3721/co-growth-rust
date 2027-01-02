import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {studyReadingStartSchema,studyReadingReceiptSchema} from "@co-growth/contracts/study";
import {api,post} from "../../api";
import {failure} from "../repository";
import type {Question} from "../practice";
import type {StudySessionPort} from "./useBoardReading";

type Scores={mastery:number;today:boolean;enabled:boolean};
type Schedule={last?:string|null;next?:string|null};
export type StudyCard=Question&Scores&Schedule&{remote?:string|null;cloud?:boolean;remoteAttempts?:number};
type Personal={items:(Scores&Schedule&{id:string;attempts?:number})[]};
type List={items:StudyCard[]};
export function useProgress(space:string,enabled:boolean,cloud:boolean,revision=0){
  const path="/spaces/"+encodeURIComponent(space)+"/study";
  const signature=JSON.stringify([space,cloud]);
  const [page,display]=useState<{key:string;items:StudyCard[]}>();
  const [attempt,refresh]=useState(0);
  const [error,say]=useState("");
  const [busy,wait]=useState(false);
  const pending=useRef<AbortController|null>(null);
  const items=enabled&&page?.key===signature?page.items:undefined;
  const latest=useRef(items);
  latest.current=items;
  useEffect(()=>{
    if(!enabled)return;
    const request=new AbortController(),{signal}=request;
    say("");wait(false);
    void Promise.all([
      api<List>(path,{signal,cache:"no-store"}),
      cloud?post<Personal>("/online",{action:"studyIndex"},{signal}):undefined
    ]).then(([local,personal])=>{
      if(signal.aborted)return;
      const index=new Map(personal?.items.map(item=>[item.id,item]));
      const items:StudyCard[]=[];
      for(const card of local.items){
        if(!card.remote||!cloud){items.push(card);continue;}
        const state=index.get(card.remote);
        if(state)items.push({...card,enabled:state.enabled,today:state.today,mastery:state.mastery,cloud:true,
          last:state.last,next:state.next,remoteAttempts:state.attempts});
      }
      display({key:signature,items});
    }).catch(e=>{if(!signal.aborted)say(failure(e));});
    return ()=>{request.abort();pending.current?.abort();pending.current=null;};
  },[path,cloud,enabled,signature,attempt,revision]);
  const update=useCallback((id:string,patch:Partial<Scores&Pick<Question,"attempts"|"result"|"time">>)=>display(old=>old?.key===signature?
    {...old,items:old.items.map(item=>item.id===id?{...item,...patch}:item)}:old),[signature]);
  const toggle=async(card:StudyCard)=>{
    if(pending.current)return;
    const controller=pending.current=new AbortController();
    const {signal}=controller,enabled=!card.enabled;
    say("");wait(true);
    try{
      const result=await post<{card_id:string;study_enabled:boolean}>(card.cloud?"/online":path+"/reading",
        card.cloud?{action:"studyMembership",card:card.remote,enabled}:{action:"membership",card:card.id,enabled,version:card.version},{signal});
      if(signal.aborted)return;
      if(result.card_id!==(card.cloud?card.remote:card.id)||result.study_enabled!==enabled)throw Error("学习安排已变化，请刷新重试。");
      update(card.id,{enabled});
    }catch(e){if(!signal.aborted)say(failure(e));}
    finally{if(pending.current===controller){pending.current=null;wait(false);}}
  };
  const port=useMemo<StudySessionPort>(()=>{
    const current=(id:string)=>{
      const item=latest.current?.find(c=>c.id===id&&c.enabled);
      if(!item)throw Error("卡片已移出学习");
      return item;
    };
    return {
      async startReading(id,signal){
        const card=current(id);
        const result=studyReadingStartSchema.parse(await post(card.cloud?"/online":path+"/reading",
          card.cloud?{action:"studyStart",card:card.remote}:{action:"start",card:id,version:card.version},{signal}));
        if(result.card_id!==(card.cloud?card.remote:id))throw Error("阅读卡片已改变");
        if(!signal.aborted&&result.already_read_today)update(id,{today:true});
        return {...result,card_id:id};
      },
      async finishReading(id,reading,signal){
        const card=current(id);
        const result=studyReadingReceiptSchema.parse(await post(card.cloud?"/online":path+"/reading",
          card.cloud?{action:"studyFinish",card:card.remote,reading}:{action:"finish",card:id,reading,version:card.version},{signal}));
        if(result.card_id!==(card.cloud?card.remote:id)||result.reading_id!==reading)throw Error("阅读卡片已改变");
        return {...result,card_id:id};
      }
    };
  },[path,update]);
  return {items,port,error,busy,toggle,update,reload:()=>refresh(n=>n+1)};
}
