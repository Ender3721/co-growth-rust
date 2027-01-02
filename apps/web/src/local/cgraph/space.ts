import {wireDraft} from "./parts";
import {api,post} from "../../api";
import type {CanvasDraft} from "../../types";
import type {DocumentArchive,DocumentDates} from "@co-growth/contracts/graph";
import {toSpace} from "./exchange";
import type {FileRef} from "./device";
import type {DocumentData} from "./document";
import {documentPreview,type Geometry} from "./preview";

export const LOCAL_FILES="local-files";
export type Entry={id:string;name:string;title:string;opened:number;nodes:number;preview?:Geometry|null;previewTitles?:string[]|null;previewCurrent?:boolean;
  previewDrawings?:(import("../../canvasObjects").CanvasObject|null)[]|null;
  receipt?:{revision?:string};
  link?:{space:string;view:string;title?:string|null;version:number;current:boolean;modified:boolean}|null};
type Action=({action:"visit";title:string;nodes:number;refresh?:string}&ReturnType<typeof documentPreview>)
  |{action:"copy"|"link";space:string;draft:CanvasDraft;document:DocumentArchive}
  |{action:"push";view:string;version:number;draft:CanvasDraft;document:DocumentArchive}
  |{action:"pull";view:string;version:number;data:string}
  |{action:"unlink";view:string};
const root="/cgraph/";
export const recent=(signal:AbortSignal)=>api<Entry[]>(root+"recent",{signal,cache:"no-store"});
export const forget=(key:string)=>api(root+"recent/"+encodeURIComponent(key),{method:"DELETE"});
export const reopen=(key:string)=>post<FileRef>(root+"recent/"+encodeURIComponent(key));

export async function updateFile(ref:FileRef,change:Action){
  const entry=await post<Entry>(root+"workspace/"+ref.id,{revision:ref.revision,...change});
  if((change.action==="copy"||change.action==="link")&&change.space==="personal"||
     change.action==="push"&&entry.link?.space==="personal")window.dispatchEvent(new Event("cg-local-write"));
  return entry;
}
export function visit(ref:FileRef,doc:DocumentData,refresh?:string){
  return updateFile(ref,{action:"visit",title:doc.detail.canvas.title,nodes:doc.graph.nodes.size,refresh,...documentPreview(doc)});
}
export async function spaceSnapshot(space:string,view:string){
  const detail=await api<{canvas:{version:number;id:string;title:string};dates?:DocumentDates;document?:DocumentArchive|null}&Pick<CanvasDraft,"nodes"|"edges">>(
    root+"spaces/"+encodeURIComponent(space)+"/"+encodeURIComponent(view),{cache:"no-store"});
  if(detail.canvas.id!==view)throw Error("画布已切换。");
  return {draft:{title:detail.canvas.title,nodes:detail.nodes,edges:detail.edges},document:detail.document,version:detail.canvas.version,dates:detail.dates};
}
export async function transferDraft(doc:DocumentData,link?:Entry["link"]){
  if(!link)return wireDraft(await toSpace(doc));
  const target=await spaceSnapshot(link.space,link.view);
  if(target.version!==link.version)throw Error("目标画布已有修改，请先核对两个版本。");
  return wireDraft(await toSpace(doc,target.document??null,target.draft));
}

export async function fileSyncChoice(account:string, enabled?:boolean) {
  const path="/runtime/new-file-sync";
  type Setting={account:string;enabled:boolean};
  const value=enabled===undefined?await api<Setting>(path,{cache:"no-store"}):await post<Setting>(path,{enabled});
  if(value.account!==account||typeof value.enabled!=="boolean")throw Error("当前账号已变化。");
  return value.enabled;
}
