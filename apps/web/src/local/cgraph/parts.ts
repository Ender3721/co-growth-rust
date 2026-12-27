import {deflateSync,inflateSync} from "fflate";
import {documentArchive,type DocumentArchive,type DocumentPart} from "@co-growth/contracts/graph";
import {digest,pack,text,utf8} from "./archive";
import {readDocument,type DocumentData} from "./document";
import type {CanvasDraft} from "../../types";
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
export async function decode(part:DocumentPart){
  requireValue(part.data,broken());
  const binary=atob(part.data),compressed=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)compressed[i]=binary.charCodeAt(i);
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

// Only replace URLs which are already present in this very request. Each
// resulting media object retains its own kind, filename, crop and caption.
export async function wireDraft(input:{draft:CanvasDraft;document:DocumentArchive}){
  const {document,draft}=input;
  const keys=new Set(document.parts.filter(p=>p.data&&p.urlHash).map(p=>p.urlHash!));
  if(!keys.size)return input;
  const refs:NonNullable<DocumentArchive["embedded"]>=[];
  const nodes=draft.nodes.slice();
  for(const [i,n] of draft.nodes.entries()){
    if(!n.media)continue;
    const media=n.media.slice();
    for(const [j,m] of media.entries()){
      if(!m.url?.startsWith("data:")||m.url.length<=1024||refs.length>=4096)continue;
      const prefix=/^data:[\w.+-]+\/[\w.+-]+;base64,/i.exec(m.url)?.[0];
      if(!prefix)continue;
      const key=await digest(utf8(m.url));
      if(keys.has(key)){refs.push([i,j,key]);media[j]={...m,url:prefix};}
    }
    nodes[i]={...n,media};
  }
  return refs.length?{draft:{...draft,nodes},document:{...document,embedded:refs}}:input;
}
export async function bindMedia(archive:DocumentArchive,doc:DocumentData){
  if(!doc.attachments.length)return;
  const parts=new Map(archive.parts.map(p=>[p.name,p]));
  for(const node of doc.detail.nodes)for(const item of node.media??[]){
    const key=(item as unknown as Record<string,unknown>).附件;
    if(typeof key!=="string"||!item.url?.startsWith("data:")||item.url.length<=1024)continue;
    const meta=doc.graph.header["附件."+key];
    const part=isRecord(meta)&&typeof meta.path==="string"?parts.get(meta.path):undefined;
    if(part&&part.data&&!part.urlHash)part.urlHash=await digest(utf8(item.url));
  }
}
export async function expandDraft(draft:CanvasDraft,archive:DocumentArchive,files:Map<string,Uint8Array>){
  if(!archive.embedded?.length)return draft;
  const paths=new Map(archive.parts.filter(p=>p.data&&p.urlHash).map(p=>[p.urlHash!,p.name]));
  const nodes=draft.nodes.slice(),reused=new Map<string,string>();
  let total=0;
  for(const [i,j,key] of archive.embedded){
    const node=nodes[i],item=node?.media?.[j],body=files.get(paths.get(key)??"");
    requireValue(body&&item&&typeof item.url==="string"&&/^data:[\w.+-]+\/[\w.+-]+;base64,$/i.test(item.url),broken());
    total+=body.length;
    requireValue(total<=64*1024*1024,broken());
    const url=reused.get(key)??item.url+base64(body);
    if(!reused.has(key))requireValue(await digest(utf8(url))===key,broken());
    requireValue(url.startsWith(item.url),broken());
    reused.set(key,url);
    const media=node.media!.slice();
    media[j]={...item,url};nodes[i]={...node,media};
  }
  return {...draft,nodes};
}
