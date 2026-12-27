import {session} from "../../api";
import {getUiLanguage,t} from "../../i18n";
import {MAX_BYTES} from "./archive";
import {readDocument} from "./document";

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
  const doc=await readDocument(new Uint8Array(await res.arrayBuffer()));
  return {ref:{...ref,revision},doc};
}
export async function saveFile(data:Uint8Array,ref?:FileRef):Promise<FileRef|null>{
  const response=await request("files/"+(ref?.id??"copy"),{method:"PUT",body:new Uint8Array(data),
    headers:{"Content-Type":"application/octet-stream",...(ref?{"x-cgraph-revision":ref.revision}:{})}});
  return response.json();
}
export async function closeFile(ref:FileRef){
  await request("files/"+ref.id,{method:"DELETE"}).catch(()=>{});
}
export async function readCopy(file:File){
  if(!/\.cgraph$/i.test(file.name))throw Error(t("请选择 .cgraph 图文档。"));
  if(file.size>MAX_BYTES)throw Error(t("图文档不能超过 32 MB。"));
  return readDocument(new Uint8Array(await file.arrayBuffer()));
}
