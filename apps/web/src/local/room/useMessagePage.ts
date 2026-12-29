import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {post} from "../../api";
import {failure} from "../repository";
import type {MessagePage,Room} from "./useRoom";

// Cursor boundaries keep an older page in place while newer messages arrive.
// Keep one page of bodies, not a second transcript of the whole canvas.
export function useMessagePage(room:Room,open:boolean,read:(sequence:number)=>void){
  const list=useRef<HTMLDivElement>(null);
  const [anchors,move]=useState<number[]>([]);
  const [older,setOlder]=useState<MessagePage&{before:number}>();
  const [pinned,pin]=useState(true);
  const [error,report]=useState("");
  const before=anchors[anchors.length-1];
  const binding=room.current?.binding_id;
  const viewing=before!==undefined;
  const history=older?.before===before?older:undefined;
  const items=viewing?(history?.messages??[]):room.items;
  const earlier=!!(viewing?history?.earlier:room.earlier);
  const tail=items[items.length-1]?.seq;
  useEffect(()=>{
    if(!viewing||!binding){setOlder(undefined);report("");return;}
    if(!open)return;
    const controller=new AbortController();
    const {signal}=controller;
    report("");
    void post<MessagePage>("/room",{action:"read",binding_id:binding,before},{signal})
      .then(value=>{if(!signal.aborted)setOlder({...value,before});})
      .catch(e=>{if(!signal.aborted){report(failure(e));setOlder(undefined);}});
    return ()=>controller.abort();
  },[before,viewing,open,binding,room.version]);

  useLayoutEffect(()=>{
    const feed=list.current;
    if(!open||!pinned||!feed)return;
    const reveal=()=>{if(feed.clientHeight)feed.scrollTop=feed.scrollHeight;};
    reveal();
    if(!viewing&&tail!==undefined)read(tail);
    const observer=new ResizeObserver(reveal);
    observer.observe(feed);
    return ()=>observer.disconnect();
  },[open,pinned,viewing,tail,read]);

  const scroll=()=>{
    const el=list.current;
    if(open&&el?.clientHeight)pin(el.scrollHeight-el.clientHeight-el.scrollTop<40);
  };
  const previous=()=>{
    if(items.length&&earlier){move(prev=>[...prev,items[0].seq]);pin(true);}
  };
  const next=()=>{move(prev=>prev.slice(0,-1));pin(true);};
  const latest=()=>{move([]);pin(true);};
  return {list,items,viewing,scroll,earlier,canAdvance:anchors.length>1,
    away:!pinned||viewing,error,previous,next,latest};
}
