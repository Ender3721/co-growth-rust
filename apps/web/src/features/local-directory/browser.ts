import {createContext,useContext,useEffect,useMemo,useSyncExternalStore} from "react";
import {
  directoryRequestSchema,directoryStateSchema,directoryLocationSchema,directoryPinSchema,directoryWaitSchema,
  type DirectoryRequest,type DirectoryPin,type DirectoryLink,type DirectoryState
} from "@co-growth/contracts/graph";
import type {CanvasHost} from "../canvas-workspace";
import {getUiLanguage,t} from "../../i18n";

type Transport=NonNullable<CanvasHost["directory"]>;
type Point={x:number;y:number};
type Insert=(pin:DirectoryPin,point?:Point)=>boolean;
type Model={data?:DirectoryState;busy:boolean;error:string;query:string;back:boolean;focus:number;replacement?:DirectoryLink};
type Operation="connect"|"refresh"|"build"|"pause"|"clear"|"disconnect";
const dragType="application/x-cogrowth-local-entry";
const none=()=>()=>{};
const empty=()=>undefined;

// This store is local to a single view. Notifications update the open page
// and the affected badges, never the draft, undo stack or entire flow.
export class DirectoryBrowser {
  private listeners=new Set<()=>void>();
  private model:Model={busy:false,error:"",query:"",back:false,focus:0};
  private life?:AbortController;
  private request?:AbortController;
  private waiting?:AbortController;
  private retry?:ReturnType<typeof setTimeout>;
  private debounce?:ReturnType<typeof setTimeout>;
  private visible=false;
  private folder=1;
  private cursors=[0];
  private drag?:{key:string;id:number};
  private links=new Map<string,DirectoryLink>();
  constructor(private call:Transport,private insert:Insert,private show:()=>void){}
  subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn)}};
  read=()=>this.model;
  link=(node:string)=>this.links.get(node);
  private patch(next:Partial<Model>){
    this.model={...this.model,...next};
    for(const fn of this.listeners)fn();
  }
  private send(req:DirectoryRequest,signal:AbortSignal){
    return this.call(directoryRequestSchema.parse(req),signal);
  }
  start=()=>{
    this.life=new AbortController();
    void this.reload();
    return ()=>{
      this.life?.abort();this.request?.abort();this.waiting?.abort();
      this.life=undefined;this.waiting=undefined;
      clearTimeout(this.retry);clearTimeout(this.debounce);
    };
  };
  panel=()=>{
    this.visible=true;
    if(this.life)void this.reload();
    return ()=>{this.visible=false;this.drag=undefined};
  };
  private accept(data:DirectoryState){
    const links=new Map<string,DirectoryLink>();
    if(data.connected){
      for(const row of data.links){
        const old=this.links.get(row.node);
        const next=data.online?row:{...row,state:"unavailable" as const};
        links.set(row.node,old&&old.state===next.state&&old.path===next.path?old:next);
      }
      if(data.page){
        this.folder=data.page.folder;
        if(!data.page.after)this.cursors=[0];
      }
    }else{
      this.folder=1;this.cursors=[0];
      this.waiting?.abort();this.waiting=undefined;
    }
    this.links=links;
    this.patch({data,back:this.cursors.length>1,replacement:links.get(this.model.replacement?.node??""),
      ...(!data.connected?{query:""}:{})});
    if(data.connected&&!this.waiting)void this.wait(data);
  }
  private failed(error:unknown){
    this.patch({error:error instanceof Error?error.message:t("本机目录暂时不可用。")});
  }
  private recover(error:unknown){
    if(!this.life)return;
    this.failed(error);
    clearTimeout(this.retry);
    if((error as {status?:number})?.status===403)return;
    this.retry=setTimeout(()=>void this.reload(),4000);
  }
  private async reload(){
    if(!this.life)return;
    this.request?.abort();
    const req=this.request=new AbortController();
    try{
      const data=directoryStateSchema.parse(await this.send({op:"state",...(this.visible?
        {folder:this.folder,after:this.cursors[this.cursors.length-1],query:this.model.query}:{})},req.signal));
      if(req.signal.aborted)return;
      clearTimeout(this.retry);
      this.accept(data);
    }catch(e){if(!req.signal.aborted)this.recover(e)}
  }
  private async wait(data:Extract<DirectoryState,{connected:true}>){
    const req=this.waiting=new AbortController();
    try{
      const raw=await this.send({op:"wait",token:data.token,since:data.revision},req.signal);
      if(req.signal.aborted)return;
      this.waiting=undefined;
      if(!directoryWaitSchema.parse(raw).changed && this.model.data?.connected){
        void this.wait(this.model.data);
      }else await this.reload();
    }catch(e){
      if(req.signal.aborted)return;
      this.waiting=undefined;
      if((e as {status?:number})?.status===409){await this.reload();return}
      this.recover(e);
    }
  }
  open=(folder:number)=>{
    clearTimeout(this.debounce);
    this.folder=folder;this.cursors=[0];this.patch({query:"",back:false,error:""});
    void this.reload();
  };
  search=(query:string)=>{
    this.cursors=[0];this.patch({query,back:false});
    clearTimeout(this.debounce);
    this.debounce=setTimeout(()=>void this.reload(),280);
  };
  turn=(next?:number)=>{
    if(next)this.cursors.push(next);
    else if(this.cursors.length>1)this.cursors.pop();
    void this.reload();
  };
  private async run(action:(signal:AbortSignal)=>Promise<void>){
    const signal=this.life?.signal;
    if(!signal||this.model.busy)return;
    this.patch({busy:true,error:""});
    try{
      await action(signal);
      if(!signal.aborted)await this.reload();
    }catch(e){if(!signal.aborted)this.failed(e)}
    finally{if(!signal.aborted)this.patch({busy:false})}
  }
  action=(op:Operation)=>this.run(async signal=>{
    const data=this.model.data;
    if(op==="connect"){
      const result=directoryStateSchema.parse(await this.send({op,english:getUiLanguage()==="en"},signal));
      if(!signal.aborted && result.connected)this.accept(result);
    }else if(data?.connected){
      if(op==="disconnect"&&!confirm(t("断开后将删除这幅画布的本机缓存和关联。原文件、画布卡片和批注都会保留。确认断开？")))return;
      if(op==="clear"&&!confirm(t("清除目录索引并回到按需浏览？原文件和已关联卡片都会保留。")))return;
      await this.send({op,token:data.token},signal);
      if(signal.aborted)return;
      if(op==="disconnect"||op==="clear"){this.folder=1;this.cursors=[0];this.patch({query:""})}
    }
  });
  pin=(item:number,point?:Point)=>this.run(async signal=>{
    const data=this.model.data;
    if(!data?.connected||!data.online)return;
    const replacement=this.model.replacement;
    if(replacement){
      const next=data.page?.rows.find(row=>row.id===item);
      if(!next||next.folder!==replacement.folder)return;
      if(!confirm(t("将“{0}”关联到“{1}”？只更新本机来源，保留卡片原文和笔记。",replacement.path,next.name)))return;
      await this.send({op:"rebind",item,node:replacement.node,token:data.token},signal);
      if(!signal.aborted)this.patch({replacement:undefined});
      return;
    }
    const node=crypto.randomUUID();
    const pin=directoryPinSchema.parse(await this.send({op:"pin",token:data.token,item,node},signal));
    if(signal.aborted)return;
    let added=false;
    try{added=this.insert(pin,point)}
    finally{if(!added)await this.send({op:"unlink",token:data.token,node},signal)}
  });
  unlink=(node:string)=>this.run(async signal=>{
    const data=this.model.data;
    if(data?.connected&&confirm(t("解除这张卡片的本机关联？卡片和原文件都会保留。")))
      await this.send({op:"unlink",token:data.token,node},signal);
  });
  locate=(node:string)=>{
    const data=this.model.data;
    if(!data?.connected)return;
    this.show();
    const link=this.link(node);
    this.patch({focus:this.model.focus+1,replacement:undefined,error:""});
    if(!data.online||!link)return;
    if(["missing","replaced","unavailable"].includes(link.state)){
      this.patch({replacement:link});this.open(1);return;
    }
    void this.run(async signal=>{
      const result=directoryLocationSchema.parse(await this.send({op:"locate",token:data.token,node},signal));
      if(signal.aborted)return;
      this.folder=result.folder;this.cursors=[0];this.patch({query:""});
    });
  };
  cancelReplacement=()=>this.patch({replacement:undefined});
  startDrag=(transfer:DataTransfer,id:number)=>{
    this.drag={id,key:crypto.randomUUID()};
    transfer.setData(dragType,this.drag.key);transfer.effectAllowed="copy";
  };
  endDrag=()=>{this.drag=undefined};
  over=(transfer:DataTransfer)=>!!this.drag&&transfer.types.includes(dragType);
  drop=(transfer:DataTransfer,point?:Point)=>{
    if(!this.drag||transfer.getData(dragType)!==this.drag.key)return false;
    const {id}=this.drag;this.endDrag();void this.pin(id,point);
    return true;
  };
  retryNow=()=>{this.patch({error:""});void this.reload()};
}
export const DirectoryContext=createContext<DirectoryBrowser|undefined>(undefined);
export function useDirectoryBrowser(port:CanvasHost["directory"],insert:Insert,show:()=>void){
  const browser=useMemo(()=>port?new DirectoryBrowser(port,insert,show):undefined,[port,insert,show]);
  useEffect(()=>browser?.start(),[browser]);
  return browser;
}
export function useSource(node:string){
  const browser=useContext(DirectoryContext);
  const link=useSyncExternalStore(browser?.subscribe??none,()=>browser?.link(node),empty);
  return link&&browser?{link,browser}:undefined;
}
