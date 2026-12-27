import {deflateSync,inflateSync} from "fflate";
import {documentArchive,type DocumentArchive,type DocumentPart} from "@co-growth/contracts/graph";
import {digest,pack,text,utf8} from "./archive";
import {readDocument} from "./document";
import {isRecord,parseValue,requireValue} from "./format";
import {t} from "../../i18n";

export type Bindings={nodes:Map<string,string>;edges:Map<string,string>;groups:Map<string,string>};
const broken=()=>t("图文档数据不完整或校验失败，请重新同步。");
export function base64(data:Uint8Array){
  let str="";
  for(let i=0;i<data.length;i+=24576)str+=String.fromCharCode(...data.subarray(i,i+24576));
  return btoa(str);
}
async function compressed(name:string,body:Uint8Array,seen:Set<string>):Promise<DocumentPart>{
  const encoded=deflateSync(body,{level:5}),hash=await digest(encoded);
  const data=seen.has(hash)?undefined:base64(encoded);
  seen.add(hash);
  return {name,hash,bytes:body.length,data};
}

// These are ordinary ZIP entries, plus one private position map. Neither the
// server nor the sync queue needs to parse user files or run a graph.
export async function splitDocument(files:Map<string,Uint8Array>,keys:Bindings){
  const manifest=utf8(JSON.stringify({nodes:[...keys.nodes],edges:[...keys.edges],groups:[...keys.groups]}));
  const seen=new Set<string>(),parts=[await compressed("",manifest,seen)];
  for(const [path,body] of files)parts.push(await compressed(path,body,seen));
  return documentArchive.parse({version:1,parts});
}
async function decode(part:DocumentPart){
  requireValue(part.data,broken());
  const compressed=Uint8Array.from(atob(part.data),c=>c.charCodeAt(0));
  requireValue(await digest(compressed)===part.hash,broken());
  const body=inflateSync(compressed,{out:new Uint8Array(part.bytes+1)});
  requireValue(body.length===part.bytes,broken());
  return body;
}
function readMap(raw:unknown){
  const ids=new Map<string,string>(),positions=new Set<string>();
  requireValue(Array.isArray(raw)&&raw.length<=75000,broken());
  for(const row of raw){
    requireValue(Array.isArray(row)&&row.length===2&&row.every(k=>typeof k==="string"&&k&&k.length<=128),broken());
    const [id,slot]=row;
    requireValue(!ids.has(id)&&!positions.has(slot),broken());
    ids.set(id,slot);positions.add(slot);
  }
  return ids;
}
export async function documentKeys(archive:DocumentArchive):Promise<Bindings>{
  const index=archive.parts[0];
  requireValue(archive.version===1&&index?.name===""&&index.bytes<=24*1024*1024,broken());
  const keys=parseValue(text(await decode(index)));
  requireValue(isRecord(keys),broken());
  return {nodes:readMap(keys.nodes),edges:readMap(keys.edges),groups:readMap(keys.groups)};
}
export async function joinDocument(raw:DocumentArchive){
  const archive=documentArchive.parse(raw),keys=await documentKeys(archive);
  const files=new Map<string,Uint8Array>(),payload=new Map<string,Uint8Array>();
  let size=0;
  for(const part of archive.parts.slice(1)){
    if(part.data)size+=part.data.length;
    requireValue(size<=48*1024*1024,broken());
    const body=payload.get(part.hash)??await decode(part);
    requireValue(body.length===part.bytes,broken());
    payload.set(part.hash,body);files.set(part.name,body);
  }
  const bytes=pack(files);
  const doc=await readDocument(bytes);
  for(const kind of ["nodes","edges","groups"] as const){
    requireValue(doc.graph[kind].size===keys[kind].size&&[...doc.graph[kind].keys()].every(id=>keys[kind].has(id)),broken());
  }
  requireValue(new Set([...keys.nodes.values(),...keys.groups.values()]).size===keys.nodes.size+keys.groups.size,broken());
  return {doc,keys,bytes};
}
