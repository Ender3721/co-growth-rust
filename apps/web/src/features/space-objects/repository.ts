import {useEffect,useRef,useState} from "react";
import {api,session} from "../../api";
import {t} from "../../i18n";
import {favoriteIdsSchema,favoriteResultSchema,spaceObjectDetailSchema,spaceObjectListSchema,type ObjectKind} from "@co-growth/contracts/graph";

const path=(team:string)=>"/spaces/"+encodeURIComponent(team)+"/objects";
export async function readSpaceObject(team:string,id:string,signal?:AbortSignal) {
  const item=spaceObjectDetailSchema.parse(await api(path(team)+"/"+encodeURIComponent(id),{signal}));
  if(item.teamId!==team) throw Error(t("空间已切换，请重新打开。"));
  return item;
}
export async function listSpaceObjects(team:string,offset:number,filter:ObjectKind|"favorites",signal:AbortSignal) {
  const params = new URLSearchParams({offset:String(offset)});
  if(filter==="favorites") params.set("favorites","1"); else params.set("kind",filter);
  const result=spaceObjectListSchema.parse(await api(path(team)+"?"+params,{signal}));
  if(result.items.some(o=>o.teamId!==team)) throw Error(t("空间已切换，请重新打开。"));
  return result;
}
export async function setObjectFavorite(team:string,id:string,favorite:boolean) {
  const result=favoriteResultSchema.parse(await api(path(team)+"/"+encodeURIComponent(id)+"/favorite",{
    method:"PUT",body:JSON.stringify({favorite})
  }));
  window.dispatchEvent(new CustomEvent("cg-space-favorite",{detail:{team,...result,source:id}}));
  return result;
}

export type Favorites=ReturnType<typeof useSpaceFavorites>;
export function useSpaceFavorites(team:string|undefined,canvas:string,enabled:boolean) {
  const [ids,setIds]=useState<Set<string>>(new Set());
  const [pending,setPending]=useState("");
  const [error,setError]=useState("");
  const [ready,setReady]=useState(false);
  const [revision,refresh]=useState(0);
  const scope=useRef(0),busy=useRef(false);
  const token=session.token;
  useEffect(()=>{
    const generation=++scope.current, controller=new AbortController();
    setReady(false);setIds(new Set());setPending("");setError("");busy.current=false;
    if(team && enabled && token) {
      void api(path(team)+"/favorites/"+encodeURIComponent(canvas),{signal:controller.signal}).then(body=>{
        if(scope.current!==generation) return;
        setIds(new Set(favoriteIdsSchema.parse(body).ids));setReady(true);
      }).catch(()=>{if(scope.current===generation)setError(t("暂时无法读取空间收藏"));});
    }
    return ()=>{scope.current++;controller.abort();};
  },[team,canvas,enabled,token]);
  useEffect(()=>{
    if(!team||!enabled||!token)return;
    const changed=(e:Event)=>{
      const action=(e as CustomEvent<{team:string;source:string;id:string;favorite:boolean}>).detail;
      if(action?.team!==team || session.token!==token)return;
      setIds(old=>{
        const next=new Set(old);
        next.delete(action.source);
        if(action.favorite)next.add(action.id);else next.delete(action.id);
        return next;
      });
      refresh(n=>n+1);
    };
    window.addEventListener("cg-space-favorite",changed);
    return ()=>window.removeEventListener("cg-space-favorite",changed);
  },[team,enabled,token]);
  const toggle=async(id:string,wasFavorite:boolean)=>{
    if(!team || !ready || !enabled || busy.current || session.token!==token) return;
    const generation=scope.current;
    busy.current=true;setPending(id);setError("");
    try {
      await setObjectFavorite(team,id,!wasFavorite);
    }catch(e){if(scope.current===generation)setError(e instanceof Error?e.message:t("更新收藏失败"));}
    finally{if(scope.current===generation){setPending("");busy.current=false;}}
  };
  return {ready,ids,pending,error,toggle,revision};
}

import {linkPreviewSchema,objectReceiptSchema,objectHistorySchema,type ObjectCommand,type LinkRequest} from "@co-growth/contracts/graph";

const messages:Record<string,string>={
  link_parent_unavailable:"来源已关闭同步或不可用。当前副本会保留。",
  link_preview_expired:"预览后内容有变化，请返回详情重新核对。",
  canvas_version_conflict:"画布已有更新，请重新打开后再操作。",
  personal_card_requires_copy:"这里含个人库卡片，请先在原画布另存为普通卡片。",
  save_canvas_before_placing:"当前画布有未登记的修改，请先保存画布。",
  object_content_unavailable:"当前没有可复用的内容。"
};
async function send(team:string,cmd:ObjectCommand,signal?:AbortSignal) {
  try {
    return await api(path(team)+"/commands",{method:"POST",signal,body:JSON.stringify(cmd)});
  } catch(e) {
    const code=String((e as {code?:string})?.code??(e as Error)?.message??"");
    if(Object.prototype.hasOwnProperty.call(messages,code))throw Error(t(messages[code]));
    throw e;
  }
}
export function hostedLibrary(team:string) {
  return {
    preview:async(request:LinkRequest,signal:AbortSignal)=>linkPreviewSchema.parse(await send(team,{action:"preview",request},signal)),
    history:async(id:string,signal:AbortSignal)=>objectHistorySchema.parse(await api(path(team)+"/"+encodeURIComponent(id)+"/history",{signal})),
    write:async(cmd:Exclude<ObjectCommand,{action:"preview"}>)=>objectReceiptSchema.parse(await send(team,cmd))
  };
}