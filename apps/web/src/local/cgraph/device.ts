import {session} from "../../api";
import {downloadFile,nativePlatform} from "../../nativeFiles";
import {flowReplySchema,type FlowRequest} from "@co-growth/contracts/graph";
import {getUiLanguage,t} from "../../i18n";
import {MAX_BYTES} from "./archive";
import {readDocument} from "./document";
import type {GraphFormat} from "./format";

export const isGraphFile=(name:string)=>/\.cgraphx?$/i.test(name);

export type FileRef={id:string;name:string;revision:string};
async function request(path:string,init:RequestInit={}){
  const token=session.token;
  const res=await fetch("/api/session/cgraph/"+path,{...init,headers:{Authorization:"Bearer "+token,"Accept-Language":getUiLanguage(),...init.headers}});
  if(session.token!==token)throw Error(t("本机会话已切换，请重新打开文件。"));
  if(!res.ok){
    const info=await res.json().catch(()=>null);
    throw Error(t(info?.error||"无法处理图文档，请检查文件和访问权限。"));
  }
  return res;
}
export async function selectFile(mode:"pick"|"pending"):Promise<FileRef|null>{
  if(mode==="pick"&&nativePlatform){
    const file=await new Promise<File|null>(resolve=>{
      const picker=document.createElement("input");
      picker.type="file";
      // Document providers do not consistently register our extensions.
      // Validate extension, size, internal format and layout before importing.
      picker.onchange=()=>resolve(picker.files?.[0]??null);
      picker.oncancel=()=>resolve(null);
      picker.click();
    });
    if(!file)return null;
    const data=await readBytes(file);
    const {graph}=await readDocument(data,file.name);
    return saveFile(data,graph.format,undefined,file.name.replace(/\.cgraphx?$/i,""));
  }
  return (await request("open/"+mode,{method:"POST"})).json();
}
export async function exportFile(ref:FileRef){
  const response=await request("files/"+ref.id,{cache:"no-store"});
  if(response.headers.get("x-cgraph-revision")!==ref.revision)throw Error(t("文件已在外部更改，请重新打开后再操作。"));
  return downloadFile(await response.blob(),ref.name);
}
export async function loadFile(ref:FileRef){
  const res=await request("files/"+ref.id);
  const revision=res.headers.get("x-cgraph-revision");
  if(!revision)throw Error(t("未取得图文档版本。"));
  const doc=await readDocument(new Uint8Array(await res.arrayBuffer()),ref.name);
  return {ref:{...ref,revision},doc};
}
// Validate the original handle without repacking an unchanged ZIP. A new
// archive timestamp alone would break the link to the last synced revision.
export async function verifyFile(ref:FileRef){
  const res=await request("files/"+ref.id,{method:"HEAD",cache:"no-store"});
  if(res.headers.get("x-cgraph-revision")!==ref.revision)throw Error(t("文件已在外部更改，请重新打开后再操作。"));
}
export async function saveFile(data:Uint8Array,format:GraphFormat,ref?:FileRef,name="Co-Growth"):Promise<FileRef|null>{
  const response=await request("files/"+(ref?.id??"copy"),{method:"PUT",body:new Uint8Array(data),
    headers:{"Content-Type":"application/octet-stream","x-cgraph-format":format,
      ...(ref?{"x-cgraph-revision":ref.revision}:nativePlatform?
        {"x-cgraph-copy-name":btoa(String.fromCharCode(...new TextEncoder().encode(name.slice(0,160))))}:{})}});
  return response.json();
}
export async function closeFile(ref:FileRef){
  await request("files/"+ref.id,{method:"DELETE"}).catch(()=>{});
}
export async function runFlow(ref:FileRef,draft:FlowRequest,signal:AbortSignal){
  const res=await request("run/"+ref.id,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify(draft),signal,cache:"no-store"});
  const reply=flowReplySchema.safeParse(await res.json());
  if(!reply.success)throw Error(t("运行记录格式不受支持，请更新本地版。"));
  return reply.data;
}
async function readBytes(file:File){
  if(!isGraphFile(file.name))throw Error(t("请选择 .cgraph 或 .cgraphx 图文档。"));
  if(file.size>MAX_BYTES)throw Error(t("图文档不能超过 32 MB。"));
  return new Uint8Array(await file.arrayBuffer());
}
export async function readCopy(file:File){
  return readDocument(await readBytes(file),file.name);
}
