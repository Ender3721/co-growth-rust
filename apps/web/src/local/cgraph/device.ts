import {session} from "../../api";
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
  return (await request("open/"+mode,{method:"POST"})).json();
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
export async function saveFile(data:Uint8Array,format:GraphFormat,ref?:FileRef):Promise<FileRef|null>{
  const response=await request("files/"+(ref?.id??"copy"),{method:"PUT",body:new Uint8Array(data),
    headers:{"Content-Type":"application/octet-stream","x-cgraph-format":format,...(ref?{"x-cgraph-revision":ref.revision}:{})}});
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
export async function readCopy(file:File){
  if(!isGraphFile(file.name))throw Error(t("请选择 .cgraph 或 .cgraphx 图文档。"));
  if(file.size>MAX_BYTES)throw Error(t("图文档不能超过 32 MB。"));
  return readDocument(new Uint8Array(await file.arrayBuffer()),file.name);
}
