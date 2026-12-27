import {api,post} from "../../api";
import type {CanvasDraft} from "../../types";
import {safeDraft} from "../repository";
import type {FileRef} from "./device";
import {insertion,type DocumentData} from "./document";
import {documentPreview,type Geometry} from "./preview";

export const LOCAL_FILES="local-files";
export type Entry={id:string;name:string;title:string;opened:number;nodes:number;preview?:Geometry|null;previewTitles?:string[]|null;
  link?:{space:string;view:string;version:number;current:boolean}|null};
type Action=({action:"visit";title:string;nodes:number;refresh?:string}&ReturnType<typeof documentPreview>)
  |{action:"copy"|"link";space:string;draft:CanvasDraft}
  |{action:"push";view:string;version:number;draft:CanvasDraft}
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
export function transferDraft(doc:DocumentData,draft:CanvasDraft):CanvasDraft{
  // Use the current editor snapshot, including edits made since the initial read.
  const detail={...doc.detail,canvas:{...doc.detail.canvas,title:draft.title},nodes:draft.nodes,edges:draft.edges};
  return safeDraft(insertion({...doc,detail},true,"library"));
}
